#!/usr/bin/env python3
import json
from pathlib import Path

import system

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


def ask_window(address: str, request: dict) -> tuple:
    reply = b""
    with system.connect(address) as channel:
        channel.settimeout(WAIT_SECONDS)
        channel.sendall((json.dumps(request) + "\n").encode())
        while b"\n" not in reply and (part := channel.recv(65536)):
            reply += part
    found = json.loads(reply.partition(b"\n")[0])
    return bool(found.get("ok")), str(found.get("text", ""))


def run(g: Path, a: dict) -> tuple:
    bad = problems(a)
    if bad:
        return False, bad
    request = {k: a[k] for k in ("action", "target", "text") if k in a}
    try:
        return ask_window(system.browser_address(Path(g)), request)
    except (FileNotFoundError, ConnectionRefusedError):
        return False, "The ai_sloth window is not open for this task, so its browser cannot be used: ask the user."
    except (OSError, ValueError) as e:
        return False, f"The browser did not answer the {a['action']} request: {e}"
