import json
import os
import re
import select
import shutil
import socket
import subprocess
import sys
import tempfile
import traceback
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, suppress
from pathlib import Path

import system

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS, DESKTOP = ROOT / "skill/scripts", ROOT / "desktop"
GROUP_SH, SCRIPTS_TEXT = str(SCRIPTS / "group.sh"), system.shell_path(SCRIPTS)
T = Path(tempfile.mkdtemp(prefix="ai_sloth-test-")).resolve()
SPACES, CONFIG, PROJECTS, USER_SETTINGS = T / "spaces", T / "config.json", T / "claude/projects", T / "user-settings.json"
PLAIN, SLOTH, SECOND = "tdemo", "sloth-pla-2154-fix", "sloth-pla-9"
PLAIN_GROUP, SLOTH_GROUP, SECOND_GROUP = SPACES / PLAIN, SPACES / SLOTH, SPACES / SECOND
SLOTH_WORK, SECOND_WORK = T / "work/pla-2154-fix", T / "work/second"
NAMES = ("chat1", "chat2", "chat3")
LONGEST_RUN = 300
passed, failed, skipped = [], [], []
N1 = ("**Job links in reminder emails: tested**\n**What happened:**\n- The fix is tested: 4 of 4 cases pass.\n"
      "**Nothing needed**")
PLAN = ("**What I understood:** Reminder emails should name the booked technician.\n"
        "**Main issue or side work:** Main issue.\n**Side effects:** Text reminders change too.\n"
        "**Rules:** Local edits only after your yes.\n| What changes | Why | Side effect |\n|---|---|---|\n"
        "| The shared reminder code | It picks the wrong technician | Texts change |\n")

TERMINAL = """import json, os, sys
from pathlib import Path
state, command, args = Path(os.environ["HC_STATE"]), sys.argv[1], sys.argv[2:]
live, started = state / "live", state / "started"
def after(flag): return args[args.index(flag) + 1] if flag in args else ""
def write(path, value): path.write_text(json.dumps(value), encoding="utf-8")
if command == "run":
    write(live / after("--name"), after("--cwd"))
    write(started / after("--name"), {"args": args, "env": dict(os.environ)})
elif command == "get":
    if not (live / args[0]).exists(): sys.exit(1)
    folder = json.loads((live / args[0]).read_text(encoding="utf-8"))
    print(json.dumps({"state": "live", "cwd": folder, "address": "addr-" + args[0]}))
elif command == "send":
    with (state / "sent").open("a", encoding="utf-8") as sent: sent.write("\\t".join(args[:2]) + "\\n")
elif command in ("kill", "rm"): (live / args[0]).unlink(missing_ok=True)
elif command == "read": print("screen of", args[0])
elif command == "attach": print("attached", args[0])
elif command == "ls":
    shown = [f.name for f in live.iterdir()
             if after("--label") in json.loads((started / f.name).read_text(encoding="utf-8"))["args"] + [""]]
    facts = {"state": "live", "agent": "claude-code", "status": "done"}
    print(json.dumps({"terminals": [{"name": name, **facts} for name in shown]}))
"""
CHECK = """import json, os, sys, time
from pathlib import Path
state = Path(os.environ["CHECK_STATE"])
(state / "args.json").write_text(json.dumps(sys.argv[1:]), encoding="utf-8")
time.sleep(float(os.environ.get("CHECK_SECONDS", "0")))
print(os.environ.get("CHECK_ANSWER") or '{"unknown_terms": [], "stands_alone": true, "missing": ""}')
"""
# Every Python the engine starts loads this file: a test sees the check after a note end, and GitHub is never called.
SITE = """import io, json, os, socket, sys, urllib.request, urllib.response
if "CHECKER_PORT" in os.environ and "model_checks.py" in " ".join(sys.orig_argv):
    open_until_exit = socket.create_connection(("127.0.0.1", int(os.environ["CHECKER_PORT"])))
if "GITHUB_LOG" in os.environ:
    class GitHub(urllib.request.HTTPSHandler):
        def https_open(self, request):
            with open(os.environ["GITHUB_LOG"], "a", encoding="utf-8") as log:
                log.write(json.dumps([request.get_method(), request.full_url, json.loads(request.data)]) + "\\n")
            link = json.dumps({"html_url": "https://github.com/o/r/pull/7"}).encode()
            answer = urllib.response.addinfourl(io.BytesIO(link), {}, request.full_url, 201)
            answer.msg = "Created"
            return answer
    urllib.request.install_opener(urllib.request.build_opener(GitHub))
"""
SETTINGS_OF_THE_USER = {
    "model": "opus",
    "permissions": {"allow": ["Bash(ls*)"], "deny": ["Bash(git clean *)", "Bash(git push --force*)",
                                                     "Bash(git push -f*)", "Bash(git reset --hard*)"]},
    "hooks": {
        "SessionStart": [{"matcher": "startup|resume|clear", "hooks": [
            {"type": "command", "command": "node /stand-in/session-check.mjs", "timeout": 15}]}],
        "UserPromptSubmit": [{"hooks": [
            {"type": "command", "command": "python3 /stand-in/readable.py prompt", "timeout": 10}]}],
        "Stop": [{"hooks": [{"type": "command", "command": "python3 /stand-in/readable.py stop", "timeout": 10}]}],
        "PreToolUse": [
            {"matcher": "Bash|Read|Grep|Glob|Edit|MultiEdit|Write|NotebookEdit|mcp__serena__.*", "hooks": [
                {"type": "command", "command": "python3 /stand-in/secret-guard.py", "timeout": 10}]},
            {"matcher": "Edit|MultiEdit|Write|NotebookEdit", "hooks": [
                {"type": "command", "command": "python3 /stand-in/readable.py editgate", "timeout": 10}]}]}}


@contextmanager
def case(name: str) -> Iterator[None]:
    try:
        yield
    except (AssertionError, AttributeError, LookupError, OSError, TypeError, ValueError, subprocess.SubprocessError):
        failed.append(name)
        print(f"FAIL {name}\n{traceback.format_exc()}", flush=True)
    else:
        passed.append(name)
        print(f"ok   {name}", flush=True)


def skip(name: str, why: str) -> None:
    skipped.append(name)
    print(f"skipped ({why}): {name}", flush=True)


def write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    return path


def write_json(path: Path, value: object) -> Path:
    return write(path, json.dumps(value, ensure_ascii=False))


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def read_json(path: Path) -> dict:
    return json.loads(read(path))


def rows(path: Path) -> list[dict]:
    return [json.loads(line) for line in read(path).splitlines()] if path.exists() else []


SIGNED_IN = "import json, sys\nif sys.argv[1:] == ['auth', 'status']:\n    print(json.dumps({'loggedIn': True}))\n"


def put_program(path: Path, code: str) -> Path:
    write(path, f"#!{os.environ['AI_SLOTH_PY']}\n{code}").chmod(0o755)
    return path


def put_on_path(folder: Path, name: str, code: str) -> None:
    if system.WINDOWS:
        put_program(folder / f"{name}.py", code)
        write(folder / f"{name}.cmd", f'@"{os.environ["AI_SLOTH_PY"]}" -X utf8 "%~dp0{name}.py" %*\n')
    else:
        put_program(folder / name, code)


def path_without(program: str) -> str:
    folders = os.environ["PATH"].split(os.pathsep)
    return os.pathsep.join(f for f in folders if not shutil.which(program, path=f))


def run(words: list[str], *, cwd: Path = T, env: dict | None = None, stdin: str = "") -> subprocess.CompletedProcess:
    whole = {name: value for name, value in {**os.environ, **(env or {})}.items() if value is not None}
    return subprocess.run(words, cwd=cwd, env=whole, input=stdin, capture_output=True, encoding="utf-8",
                          errors="replace", timeout=LONGEST_RUN, check=False)


def group(*args: str, env: dict | None = None) -> subprocess.CompletedProcess:
    return run(system.script_command(SCRIPTS / "group.py", *args), env=env)


def app(*args: str, cwd: Path = T, env: dict | None = None) -> subprocess.CompletedProcess:
    return run(system.script_command(DESKTOP / "cli.py", *args), cwd=cwd, env=env)


def said(done: subprocess.CompletedProcess) -> str:
    return done.stdout + done.stderr


def note(*args: str, issue: str = PLAIN, env: dict | None = None) -> str:
    return said(group("note", issue, *args, env=env))


def live() -> list[str]:
    return sorted(f.name for f in (T / "hc/live").iterdir())


def args_of(terminal: str) -> list[str]:
    return read_json(T / "hc/started" / terminal)["args"]


def env_of(terminal: str) -> dict:
    return read_json(T / "hc/started" / terminal)["env"]


def settings_of(terminal: str) -> dict:
    args = args_of(terminal)
    return json.loads(args[args.index("--settings") + 1])


def hook_commands(terminal: str, event: str) -> list[str]:
    return [hook["command"] for entry in settings_of(terminal)["hooks"].get(event, []) for hook in entry["hooks"]]


def prompt_of(folder: Path, name: str) -> str:
    return read(folder / "prompts" / f"{name}.md")


def missing(text: str, *patterns: str) -> list[str]:
    return [p for p in patterns if not re.search(p, text, re.MULTILINE)]


def git(repo: Path, *args: str) -> str:
    done = run(["git", "-C", str(repo), "-c", "user.name=test", "-c", "user.email=test@example.com", *args])
    if done.returncode:
        raise OSError(f"git {' '.join(args)}: {said(done)}")
    return done.stdout.rstrip("\n")


def start_three(issue: str) -> None:
    for session in (("opus", "high", "plan"), ("opus", "medium", "implement"), ("sonnet", "medium", "test")):
        group("helper", issue, "new", *session)


def make_plain_task() -> subprocess.CompletedProcess:
    work = T / "root/worktree/tdemo"
    (work / "api").mkdir(parents=True)
    git(work / "api", "init", "-q", "-b", "main")
    git(work / "api", "commit", "-q", "--allow-empty", "-m", "init")
    return group("team", PLAIN, str(work), "house")


def drop_ai_sloth_mark() -> None:
    record = read_json(PLAIN_GROUP / "group.json")
    write_json(PLAIN_GROUP / "group.json", {key: value for key, value in record.items() if key != "front"})


def gate(call: dict | str, folder: Path = SLOTH_GROUP) -> str:
    done = run(system.script_command(SCRIPTS / "cards.py", "gate", str(folder), folder.name, GROUP_SH),
               stdin=call if isinstance(call, str) else json.dumps(call))
    if done.returncode:
        raise OSError(f"the guard failed: {said(done)}")
    answer = json.loads(done.stdout) if done.stdout.strip() else {}
    return answer.get("hookSpecificOutput", {}).get("permissionDecisionReason") or ""


def shell_call(command: str) -> dict:
    return {"tool_name": "Bash", "tool_input": {"command": command}, "cwd": str(SLOTH_WORK)}


def tool_call(tool: str, key: str, value: str, **more: str) -> dict:
    return {"tool_name": tool, "tool_input": {key: value, **more}, "cwd": str(SLOTH_WORK)}


def gate_all(calls: list[dict], folder: Path = SLOTH_GROUP) -> list[str]:
    with ThreadPoolExecutor(os.cpu_count()) as pool:
        return list(pool.map(lambda call: gate(call, folder), calls))


def let_through(*commands: str, folder: Path = SLOTH_GROUP) -> list[str]:
    answers = gate_all([shell_call(c) for c in commands], folder)
    return [command for command, why in zip(commands, answers, strict=True) if not why]


def held_back(*commands: str, folder: Path = SLOTH_GROUP) -> list[str]:
    answers = gate_all([shell_call(c) for c in commands], folder)
    return [f"{command}: {why}" for command, why in zip(commands, answers, strict=True) if why]


class Reader:
    def __init__(self, answer: dict | None = None, seconds: float = 0) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="check-", dir=T))
        self.server = socket.create_server(("127.0.0.1", 0))
        self.server.settimeout(LONGEST_RUN)
        self.env = {"CHECK_STATE": str(self.folder), "CHECK_SECONDS": str(seconds),
                    "CHECK_ANSWER": json.dumps(answer) if answer else "",
                    "CHECKER_PORT": str(self.server.getsockname()[1])}

    def asked(self) -> list[str]:
        path = self.folder / "args.json"
        return read_json(path) if path.exists() else []

    def started(self) -> socket.socket:
        checker = self.server.accept()[0]
        checker.settimeout(LONGEST_RUN)
        return checker

    def still_reads(self, checker: socket.socket) -> bool:
        return not select.select([checker], [], [], 0)[0]

    def wait_for_end(self, checker: socket.socket | None = None) -> None:
        # Windows resets the connection of a program that ends.
        with checker or self.started() as channel, suppress(ConnectionResetError):
            channel.recv(1)


def clean_environment() -> dict[str, str]:
    ours = re.compile(r"(AI_SLOTH|CLAUDE|ANTHROPIC|SHARED_SPACE|CHECK)|(HC|GITHUB_TOKEN)$")
    return {name: value for name, value in os.environ.items() if not ours.match(name)}


def prepare() -> None:
    readable = Path.home() / ".claude/readable"
    python = os.environ.get("AI_SLOTH_PY") or str(system.python_in(ROOT))
    kept = clean_environment()
    os.environ.clear()
    os.environ.update({
        "READABLE_PY": str(readable / "readable.py"), "READABLE_RULES": str(readable / "rules.md"),
        "READABLE_SHORTHAND": str(readable / "shorthand.md"), **kept,
        "AI_SLOTH_PY": python if Path(python).exists() else sys.executable,
        "HOME": str(T / "home"), "USERPROFILE": str(T / "home"), "PYTHONPATH": str(T / "site"),
        "HC": str(T / "bin/hc.py"), "HC_STATE": str(T / "hc"), "SHARED_SPACE_ROOT": str(SPACES),
        "CLAUDE_GROUP_CHECK_CMD": str(T / "bin/claude-check.py"), "CHECK_STATE": str(T / "check"),
        "CLAUDE_PROJECTS": str(T / "user-projects"), "CLAUDE_GROUP_CONFIG": str(CONFIG), "AI_SLOTH_NO_WINDOW": "1",
        "AI_SLOTH_APP_DB": str(T / "app.db"), "AI_SLOTH_BACKUPS": str(T / "backups"),
        "AI_SLOTH_CLAUDE_HOME": str(T / "home/.claude"), "CLAUDE_USER_SETTINGS": str(USER_SETTINGS),
        "PATH": os.pathsep.join([str(T / "path"), kept["PATH"]])})
    for folder in ("hc/live", "hc/started", "check", "spaces", "work/pla-2154-fix/api", "work/second"):
        (T / folder).mkdir(parents=True)
    write(T / "site/sitecustomize.py", SITE)
    put_program(T / "bin/hc.py", TERMINAL)
    put_program(T / "bin/claude-check.py", CHECK)
    put_on_path(T / "path", "claude", SIGNED_IN)
    write(T / "home/.claude/skills/coding-discipline/SKILL.md",
          "---\nname: coding-discipline\n---\n# Coding discipline (stand-in)\n")
    write_json(USER_SETTINGS, SETTINGS_OF_THE_USER)
    write_json(T / "home/.claude/.claude.json", {"projects": {T.as_posix(): {"hasTrustDialogAccepted": True}}})
    write_json(T / "house/preset.json", {"name": "house", "about": "A preset of the user own, for this test.",
                                         "connections": {"tools": ["playwright"]}})
    app("preset", "install", str(T / "house"))
    write_json(CONFIG, {"preset": "house"})


def run_cases(*parts: Callable[[], None]) -> int:
    try:
        prepare()
        for part in parts:
            part()
    finally:
        shutil.rmtree(T, ignore_errors=True)
    print(f"{len(passed)} of {len(passed) + len(failed)} pass, {len(skipped)} skipped, each with its reason above")
    return 1 if failed else 0
