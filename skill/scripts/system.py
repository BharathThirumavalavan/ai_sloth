import contextlib
import errno
import hashlib
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import TextIO

if os.name == "nt":
    import _winapi
    import msvcrt
    from multiprocessing.connection import PipeConnection
else:
    import fcntl

WINDOWS = os.name == "nt"
MACOS = sys.platform == "darwin"
KEYBOARD, SCREEN = ("CONIN$", "CONOUT$") if WINDOWS else ("/dev/tty", "/dev/tty")
UTF8 = ("-X", "utf8")
NO_FOLLOW = getattr(os, "O_NOFOLLOW", 0)


def python_in(root: Path) -> Path:
    return root / "python" / ("python.exe" if WINDOWS else "bin/python3")


def script_command(script: Path, *args: str) -> list[str]:
    return [os.environ.get("AI_SLOTH_PY") or sys.executable, *UTF8, str(script), *args]


def terminal_command() -> list[str]:
    chosen = os.environ.get("HC")
    if chosen and Path(chosen).parts[-2:] != ("scripts", "hc"):
        return script_command(Path(chosen)) if chosen.endswith(".py") else [chosen]
    python, *rest = script_command(Path(__file__).resolve().parent / "ptyctl.py")
    return [python, "-I", *rest]


def app_name() -> str:
    name = os.environ.get("AI_SLOTH_APP_NAME", "")
    return name if re.fullmatch(r"[a-z][a-z0-9_]{0,31}", name) else "ai_sloth"


def terminal_host_address() -> str:
    if chosen := os.environ.get("AI_SLOTH_PTY_SOCK"):
        return chosen
    if WINDOWS:
        return rf"\\.\pipe\{app_name()}-pty-{os.getlogin()}"
    base = os.environ.get("XDG_RUNTIME_DIR") or Path(tempfile.gettempdir()) / f"ai_sloth-{os.getuid()}"
    return str(Path(base) / f"{app_name()}-pty.sock")


def browser_address(group: Path) -> str:
    if WINDOWS:
        return rf"\\.\pipe\ai_sloth-browser-{hashlib.sha256(str(group).lower().encode()).hexdigest()[:16]}"
    return str(group / "browser.sock")


class PipeChannel:
    def __init__(self, address: str) -> None:
        _winapi.WaitNamedPipe(address, 1000)
        handle = _winapi.CreateFile(address, _winapi.GENERIC_READ | _winapi.GENERIC_WRITE, 0, _winapi.NULL,
                                    _winapi.OPEN_EXISTING, _winapi.FILE_FLAG_OVERLAPPED, _winapi.NULL)
        self.pipe = PipeConnection(handle)
        self.timeout = None

    def __enter__(self) -> "PipeChannel":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def settimeout(self, seconds: float | None) -> None:
        self.timeout = seconds

    def sendall(self, data: bytes) -> None:
        self.pipe.send_bytes(data)

    def recv(self, _size: int) -> bytes:
        try:
            if not self.pipe.poll(self.timeout):
                raise TimeoutError("timed out")
            # poll() leaves one empty message behind when it had to wait for Node's bytes; the bytes come after it.
            return self.pipe.recv_bytes() or self.pipe.recv_bytes()
        except (EOFError, BrokenPipeError):
            return b""

    def close(self) -> None:
        self.pipe.close()


def connect(address: str) -> "socket.socket | PipeChannel":
    if WINDOWS:
        return PipeChannel(address)
    channel = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        channel.connect(address)
    except OSError:
        channel.close()
        raise
    return channel


@contextlib.contextmanager
def file_lock(fd: int) -> Iterator[None]:
    if not WINDOWS:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
        return
    while True:
        try:
            msvcrt.locking(fd, msvcrt.LK_LOCK, 1)
            break
        except OSError as e:
            # msvcrt gives up after ten seconds; the lock is waited for, as on the other systems.
            if e.errno != errno.EDEADLK:
                raise
    try:
        yield
    finally:
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)


def private_input() -> TextIO:
    if not WINDOWS:
        return sys.stdin
    # On Windows a program that shares an input being read hangs until the next line arrives.
    kept = os.fdopen(os.dup(sys.stdin.fileno()), encoding="utf-8")
    with Path(os.devnull).open("rb") as nothing:
        os.dup2(nothing.fileno(), sys.stdin.fileno())
    return kept


def replace_file(source: Path | str, target: Path | str) -> None:
    try:
        Path(source).replace(target)
    except PermissionError:
        if not WINDOWS:
            raise
        # Windows refuses to replace a file another program has open, but lets its text be written.
        shutil.copyfile(source, target)
        Path(source).unlink()


def detached() -> dict:
    if WINDOWS:
        return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW}
    return {"start_new_session": True}


def stop_tree(process: subprocess.Popen) -> None:
    if WINDOWS:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    else:
        os.killpg(process.pid, signal.SIGKILL)


def bash_program() -> str:
    if not WINDOWS:
        return "bash"
    if chosen := os.environ.get("CLAUDE_CODE_GIT_BASH_PATH"):
        return chosen
    git = shutil.which("git")
    for folder in Path(git).resolve().parents if git else ():
        if (folder / "bin/bash.exe").is_file():
            return str(folder / "bin/bash.exe")
    raise FileNotFoundError("Git for Windows is not installed, and ai_sloth runs commands in its bash. "
                            "Install it from https://git-scm.com/download/win, then start again.")


def shell_path(path: Path | str) -> str:
    return str(path).replace("\\", "/") if WINDOWS else str(path)


def shell_command(words: list[str]) -> str:
    return " ".join(shlex.quote(shell_path(w) if WINDOWS and "\\" in w else w) for w in words)


def rule_path(path: Path | str) -> str:
    text = shell_path(path)
    if drive := re.match(r"([A-Za-z]):/", text):
        text = f"/{drive[1].lower()}/{text[3:]}"
    return f"/{text}"


def link_folder(target: Path, link: Path) -> None:
    if WINDOWS:
        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target)


def is_folder_link(path: Path) -> bool:
    return path.is_symlink() or path.is_junction()
