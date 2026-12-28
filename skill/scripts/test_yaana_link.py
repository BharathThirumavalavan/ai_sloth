#!/usr/bin/env python3
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path
from unittest import mock

import app_paths
import yaana_link
import launch_session
import settings
from task_record import TaskRecord

T = Path(tempfile.mkdtemp()).resolve()
YAANA = T / "yaana"
FAKE_TERMINAL = f"""import json, sys
if sys.argv[1] == "run":
    with open({str(T / 'run.json')!r}, "w", encoding="utf-8") as out:
        json.dump(sys.argv[1:], out)
"""
FAKE_YAANA = """import json, sys, time
how = open(__file__ + ".how").read()
if how == "slow":
    time.sleep(60)
if how == "crash":
    sys.exit("broken")
said = {"garbage": "not json", "list": "[]", "number": '{"text": 3}', "huge": json.dumps({"text": "x" * 30000}),
        "deep": "[" * 100000, "empty": '{"text": ""}'}
print(said.get(how) or json.dumps({"text": "## About you\\n\\n- Likes short replies \\u2713"}, ensure_ascii=False))
"""
(T / "hc.py").write_text(FAKE_TERMINAL)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "settings/config.json"), YAANA_HOME=str(YAANA), HC=str(T / "hc.py"),
                  SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"),
                  CLAUDE_USER_SETTINGS=str(T / "user.json"), CLAUDE_PROJECTS=str(T / "projects"), PYTHONUTF8="1")
settings.CONFIG = T / "settings/config.json"
app_paths.prepare()

passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def new_task() -> TaskRecord:
    task = TaskRecord("sloth-w")
    task.folder.mkdir(parents=True)
    task.change(lambda record: record.update(
        front="ai_sloth", cwd={"coordinator": str(T), "chat1": str(T)}, sessions={"chat1": "11111111"},
        agents={"chat1": {"helper": True, "step": "implement", "label": "Build", "handoff": str(T / "h.md")}}))
    return task


def install(how: str) -> None:
    YAANA.mkdir(exist_ok=True)
    (YAANA / "yaana.py").write_text(FAKE_YAANA)
    (YAANA / "yaana.py.how").write_text(how)
    command = [sys.executable, str(YAANA / "yaana.py")]
    (YAANA / "app.json").write_text(json.dumps({"command": command, "version": 1}))


def start(task: TaskRecord) -> dict:
    (T / "run.json").unlink(missing_ok=True)
    with mock.patch.object(launch_session, "claude_words", return_value=["claude"]):
        launch_session.launch(task, "chat1", "again")
    words = json.loads((T / "run.json").read_text(encoding="utf-8"))
    return {"prompt": (task.folder / "prompts/chat1.md").read_text(encoding="utf-8"),
            "servers": json.loads((task.folder / "prompts/mcp-chat1.json").read_text(encoding="utf-8"))["mcpServers"],
            "allow": json.loads(words[words.index("--settings") + 1])["permissions"]["allow"], "first": words[-1]}


def refused(on: object) -> str:
    try:
        yaana_link.switch(on)
    except settings.Wrong as e:
        return str(e)
    return ""


def check_off(task: TaskRecord) -> dict:
    plain = start(task)
    ok("without Yaana a session starts, and its first message says the working mode",
       "Working mode: Hands on" in plain["first"] and list(plain["servers"]) == ["notepad"])
    ok("not installed: status says so, and it cannot be turned on",
       yaana_link.status() == {"found": False, "on": False, "problem": yaana_link.NOT_INSTALLED}
       and refused(True) == yaana_link.NOT_INSTALLED and not settings.CONFIG.exists())
    install("works")
    ok("installed but never turned on: it stays off, and the session is the same",
       yaana_link.status() == {"found": True, "on": False, "problem": None} and start(task) == plain)
    return plain


def check_works(task: TaskRecord, plain: dict) -> None:
    settings.CONFIG.parent.mkdir(exist_ok=True)
    settings.CONFIG.write_text(json.dumps({"session_command": "claude"}))
    said = yaana_link.switch(True)
    ok("turning it on keeps the other settings", "is on" in said and json.loads(settings.CONFIG.read_text())
       == {"session_command": "claude", "yaana": True})
    on = start(task)
    ok("on: its text and how to show its use are added to the prompt, once, and nothing else changes",
       on["prompt"] == plain["prompt"] + "\n## About you\n\n- Likes short replies ✓\n" + yaana_link.SHOW_ITS_USE)
    ok("on: its tool server is added, for the session's folder, and its tools need no permission card",
       on["servers"]["yaana"]["args"] == [str(YAANA / "yaana.py"), "mcp", "--folder", str(T), "--no-instructions"]
       and on["servers"]["yaana"]["env"]["YAANA_HOME"] == str(YAANA) and "mcp__yaana" in on["allow"])
    install("empty")
    ok("nothing confirmed yet: the prompt is as without Yaana", start(task)["prompt"] == plain["prompt"])


def check_failures(task: TaskRecord, plain: dict) -> None:
    for how in ("slow", "crash", "garbage", "list", "number", "huge", "deep"):
        install(how)
        began = time.monotonic()
        seen = start(task)
        took = time.monotonic() - began
        ok(f"{how}: the session starts as without Yaana and tools, and the window can say what is wrong",
           seen == plain and bool(yaana_link.status()["problem"]) and took < 30)
    install("works")
    start(task)
    ok("once it works again the problem is gone", yaana_link.status() == {"found": True, "on": True, "problem": None})
    install("crash")
    ok("turning on a broken one says it does not work yet", "does not work yet" in yaana_link.switch(True))
    install("works")


def check_lost(task: TaskRecord, plain: dict) -> None:
    for text in ("{broken", "[" * 100000, '{"command": ["a\\u0000b"]}', "[]", '{"command": "x"}',
                 json.dumps({"command": [sys.executable, str(T / "gone.py")]})):
        (YAANA / "app.json").write_text(text)
        ok(f"an app.json that leads nowhere: the session is as without Yaana: {text[:16]}",
           start(task) == plain and "setup again" in str(yaana_link.status()["problem"]))
    shutil.rmtree(YAANA)
    ok("removed while on: the session is as without Yaana, and status says it is not installed", start(task) == plain
       and yaana_link.status() == {"found": False, "on": True, "problem": yaana_link.NOT_INSTALLED})
    install("works")
    ok("turned off again: the session is as without Yaana",
       "is off" in yaana_link.switch(False) and start(task) == plain)
    ok("only on or off is taken", bool(refused("yes")))


TASK = new_task()
PLAIN = check_off(TASK)
check_works(TASK, PLAIN)
check_failures(TASK, PLAIN)
check_lost(TASK, PLAIN)
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
