#!/usr/bin/env python3
import json
import os
import subprocess
import sys
from pathlib import Path

import ptyctl
import system

QUIET = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}


def tell_terminal(*words: str, seconds: float | None = None) -> bool:
    command = system.terminal_command()
    try:
        # A pasted message can be longer than a command line may be on Windows, so our own terminal host is asked from here.
        if Path(command[-1]).name == "ptyctl.py":
            return ptyctl.call(list(words), timeout=seconds)[0] == 0
        return subprocess.run([*command, *words], **QUIET, timeout=seconds, check=False).returncode == 0
    except subprocess.TimeoutExpired as e:
        raise TimeoutError from e
    except OSError as e:
        if seconds and isinstance(e, TimeoutError):
            raise
        return False


def terminal_state(name: str) -> dict | None:
    try:
        done = subprocess.run([*system.terminal_command(), "get", name], capture_output=True, encoding="utf-8",
                              errors="replace", check=False)
    except OSError:
        return None
    return json.loads(done.stdout or "{}") if done.returncode == 0 else None


def remove_terminal(name: str) -> None:
    tell_terminal("kill", name)
    tell_terminal("rm", name)


def end_terminal(name: str) -> None:
    if not os.environ.get("CLAUDECODE"):
        remove_terminal(name)
        return
    # A session that ends itself is inside the terminal it removes, so a process of its own does it.
    subprocess.Popen(system.script_command(Path(__file__).resolve(), name), **QUIET, **system.detached())


if __name__ == "__main__":
    remove_terminal(sys.argv[1])
