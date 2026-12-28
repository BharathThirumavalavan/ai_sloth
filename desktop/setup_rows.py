import json
import os
import re
import subprocess
from pathlib import Path

import account
import additions
import import_device
import server_check
import setup_file
import system

NO_FILE = {"ok": False, "status": "No file was chosen."}


def version() -> str:
    return json.loads((Path(__file__).resolve().parent / "package.json").read_text(encoding="utf-8"))["version"]


def setup_rows(task: str, g: Path) -> dict:
    try:
        return {"ok": True, "rows": additions.rows(Path(g))}
    except (OSError, ValueError) as e:
        return {"ok": False, "status": f"What is set up could not be read: {e}"}


def switch(g: Path, row: dict, on: bool) -> str:
    additions.switch(g, row["kind"], row["name"], on)
    return f"{row['name']} is {'on' if on else 'off'} in this task. Sessions follow when they next start."


def sign_in_tab(name: str) -> str:
    return f"run-sign-in-{re.sub(r'[^a-z0-9]+', '-', name.lower())}"[:32].rstrip("-")


def sign_in(task: str, name: str, server: dict) -> dict:
    if problem := server_check.ready_to_sign_in(name, server):
        return {"ok": False, "status": f"The sign-in to {name} did not open: {problem}"}
    ok, said = account.in_terminal(task, server_check.own_folder(), server_check.sign_in_words(name), sign_in_tab(name))
    return {"ok": ok, "status": f"Finish signing in to {name} in your browser, then press Test." if ok else f"The sign-in did not open: {said}"}


def remove(g: Path, row: dict) -> dict:
    if problem := server_check.remove(g, row["kind"], row["level"], row["name"]):
        return {"ok": False, "status": problem}
    return {"ok": True, "status": f"{row['name']} is removed. Sessions lose it when they next start."}


def setup_do(task: str, g: Path, action: str = "", kind: str = "", level: str = "", name: str = "", on: bool = True) -> dict:
    g = Path(g)
    try:
        row = additions.find(g, kind, level, name)
        if not row:
            return {"ok": False, "status": f"{name} is not set up any more."}
        if action == "switch" and kind in additions.KINDS:
            return {"ok": True, "status": switch(g, row, on is True)}
        if action == "remove":
            return remove(g, row)
        server = additions.server_at(g if level == "task" else None, name) if kind == "servers" else None
        if action == "test" and server:
            got = server_check.check(g, name, server)
            return {"ok": got["state"] == "works", "state": got["state"], "status": got["said"]}
        if action == "sign_in" and row.get("web"):
            return sign_in(task, name, server)
    except (OSError, ValueError, SystemExit, subprocess.TimeoutExpired) as e:
        return {"ok": False, "status": f"Not done: {e}"}
    return {"ok": False, "status": f"{action} is not something {name} can do."}


def setup_export(task: str, g: Path, items: list | None = None, file: str = "") -> dict:
    if not file:
        return NO_FILE
    try:
        ok, said = setup_file.export(Path(g), [i for i in items or [] if isinstance(i, dict)], Path(file), version())
    except (OSError, ValueError) as e:
        return {"ok": False, "status": f"Not saved: {e}"}
    return {"ok": ok, "status": said}


def setup_file_list(task: str, g: Path, file: str = "") -> dict:
    if not file:
        return NO_FILE
    try:
        items = setup_file.listed(Path(g), Path(file))
    except (OSError, ValueError) as e:
        return {"ok": False, "status": str(e)}
    groups = {kind: [i for i in items if i["group"] == kind] for kind in setup_file.KINDS}
    return {"ok": True, "file": file, "status": f"{len(items)} items in {os.path.basename(file)}.", "groups": groups}


def setup_file_run(task: str, g: Path, items: list | None = None, file: str = "") -> dict:
    try:
        done = setup_file.take_picked(Path(file), [i for i in items or [] if isinstance(i, dict)])
    except (OSError, ValueError) as e:
        return {"ok": False, "status": str(e), "items": []}
    return import_device.imported(done)


COMMANDS = {"setup_rows": setup_rows, "setup_do": setup_do, "setup_export": setup_export, "setup_file_list": setup_file_list,
            "setup_file_run": setup_file_run}
