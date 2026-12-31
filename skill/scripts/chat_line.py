import re
from collections.abc import Callable
from contextlib import suppress
from pathlib import Path

import disk
import group_read as R
import ptyctl
import system
from note_words import blocks

HAND_OVER = 0.5


def note_item(row: dict, msg: str, task: str | None, decorate: Callable[[str, dict], str]) -> dict:
    held, text = row.get("blocks"), row.get("text", "")
    title, body = R.note_heading({**row, "text": text[:held["from"]]} if held else row, task)
    body = re.sub(r"\n?\**Nothing needed\.?\**\s*$", "", body.rstrip())
    if "What I need from you" not in body:
        body = re.sub(r"^\s*\**What happened:\**[ \t]*\n", "", body)
    report = row.get("report")
    drawn = {"blocks": {"tree": held["tree"], "text": text[held["from"]:].strip()}} if held else {}
    return {**drawn, "type": "note", "at": row["at"], "msg": msg, "from": row.get("from"), "title": title, "body": blocks(decorate(body, row.get("terms") or {})),
            "heading": R.opens_with_heading(row.get("text", "")), "mermaid": row["mermaid"] if isinstance(row.get("mermaid"), str) else None, "q": 0,
            "asked": row.get("asked"), "re": row.get("re"), "report": system.shell_path(report) if report else report, "files": row.get("files") or [], "form": row.get("form")}


def number_of(folder: Path, row: dict) -> int:
    saved = disk.rows(folder / "inbox.jsonl")
    return next((n for n in range(len(saved), 0, -1) if saved[n - 1] == row), len(saved))


def shown(folder: Path, row: dict) -> dict:
    task = R.load(folder / "group.json", {}).get("task_title")
    return note_item(row, f"n{number_of(folder, row)}", task, lambda text, _: R.decorate(text, {}))


def tell_window(folder: Path, row: dict) -> None:
    if row.get("kind") != "info":
        return
    # The window reads the saved line anyway, so a hand-over that fails costs only time.
    with suppress(OSError, SystemExit):
        ptyctl.ask({"cmd": "said", "folder": str(folder), "item": shown(folder, row)}, timeout=HAND_OVER)
