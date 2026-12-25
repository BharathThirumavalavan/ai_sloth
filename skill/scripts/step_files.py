#!/usr/bin/env python3
from pathlib import Path

import cards
import comments
import db

EDIT_TOOLS = ("Edit", "Write", "MultiEdit", "NotebookEdit")


def step_of(g: Path, role: str) -> dict | None:
    step = ((cards.load(Path(g) / "group.json", {}).get("agents") or {}).get(role) or {}).get("step")
    return {"id": role, "step_id": step} if step else None


def repository_of(g: Path, path: Path) -> tuple | None:
    for repo in sorted(cards.folders(g), key=len, reverse=True):
        if path.is_relative_to(repo):
            return Path(repo).name, path.relative_to(repo).as_posix()
    return None


def changed_paths(g: Path, event: dict) -> list:
    name, args = event.get("tool_name"), event.get("tool_input") or {}
    if name in EDIT_TOOLS:
        raw = args.get("file_path") or args.get("notebook_path")
        found = repository_of(g, Path(raw).resolve()) if raw else None
        return [found] if found else []
    if name == "Bash":
        repos = [r for r in cards.folders(g) if (Path(r) / ".git").exists()]
        return [(Path(r).name, n) for r in repos for n in comments.changed(r)]
    return []


def record(g: Path, role: str, event: dict) -> int:
    if event.get("tool_name") not in (*EDIT_TOOLS, "Bash"):
        return 0
    step = step_of(g, role)
    files = changed_paths(g, event) if step else []
    return db.add_step_files(g, step, files) if files else 0
