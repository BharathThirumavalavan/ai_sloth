#!/usr/bin/env python3
import json
from pathlib import Path

import cards
import comments
import db
import rules
import step_files

APP_CHECK = "the app's lint check"
SHOWN = 50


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


def app_findings(repo: str) -> tuple:
    lint = rules.lint_repo(repo)
    found = [{"rule": f["rule"], "path": f["path"], "line": f["lines"][0], "message": f["what"],
              "key": f"{f['rule']} {f['path']} {f['text']}"} for f in lint["findings"]]
    return found, lint["missing"]


def save_run(g: Path, step: dict | None, run: dict, found: list, known: set) -> dict:
    fields = ("rule", "path", "line", "message")
    marked = [{**{k: f[k] for k in fields}, "baseline": int(f["key"] in known)} for f in found]
    run_id = db.add_lint_run(g, step, run, marked)
    new = [f for f in marked if not f["baseline"]]
    return {"run": run_id, "command": run["command"], "exit_code": run["exit_code"], "new": new[:SHOWN],
            "new_total": len(new), "in_baseline": len(marked) - len(new)}


def lint_repository(g: Path, step: dict | None, repo: str, before: dict) -> dict:
    name = Path(repo).name
    found, missing = app_findings(repo)
    app_run = {"repository": name, "command": APP_CHECK, "exit_code": int(bool(found))}
    runs = [save_run(g, step, app_run, found, set(before.get("lint", [])))]
    commands = [c for kind, c in rules.repo_commands(repo) if kind == "lint"]
    if not commands:
        missing.append(f"no lint command for {name}")
    for command in commands:
        out = rules.run_command(repo, command)
        missing += [out["missing"]] if "missing" in out else []
        lines = [{"rule": command, "path": "", "line": None, "message": k, "key": k} for k in out["keys"]]
        known = set(before.get("commands", {}).get("lint", {}).get("keys", []))
        runs.append(save_run(g, step, {"repository": name, "command": command, "exit_code": out["code"]}, lines, known))
    return {"repository": name, "runs": runs, "missing": missing}


def run(g: Path, role: str, repository: str = "") -> tuple:
    step = step_files.step_of(g, role)
    repos, why = repositories_to_check(g, step, repository)
    if why:
        return False, why
    before = cards.load(Path(g) / "build-baseline.json", {}).get("repos") or {}
    found = [lint_repository(g, step, repo, before.get(repo, {})) for repo in repos]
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
    return f"A slice is done, so lint ran on the repositories changed in this step: {run(g, role)[1]}"
