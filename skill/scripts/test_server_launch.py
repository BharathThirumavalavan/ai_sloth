#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards
import secret_values
import server_launch as launch
import system

GROUP = T / "spaces/sloth-a"
GROUP.mkdir(parents=True)
SHOW = "import json, os, sys; print(json.dumps([sys.argv[1:], os.environ.get('TOKEN'), sys.stdin.read()]))"
LOCAL = {"type": "stdio", "command": sys.executable, "args": ["-c", SHOW, "--key=${KEY}", "two words"], "env": {"TOKEN": "${KEY}"}}
WEB = {"type": "http", "url": "https://tools.example/mcp", "headers": {"Authorization": "Bearer ${KEY}", "X-Team": "blue"}}
SAVED = {**os.environ, "KEY": 'va"l ue$1'}
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def started(server: dict, env: dict[str, str]) -> subprocess.CompletedProcess:
    return subprocess.run([server["command"], *server["args"]], input="hello", capture_output=True, encoding="utf-8",
                          env=env, check=False, timeout=60)


def check_local() -> None:
    server = launch.through_launcher(LOCAL, GROUP)
    got = started(server, SAVED)
    ok("a local server gets its secret in its command and environment, and the session's input reaches it",
       json.loads(got.stdout or "null") == [['--key=va"l ue$1', "two words"], 'va"l ue$1', "hello"])
    ok("its other settings stay and no value is in its entry", server["type"] == "stdio" and "va" + '"l' not in json.dumps(server))
    lost = started(server, {name: value for name, value in os.environ.items() if name != "KEY"})
    ok("a missing secret stops that server and is named", lost.returncode != 0 and "KEY is not saved in Secrets" in lost.stderr)
    gone = started(launch.through_launcher({**LOCAL, "command": "no-such-program"}, GROUP), SAVED)
    ok("a missing program is named", "no-such-program is not on this computer" in gone.stderr)


def check_web() -> None:
    server = launch.through_launcher(WEB, GROUP)
    ok("a web server keeps its plain headers and asks the helper for the secret one",
       server["headers"] == {"X-Team": "blue"} and server["url"] == WEB["url"])
    said = subprocess.run(server["headersHelper"], shell=True, capture_output=True, encoding="utf-8", env=SAVED, check=False)
    ok("the helper prints the headers as JSON", json.loads(said.stdout or "null") == {"Authorization": 'Bearer va"l ue$1'})


def check_plain() -> None:
    plain = {"command": "npx", "args": ["docs"], "env": {"LOG": "debug"}}
    ok("a server without secrets starts as it is", launch.through_launcher(plain, GROUP) is plain)
    ok("a default is used when nothing is saved", launch.with_values({"env": {"A": "${NO_SUCH_NAME:-info}"}}, GROUP)["env"] == {"A": "info"})
    with mock.patch.object(secret_values, "saved_names", side_effect=lambda folder: {"KEY"} if folder.name == "shared-secrets" else set()):
        ok("a secret saved for every task is not missing", launch.missing(LOCAL, GROUP) == [])
    ok("a secret with a default is still named as one", launch.needed({"env": {"A": "${GITHUB_PAT:-none}"}}) == ["GITHUB_PAT"])
    held = ({"command": "x", "args": ["--api-key", "abc123"]}, {"command": "x", "args": ["--token=abc"]}, {"command": "x", "args": ["${KEY}"]},
            {"url": "https://a.example/?token=abc"}, {"url": "https://a.example", "headers": {"X-Auth": "0123456789abcdef"}})
    ok("a secret in the arguments, the address or a header is refused", all(launch.secret_problem(server) for server in held))
    plain = ({"command": "npx", "args": ["-y", "skills-mcp-server"]}, {"command": "python", "args": ["skill_usage_logger.py", "--no-auth", "x"]},
             {"command": "x", "args": [], "env": {"LOG_LEVEL": "info", "API_KEY": "${API_KEY}"}})
    ok("ordinary names are not taken for secrets", not any(launch.secret_problem(server) for server in plain))
    ok("a missing secret is named before the start", launch.missing({"env": {"A": "${NO_SUCH_NAME}"}}, GROUP) == ["NO_SUCH_NAME"])


def check_guard() -> None:
    script = system.shell_path(Path(launch.__file__))
    ok("a session may not run the launcher or read secrets through it", all(
        cards.shell_refusal(command, "", str(T), GROUP) for command in
        (f"{script} headers x y", f"python3 {script} run x y", "python3 -c 'import server_launch'")))


check_local()
check_web()
check_plain()
check_guard()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
