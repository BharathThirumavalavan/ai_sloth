#!/usr/bin/env python3
import json
import os
import random
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

import app_paths
import group_read
import settings
from task_commands import new_record, start_baseline
from task_record import TaskRecord, die, spaces_folder

FIRST = ("Amber Brave Bright Calm Clever Cosy Daring Dusty Eager Early Fancy Fluffy Gentle Giddy Golden Happy Humble Icy "
         "Jolly Kind Lively Lucky Mellow Merry Misty Nimble Polite Proud Quiet Rapid Shiny Silent Sleepy Snowy Sunny "
         "Swift Tidy Tiny Velvet Witty").split()
SECOND = ("Acorn Badger Beaver Bison Breeze Cactus Canyon Cedar Cloud Comet Coral Falcon Fern Forest Gecko Harbor Heron "
          "Island Koala Lagoon Lemon Lynx Maple Meadow Otter Owl Panda Pebble Pepper Pine Planet Puffin Rabbit River "
          "Robin Rocket Salmon Tiger Walnut Willow").split()
KEPT = timedelta(days=30)
# What opening a window on an unused start page leaves behind; any other file is something the user saved.
LEFT_BY_A_WINDOW = {"group.json", "stopped.json", "browser.sock", "ai_sloth.db", "ai_sloth.db.lock", "ai_sloth.db-wal", "ai_sloth.db-shm"}
SAVED_IN = ("docs", "notes", "words", "decisions", "secrets", "comments", "reviews")


def folder_name(title: str) -> str:
    return "sloth-" + title.lower().replace(" ", "-")


def pick_name(spaces: Path) -> str:
    used = {str(settings.load(f, {}).get("task_title") or "").lower() for f in spaces.glob("sloth-*/group.json")}
    names = [f"{first} {second}" for first in FIRST for second in SECOND]
    free = [n for n in names if n.lower() not in used and not (spaces / folder_name(n)).exists()]
    return random.choice(free) if free else die("every one-time name is in use: name or delete some one-time sessions")


def make_draft(folder: str) -> Path:
    if not Path(folder).is_dir():
        die(f"there is no folder {folder}")
    title = pick_name(spaces_folder())
    task = TaskRecord(folder_name(title))
    task.folder.mkdir()
    task.change(lambda empty: empty.update(new_record(folder, ""), task_title=title, one_time=True, draft=True))
    return task.folder


def session_started(task: TaskRecord) -> None:
    if task.read().get("draft"):
        task.change(lambda record: record.pop("draft"))
        start_baseline(task)


def set_name(task: TaskRecord, args: list[str]) -> int:
    title = " ".join("".join(args[:1]).split())
    if not title or len(title) > 300:
        die("name: give the task a name of 300 characters at most")

    def edit(record: dict) -> None:
        record.update(task_title=title, title_by="user")
        record.pop("one_time", None)

    task.change(edit)
    print("ok")
    return 0


def messages(folder: Path, name: str) -> list[dict]:
    file = folder / name
    return [json.loads(line) for line in file.read_text(encoding="utf-8").splitlines() if line.strip()] if file.exists() else []


def last_message_at(folder: Path) -> datetime | None:
    try:
        rows = messages(folder, "talk-sent.jsonl") + messages(folder, "inbox.jsonl")
        return max((datetime.fromisoformat(row["at"]).astimezone(UTC) for row in rows), default=None)
    except (OSError, ValueError, KeyError, TypeError):
        return None


def deleted_at(folder: Path) -> datetime | None:
    last = last_message_at(folder)
    return last + KEPT if last else None


def is_running(issue: str) -> bool:
    ours, sessions = group_read.live_terminals(issue)
    shells = group_read.hc("ls", "--json", "--label", f"shell={issue}")
    try:
        return not ours or bool(sessions) or any(t.get("state") == "live" for t in json.loads(shells or "")["terminals"])
    except (ValueError, KeyError):
        return True


def is_saved_in(database: Path) -> bool:
    if not database.exists():
        return False
    try:
        with closing(sqlite3.connect(database, timeout=10)) as con:
            return any(con.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone() for table in SAVED_IN)
    except sqlite3.Error:
        return True


def is_unused(folder: Path, record: dict) -> bool:
    files = {f.relative_to(folder).as_posix() for f in folder.rglob("*") if not f.is_dir()}
    return not record.get("agents") and files <= LEFT_BY_A_WINDOW and not is_saved_in(folder / "ai_sloth.db")


def is_over(folder: Path, now: datetime) -> bool:
    record = settings.load(folder / "group.json", None)
    if not isinstance(record, dict) or not record.get("one_time") or record.get("title_by") == "user":
        return False
    if record.get("draft"):
        return is_unused(folder, record)
    end = deleted_at(folder)
    # A repository or worktree in here could hold work that is saved nowhere else.
    return bool(end and end < now) and not any(folder.rglob(".git")) and not is_running(folder.name)


def over(spaces: Path, now: datetime) -> list[str]:
    return [d.name for d in sorted(spaces.glob("sloth-*")) if is_over(d, now)]


if __name__ == "__main__":
    app_paths.prepare()
    print(make_draft(os.path.normpath(Path(sys.argv[1]).absolute())))
