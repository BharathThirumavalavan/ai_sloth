import functools
import os
import re
import shutil
import tempfile
from pathlib import Path

import system

DRIVE = re.compile(r"/(?:(?:proc/)?cygdrive/)?([A-Za-z])(?=/|$)")
UNCLEAR = re.compile(r"/{2}[^/\s]+/|/proc/|[A-Za-z]:(?![/\s])[^:]*$")
DEVICE = re.compile(r"//[?.]/(?=[A-Za-z]:/)")
PROGRAM_END = re.compile(r"\.(?:exe|cmd|bat|com)$", re.IGNORECASE)
INNER_PATH = re.compile(r"~?/[\w./-]+")
WINDOWS_INNER_PATH = re.compile(r"(?:~|(?<!\w)[A-Za-z]:)?/[\w./-]+")
UNCLEAR_WHY = ("The guard cannot tell which file {word} is, so this does not run: it is a network path, a device path, "
               "or a drive letter with no folder. Write the full path on this computer, as C:/Users/you/file.")
SHELL_WHY = ("The guard understands bash commands only, so nothing runs in PowerShell, cmd or WSL from here. Write the "
             "same thing as a command for the Bash tool.")


def slashes(text: str) -> str:
    return text.replace("\\", "/")


def without_stream(path: str) -> str:
    drive, rest = (path[:2], path[2:]) if path[1:2] == ":" else ("", path)
    # Windows opens "file.", "file " and "file:name" as "file".
    parts = rest.split(":", 1)[0].split("/")
    return drive + "/".join(p if set(p) <= {"."} else p.rstrip(". ") for p in parts)


def windows_path(text: str, git: str, temp: str) -> str | None:
    path = DEVICE.sub("", slashes(text), count=1)
    if drive := DRIVE.match(path):
        path = f"{drive[1]}:{path[drive.end():] or '/'}"
    if UNCLEAR.match(path):
        return None
    if path == "/tmp" or path.startswith("/tmp/"):
        path = slashes(temp) + path[4:]
    elif path.startswith("/"):
        path = f"{slashes(git)}/{path.lstrip('/')}"
    if path[1:3] == ":/":
        path = path[0].upper() + path[1:]
    return without_stream(path)


def windows_program(word: str) -> str:
    return PROGRAM_END.sub("", slashes(word).rsplit("/", 1)[-1]).lower()


def starts_other_shell(name: str, args: list[str], nested: bool) -> bool:
    if name == "cmd" and nested:
        return any(a.startswith("/") for a in args)
    return name in ("powershell", "pwsh", "cmd", "wsl")


@functools.cache
def git_folder() -> str:
    folder = Path(system.bash_program()).parents[1]
    return (folder.parent if folder.name.lower() == "usr" else folder).as_posix()


def local_path(word: str) -> str | None:
    return windows_path(word, git_folder(), tempfile.gettempdir()) if system.WINDOWS else word


def refusal(command: dict, name: str, args: list[str]) -> str | None:
    if not system.WINDOWS:
        return None
    if starts_other_shell(name, args, command["nested"]):
        return SHELL_WHY
    named = command["out"] + command["in"] + ([] if name in ("echo", "printf") else command["w"])
    # A quoted path with a space in it is read again in pieces, and its first piece looks like a bare drive.
    words = [w for w in named if w.startswith("/") or not command["nested"]]
    unknown = next((w for w in words if None in (local_path(w), local_path(w.split("=", 1)[-1]))), None)
    return UNCLEAR_WHY.format(word=unknown) if unknown else None


def with_local_paths(values: dict, *keys: str) -> tuple[dict, str | None]:
    local = {k: local_path(values[k]) for k in keys if isinstance(values.get(k), str)}
    unknown = next((values[k] for k, path in local.items() if path is None), None)
    return {**values, **local}, UNCLEAR_WHY.format(word=unknown) if unknown else None


def slashed(text: str) -> str:
    return slashes(text) if system.WINDOWS else text


def with_slashes(command: dict) -> dict:
    return {k: [slashed(w) for w in v] if isinstance(v, list) else v for k, v in command.items()}


def as_text(path: Path | str) -> str:
    return slashes(str(path)).lower() if system.WINDOWS else str(path)


def home() -> str:
    # Git Bash's own HOME decides what ~ means in the command being judged.
    return slashes(os.environ.get("HOME") or str(Path.home())) if system.WINDOWS else str(Path.home())


def program_name(word: str) -> str:
    return windows_program(word) if system.WINDOWS else word.rsplit("/", 1)[-1]


def find_program(name: str) -> str | None:
    found = shutil.which(name)
    if found or not system.WINDOWS or not name:
        return found
    # Bash also runs files Windows does not count as programs, such as hc and group.sh.
    places = (Path(folder) / name for folder in os.environ.get("PATH", "").split(os.pathsep) if folder)
    return next((str(p) for p in places if p.is_file()), None)


def inner_paths(word: str) -> list[str]:
    return (WINDOWS_INNER_PATH if system.WINDOWS else INNER_PATH).findall(word)


def shared_folders() -> tuple[str, ...]:
    return (f"{git_folder()}/dev",) if system.WINDOWS else ("/tmp", "/dev")
