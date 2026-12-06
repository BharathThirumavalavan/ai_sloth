#!/usr/bin/env python3
import json
import os
import socket
import sys
import tempfile
import threading
from pathlib import Path

import browser_tool
import db
import notepad_mcp
import steps

T = Path(tempfile.mkdtemp())
failed = []
passed = []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def fake_window(where: Path, reply: dict, heard: list) -> threading.Thread:
    where.unlink(missing_ok=True)
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(str(where))
    server.listen(1)

    def answer_once() -> None:
        conn, _ = server.accept()
        with conn:
            heard.append(json.loads(conn.makefile("r", encoding="utf-8").readline()))
            conn.sendall((json.dumps(reply) + "\n").encode())
        server.close()
    worker = threading.Thread(target=answer_once)
    worker.start()
    return worker


ok("B1 an unknown action is refused before the window is asked",
   browser_tool.run(T, {"action": "scroll"}) == (False, f"action is one of {', '.join(browser_tool.ACTIONS)}."))
ok("B2 open, click and type need a target; type needs its text",
   not browser_tool.run(T, {"action": "open"})[0] and not browser_tool.run(T, {"action": "type", "target": "Name"})[0])
good, said = browser_tool.run(T, {"action": "read"})
ok("B3 with no window open for the task, the session is told to ask the user",
   not good and "window is not open" in said)
heard = []
worker = fake_window(T / "browser.sock", {"ok": True, "text": "Clicked Greet."}, heard)
reply = browser_tool.run(T, {"action": "click", "target": "Greet", "extra": "dropped"})
worker.join()
ok("B4 the request goes to the task's window as one line and its answer comes back",
   reply == (True, "Clicked Greet.") and heard == [{"action": "click", "target": "Greet"}])
worker = fake_window(T / "browser.sock", {"ok": False, "text": "Nothing on x matches y."}, [])
reply = browser_tool.run(T, {"action": "click", "target": "y"})
worker.join()
ok("B5 the window's refusal is passed on as an error", reply == (False, "Nothing on x matches y."))

os.environ["SHARED_SPACE_ROOT"] = str(T)
(T / "task").mkdir()
(T / "task" / "group.json").write_text(json.dumps({"agents": {"step3": {"step": "test"}, "step4": {"step": "implement"}}}))
db.APP_DB = T / "app.db"
db.start_step(T / "task", "step3", "test", 3, "s-3", "tester")
db.start_step(T / "task", "step4", "implement", 4, "s-4", "builder")


def listed(role: str) -> set:
    return {t["name"] for t in notepad_mcp.answer("group.sh", "task", role, {"method": "tools/list"})["tools"]}


def called(role: str, tool: str) -> dict:
    ask = {"method": "tools/call", "params": {"name": tool, "arguments": {}}}
    return notepad_mcp.answer("group.sh", "task", role, ask)


with_session = {k for k, s in steps.load()[0].items() if s.get("kind") != "app"}
ok("S1 every step with a session lists browser and its session is offered it, as is a session that is no step",
   with_session and all("browser" in steps.load()[0][k]["app_tools"] for k in with_session)
   and "browser" in listed("step3") and "browser" in listed("step4") and "browser" in listed("coordinator"))
ok("S2 a step whose file does not list a tool cannot call it",
   called("step4", "plan_card")["isError"] and "does not list plan_card" in called("step4", "plan_card")["content"][0]["text"])
ok("S3 tools outside the spec's list stay offered to every step", "say" in listed("step4") and "lint_run" in listed("step4"))
ok("S4 a step session's harness tools are its step file's, plus Skill when it names skills",
   steps.harness_tools({"tools": ["Read"], "skills": ["handoff"]}) == ["Read", "Skill"]
   and steps.harness_tools({"tools": ["Read"]}) == ["Read"])

print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
