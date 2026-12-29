#!/usr/bin/env python3
import contextlib
import io
import json
import locale
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "skill/scripts"))
import app_paths
import cli_secrets
import inspector.command
import settings
import system
from cli_help import SETTINGS_HELP, USAGE
from cli_start import is_folder, need_window,open_window, refuse_with_usage, resume, start
from cli_tasks import (
    ME,
    SPACES,
    all_tasks,
    confirm,
    die,
    find_task,
    folder_of,
    group_command,
    named,
    need_group_command,
    need_session,
    record,
    session_state,
    sessions_of,
    word,
)
from session_terminal import tell_terminal

SECRET_COMMANDS = {
    "env-add": cli_secrets.env_add,
    "env-list": cli_secrets.env_list,
    "env-pull": cli_secrets.env_pull,
    "env-rm": cli_secrets.env_remove,
    "secret": cli_secrets.secret,
    "secrets": cli_secrets.show_all,
}


def show_help(_words: list[str]) -> None:
    print(USAGE.replace("ai_sloth", ME))


def show_version(_words: list[str]) -> None:
    print(ME, json.loads((HERE / "package.json").read_text(encoding="utf-8"))["version"])


def list_tasks(_words: list[str]) -> None:
    print(f"{'ID':<16} {'SESSIONS':<40} FOLDER")
    for group in all_tasks():
        sessions = ", ".join(f"{name}: {session_state(group, name)}" for name in sessions_of(group))
        print(f"{named(group):<16} {sessions or 'none':<40} {folder_of(group)}")


def in_columns(rows: list[tuple]) -> str:
    widths = [max(len(row[place]) for row in rows) for place in range(len(rows[0]) - 1)]
    lines = [[*(cell.ljust(width) for cell, width in zip(row, widths, strict=False)), row[-1]] for row in rows]
    return "\n".join("  ".join(line) for line in lines)


def session_row(group: Path, name: str) -> tuple:
    task = record(group)
    agent, chosen = task["agents"][name], (task.get("models") or {}).get(name) or {}
    return (name, agent.get("label") or "-", chosen.get("model") or agent.get("model") or "-",
            chosen.get("effort") or agent.get("effort") or "-", session_state(group, name),
            (task.get("sessions") or {}).get(name) or "")


def show_status(words: list[str]) -> None:
    group = find_task(word(words, 0))
    task = record(group)
    facts = {"Task": named(group), "Folder": folder_of(group), "Started": task.get("created") or "unknown",
             "Preset": task.get("preset") or "default", "Notes": group,
             "Record": group /f"{group.name.removeprefix('sloth-')}.json"}
    for fact, value in facts.items():
        print(f"{fact:<9} {value}")
    print()
    print(in_columns([("SESSION", "TYPE", "MODEL", "EFFORT", "STATE", "CLAUDE SESSION ID"),
                      *(session_row(group, name) for name in sessions_of(group))]))


def open_task(words: list[str]) -> None:
    group = find_task(word(words, 0))
    need_window()
    open_window(group)
    print(f"opened {named(group)}")


def stop_task(words: list[str]) -> None:
    need_group_command("stop", find_task(word(words, 0)).name)


def resume_task(words: list[str]) -> None:
    group = find_task(word(words, 0))
    need_window()
    resume(group, word(words, 1))


def restart_task(words: list[str]) -> None:
    group = find_task(word(words, 0))
    names = [words[1]] if word(words, 1) else sessions_of(group)
    if not names:
        die(f"{named(group)} has no sessions yet; start one from + in the window")
    for name in names:
        need_session(group, name)
    if not confirm(f"Restart {group.name.removeprefix('sloth-')}'s {', '.join(names)}? "
                   "Each keeps its history; work in progress is interrupted."):
        print("nothing restarted")
        return
    for name in names:
        need_group_command("restart", group.name, name)


def show_terminal(command: str, verb: str, words: list[str]) -> None:
    group, session = find_task(word(words, 0)), word(words, 1)
    if not session:
        die(f"name the session: {ME} {command} <id> <session> ({ME} status lists them)")
    need_session(group, session)
    sys.exit(subprocess.run([*system.terminal_command(), verb, f"{group.name}-{session}"], check=False).returncode)


def show_logs(words: list[str]) -> None:
    show_terminal("logs", "read", words)


def attach(words: list[str]) -> None:
    show_terminal("attach", "attach", words)


def save_preset(name: str, words: list[str]) -> None:
    if not name:
        die("preset save needs a name: ai_sloth preset save <name> [id]")
    settings.main(["save", name, *([str(find_task(words[0]))] if word(words, 0) else [])])
    print(f"edit it in {settings.CONFIG}; start a task with it: ai_sloth start <id> --preset {name}")


def install_preset(folder: str) -> None:
    if not is_folder(folder):
        die(f"preset install needs a preset folder: {ME} preset install <folder>")
    try:
        settings.main(["install", folder])
    except SystemExit as refusal:
        if "already a preset" not in str(refusal):
            raise
        if not confirm(f"{str(refusal).removeprefix('settings: ')} Replace it with {folder}?"):
            print("nothing replaced")
            return
        settings.main(["install", folder, "--replace"])


def run_preset(words: list[str]) -> None:
    verb, name = word(words, 0) or "list", word(words, 1)
    if verb in ("list", "ls"):
        settings.main(["list"])
    elif verb == "show":
        settings.main(["show", *([name] if name else [])])
    elif verb == "save":
        save_preset(name, words[2:])
    elif verb == "rm":
        settings.main(["rm", name or die("preset rm needs a name")])
    elif verb == "install":
        install_preset(name)
    else:
        die("preset takes: list, show [name], save <name> [id], rm <name>, install <folder>")


def show_settings(_words: list[str]) -> None:
    presets = io.StringIO()
    try:
        with contextlib.redirect_stdout(presets):
            settings.main(["list"])
    except SystemExit as refusal:
        print(refusal, file=sys.stderr)
    absent = "  (not made yet: the defaults hold; ai_sloth preset save custom makes it)"
    print(SETTINGS_HELP.format(file=f"{settings.CONFIG}{'' if settings.CONFIG.is_file() else absent}",
                               presets="\n".join(f"  {line}" for line in presets.getvalue().splitlines())))


def plain_terminals(group: Path) -> list[str]:
    listed = subprocess.run([*system.terminal_command(), "ls", "--all", "--label", f"shell={group.name}"],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8", check=False)
    try:
        return [terminal["name"] for terminal in json.loads(listed.stdout)["terminals"]]
    except (ValueError, KeyError):
        return []


def delete_task(words: list[str]) -> None:
    group = find_task(word(words, 0))
    shown, folder = group.name.removeprefix("sloth-"), folder_of(group)
    if not confirm(f"Delete {shown}? This stops its sessions and deletes its notes, plan, attachments, "
                   f"saved secrets and tools added only for it ({group}). Your folder {folder} is not touched."):
        print("nothing deleted")
        return
    group_command("stop", group.name, output=subprocess.DEVNULL, errors=subprocess.DEVNULL)
    for terminal in [*(f"{group.name}-{name}" for name in record(group).get("agents") or {}), *plain_terminals(group)]:
        tell_terminal("rm", terminal)
    if group.parent != SPACES or group.name == "..":
        die(f"refusing to delete {group}: not under {SPACES}")
    shutil.rmtree(group)
    print(f"deleted {shown}; your folder {folder} is as it was")


COMMANDS: dict[str, Callable[[list[str]], None]] = {
    **dict.fromkeys(("help", "-h", "--help"), show_help),
    **dict.fromkeys(("version", "--version", "-v"), show_version),
    "start": start,
    **dict.fromkeys(("inspect", "--inspect"), inspector.command.inspect),
    "ls": list_tasks,
    "status": show_status,
    "open": open_task,
    "stop": stop_task,
    "resume": resume_task,
    "restart": restart_task,
    "logs": show_logs,
    "attach": attach,
    "preset": run_preset,
    "settings": show_settings,
    "rm": delete_task,
}


def main(argv: list[str]) -> int:
    shared = any(arg in ("-g", "--global", "--shared") for arg in argv)
    words = [arg for arg in argv if arg not in ("-g", "--global", "--shared")]
    command = word(words, 0)
    if command in SECRET_COMMANDS:
        return SECRET_COMMANDS[command](words[1:], shared)
    if command in COMMANDS:
        COMMANDS[command](words[1:])
        return 0
    if command.startswith("-"):
        refuse_with_usage(f"unknown option: {command}")
    if words and not is_folder(command):
        refuse_with_usage(f"unknown command, and no such folder: {command}")
    start(words)
    return 0


if __name__ == "__main__":
    # A broken LANG leaves the order and dates of the plain C locale, as other commands do.
    with contextlib.suppress(locale.Error):
        locale.setlocale(locale.LC_ALL, "")
    os.environ["AI_SLOTH_DESKTOP"] = str(HERE)
    app_paths.prepare()
    try:
        sys.exit(main(sys.argv[1:]))
    except (KeyboardInterrupt, EOFError):
        sys.exit(130)
