import json
import os
import sqlite3
import sys
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import NoReturn

import app_paths
import disk
import system

SPACES = Path.home() / ".claude/shared-spaces"


def die(message: str) -> NoReturn:
    print(f"error: {message}", file=sys.stderr)
    sys.exit(1)


@contextmanager
def stop_with(message: str) -> Iterator[None]:
    try:
        yield
    except (OSError, ValueError, sqlite3.Error) as e:
        print(e, file=sys.stderr)
        die(message)


def skill_folder() -> Path:
    own = Path(__file__).resolve().parents[1]
    return Path(os.environ["CLAUDE_GROUP_SKILL"]) if app_paths.inside(own, os.environ.get("APPDIR", "")) else own


def spaces_folder() -> Path:
    if chosen := os.environ.get("SHARED_SPACE_ROOT"):
        return Path(chosen).resolve()
    if not SPACES.exists() and not system.is_folder_link(SPACES):
        kept = Path.home() / ".local/share/claude-shared-spaces"
        kept.mkdir(parents=True, exist_ok=True)
        SPACES.parent.mkdir(parents=True, exist_ok=True)
        try:
            system.link_folder(kept, SPACES)
        except OSError as e:
            print(f"warning: {SPACES} could not be linked to {kept}: {e}", file=sys.stderr)
    return SPACES.resolve()


class TaskRecord:
    def __init__(self, issue: str) -> None:
        self.issue = issue
        self.folder = spaces_folder() / issue
        self.file = self.folder / "group.json"

    def read(self) -> dict:
        try:
            return json.loads(self.file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}

    def change(self, edit: Callable[[dict], None]) -> dict:
        record = self.read()
        edit(record)
        disk.save(self.file, json.dumps(record, indent=2, ensure_ascii=False) + "\n")
        return record

    def is_ai_sloth(self) -> bool:
        return self.read().get("front") == "ai_sloth"

    def session(self, name: str) -> dict:
        return (self.read().get("agents") or {}).get(name) or {}

    def sessions(self) -> list[str]:
        agents = self.read().get("agents") or {}
        return [n for n, a in agents.items() if a.get("helper") is True and a.get("ended") is None]

    def has_session(self, name: str) -> bool:
        return name in self.sessions()

    def session_folder(self, name: str) -> str:
        return (self.read().get("cwd") or {}).get(name) or ""

    def append_line(self, name: str, row: dict) -> None:
        path = self.folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8", newline="\n") as lines:
            lines.write(json.dumps(row, separators=(",", ":"), ensure_ascii=False) + "\n")
