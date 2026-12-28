import json
import os
import re
import subprocess
import sys
from pathlib import Path

import cards
import claude_folder
import comments
import disk
import settings
import system
import task_docs
import task_pad
from launch_session import check_trusted
from session_terminal import tell_terminal, terminal_state
from task_record import TaskRecord, die, skill_folder


def need_ai_sloth(task: TaskRecord, message: str) -> None:
    if not task.is_ai_sloth():
        die(message)


def new_record(folder: str, preset: str) -> dict:
    try:
        name = settings.preset(preset or None)["name"]
        settings.parts_for(name)
    except settings.Wrong as e:
        print(f"settings: {e}", file=sys.stderr)
        die("team: nothing started")
    return {"created": disk.now(), "front": "ai_sloth", "preset": name, "agents": {}, "cwd": {"coordinator": folder},
            "sessions": {}, claude_folder.RECORD_KEY: str(claude_folder.own_folder())}


def make(task: TaskRecord, args: list[str]) -> int:
    folder, preset = (args + ["", ""])[:2]
    if not Path(folder).is_dir() or not folder:
        die("team: the working folder must exist")
    if any(terminal_state(f"{task.issue}-{name}") is not None for name in task.sessions()):
        die(f"{task.issue} is already running (group.sh stop {task.issue})")
    if not task.file.is_file():
        record = new_record(os.path.normpath(Path(folder).absolute()), preset)
        for part in ("reports", "notes"):
            (task.folder / part).mkdir(parents=True, exist_ok=True)
        task.change(lambda empty: empty.update(record))
    decisions = task.folder / "decisions.md"
    if not decisions.is_file():
        decisions.write_text(f"# Decisions for {task.issue}\n\n", encoding="utf-8", newline="\n")
    if not (task.folder / "build-baseline.json").is_file():
        start_baseline(task)
    print(f"group folder: {task.folder}")
    return 0


def start_baseline(task: TaskRecord) -> None:
    subprocess.Popen(system.script_command(skill_folder() / "scripts/rules.py", "baseline", str(task.folder)),
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     **system.detached())


def change_folder(task: TaskRecord, args: list[str]) -> int:
    need_ai_sloth(task, "folder: only a task started with ai_sloth can change its folder")
    asked = "".join(args[:1])
    if not Path(asked).is_absolute() or not Path(asked).is_dir():
        die(f"folder: {asked or 'the new folder'} is not the full path of a folder that exists")
    folder = os.path.normpath(asked)
    check_trusted(task, folder)
    for name in task.sessions():
        tell_terminal("kill", f"{task.issue}-{name}")
    task.change(lambda record: record.update(cwd=dict.fromkeys(record["cwd"], folder)))
    start_baseline(task)
    print(f"{task.issue} now works in {folder}")
    return 0


def set_title(task: TaskRecord, args: list[str]) -> int:
    title = "".join(args[:1])
    if not title:
        die('title: give a plain task name, for example "Wrong name in reminder emails"')
    if len(title.split()) > 10:
        die("title: keep it to 10 words")
    if task.read().get("title_by") == "user":
        print("ok: the user named this task, so its name stays")
        return 0
    task.change(lambda record: record.update(task_title=title))
    print("ok")
    return 0


def state_word(state: dict, key: str) -> str:
    value = state.get(key) or "?"
    return value if isinstance(value, str) else json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def show_status(task: TaskRecord, _args: list[str]) -> int:
    for name in task.sessions():
        state = terminal_state(f"{task.issue}-{name}")
        print(f"{name}\tnot running" if state is None
              else f"{name}\t{state_word(state, 'state')}\t{state_word(state, 'status')}")
    return 0


def stop_terminals(task: TaskRecord) -> list[str]:
    ways = [("kill", name) for name in task.sessions()] + [("rm", name) for name in task.read().get("terminals") or []]
    return [f"{task.issue}-{name}" for way, name in ways if tell_terminal(way, f"{task.issue}-{name}")]


def stop(task: TaskRecord, _args: list[str]) -> int:
    print("".join(f"stopped {name}\n" for name in stop_terminals(task)), end="")
    return 0


def archive(task: TaskRecord, args: list[str]) -> int:
    how = "".join(args[:1])
    if not task.file.is_file():
        die(f"archive: there is no task {task.issue}")
    if how not in ("", "--undo"):
        die(f"archive: group.sh archive {task.issue} [--undo]")
    if how:
        task.change(lambda record: record.pop("archived_at", None))
        print(f"{task.issue} is no longer archived")
        return 0
    stop_terminals(task)
    task.change(lambda record: record.update(archived_at=disk.now()))
    print(f"archived {task.issue}, its sessions stopped; group.sh archive {task.issue} --undo brings it back")
    return 0


def list_cards(task: TaskRecord, _args: list[str]) -> int:
    need_ai_sloth(task, "cards: approval cards are for tasks started with ai_sloth")
    rows = [("CARD", "VERSION", "KIND", "STANDS", "TITLE")]
    rows += [(c["id"], str(c["version"]), c.get("kind") or "?", c["state"], one_row(c.get("title") or ""))
             for c in cards.listing(task.folder)]
    widths = [max(len(row[i]) for row in rows) for i in range(4)]
    for row in rows:
        print("  ".join([*(cell.ljust(width) for cell, width in zip(row, widths, strict=False)), row[4]]))
    return 0


def one_row(text: str) -> str:
    return text.replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n")


def do_card(task: TaskRecord, args: list[str]) -> int:
    need_ai_sloth(task, "do: approval cards are for tasks started with ai_sloth")
    card = "".join(args[:1])
    if not re.fullmatch(r"c[0-9]+", card):
        die(f"do: name the card, for example c3 (group.sh cards {task.issue} lists them)")
    return cards.main(["cards.py", "do", str(task.folder), card])


def run_documents(task: TaskRecord, args: list[str]) -> int:
    need_ai_sloth(task, "doc: the task's documents are for tasks started with ai_sloth")
    return task_docs.main(["".join(args[:1]), str(task.folder), *args[1:]])


def run_comments(task: TaskRecord, args: list[str]) -> int:
    need_ai_sloth(task, "comment: review comments are for tasks started with ai_sloth")
    return comments.main(["".join(args[:1]), str(task.folder), *args[1:]])


def run_pad(task: TaskRecord, args: list[str]) -> int:
    return task_pad.main([str(task.folder), *args])
