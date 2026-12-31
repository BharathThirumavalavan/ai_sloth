#!/usr/bin/env python3
import json
import os
import shutil
import sys
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp())
DESKTOP = Path(__file__).resolve().parent.parent.parent / "desktop"
SPACES, WORK, HC = T / "spaces", T / "work", T / "hc"
for folder in (SPACES, WORK, HC):
    folder.mkdir()
os.environ.update(HC=str(DESKTOP / "test" / "fake_hc.py"), FAKE_HC_DIR=str(HC), SHARED_SPACE_ROOT=str(SPACES),
                  CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"))
import app_paths

app_paths.prepare()
import db
import one_time
import task_commands
from task_record import TaskRecord

sys.path.insert(0, str(DESKTOP))
import board

NOW = datetime(2026, 12, 30, 12, tzinfo=UTC)
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def said(days: float) -> str:
    return json.dumps({"at": (NOW - timedelta(days=days)).isoformat(), "text": "hello", "to": "chat1"}) + "\n"


def session(name: str, days: float | None = 31, **more) -> Path:
    folder = SPACES / f"sloth-{name}"
    folder.mkdir()
    (folder / "group.json").write_text(json.dumps({"front": "ai_sloth", "task_title": name, "one_time": True, "cwd": {"coordinator": str(WORK)},
                                                   "agents": {"chat1": {"helper": True}}, **more}))
    if days is not None:
        (folder / "talk-sent.jsonl").write_text(said(days))
    return folder


def running(*names: str) -> None:
    (HC / "states.json").write_text(json.dumps({"chat1": "idle"} if names else {}))
    (HC / "gone.json").write_text(json.dumps([d.name for d in SPACES.iterdir() if d.name[len("sloth-"):] not in names]))


def check_start_page() -> None:
    draft = one_time.make_draft(str(WORK))
    record = json.loads((draft / "group.json").read_text())
    ok("a start page is a one-time draft on the folder, with a two-word name", (record["one_time"], record["draft"], record["cwd"]["coordinator"]) == (True, True, str(WORK))
       and len(record["task_title"].split()) == 2 and draft.name == one_time.folder_name(record["task_title"]))
    ok("the Tasks page never lists it", board.board(draft.name, draft)["tasks"] == [])
    task = TaskRecord(draft.name)
    one_time.session_started(task)
    ok("its first session makes it a one-time session, and it is listed", "draft" not in task.read() and task.read()["one_time"]
       and [t["title"] for t in board.board(draft.name, draft)["tasks"]] == [record["task_title"]])
    task_commands.set_title(task, ["Export limit"])
    ok("a title a session gives itself keeps it one-time", task.read()["task_title"] == "Export limit" and task.read()["one_time"] is True)
    one_time.set_name(task, ["  ABC-123  "])
    ok("the user's name makes it a normal task", (task.read()["task_title"], task.read()["title_by"], "one_time" in task.read()) == ("ABC-123", "user", False))
    task_commands.set_title(task, ["Another"])
    ok("and a session cannot rename it then", task.read()["task_title"] == "ABC-123")
    shutil.rmtree(draft)


def check_names() -> None:
    session("taken", None, task_title="Icy Owl")
    with mock.patch.multiple(one_time, FIRST=["Icy"], SECOND=["Owl", "Pine"]):
        ok("a name another task has is not given again", {one_time.pick_name(SPACES) for _ in range(20)} == {"Icy Pine"})
    shutil.rmtree(SPACES / "sloth-taken")


def check_clean_up() -> None:
    session("old")
    session("left", None, draft=True, agents={})
    kept = {"29 days old": session("recent", 29), "exactly 30 days old": session("edge", 30), "named by the user": session("named", title_by="user"), "a task from before": session("task", one_time=False),
            "with no message": session("silent", None), "with a message time that cannot be read": session("broken"),
            "still running": session("running"), "holding a worktree of its own": session("worktree"), "a start page with a saved note": session("noted", None, draft=True, agents={})}
    (kept["with a message time that cannot be read"] / "talk-sent.jsonl").write_text(said(40) + '{"at": "yesterday"}\n')
    (kept["holding a worktree of its own"] / "tree").mkdir()
    (kept["holding a worktree of its own"] / "tree/.git").write_text("gitdir: elsewhere\n")
    (kept["a start page with a saved note"] / "notes.md").write_text("mine")
    kept["a start page with a saved word"] = session("word", None, draft=True, agents={})
    for folder in (SPACES / "sloth-left", kept["a start page with a saved word"]):
        db.task_db(folder).close()
        (folder / "docs").mkdir()
    db.with_task(kept["a start page with a saved word"], lambda con: db.insert(con, "words", {"word": "sla", "meaning": "promised time", "by": "user"}))
    answered = session("answered")
    (answered / "inbox.jsonl").write_text(said(2))
    kept["answered 2 days ago"] = answered
    running("running")
    over = one_time.over(SPACES, NOW)
    ok("the clean-up takes the old one-time session and the unused start page only", over == ["sloth-left", "sloth-old"])
    for why, folder in kept.items():
        ok(f"it keeps one {why}", folder.name not in over)
    with mock.patch.object(one_time.group_read, "live_terminals", return_value=(False, {})):
        ok("with the sessions not reached, no session is taken", one_time.over(SPACES, NOW) == ["sloth-left"])


check_start_page()
check_names()
check_clean_up()
shutil.rmtree(T)
print(f"test_one_time: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
