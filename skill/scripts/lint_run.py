#!/usr/bin/env python3
import json
import re
import subprocess
from pathlib import Path

import cards
import comments
import db
import disk
import lint_adapter
import rules
import step_files

SHOWN = 50
MISSING = "lint-missing.json"
HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")


def task_repositories(g: Path) -> list:
    return [f for f in cards.folders(g) if (Path(f) / ".git").exists()]


def repositories_to_check(g: Path, step: dict | None, repository: str) -> tuple:
    repos = task_repositories(g)
    if repository:
        named = [r for r in repos if Path(r).name == repository]
        there = ", ".join(Path(r).name for r in repos) or "none"
        return named, "" if named else f"No task repository is called {repository}; the task's repositories: {there}."
    recorded = {f["repository"] for f in db.list_step_files(g, step["id"])} if step else set()
    changed = [r for r in repos if Path(r).name in recorded] if recorded else [r for r in repos if comments.changed(r)]
    return changed, "" if changed else "No repository has changed in this step, so there is nothing to lint."


def changed_lines(repo: Path) -> dict | None:
    diff = subprocess.run(["git", "-C", str(repo), "diff", "-U0", "--no-color", "--no-ext-diff", "HEAD"], capture_output=True,
                          encoding="utf-8", errors="replace")
    if diff.returncode:
        return None
    out, path = {}, None
    for line in diff.stdout.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        hunk = HUNK.match(line) if path else None
        if hunk:
            start = int(hunk[1])
            out.setdefault(path, set()).update(range(start, start + (int(hunk[2]) if hunk[2] is not None else 1)))
    return {**out, **{p: None for p in comments.changed(str(repo)) if p not in out}}


def touched(f: dict, lines: dict | None) -> bool:
    if lines is None or f["line"] is None:
        return True
    return f["path"] in lines and (lines[f["path"]] is None or f["line"] in lines[f["path"]])


def by_rule(new: list) -> list:
    groups = {}
    for f in new:
        groups.setdefault(f["rule"], []).append(f)
    return [{"rule": rule, "level": fs[0]["level"], "count": len(fs), "at": [f"{f['path']}:{f['line']}" for f in fs[:3]]}
            for rule, fs in sorted(groups.items(), key=lambda kv: len(kv[1]), reverse=True)]


def save_run(g: Path, step: dict | None, run: dict, found: list, known: set, lines: dict | None) -> dict:
    fields = ("rule", "path", "line", "message")
    marked = [{**{k: f[k] for k in fields}, "baseline": int(lint_adapter.key(f) in known or not touched(f, lines))} for f in found]
    run_id = db.add_lint_run(g, step, run, marked)
    ids = db.with_task(g, lambda c: db.rows(c, "SELECT id FROM lint_findings WHERE run = ? ORDER BY rowid", (run_id,)))
    levels = {r["id"]: r["level"] for r in rules.lint_rules()[0]}
    marked = [{"id": i["id"], **f, "level": levels.get(f["rule"], "warn")} for i, f in zip(ids, marked, strict=True)]
    new = [f for f in marked if not f["baseline"]]
    return {"run": run_id, "command": run["command"], "exit_code": run["exit_code"], "by_rule": by_rule(new), "new": new[:SHOWN],
            "new_total": len(new), "in_baseline": len(marked) - len(new)}


def lint_repository(g: Path, step: dict | None, repo: str, before: dict) -> dict:
    name, got = Path(repo).name, lint_adapter.run_sets(Path(repo))
    known = {k for keys in rules.baseline_lint(before).values() for k in keys}
    lines, runs = changed_lines(Path(repo)), []
    for lint_set in got["ran"]:
        found = [f for f in got["findings"] if f["set"] == lint_set]
        run = {"repository": name, "command": lint_adapter.CHECK[lint_set], "exit_code": int(bool(found))}
        runs.append(save_run(g, step, run, found, known, lines))
    missing = got["missing"] + ([] if lint_adapter.lint_commands(Path(repo)) else [f"{name} has no lint command of its own, so only ai_sloth's rules and yours checked it."])
    return {"repository": name, "runs": runs, "missing": missing}


def run(g: Path, role: str, repository: str = "") -> tuple:
    step = step_files.step_of(g, role)
    repos, why = repositories_to_check(g, step, repository)
    if why:
        return False, why
    before = cards.load(Path(g) / "build-baseline.json", {}).get("repos") or {}
    found = [lint_repository(g, step, repo, before.get(repo, {})) for repo in repos]
    shown = Path(g) / MISSING
    disk.save(shown, json.dumps({**cards.load(shown, {}), **{r["repository"]: r["missing"] for r in found}}, ensure_ascii=False))
    return True, json.dumps({"repos": found, "baseline": bool(before)}, ensure_ascii=False)


def slice_done(g: Path, items: list) -> bool:
    done = [i for i in items if isinstance(i, dict) and i.get("state") == "done"]
    return any((i.get("kind") or db.progress_kind(g, str(i.get("id") or ""))) == "slice" for i in done)


def after_slice(g: Path, role: str, event: dict) -> str:
    if event.get("tool_name") != "mcp__notepad__progress":
        return ""
    step = step_files.step_of(g, role)
    items = (event.get("tool_input") or {}).get("items") or []
    if not step or step["step_id"] != "implement" or not slice_done(g, items):
        return ""
    return (f"A slice is done, so lint ran on the lines changed in this step: {run(g, role)[1]} Tell the user in one short line, "
            "one entry per rule from by_rule (its id, how many, where); never one message per finding.")
