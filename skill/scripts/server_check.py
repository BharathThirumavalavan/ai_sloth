import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path

import additions
import claude_folder
import claude_program
import server_launch
import system

LONGEST_CHECK = 45
WORKS = {"connected": ("works", "works: it answered."),
         "needs-auth": ("sign-in", "needs a sign-in."),
         "pending": ("failed", f"did not answer within {LONGEST_CHECK} seconds."),
         "failed": ("failed", "did not start or refused the connection.")}


def own_folder() -> Path:
    folder = claude_folder.own_folder()
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def environment() -> dict[str, str]:
    return {**os.environ, **claude_folder.environment(own_folder())}


def reported(config: Path, name: str, folder: str) -> str:
    words = [*claude_program.claude_words(), "-p", "status", "--setting-sources", "project,local", "--strict-mcp-config",
             "--mcp-config", str(config), "--no-session-persistence", "--output-format", "stream-json", "--verbose"]
    asked = subprocess.Popen(words, cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             encoding="utf-8", errors="replace", env=environment(), **system.detached())
    late = threading.Timer(LONGEST_CHECK, system.stop_tree, [asked])
    late.start()
    try:
        for line in asked.stdout:
            said = json.loads(line) if line.startswith("{") else {}
            if said.get("subtype") == "init":
                return next((s.get("status", "") for s in said.get("mcp_servers") or [] if s.get("name") == name), "failed")
        return "pending"
    finally:
        late.cancel()
        if asked.poll() is None:
            system.stop_tree(asked)
        asked.wait()
        asked.stdout.close()


def check(group: Path, name: str, server: dict) -> dict[str, str]:
    if lost := server_launch.missing(server, group):
        return {"state": "secret", "said": f"{name} needs {', '.join(lost)}, which is not saved in Secrets."}
    if server.get("command") and not server_launch.program_of(server["command"]):
        return {"state": "program", "said": f"{name} runs {server['command']}, which is not on this computer."}
    with tempfile.TemporaryDirectory() as empty:
        config = Path(empty) / "mcp.json"
        config.write_text(json.dumps({"mcpServers": {name: server_launch.through_launcher(server, group)}}), encoding="utf-8")
        state, words = WORKS.get(reported(config, name, empty), WORKS["failed"])
    return {"state": state, "said": f"{name} {words}"}


def ready_to_sign_in(name: str, server: dict) -> str:
    claude, options = claude_program.claude_words(), {"capture_output": True, "encoding": "utf-8", "errors": "replace",
                                                      "check": False, "timeout": 30, "env": environment(), "cwd": own_folder()}
    subprocess.run([*claude, "mcp", "remove", "--scope", "user", name], **options)
    kept = {key: value for key, value in server.items() if key != "headersHelper"}
    done = subprocess.run([*claude, "mcp", "add-json", "--scope", "user", name, json.dumps(kept)], **options)
    return "" if done.returncode == 0 else (done.stderr or done.stdout).strip()[:300]


def sign_in_words(name: str) -> list[str]:
    return [*claude_program.claude_words(), "mcp", "login", name]


def forget_sign_in(name: str) -> None:
    subprocess.run([*claude_program.claude_words(), "mcp", "remove", "--scope", "user", name], capture_output=True,
                   check=False, timeout=30, env=environment(), cwd=own_folder())


def remove(group: Path, kind: str, level: str, name: str) -> str:
    row = additions.find(group, kind, level, name)
    if problem := additions.remove(group, kind, level, name):
        return problem
    if row.get("web") and not additions.server_named(group, name):
        forget_sign_in(name)
    return ""
