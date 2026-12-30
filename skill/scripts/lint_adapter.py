#!/usr/bin/env python3
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
from pathlib import Path
from urllib.request import url2pathname

import rules
import system

LINT_HOME = Path(os.environ.get("AI_SLOTH_LINT_HOME") or Path.home() / ".config" / "ai_sloth" / "lint")
DEFAULT_FILE = {"react": "eslint.config.mjs", "python": "ruff.toml"}
CHECK = {"built_in": "the app's lint check", "repository": "the repository's lint command", "yours": "your lint rules"}
PLAIN = re.compile(r"^(?P<path>(?:[A-Za-z]:)?[^\s:]*[./\\][^\s:]*):(?P<line>\d+)(?::\d+)?:?\s+(?P<message>.+)$")
CODE = re.compile(r"^([A-Z]{1,4}\d{2,5}|[a-z][\w-]*/[\w-]+)\b")
TIMEOUT = 600
NO_MODULE = re.compile(r"(?:Cannot find (?:package|module)|No module named) '((?:@[\w.-]+/)?[\w.-]+)'")
NO_PROGRAM = re.compile(r"^(?:sh: \d+: |bash: )?([\w@./-]+): (?:command )?not found$"
                        r"|^'([\w@./\\-]+)' is not recognized as an internal or external command", re.M)


def folder(framework: str) -> Path:
    return LINT_HOME / framework


def load_yours(framework: str) -> dict:
    path = folder(framework) / "yours.json"
    saved = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    return {"rules_file": saved.get("rules_file"), "rules": saved.get("rules", []), "plugins": saved.get("plugins", []),
            "off": saved.get("off", []), "removed": saved.get("removed", [])}


def rules_file(framework: str, yours: dict) -> Path:
    return Path(yours["rules_file"]) if yours["rules_file"] else folder(framework) / DEFAULT_FILE[framework]


def runs_file(framework: str) -> Path:
    return folder(framework) / ("ai_sloth.config.mjs" if framework == "react" else "yours.json")


def switched_off(yours: dict) -> list:
    return sorted(set(yours["off"]) | set(yours["removed"]))


def ruff_args(yours: dict) -> list:
    path = rules_file("python", yours)
    off = switched_off(yours)
    return (["--config", str(path)] if path.exists() else []) + (["--ignore", ",".join(off)] if off else [])


def repo_key(repo: Path) -> str:
    out = subprocess.run(["git", "-C", str(repo), "remote", "get-url", "origin"],
                         capture_output=True, encoding="utf-8", check=False)
    return out.stdout.strip() if out.returncode == 0 and out.stdout.strip() else str(repo.resolve())


def builtin_saved() -> dict:
    path = LINT_HOME / "builtin.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def save_builtin(repo: Path, on: bool) -> None:
    saved = {**builtin_saved(), repo_key(repo): on}
    LINT_HOME.mkdir(parents=True, exist_ok=True)
    (LINT_HOME / "builtin.json").write_text(json.dumps(saved, indent=2) + "\n", encoding="utf-8", newline="\n")


def ignores_file() -> Path:
    return LINT_HOME / "ignores.json"


def load_ignores() -> list:
    path = ignores_file()
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


def save_ignores(entries: list) -> None:
    ignores_file().parent.mkdir(parents=True, exist_ok=True)
    ignores_file().write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8", newline="\n")


def line_code(repo: Path, path: str, line: int | None) -> str:
    file = Path(repo) / path
    lines = file.read_text(encoding="utf-8", errors="replace").splitlines() if line and path and file.is_file() else []
    return lines[line - 1].strip() if 0 < (line or 0) <= len(lines) else ""


def ignores_of(repo: Path) -> list:
    key = repo_key(Path(repo))
    return [e for e in load_ignores() if e["repository"] == key]


def add_ignore(repo: Path, f: dict) -> dict | None:
    code = line_code(repo, f["path"], f["line"])
    if not code:
        return None
    key = repo_key(Path(repo))
    eid = hashlib.sha1(f"{key} {f['path']} {f['rule']} {code}".encode()).hexdigest()[:8]
    entry = {"id": eid, "repository": key, "path": f["path"], "line": f["line"], "rule": f["rule"], "code": code}
    save_ignores([e for e in load_ignores() if e["id"] != eid] + [entry])
    return entry


def remove_ignore(eid: str) -> bool:
    entries = load_ignores()
    kept = [e for e in entries if e["id"] != eid]
    save_ignores(kept)
    return len(kept) < len(entries)


def not_ignored(repo: Path, found: list) -> list:
    mine = {(e["path"], e["rule"], e["code"]) for e in ignores_of(repo)}
    if not mine:
        return found
    return [f for f in found if f["set"] == "repository"
            or (f["path"], f["rule"], line_code(repo, f["path"], f["line"])) not in mine]


def framework_of(repo: Path) -> str:
    package = repo / "package.json"
    if package.exists():
        data = json.loads(package.read_text(encoding="utf-8"))
        if "react" in {**data.get("dependencies", {}), **data.get("devDependencies", {})}:
            return "react"
    if any((repo / f).exists() for f in ("pyproject.toml", "requirements.txt", "setup.py")):
        return "python"
    return "none"


def relative(path: str, repo: Path) -> str:
    plain = path.removeprefix("file://")
    p, root = Path(url2pathname(plain) if system.WINDOWS and plain != path else plain), repo.resolve()
    return (p.resolve().relative_to(root) if p.is_absolute() and p.resolve().is_relative_to(root) else p).as_posix()


def finding(lint_set: str, path: str, line: object, rule: str, message: str) -> dict:
    return {"set": lint_set, "path": path, "line": int(line) if str(line or "").isdigit() else None,
            "rule": rule or "lint", "message": " ".join(str(message).split())}


def read_eslint(data: list, repo: Path, lint_set: str) -> list:
    return [finding(lint_set, relative(f["filePath"], repo), m.get("line"), m.get("ruleId") or "", m.get("message", ""))
            for f in data for m in f.get("messages", [])]


def read_ruff(data: list, repo: Path, lint_set: str) -> list:
    return [finding(lint_set, relative(f["filename"], repo), (f.get("location") or {}).get("row"), f.get("code") or "",
                    f.get("message", "")) for f in data]


def sarif_place(result: dict) -> tuple:
    where = ((result.get("locations") or [{}])[0]).get("physicalLocation") or {}
    return (where.get("artifactLocation") or {}).get("uri", ""), (where.get("region") or {}).get("startLine")


def read_sarif(data: dict, repo: Path, lint_set: str) -> list:
    out = []
    for run in data.get("runs", []):
        for result in run.get("results", []):
            path, line = sarif_place(result)
            out.append(finding(lint_set, relative(path, repo), line, result.get("ruleId", ""),
                               (result.get("message") or {}).get("text", "")))
    return out


def read_plain(text: str, repo: Path, lint_set: str) -> list:
    out = []
    for line in text.splitlines():
        m = PLAIN.match(line.strip())
        if m:
            code = CODE.match(m["message"])
            out.append(finding(lint_set, relative(m["path"], repo), m["line"], code[1] if code else "", m["message"]))
    return out


def read(text: str, repo: Path, lint_set: str) -> list:
    try:
        data = json.loads(text)
    except ValueError:
        return read_plain(text, repo, lint_set)
    if isinstance(data, dict) and "runs" in data:
        return read_sarif(data, repo, lint_set)
    if isinstance(data, list) and data and isinstance(data[0], dict) and "filePath" in data[0]:
        return read_eslint(data, repo, lint_set)
    if isinstance(data, list) and data and isinstance(data[0], dict) and "filename" in data[0]:
        return read_ruff(data, repo, lint_set)
    return []


def built_in(repo: Path) -> tuple:
    lint = rules.lint_repo(str(repo))
    found = [finding("built_in", f["path"], f["lines"][0], f["rule"], f["what"]) for f in lint["findings"]]
    return found, lint["missing"]


def run_set(repo: Path, lint_set: str, args: list) -> tuple:
    program = shutil.which(args[0])
    if not program:
        return [], [rules.not_installed([Path(args[0]).name], repo)]
    # Without a JavaScript entry the .cmd is started: its arguments come from the user's own settings, never the repository.
    out = subprocess.run([*(rules.without_cmd(program) or [program]), *args[1:]], cwd=repo, capture_output=True, encoding="utf-8", errors="replace", timeout=TIMEOUT, check=False)
    lacking = out.returncode and (NO_PROGRAM.search(out.stderr) or NO_MODULE.search(out.stdout + "\n" + out.stderr))
    if lacking:
        return [], [rules.not_installed([lacking[lacking.lastindex]], repo, fully=lacking.re is NO_MODULE)]
    found = read(out.stdout, repo, lint_set) or read(out.stderr, repo, lint_set)
    if out.returncode and not found:
        found = [finding(lint_set, "", None, "lint", k) for k in rules.output_keys(out.stdout + "\n" + out.stderr)]
    if out.returncode not in (0, 1) and not found:
        return [], [f"{lint_set}: {' '.join(args[:3])} stopped with {out.returncode}: {out.stderr.strip()[-200:]}"]
    return found, []


def lint_commands(repo: Path) -> list:
    return [c for c in [rules.repo_lint_command(str(repo))] if c]


def repository(repo: Path) -> tuple:
    found, missing = [], []
    for command in lint_commands(repo):
        got, why = run_set(repo, "repository", shlex.split(command.replace("\\", r"\\") if system.WINDOWS else command))
        found, missing = found + got, missing + why
    return found, missing


def yours_args(framework: str) -> list:
    if framework == "react":
        eslint = folder("react") / "node_modules" / ".bin" / "eslint"
        return [str(eslint), "--config", str(runs_file("react")), "--format", "json", "."]
    tool = folder("python") / ("Scripts" if system.WINDOWS else "bin") / "ruff"
    ruff = str(tool) if shutil.which(tool) else "ruff"
    return [ruff, "check", *ruff_args(load_yours("python")), "--output-format", "json", "."]


def yours(repo: Path, framework: str) -> tuple:
    if framework == "none":
        return [], []
    if framework == "react" and not runs_file("react").exists():
        return [], ["yours: no react rules are set in Settings › Lint"]
    return run_set(repo, "yours", yours_args(framework))


def key(f: dict) -> str:
    return f"{f['set']} {f['rule']} {f['path']} {f['message']}"


def run_sets(repo: Path, builtin_on: bool | None = None) -> dict:
    repo, framework = Path(repo), framework_of(Path(repo))
    on = builtin_saved().get(repo_key(repo), True) if builtin_on is None else builtin_on
    parts = {"built_in": built_in(repo) if on else None,
             "repository": repository(repo) if lint_commands(repo) else None,
             "yours": yours(repo, framework) if framework != "none" else None}
    ran = {s: p for s, p in parts.items() if p and (p[0] or not p[1])}
    found = not_ignored(repo, [f for found, _ in ran.values() for f in found])
    return {"framework": framework, "ran": list(ran), "findings": found,
            "missing": [m for p in parts.values() if p for m in p[1]]}


def keys_by_set(got: dict) -> dict:
    return {s: sorted({key(f) for f in got["findings"] if f["set"] == s}) for s in got["ran"]}
