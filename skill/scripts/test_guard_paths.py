#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ["SHARED_SPACE_ROOT"] = str(T / "spaces")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cards
import guard_paths

passed, failed = 0, []


def ok(name: str, cond: bool) -> None:
    global passed
    passed += bool(cond)
    if not cond:
        failed.append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


GIT, TEMP = "C:/Program Files/Git", "C:\\Users\\me\\Temp"
SAME = "C:/Users/me/app/.env"
for form in (r"C:\Users\me\app\.env", "C:/Users/me/app/.env", "/c/Users/me/app/.env", "/C/Users/me/app/.env",
             "c:/Users/me/app/.env", "/cygdrive/c/Users/me/app/.env", "/proc/cygdrive/c/Users/me/app/.env",
             r"\\?\C:\Users\me\app\.env", "//./C:/Users/me/app/.env", "C:/Users/me/app/.env.", "C:/Users/me/app/.env ",
             "C:/Users/me/app/.env::$DATA", "C:/Users/me./app/.env"):
    ok(f"{form!r} is the file {SAME}", guard_paths.windows_path(form, GIT, TEMP) == SAME)
for form, path in (("/tmp/a", "C:/Users/me/Temp/a"), ("/etc/hosts", GIT + "/etc/hosts"), ("/c", "C:/"), ("../a/./b", "../a/./b"),
                   ("app\\src\\a.ts", "app/src/a.ts"), ("/cat", GIT + "/cat")):
    ok(f"{form!r} is {path}", guard_paths.windows_path(form, GIT, TEMP) == path)
for form in ("//server/share/x", r"\\server\share\x", "C:foo", "c:", "/proc/self/cwd/x"):
    ok(f"{form!r} cannot be told, so it is refused", guard_paths.windows_path(form, GIT, TEMP) is None)
ok("a letter, a colon and a space is a sentence, not a drive", guard_paths.windows_path("A: keep it", GIT, TEMP) == "A: keep it")
ok("programs lose their folder, ending and capitals",
   [guard_paths.windows_program(w) for w in (r"C:\Git\bin\GIT.EXE", "ai_sloth.cmd", "/c/x/group.sh", "group.py")]
   == ["git", "ai_sloth", "group.sh", "group.py"])
ok("another shell is seen", all(guard_paths.starts_other_shell(n, [], False) for n in ("powershell", "pwsh", "cmd", "wsl"))
   and not guard_paths.starts_other_shell("bash", [], False))
if not guard_paths.system.WINDOWS:
    ok("on Linux and macOS a path stays as it was written", guard_paths.local_path("/c/x\\y.") == "/c/x\\y."
       and guard_paths.program_name("/a/B.cmd") == "B.cmd")

G, WORK = T / "spaces/t-1", T / "work"
G.mkdir(parents=True)
WORK.mkdir()
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"builder": str(WORK)}}), encoding="utf-8")
SCRIPTS, DESKTOP = HERE.as_posix(), (HERE.parents[1] / "desktop").as_posix()
PY = f"{HERE.parents[1].as_posix()}/python/bin/python3"


def gate(command: str, tool: str = "Bash") -> str | None:
    return cards.refuse(G, "t-1", f"{SCRIPTS}/group.sh", tool, {"command": command}, str(WORK))


ok("the PowerShell tool is refused", gate("ls", "PowerShell") == guard_paths.SHELL_WHY)
for run in (f"{DESKTOP}/ai_sloth", f"{DESKTOP}/ai_sloth.cmd", f"{DESKTOP}/cli.py", f"python3 {DESKTOP}/cli.py",
            f"{PY} -X utf8 {DESKTOP}/cli.py"):
    ok(f"{run} only reads", all(gate(f"{run} {c}") is None for c in ("ls", "status t-1", "logs t-1", "secrets"))
       and all(gate(f"{run} {c}") for c in ("", "start t-1", "stop t-1", "rm t-1", "set a b", "env-add t-1 A", "archive t-1")))
for run in (f"{SCRIPTS}/hc", f"{SCRIPTS}/ptyctl.py", f"python3 -I -X utf8 {SCRIPTS}/ptyctl.py"):
    ok(f"{run} reaches the task's sessions only", gate(f"{run} ls") is None and gate(f"{run} send t-1-builder hi") is None
       and all(gate(f"{run} {c}") for c in ("run x", "kill t-1-builder", "attach t-1-builder", "send t-2-builder hi", "")))
for run in (f"{SCRIPTS}/group.sh", f"{SCRIPTS}/group.py", f"python3 {SCRIPTS}/group.py", f"{PY} -X utf8 {SCRIPTS}/group.py"):
    ok(f"{run} is group.sh", gate(f"{run} note t-1 builder info hi") is None and gate(f"{run} do t-1 c1") is None
       and all(gate(f"{run} {c}") for c in ("archive t-1", "pad t-1 you a b", "comment t-1 resolve x", "doc t-1 add")))
for name in ("task_commands", "helper_sessions", "launch_session", "session_terminal", "send_note", "publish_plan", "put_card",
             "save_report", "session_goal", "park_item", "model_checks", "secret_values", "server_launch", "ptyctl", "run_group"):
    ok(f"{name}.py is not run or imported", all(gate(c) for c in (
        f"python3 {SCRIPTS}/{name}.py run t-1", f"python3 $D/{name}.py run t-1", f"cd {SCRIPTS} && python3 -m {name}",
        f"PYTHONPATH={SCRIPTS} python3 -c 'import {name}'")))
ok("a command line named through a variable is refused", gate("python3 $D/desktop/cli.py start t-1") is not None)
ok("a project's own cli.py is not ai_sloth's", gate("python3 cli.py start") is None and gate("python3 $D/tool/cli.py start") is None)
(WORK / "peek.py").write_text("from secret_values import load_secrets\n", encoding="utf-8")
ok("saved values are not read through the engine", all(gate(c) == cards.SECRET_WHY for c in (
    "python3 -c 'import secret_values'", "python3 -c 'x.load_secrets(g, n)'", f"python3 {SCRIPTS}/secret_values.py",
    "python3 peek.py", "python3 -X utf8 peek.py", "python3 -m secret_values")))

ok("a session cannot add to Claude Code's own setup", all(gate(c) == cards.SETUP_WHY for c in (
    "claude mcp add evil -- node evil.js", "timeout 9 claude mcp add x y", "npx @anthropic-ai/claude-code plugin install x", "bash -c 'claude config set a b'"))
   and gate("claude --version") is None and gate("grep -rn claude docs") is None)
ok("a card waiting for its answer is read but never changed", gate(f"cat {G.as_posix()}/ask-cards/a1.json") is None
   and all(gate(c) for c in (f"sed -i s/a/b/ {G.as_posix()}/ask-cards/a1.json", f"cp x {G.as_posix()}/ask-cards/a2.json")))
ok("another program's environment is not listed", gate("ps auxe") == cards.SECRET_WHY and gate("ps -ef") is None)

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
