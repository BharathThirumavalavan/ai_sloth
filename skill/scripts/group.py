#!/usr/bin/env python3
import importlib
import shutil
import sys
from pathlib import Path

import app_paths
from task_record import TaskRecord, die

HELP = Path(__file__).resolve().parents[1] / "templates/group-help.txt"
NO_CLAUDE = ("Claude Code (the claude program) is not installed here, and every session runs it. Install it from "
             "https://claude.com/claude-code, log in once by running claude, then start again. Nothing was started.")
COMMANDS = {
    "team": ("task_commands", "make"),
    "folder": ("task_commands", "change_folder"),
    "title": ("task_commands", "set_title"),
    "name": ("one_time", "set_name"),
    "status": ("task_commands", "show_status"),
    "stop": ("task_commands", "stop"),
    "archive": ("task_commands", "archive"),
    "cards": ("task_commands", "list_cards"),
    "do": ("task_commands", "do_card"),
    "doc": ("task_commands", "run_documents"),
    "comment": ("task_commands", "run_comments"),
    "pad": ("task_commands", "run_pad"),
    "restart": ("helper_sessions", "restart"),
    "prompt": ("helper_sessions", "write_prompt"),
    "helper": ("helper_sessions", "run"),
    "note": ("send_note", "run"),
    "plan": ("publish_plan", "run"),
    "card": ("put_card", "run"),
    "report": ("save_report", "run"),
    "goal": ("session_goal", "run"),
    "park": ("park_item", "run"),
}


def main(argv: list[str]) -> int:
    command, issue, args = "".join(argv[:1]), "".join(argv[1:2]), argv[2:]
    if command and not issue:
        die("issue required, for example abc-123")
    if command not in COMMANDS:
        print(HELP.read_text(encoding="utf-8"), end="")
        return 0
    app_paths.prepare()
    if command in ("team", "restart") and not shutil.which("claude"):
        die(NO_CLAUDE)
    module, function = COMMANDS[command]
    return getattr(importlib.import_module(module), function)(TaskRecord(issue), args)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
