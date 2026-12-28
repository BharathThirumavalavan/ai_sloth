#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import browser_tool
import db
import notepad_mcp
import steps
import system

T = Path(tempfile.mkdtemp()).resolve()
WINDOW = """const [address, reply] = process.argv.slice(1);
const server = require('net').createServer((c) => {
  let asked = '';
  c.on('data', (part) => {
    asked += part;
    if (!asked.endsWith('\\n')) return;
    process.stdout.write(asked);
    c.end(reply + '\\n');
    server.close();
  });
});
server.listen(address, () => console.log('up'));
setTimeout(() => process.exit(1), 60000).unref();"""
failed = []
passed = []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def ask_fake_window(reply: dict, request: dict) -> tuple:
    command = [shutil.which("node"), "-e", WINDOW, system.browser_address(T), json.dumps(reply)]
    with subprocess.Popen(command, stdout=subprocess.PIPE, encoding="utf-8") as window:
        window.stdout.readline()
        said = browser_tool.run(T, request)
        return said, window.stdout.read()


ok("B1 an unknown action is refused before the window is asked",
   browser_tool.run(T, {"action": "scroll"}) == (False, f"action is one of {', '.join(browser_tool.ACTIONS)}."))
ok("B2 open, click and type need a target; type needs its text",
   not browser_tool.run(T, {"action": "open"})[0] and not browser_tool.run(T, {"action": "type", "target": "Name"})[0])
good, said = browser_tool.run(T, {"action": "read"})
ok("B3 with no window open for the task, the session is told to ask the user",
   not good and "window is not open" in said)
reply, heard = ask_fake_window({"ok": True, "text": "Clicked Greet."}, {"action": "click", "target": "Greet", "extra": "dropped"})
ok("B4 the request goes to the task's window as one line and its answer comes back",
   reply == (True, "Clicked Greet.") and [json.loads(line) for line in heard.splitlines()] == [{"action": "click", "target": "Greet"}])
reply, _ = ask_fake_window({"ok": False, "text": "Nothing on x matches y."}, {"action": "click", "target": "y"})
ok("B5 the window's refusal is passed on as an error", reply == (False, "Nothing on x matches y."))

os.environ["SHARED_SPACE_ROOT"] = str(T)
(T / "task").mkdir()
(T / "task" / "group.json").write_text(json.dumps({"agents": {"step3": {"helper": True, "step": "test"}, "step4": {"helper": True, "step": "implement"}}}))


def listed(role: str) -> set:
    return {t["name"] for t in notepad_mcp.answer("group.sh", "task", role, {"method": "tools/list"})["tools"]}


def called(role: str, tool: str) -> dict:
    ask = {"method": "tools/call", "params": {"name": tool, "arguments": {}}}
    return notepad_mcp.answer("group.sh", "task", role, ask)


with_session = {k for k, s in steps.load()[0].items() if s.get("kind") != "app"}
ok("S1 every session type lists browser and its session is offered it",
   with_session and all("browser" in steps.load()[0][k]["app_tools"] for k in with_session)
   and "browser" in listed("step3") and "browser" in listed("step4"))
ok("S2 a step whose file does not list a tool cannot call it",
   called("step4", "plan_card")["isError"] and "does not list plan_card" in called("step4", "plan_card")["content"][0]["text"])
ok("S3 tools outside the spec's list stay offered to every step", "show_file" in listed("step4") and "lint_run" in listed("step4"))
ok("S4 a step session's harness tools are its step file's, plus Bash always and Skill when it names skills",
   steps.harness_tools({"tools": ["Read"], "skills": ["handoff"]}) == ["Read", "Bash", "Skill"]
   and steps.harness_tools({"tools": ["Read"]}) == ["Read", "Bash"])

print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
