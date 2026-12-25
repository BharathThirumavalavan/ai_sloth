import json
import re
import shutil
import subprocess
import tomllib
from pathlib import Path

import cards
import db
import lint_run
from lint_adapter import (CHECK, LINT_HOME, builtin_saved, folder, framework_of, ignores_of, load_yours, remove_ignore,
                          repo_key, rules_file, runs_file, switched_off)

NODE, NPM, NPX = "node", "npm", "npx"
FRAMEWORKS = ("react", "python")
ESLINT_FILES = (".js", ".mjs", ".cjs")
RUFF_FILES = ("ruff.toml", ".ruff.toml", "pyproject.toml")
LEVELS = {"error": "error", "warning": "warn", "warn": "warn"}
SAID_LEVEL = {"off": "off", 0: "off", "warn": "warning", 1: "warning"}
RULE_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
PACKAGE = re.compile(r"^(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]{0,213}$")
RUFF_DEFAULT = ("E", "F")
READ_RULES = ("const m = await import(process.argv[1]);"
              "const rules = Object.assign({}, ...[].concat(m.default).map((c) => (c && c.rules) || {}));"
              "console.log(JSON.stringify(rules));")
TIMEOUT = 300


def plugin_space(package: str) -> str:
    scope, _, rest = package.partition("/") if package.startswith("@") else ("", "", package)
    short = rest.removeprefix("eslint-plugin-").removeprefix("eslint-plugin")
    if scope:
        return f"{scope}/{short}" if short else scope
    return short


def plugin_part(i: int, package: str) -> str:
    recommended = f"(p{i}.configs && p{i}.configs.recommended && p{i}.configs.recommended.rules) || {{}}"
    return f"{{ plugins: {{ {json.dumps(plugin_space(package))}: p{i} }}, rules: {recommended} }}"


def generated(framework: str, yours: dict) -> str:
    base = rules_file(framework, yours)
    lines = [f"import base from {json.dumps(base.as_uri())};"] if base.exists() else ["const base = [];"]
    lines += [f"import r{i} from {json.dumps('./rules/' + r['name'] + '.js')};" for i, r in enumerate(yours["rules"])]
    lines += [f"import p{i} from {json.dumps(p)};" for i, p in enumerate(yours["plugins"])]
    own = ", ".join(f"{json.dumps(r['name'])}: r{i}" for i, r in enumerate(yours["rules"]))
    levels = ", ".join(f"{json.dumps('yours/' + r['name'])}: {json.dumps(r['level'])}" for r in yours["rules"])
    parts = ["base", f"{{ plugins: {{ yours: {{ rules: {{ {own} }} }} }}, rules: {{ {levels} }} }}"]
    parts += [plugin_part(i, p) for i, p in enumerate(yours["plugins"])]
    parts.append(f"{{ rules: Object.fromEntries({json.dumps(switched_off(yours))}.map((n) => [n, 'off'])) }}")
    return "\n".join([*lines, f"export default [].concat({', '.join(parts)});", ""])


def save_yours(framework: str, yours: dict) -> None:
    folder(framework).mkdir(parents=True, exist_ok=True)
    (folder(framework) / "yours.json").write_text(json.dumps(yours, indent=2) + "\n", encoding="utf-8", newline="\n")
    if framework == "react":
        runs_file(framework).write_text(generated(framework, yours), encoding="utf-8", newline="\n")


def has_ruff(repo: Path) -> bool:
    pyproject = repo / "pyproject.toml"
    if (repo / "ruff.toml").exists():
        return True
    return pyproject.exists() and "ruff" in tomllib.loads(pyproject.read_text(encoding="utf-8")).get("tool", {})


def repository_lint(repo: Path, framework: str) -> str | None:
    if framework == "react":
        package = json.loads((repo / "package.json").read_text(encoding="utf-8"))
        return "npm run lint" if "lint" in package.get("scripts", {}) else None
    if framework == "python":
        return "ruff check --output-format json" if has_ruff(repo) else None
    return None


def result(runs: list) -> str | int:
    if not runs:
        return "not run"
    return "clean" if runs[-1]["found"] == 0 else runs[-1]["found"]


def last_results(g: Path, name: str) -> dict:
    sql = ("SELECT r.command, COUNT(f.id) AS found FROM lint_runs r LEFT JOIN lint_findings f ON f.run = r.id "
           "WHERE r.repository = ? GROUP BY r.id ORDER BY r.rowid")
    runs = db.with_task(g, lambda c: db.rows(c, sql, (name,))) if (g / "ai_sloth.db").exists() else []
    return {"builtin": result([r for r in runs if r["command"] == CHECK["built_in"]]),
            "repo": result([r for r in runs if r["command"] == CHECK["repository"]]),
            "yours": result([r for r in runs if r["command"] == CHECK["yours"]])}


def rule_source(name: str, yours: dict) -> str:
    if name.startswith("yours/"):
        return "file"
    if "/" not in name:
        return "eslint"
    space = name.rsplit("/", 1)[0]
    found = next((p for p in yours["plugins"] if plugin_space(p) == space), None)
    return f"plugin:{found or space}"


def eslint_rules(yours: dict) -> tuple:
    if not shutil.which(NODE):
        return [], "Node.js is not on this computer, so the rules cannot be read."
    if not runs_file("react").exists():
        save_yours("react", yours)
    out = subprocess.run([NODE, "--input-type=module", "-e", READ_RULES, runs_file("react").as_uri()],
                         capture_output=True, encoding="utf-8", cwd=folder("react"), timeout=TIMEOUT, check=False)
    if out.returncode != 0:
        return [], f"The rules file could not be read: {out.stderr.strip()[-300:]}"
    rules = {n: SAID_LEVEL.get(v[0] if isinstance(v, list) else v, "error") for n, v in json.loads(out.stdout).items()}
    return [{"name": n, "level": level, "source": rule_source(n, yours), "on": level != "off"}
            for n, level in sorted(rules.items()) if n not in yours["removed"]], ""


def ruff_rules(yours: dict) -> list:
    path = rules_file("python", yours)
    data = tomllib.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    tool = data.get("tool", {}).get("ruff", {}) if path.name == "pyproject.toml" else data
    chosen = tool.get("lint", {}).get("select") or tool.get("select") or list(RUFF_DEFAULT)
    return [{"name": n, "level": "error", "source": "ruff", "on": n not in yours["off"]}
            for n in sorted(set(chosen) | set(yours["off"]))]


def repository_row(g: Path, repo: Path, saved: dict) -> dict:
    framework = framework_of(repo)
    return {"name": repo.name, "path": repo.as_posix(), "framework": framework, "builtin_on": saved.get(repo_key(repo), True),
            "repo_command": repository_lint(repo, framework), "last": last_results(g, repo.name),
            "ignores": ignores_shown(repo), "missing": cards.load(Path(g) / lint_run.MISSING, {}).get(repo.name, [])}


def ignores_shown(repo: Path) -> list:
    return [{k: e[k] for k in ("id", "path", "line", "rule", "code")} for e in ignores_of(repo)]


def lint_settings(task: str, g: Path) -> dict:
    saved = builtin_saved()
    repos = [repository_row(g, Path(r), saved) for r in lint_run.task_repositories(g)]
    yours, said = {}, []
    for framework in sorted({r["framework"] for r in repos} - {"none"}):
        mine = load_yours(framework)
        rules, problem = eslint_rules(mine) if framework == "react" else (ruff_rules(mine), "")
        said += [problem] if problem else []
        yours[framework] = {"rules_file": rules_file(framework, mine).as_posix(),
                            "runs_file": runs_file(framework).as_posix(), "rules": rules}
    status = " ".join(said) or f"{len(repos)} repositories in this task."
    return {"ok": True, "status": status, "repos": [{**r, "yours": yours.get(r["framework"])} for r in repos]}


def lint_builtin_switch(task: str, g: Path, repository: str = "", on: bool = True) -> dict:
    repo = next((Path(r) for r in lint_run.task_repositories(g) if Path(r).name == repository), None)
    if not repo:
        return {"ok": False, "status": f"No task repository is called {repository}."}
    saved = {**builtin_saved(), repo_key(repo): bool(on)}
    LINT_HOME.mkdir(parents=True, exist_ok=True)
    (LINT_HOME / "builtin.json").write_text(json.dumps(saved, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {"ok": True, "status": f"Built-in rules are {'on' if on else 'off'} for {repository}."}


def known(framework: str) -> dict | None:
    if framework in FRAMEWORKS:
        return None
    what = framework or "That"
    return {"ok": False, "status": f"{what} is not a framework ai_sloth lints; it knows react and python."}


def wrong_file(framework: str, path: Path) -> dict | None:
    if framework == "react" and path.suffix == ".json":
        why = f"{path.name} is a JSON rules file; ESLint 9 reads only JavaScript rules files. Convert it?"
        return {"ok": False, "convert": True, "status": why}
    if framework == "react" and path.suffix not in ESLINT_FILES:
        return {"ok": False, "status": f"{path.name} is not an ESLint rules file (.js, .mjs or .cjs)."}
    if framework == "python" and path.name not in RUFF_FILES:
        return {"ok": False, "status": f"{path.name} is not a Ruff rules file (ruff.toml or pyproject.toml)."}
    return None


def lint_choose_file(task: str, g: Path, framework: str = "", file: str = "") -> dict:
    wrong = known(framework)
    if wrong or not file:
        return wrong or {"ok": False, "status": "No file was chosen."}
    path = Path(file)
    if not path.is_file():
        return {"ok": False, "status": f"{file} is not a file."}
    refused = wrong_file(framework, path)
    if refused:
        return refused
    save_yours(framework, {**load_yours(framework), "rules_file": str(path.resolve())})
    return {"ok": True, "status": f"Your {framework} rules now come from {path}."}


def run_tool(args: list, cwd: Path) -> tuple:
    program = shutil.which(args[0])
    if not program:
        return False, f"{args[0]} is not on this computer."
    out = subprocess.run([program, *args[1:]], capture_output=True, encoding="utf-8", errors="replace", cwd=cwd, timeout=TIMEOUT, check=False)
    return out.returncode == 0, (out.stderr or out.stdout).strip()[-300:]


def lint_convert(task: str, g: Path, framework: str = "", file: str = "") -> dict:
    if framework != "react":
        return {"ok": False, "status": "Only ESLint rules files are converted."}
    source = Path(file)
    if not source.is_file() or source.suffix != ".json":
        return {"ok": False, "status": f"{file or 'No file'} is not a JSON ESLint rules file."}
    work = folder("react") / "converted"
    work.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, work / ".eslintrc.json")
    done, said = run_tool([NPX, "--yes", "@eslint/migrate-config", ".eslintrc.json"], work)
    made = work / "eslint.config.mjs"
    if not done or not made.exists():
        return {"ok": False, "status": f"ESLint's migration tool could not convert {source.name}: {said}"}
    save_yours("react", {**load_yours("react"), "rules_file": str(made)})
    return {"ok": True, "status": f"Converted {source.name}; your react rules now come from {made}."}


def rule_file_problem(path: Path | None, level: str) -> str:
    if not path or not path.is_file() or path.suffix != ".js":
        return f"{path or 'No file was chosen'}: a rule is one .js file."
    if not RULE_NAME.match(path.stem) or level not in LEVELS:
        return (f"A rule's file name is lower-case letters, digits and dashes, and its level error or warning; "
                f"got {path.stem} at {level}.")
    return ""


def lint_rule_add(task: str, g: Path, framework: str = "", level: str = "error", file: str = "") -> dict:
    if framework != "react":
        return {"ok": False, "status": "Ruff cannot load rules you write; switch Ruff's own rules on or off instead."}
    path = Path(file) if file else None
    problem = rule_file_problem(path, level)
    if problem:
        return {"ok": False, "status": problem}
    yours = load_yours("react")
    (folder("react") / "rules").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, folder("react") / "rules" / f"{path.stem}.js")
    kept = [r for r in yours["rules"] if r["name"] != path.stem]
    yours["rules"] = [*kept, {"name": path.stem, "level": LEVELS[level]}]
    save_yours("react", yours)
    as_what = "a warning" if LEVELS[level] == "warn" else "an error"
    return {"ok": True, "status": f"Added yours/{path.stem} as {as_what}."}


def lint_plugin_add(task: str, g: Path, framework: str = "", name: str = "") -> dict:
    if framework != "react":
        return {"ok": False, "status": "Plugins are for ESLint (react) only."}
    if not PACKAGE.match(name or ""):
        return {"ok": False, "status": f"{name or 'An empty name'} is not an npm package name."}
    folder("react").mkdir(parents=True, exist_ok=True)
    done, said = run_tool([NPM, "install", "--no-save", "--prefix", str(folder("react")), name], folder("react"))
    if not done:
        return {"ok": False, "status": f"npm could not install {name}: {said}"}
    yours = load_yours("react")
    yours["plugins"] = [p for p in yours["plugins"] if p != name] + [name]
    save_yours("react", yours)
    return {"ok": True, "status": f"Installed {name}; its recommended rules are on."}


def lint_rule_switch(task: str, g: Path, framework: str = "", name: str = "", on: bool = True) -> dict:
    wrong = known(framework)
    if wrong or not name:
        return wrong or {"ok": False, "status": "No rule was named."}
    yours = load_yours(framework)
    yours["off"] = sorted(set(yours["off"]) - {name}) if on else sorted(set(yours["off"]) | {name})
    save_yours(framework, yours)
    return {"ok": True, "status": f"{name} is {'on' if on else 'off'}."}


def lint_rule_remove(task: str, g: Path, framework: str = "", name: str = "") -> dict:
    wrong = known(framework)
    if wrong:
        return wrong
    yours = load_yours(framework)
    own = name.removeprefix("yours/")
    if framework == "react" and name.startswith("yours/") and any(r["name"] == own for r in yours["rules"]):
        yours["rules"] = [r for r in yours["rules"] if r["name"] != own]
        (folder("react") / "rules" / f"{own}.js").unlink(missing_ok=True)
    elif framework == "react" and rule_source(name, yours).startswith("plugin:"):
        yours["removed"] = sorted(set(yours["removed"]) | {name})
    else:
        what = name or "That rule"
        return {"ok": False, "status": f"{what} comes with ESLint or Ruff, so it can only be switched off."}
    yours["off"] = [n for n in yours["off"] if n != name]
    save_yours(framework, yours)
    return {"ok": True, "status": f"Removed {name}."}


def readable_folder(path: str) -> str | None:
    if not isinstance(path, str) or not Path(path).is_absolute():
        return None
    real, home = Path(path).resolve(), LINT_HOME.resolve()
    chosen = {Path(p).resolve() for f in FRAMEWORKS if (p := load_yours(f)["rules_file"])}
    return str(real.parent) if real in chosen else str(home) if home in real.parents else None


def task_repository(g: Path, name: str) -> Path | None:
    return next((Path(r) for r in lint_run.task_repositories(g) if Path(r).name == name), None)


def lint_ignores(task: str, g: Path) -> dict:
    repos = [{"name": Path(r).name, "ignores": ignores_shown(Path(r))} for r in lint_run.task_repositories(g)]
    return {"ok": True, "repos": repos}


def lint_ignore_remove(task: str, g: Path, repo: str = "", id: str = "") -> dict:
    path = task_repository(g, repo)
    if not path:
        return {"ok": False, "error": f"No task repository is called {repo}."}
    if id not in {e["id"] for e in ignores_of(path)} or not remove_ignore(id):
        return {"ok": False, "error": "That ignored line is not in this repository's list."}
    return {"ok": True, "status": "The line is checked again from the next lint run.", "ignores": ignores_shown(path)}


COMMANDS = {"lint_settings": lint_settings, "lint_builtin_switch": lint_builtin_switch,
            "lint_choose_file": lint_choose_file, "lint_convert": lint_convert, "lint_rule_add": lint_rule_add,
            "lint_plugin_add": lint_plugin_add, "lint_rule_switch": lint_rule_switch,
            "lint_rule_remove": lint_rule_remove, "lint_ignores": lint_ignores,
            "lint_ignore_remove": lint_ignore_remove}
