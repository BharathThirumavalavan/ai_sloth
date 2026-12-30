#!/usr/bin/env python3
import json
import os
import select
import socket
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp())
HERE = Path(__file__).resolve().parent
FAKE_TERMINAL = f"""import json, os, socket, sys
if sys.argv[1] in ("kill", "rm"):
    socket.create_connection(("127.0.0.1", int(os.environ["REMOVED_PORT"]))).sendall(sys.argv[1].encode())
elif sys.argv[1] == "run":
    with open({str(T / 'run.json')!r}, "w", encoding="utf-8") as out:
        json.dump({{"words": sys.argv[1:], "env": dict(os.environ)}}, out)
"""
(T / "hc.py").write_text(FAKE_TERMINAL)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), HC=str(T / "hc.py"), SHARED_SPACE_ROOT=str(T / "spaces"),
                  AI_SLOTH_CLAUDE_HOME=str(T / "claude"), CLAUDE_USER_SETTINGS=str(T / "user.json"),
                  CLAUDE_PROJECTS=str(T / "projects"), PYTHONUTF8="1")
sys.path.insert(0, str(HERE))
import app_paths

app_paths.prepare()
import activity
import background_jobs
import claude_program
import launch_session
import session_permissions
import session_terminal
import system
from task_record import TaskRecord

passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def put_shim(name: str, last_line: str) -> Path:
    shim = T / "npm" / name
    shim.parent.mkdir(exist_ok=True)
    shim.write_text(f"@ECHO off\nGOTO start\n:start\nCALL :find_dp0\n{last_line}\n")
    return shim


def check_program() -> None:
    script = put_shim("a.cmd", r'endLocal & title x & "%_prog%"  "%dp0%\node_modules\claude\cli.js" %*')
    native = put_shim("b.cmd", r'"%dp0%\node_modules\claude\bin\claude.exe"   %*')
    other = put_shim("c.cmd", r'call "C:\tools\claude.exe" %*')
    with mock.patch("shutil.which", return_value="node"):
        words = claude_program.shim_words(script)
    ok("npm's claude.cmd is looked through: node and its script, so no argument passes cmd.exe",
       words == ["node", str(T / "npm/node_modules/claude/cli.js")])
    ok("a claude.cmd around a program gives that program",
       claude_program.shim_words(native) == [str(T / "npm/node_modules/claude/bin/claude.exe")])
    ok("any other .cmd file is run by cmd /c", claude_program.shim_words(other) == ["cmd", "/c", str(other)])
    ok("claude is started by its name where programs are found that way",
       system.WINDOWS or claude_program.claude_words() == ["claude"])


def new_task() -> TaskRecord:
    task = TaskRecord("sloth-w")
    task.folder.mkdir(parents=True)
    task.change(lambda record: record.update(
        front="ai_sloth", cwd={"coordinator": str(T), "chat1": str(T)}, sessions={"chat1": "11111111"},
        agents={"chat1": {"helper": True, "step": "implement", "label": "Build", "handoff": str(T / "h.md")}}))
    return task


def check_windows_session(task: TaskRecord) -> None:
    with mock.patch.object(system, "WINDOWS", True):
        hooks = session_permissions.our_hooks(task, "chat1")
        env = launch_session.session_environment(task, {})
    every = [hook for entries in hooks.values() for entry in entries for hook in entry["hooks"]]
    ok("on Windows each of our hooks runs in bash, and the session has no PowerShell tool",
       len(every) == 10 and all(hook["shell"] == "bash" for hook in every)
       and env["CLAUDE_CODE_USE_POWERSHELL_TOOL"] == "0")


def check_launch(task: TaskRecord) -> None:
    (T / "user.json").write_text(json.dumps({"hooks": {"Stop": [{"hooks": []}]}, "permissions": {"deny": ["Bash(x)"]}}))
    with mock.patch.object(launch_session, "claude_words",return_value=["claude"]):
        launch_session.launch(task, "chat1", "again")
    ran = json.loads((T / "run.json").read_text(encoding="utf-8"))
    words = ran["words"]
    settings = json.loads(words[words.index("--settings") + 1])
    ok("a session starts with its settings: the guard, may-change-code, the user's own hooks and deny rules",
       "Bash(x)" in settings["permissions"]["deny"] and settings["hooks"]["Stop"][-1] == {"hooks": []}
       and settings["hooks"]["PreToolUse"][0]["hooks"][0]["command"].endswith("group.sh build"))
    ok("a session follows the newest rules after a restart, and hears about its guidelines when its chat is shortened",
       words[words.index("--system-prompt-snapshot") + 1] == "off" and settings["hooks"]["SessionStart"][0]["matcher"] == "compact"
       and settings["hooks"]["SessionStart"][0]["hooks"][0]["command"].endswith("chat1"))
    ok("our hook commands start Python in UTF-8 mode", all(" -X utf8 " in hook["command"] for hook in
                                                         settings["hooks"]["PreToolUse"][0]["hooks"]))
    tasks = json.loads((T / "work-modes.json").read_text(encoding="utf-8"))["tasks"]
    ok("the task's working mode is settled when its session starts", tasks["sloth-w"]["mode"] == "careful")
    ok("the tool server is named for the session, and waits for the user's answers",
       json.loads((task.folder / "prompts/mcp-chat1.json").read_text())["mcpServers"]["notepad"]["args"][-2:]
       == ["sloth-w", "chat1"] and ran["env"]["MCP_TOOL_TIMEOUT"] == "86400000")


def check_lost_work(task: TaskRecord) -> None:
    for role in ("chat1", "chat2"):
        job = {"id": f"b-{role}", "what": "Window tests"}
        background_jobs.add(task.folder, role, job, None)
        activity.update(task.folder, role, f"{role}/{job['id']}", job["what"], job=job)
    with mock.patch.object(launch_session, "claude_words", return_value=["claude"]):
        launch_session.launch(task, "chat1", "again")
    states = {row["agent"]: row["state"] for row in activity.board(task.folder)}
    left = json.loads((task.folder / background_jobs.OPEN_JOBS).read_text(encoding="utf-8"))
    ok("a session started again after the computer went off no longer shows what it ran before; other sessions keep theirs",
       states["chat1/b-chat1"] == "closed" and states["chat2/b-chat2"] == "working" and list(left) == ["b-chat2"])


def check_end_from_inside() -> None:
    with socket.create_server(("127.0.0.1", 0)) as server:
        os.environ["REMOVED_PORT"] = str(server.getsockname()[1])
        caller = [sys.executable, "-X", "utf8", "-c", "import session_terminal; session_terminal.end_terminal('t-1')"]
        subprocess.run(caller, cwd=HERE, env={**os.environ, "CLAUDECODE": "1"}, check=True, capture_output=True,
                       timeout=20)
        os.environ.pop("CLAUDECODE", None)
        server.settimeout(20)
        told = [server.accept()[0].makefile("rb").read() for _ in ("kill", "rm")]
        session_terminal.end_terminal("t-1")
        waiting = bool(select.select([server], [], [], 0)[0])
    ok("a session that ends itself is removed by a process of its own, after its command returned",
       told == [b"kill", b"rm"])
    ok("ended from the window, the terminal is gone before the command returns", waiting)


check_program()
TASK = new_task()
check_windows_session(TASK)
check_launch(TASK)
check_lost_work(TASK)
check_end_from_inside()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
