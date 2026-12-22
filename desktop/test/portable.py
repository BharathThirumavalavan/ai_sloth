import contextlib
import faulthandler
import importlib
import os
import shutil
import stat
import sys
from collections.abc import Callable, Iterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "skill/scripts"))
system = importlib.import_module("system")

LONGEST_RUN = 900
NOT_ALLOWED_TO_LINK = 1314
STILL_RUNNING = 0x102


def limit_run() -> None:
    faulthandler.dump_traceback_later(LONGEST_RUN, exit=True)


def skip(name: str, why: str) -> None:
    print(f"skipped ({why}): {name}")


def leave_out_git_settings() -> None:
    # Git for Windows comes with settings that rewrite line ends.
    os.environ.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL="/dev/null")


def mode_of(path: Path) -> str:
    return oct(path.stat().st_mode & 0o777)


def mode(bits: str) -> str:
    # Windows keeps no owner or group rights, only a read-only mark.
    return "0o666" if system.WINDOWS else bits


def link(target: Path, at: Path) -> bool:
    try:
        at.symlink_to(target, target_is_directory=target.is_dir())
    except OSError as e:
        if getattr(e, "winerror", None) != NOT_ALLOWED_TO_LINK:
            raise
        return False
    return True


@contextlib.contextmanager
def unreadable(repo: Path) -> Iterator[None]:
    git, config = repo / ".git", repo / ".git/config"
    kept = config.read_bytes()
    if system.WINDOWS:
        config.write_bytes(b"[broken")
    else:
        git.chmod(0)
    try:
        yield
    finally:
        if system.WINDOWS:
            config.write_bytes(kept)
        else:
            git.chmod(0o755)


def remove(folder: Path) -> None:
    def unlock(again: Callable[[str], object], path: str, _: BaseException) -> None:
        # Git writes its objects read-only, and Windows does not delete such a file.
        Path(path).chmod(stat.S_IWRITE)
        again(path)

    shutil.rmtree(folder, **({"onexc": unlock} if system.WINDOWS else {}))


def ended(pid: int) -> bool:
    if system.WINDOWS:
        winapi = importlib.import_module("_winapi")
        try:
            process = winapi.OpenProcess(winapi.SYNCHRONIZE, False, pid)
        except OSError:
            return True
        try:
            return winapi.WaitForSingleObject(process, 0) != STILL_RUNNING
        finally:
            winapi.CloseHandle(process)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False
