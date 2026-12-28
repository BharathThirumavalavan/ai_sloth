#!/usr/bin/env python3
import importlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import portable

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-requests-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
portable.limit_run()
ISSUE = "sloth-quiet"
GROUP = D / ISSUE
passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


GROUP.mkdir()
sys.path.insert(0, str(HERE.parent))
code = importlib.import_module("bridge")
check("every panel command exists", code.PANEL_COMMANDS - code.COMMANDS.keys(), set())
chat_answered, waited = threading.Event(), []


def answer(req: dict) -> None:
    if req["cmd"] == "state":
        chat_answered.set()
    else:
        waited.append(chat_answered.wait(10))


code.hand_out([json.dumps({"cmd": cmd}) for cmd in ["search"] * 6 + ["state"]], answer)
check("the chat's request is answered while every panel worker is busy", waited, [True] * 6)
SESSION = {"agents": {"chat1": {"helper": True, "label": "Build"}}, "cwd": {"chat1": str(D)}}
(GROUP / "group.json").write_text(json.dumps(SESSION))
(D / "states.json").write_text(json.dumps({"chat1": "idle"}))
env = {**os.environ, "HC": str(HERE / "fake_hc.py"), "FAKE_HC_DIR": str(D),
       "CLAUDE_GROUP_CONFIG": str(D / "config.json"), "CLAUDE_GROUP_HC_TIMEOUT": "8"}
with subprocess.Popen([sys.executable, "-X", "utf8", str(HERE.parent / "bridge.py"), ISSUE, str(GROUP)], env=env,
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8") as bridge:

    def ask(cmd: str) -> tuple[dict, float]:
        started = time.monotonic()
        bridge.stdin.write(json.dumps({"id": 1, "cmd": cmd, "args": {}}) + "\n")
        bridge.stdin.flush()
        return json.loads(bridge.stdout.readline())["result"], time.monotonic() - started

    ask("state")
    team, took = ask("team")
    check("one request in a quiet window is answered without waiting for the next", took < 6, True)
    check("the answer lists the session the started program reported", [c["state"] for c in team["chats"]], ["idle"])
    bridge.stdin.close()
    check("closing the requests ends the program", bridge.wait(timeout=30), 0)

portable.remove(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
