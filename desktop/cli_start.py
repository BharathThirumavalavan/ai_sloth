import os
import stat
import subprocess
import sys
from pathlib import Path

import settings
import system
from cli_help import USAGE
from cli_tasks import (
    LONGEST_INSIDE_ID,
    ME,
    SPACES,
    all_tasks,
    current_folder,
    die,
    folder_of,
    inside_id,
    named,
    need_group_command,
    need_session,
    newest_task_for,
    record,
    same_folder,
    session_state,
    sessions_of,
    slug,
    word,
)
from task_record import TaskRecord

HERE = Path(__file__).resolve().parent
LOG = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "ai_sloth/desktop.log"
LONGEST_ID = 60
INSPECT_FLAG = "--ai-sloth-inspect"


def refuse_with_usage(message: str) -> None:
    print(USAGE.replace("ai_sloth", ME), file=sys.stderr)
    die(message)


def is_folder(name: str) -> bool:
    return bool(name) and Path(name).is_dir()


def no_window() -> bool:
    return bool(os.environ.get("AI_SLOTH_NO_WINDOW"))


def need_window() -> None:
    if no_window():
        return
    electron = os.environ["AI_SLOTH_ELECTRON"]
    if not os.access(electron, os.X_OK):
        die(f"the window program is not at {electron}: in a source checkout run  npm install  and then  "
            f"npx install-electron  in {HERE}; an AppImage, open it once from where it is now")
    if sys.platform == "linux" and not os.environ.get("DISPLAY") and not os.environ.get("WAYLAND_DISPLAY"):
        die("no screen to open a window on (this terminal has no desktop session)")


def sandbox_flags() -> list[str]:
    if sys.platform != "linux":
        return []
    helper = HERE / "node_modules/electron/dist/chrome-sandbox"
    # Electron's own sandbox needs its helper owned by root (sudo chown root + chmod 4755 on it); until then, without.
    ready = helper.exists() and helper.stat().st_uid == 0 and stat.S_IMODE(helper.stat().st_mode) == 0o4755
    return [] if ready else ["--no-sandbox"]


def open_window(group: Path, inspecting: bool = False) -> None:
    start_window(f"--group={group}", inspecting)


def start_window(place: str, inspecting: bool) -> None:
    if no_window():
        print("window not opened (AI_SLOTH_NO_WINDOW)")
        return
    LOG.parent.mkdir(parents=True, exist_ok=True)
    # A terminal inside VS Code passes on its own desktop name, and the window would show VS Code's icon.
    env = {**os.environ, "CHROME_DESKTOP": "ai_sloth.desktop"}
    with LOG.open("ab") as log:
        subprocess.Popen([os.environ["AI_SLOTH_ELECTRON"], *sandbox_flags(), str(HERE), place, *([INSPECT_FLAG] if inspecting else [])], env=env,
                         stdin=subprocess.DEVNULL, stdout=log, stderr=log, **system.detached())


def stopped_sessions(group: Path, names: list[str]) -> list[str]:
    return [name for name in names if session_state(group, name) == "stopped"]


def resume(group: Path, session: str) -> None:
    if session:
        need_session(group, session)
    for name in stopped_sessions(group, [session] if session else sessions_of(group)):
        need_group_command("restart", group.name, name)
    open_window(group)


def id_and_folder(words: list[str]) -> tuple[str, str]:
    if len(words) > 2:
        die(f"give one id and one folder at most (got: {' '.join(words)})")
    if len(words) == 2:
        if not is_folder(words[1]):
            die(f"no such folder: {words[1]} (the id comes first, then the folder: {ME} start [id] [folder])")
        return words[0], words[1]
    only = word(words, 0)
    return ("", only) if is_folder(only) else (only, "")


def read_start(args: list[str]) -> tuple[list[str], str, str | None]:
    words, preset, name, left = [], "", None, list(args)
    while left:
        arg = left.pop(0)
        if arg == "--preset":
            preset = left.pop(0) if left else die("--preset needs a name (ai_sloth preset lists them)")
        elif arg.startswith("--preset="):
            preset = arg.removeprefix("--preset=")
        elif arg == "--name":
            name = left.pop(0) if left else die("--name needs the new task's name")
        elif arg.startswith("-"):
            refuse_with_usage(f"unknown option: {arg}")
        else:
            words.append(arg)
    return words, preset, name


def group_for_id(full: str, folder: str) -> Path:
    if not full:
        die("the id needs letters or digits")
    if len(full) > LONGEST_ID:
        die(f"the id is too long: {LONGEST_ID} characters at most")
    group = SPACES / f"sloth-{inside_id(full)}"
    if (group / "group.json").is_file() and not same_folder(folder_of(group), folder):
        die(f"{inside_id(full)} is already a task, for the folder {folder_of(group)}. Pick another id, or go there.")
    return group


def group_for_folder(folder: str) -> Path:
    if found := newest_task_for(folder):
        return found
    return free_group(slug(Path(folder).name))


def free_group(wanted: str) -> Path:
    base = wanted or "task"
    name, number = base[:LONGEST_INSIDE_ID].removesuffix("-"), 2
    while (SPACES / f"sloth-{name}").exists():
        name = f"{base[:LONGEST_INSIDE_ID - 1 - len(str(number))].removesuffix('-')}-{number}"
        number += 1
    return SPACES / f"sloth-{name}"


def check_preset(preset: str) -> None:
    try:
        settings.parts_for(settings.preset(preset or None)["name"])
        missing = settings.check(preset or None)["missing_tools"]
    except settings.Wrong as e:
        print(f"settings: {e}", file=sys.stderr)
        die("nothing started. ai_sloth preset lists the presets.")
    if missing:
        print(f"warning: this preset names tools (MCP servers) that are not set up: {', '.join(missing)}",
              file=sys.stderr)


def make_task(group: Path, folder: str, preset: str, full: str) -> None:
    check_preset(preset)
    need_group_command("team", group.name, folder, *([preset] if preset else []), output=subprocess.DEVNULL)
    if full and full != group.name.removeprefix("sloth-"):
        TaskRecord(group.name).change(lambda task: task.update(name=full))
    print(f"started {named(group)} in {folder} (preset {record(group)['preset']}); "
          "start its sessions from + in the window")


def free_title(wanted: str) -> str:
    taken = {record(group).get("task_title") for group in all_tasks()}
    return next(title for title in (wanted, *(f"{wanted} {n}" for n in range(2, len(taken) + 3))) if title not in taken)


def make_named_task(name: str, folder: str, preset: str) -> Path:
    title = " ".join(name.split())
    group = free_group(slug(title) or slug(Path(folder).name))
    shown = free_title(title or Path(folder).name)
    make_task(group, folder, preset, "")
    by_user = {"title_by": "user"} if title else {}
    TaskRecord(group.name).change(lambda task: task.update(task_title=shown, **by_user))
    return group


def reopen_task(group: Path, folder: str, preset: str) -> None:
    kept = record(group).get("preset") or "default"
    if preset and preset != kept:
        print(f"note: {named(group)} already exists with preset {kept}; --preset {preset} is not applied. "
              "Start a new id for another preset.", file=sys.stderr)
    stopped = stopped_sessions(group, sessions_of(group))
    for name in stopped:
        need_group_command("restart", group.name, name, output=subprocess.DEVNULL)
    print(f"{'resumed' if stopped else 'opening'} {named(group)} in {folder}\n"
          f'To start another task on this folder: {ME} . --name "its name"')


def start(args: list[str], inspecting: bool = False) -> None:
    words, preset, name = read_start(args)
    chosen, folder = id_and_folder(words)
    folder = os.path.normpath(Path(current_folder()) / folder)
    need_window()
    if name is not None:
        if chosen:
            die(f"no such folder: {chosen} (with --name the id is made for you: {ME} start [folder] --name <text>)")
        open_window(make_named_task(name, folder, preset), inspecting)
        return
    if not chosen and not preset:
        start_window(f"--folder={folder}", inspecting)
        return
    full = slug(chosen)
    group = group_for_id(full, folder) if chosen else group_for_folder(folder)
    if (group / "group.json").is_file():
        reopen_task(group, folder, preset)
    else:
        make_task(group, folder, preset, full)
    open_window(group, inspecting)
