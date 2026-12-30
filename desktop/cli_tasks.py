import hashlib
import locale
import os
import re
import subprocess
import sys
from collections.abc import Iterable
from pathlib import Path
from typing import NoReturn

import settings
import system
from session_terminal import terminal_state

ME = system.app_name()
SPACES = Path(os.environ.get("SHARED_SPACE_ROOT") or Path.home() / ".claude/shared-spaces").resolve()
# A session's own name may be 32 characters and ours is sloth-<id>-chat<n>: a longer id is shortened inside.
LONGEST_INSIDE_ID = 14
STATES = {"working": "working", "blocked": "waiting"}


def die(message: str) -> NoReturn:
    print(f"{ME}: {message}", file=sys.stderr)
    sys.exit(1)


def word(words: list[str], place: int) -> str:
    return words[place] if place < len(words) else ""


def by_locale(words: Iterable[str]) -> list[str]:
    return sorted(words, key=locale.strxfrm)


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.encode("ascii", "replace").decode().lower()).strip("-")


def inside_id(chosen: str) -> str:
    if len(chosen) <= LONGEST_INSIDE_ID:
        return chosen
    return f"{chosen[:9].removesuffix('-')}-{hashlib.sha1(chosen.encode(), usedforsecurity=False).hexdigest()[:4]}"


def record(group: Path) -> dict:
    return settings.load(group / "group.json", {})


def named(group: Path) -> str:
    return record(group).get("name") or group.name.removeprefix("sloth-")


def folder_of(group: Path) -> str:
    return (record(group).get("cwd") or {}).get("coordinator") or ""


def same_folder(one: str, other: str) -> bool:
    return os.path.normcase(one) == os.path.normcase(other)


def all_tasks() -> list[Path]:
    found = by_locale(str(f) for f in SPACES.glob("sloth-*/group.json") if f.is_file())
    return [group for group in (Path(f).parent for f in found) if not record(group).get("draft")]


def current_folder() -> str:
    shown = os.environ.get("PWD", "")
    if Path(shown).is_absolute() and Path(shown).is_dir() and Path(shown).samefile("."):
        return os.path.normpath(shown)
    return str(Path.cwd())


def newest_task_for(folder: str) -> Path | None:
    newest_first = sorted(all_tasks(), key=lambda group: -(group / "group.json").stat().st_mtime_ns)
    return next((group for group in newest_first if same_folder(folder_of(group), folder)), None)


def find_task(chosen: str) -> Path:
    if chosen:
        for name in (f"sloth-{inside_id(slug(chosen))}", chosen, f"ai-plier-{chosen}"):
            if (SPACES / name / "group.json").is_file():
                return SPACES / name
        die(f"no task named {chosen} (ai_sloth ls lists them)")
    return newest_task_for(current_folder()) or die(
        f"no task for this folder ({current_folder()}). Name one (ai_sloth ls lists them) or start one: ai_sloth start")


def session_state(group: Path, session: str) -> str:
    terminal = terminal_state(f"{group.name}-{session}")
    if not terminal or terminal.get("state") != "live":
        return "stopped"
    status = terminal.get("status")
    return STATES.get(status.get("state") if isinstance(status, dict) else status, "idle")


def sessions_of(group: Path) -> list[str]:
    agents = record(group).get("agents") or {}
    return [name for name, agent in agents.items() if agent.get("helper") is True and not agent.get("ended")]


def need_session(group: Path, session: str) -> None:
    if session not in sessions_of(group):
        die(f"this task has no session named {session}; it has: {' '.join(sessions_of(group))}")


def at_a_terminal() -> bool:
    try:
        Path(system.KEYBOARD).open(encoding="utf-8").close()
    except OSError:
        return False
    return True


def ask(question: str) -> str:
    print(question, end="", file=sys.stderr, flush=True)
    with Path(system.KEYBOARD).open(encoding="utf-8") as keyboard:
        return keyboard.readline().strip()


def confirm(question: str) -> bool:
    if not at_a_terminal():
        die(f"{question} Needs a yes from you in a terminal; nothing done.")
    return ask(f"{question} [y/N] ")[:1] in ("Y", "y")


def group_command(*words: str, output: int | None = None, errors: int | None = None) -> int:
    script = Path(os.environ["CLAUDE_GROUP_SKILL"]) / "scripts/group.py"
    return subprocess.run(system.script_command(script, *words), stdout=output, stderr=errors, check=False).returncode


def need_group_command(*words: str, output: int | None = None) -> None:
    if failed := group_command(*words, output=output):
        sys.exit(failed)
