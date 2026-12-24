from contextlib import suppress
from pathlib import Path

import disk
import group_read as R
import ptyctl

HAND_OVER = 0.5


def shown(folder: Path, row: dict) -> dict:
    title, body = R.note_heading(row, R.load(folder / "group.json", {}).get("task_title"))
    kept = {key: row.get(key) for key in ("at", "from", "mermaid", "picture", "report", "form", "re", "asked")}
    return {**kept, "type": "note", "msg": f"n{len(disk.rows(folder / 'inbox.jsonl'))}", "title": title, "body": body,
            "heading": R.opens_with_heading(row.get("text", "")), "q": 0, "files": row.get("files") or []}


def tell_window(folder: Path, row: dict) -> None:
    if row.get("kind") != "info":
        return
    # The window reads the saved line anyway, so a hand-over that fails costs only time.
    with suppress(OSError, SystemExit):
        ptyctl.ask({"cmd": "said", "folder": str(folder), "item": shown(folder, row)}, timeout=HAND_OVER)
