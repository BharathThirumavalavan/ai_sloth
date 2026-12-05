#!/usr/bin/env python3
import json
import socket
from pathlib import Path

ACTIONS = ("open", "click", "type", "read", "screenshot", "console", "network")
NEEDS_TARGET = ("open", "click", "type")
WAIT_SECONDS = 120


def problems(a: dict) -> str:
    action = a.get("action")
    if action not in ACTIONS:
        return f"action is one of {', '.join(ACTIONS)}."
    if action in NEEDS_TARGET and not str(a.get("target") or "").strip():
        return f"{action} needs a target: a URL for open, a visible label or a selector otherwise."
    if action == "type" and not isinstance(a.get("text"), str):
        return "type needs the text to type."
    return ""


def ask_window(where: Path, request: dict) -> tuple:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        sock.settimeout(WAIT_SECONDS)
        sock.connect(str(where))
        sock.sendall((json.dumps(request) + "\n").encode())
        reply = sock.makefile("r", encoding="utf-8").readline()
    found = json.loads(reply)
    return bool(found.get("ok")), str(found.get("text", ""))


def run(g: Path, a: dict) -> tuple:
    bad = problems(a)
    if bad:
        return False, bad
    request = {k: a[k] for k in ("action", "target", "text") if k in a}
    try:
        return ask_window(Path(g) / "browser.sock", request)
    except (FileNotFoundError, ConnectionRefusedError):
        return False, "The ai_sloth window is not open for this task, so its browser cannot be used: ask the user."
    except (OSError, ValueError) as e:
        return False, f"The browser did not answer the {a['action']} request: {e}"
