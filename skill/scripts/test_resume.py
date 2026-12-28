#!/usr/bin/env python3
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import claude_folder
import system

T = Path(tempfile.mkdtemp()).resolve()
SOCKET = Path(tempfile.mkdtemp(prefix="slp"))
ADDRESS = rf"\\.\pipe\{SOCKET.name}" if system.WINDOWS else str(SOCKET / "pty.sock")
LONGEST_WAIT = 20
passed, failed = [], []
STAND_IN = """#!/usr/bin/env node
const { env, argv, stdout } = process;
const net = require('net');
const sayHello = () => net.connect(Number(env.STAND_IN_PORT), '127.0.0.1').write(JSON.stringify(argv.slice(2)) + '\\n');
if (argv[2] === 'auth') { stdout.write('{"loggedIn": true}'); process.exit(0); }
stdout.write('claude stand-in ready\\n', sayHello);
"""
SHIM = '@ECHO off\r\nnode  "%dp0%\\claude.js" %*\r\n'


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def put_stand_in(folder: Path) -> None:
    folder.mkdir()
    program = folder / ("claude.js" if system.WINDOWS else "claude")
    program.write_text(STAND_IN)
    program.chmod(0o755)
    if system.WINDOWS:
        (folder / "claude.cmd").write_text(SHIM)


def run(script: Path, *args: str) -> str:
    done = subprocess.run(system.script_command(script, *args), capture_output=True, encoding="utf-8", check=False,
                          stdin=subprocess.DEVNULL)
    return done.stdout + done.stderr


def app(*args: str) -> str:
    return run(HERE.parents[1] / "desktop/cli.py", *args)


def terminal(*args: str) -> str:
    return run(HERE / "ptyctl.py", *args)


def started_session(server: socket.socket, start_said: str) -> tuple[socket.socket, list[str]]:
    try:
        session = server.accept()[0]
    except TimeoutError:
        log = T / "state/ai_sloth/pty-host.log"
        host_said = log.read_text(encoding="utf-8", errors="replace") if log.exists() else "it was never started\n"
        sys.exit(f"FAIL the session's program did not start in {LONGEST_WAIT} seconds\nthe start said: {start_said}\n"
                 f"the terminals: {terminal('ls', '--all')}\nits screen: {terminal('read', 'sloth-t1-chat1')}\n"
                 f"the terminal host's log: {host_said}")
    session.settimeout(LONGEST_WAIT)
    return session, json.loads(session.makefile(encoding="utf-8").readline())


def has_ended(channel: "socket.socket | system.PipeChannel") -> bool:
    channel.settimeout(LONGEST_WAIT)
    try:
        while channel.recv(65536):
            pass
    except TimeoutError:
        return False
    except OSError:
        return True
    return True


def watch_host() -> "socket.socket | system.PipeChannel":
    host = system.connect(ADDRESS)
    host.sendall(b'{"cmd": "watch"}\n')
    return host


def line_of(listing: str) -> str:
    return next((" ".join(line.split()) for line in listing.splitlines() if line.startswith("t1 ")), "")


def check_resume(server: socket.socket) -> None:
    group = T / "spaces/sloth-t1"
    said = app("start", "t1", str(T / "work"))
    server.setblocking(False)
    try:
        server.accept()
        quiet = False
    except BlockingIOError:
        quiet = True
    server.settimeout(LONGEST_WAIT)
    ok("start: the task is made with no session running", "start its sessions from +" in said and quiet
       and json.loads((group / "group.json").read_text())["agents"] == {})
    claude_folder.trust(T / "config/claude", T / "work")
    said = run(HERE / "group.py", "helper", "sloth-t1", "new", "sonnet", "medium", "normal")
    session, words = started_session(server, said)
    session_id = json.loads((group / "group.json").read_text())["sessions"]["chat1"]
    ok("a typed session runs in the pty host, started new with its own session id",
       "claude stand-in ready" in terminal("read", "sloth-t1-chat1")
       and words[words.index("--session-id") + 1] == session_id and "chat1: idle" in line_of(app("ls")))
    history = T / "config/claude/projects/p" / f"{session_id}.jsonl"
    history.parent.mkdir(parents=True)
    history.write_text("")
    host = watch_host()
    terminal("shutdown")
    ok("quitting the app ends the host and the session; ls says stopped",
       has_ended(session) and has_ended(host) and "chat1: stopped" in line_of(app("ls")))
    said = app("start", "t1", str(T / "work"))
    _, words = started_session(server, said)
    ok("the next start resumes it with its history: claude --resume <its id>, in a new host",
       "resumed t1" in said and words[words.index("--resume") + 1] == session_id
       and "chat1: idle" in line_of(app("ls")))


def main() -> int:
    put_stand_in(T / "bin")
    for folder in ("spaces", "work", "projects/p"):
        (T / folder).mkdir(parents=True)
    os.environ.pop("HC", None)
    with socket.create_server(("127.0.0.1", 0)) as server:
        os.environ.update(
            AI_SLOTH_PTY_SOCK=ADDRESS, XDG_STATE_HOME=str(T / "state"), SHARED_SPACE_ROOT=str(T / "spaces"),
            CLAUDE_PROJECTS=str(T / "projects"), CLAUDE_GROUP_CONFIG=str(T / "config/config.json"),
            AI_SLOTH_NO_WINDOW="1", CLAUDE_GROUP_CHECK_CMD="true", STAND_IN_PORT=str(server.getsockname()[1]),
            PATH=os.pathsep.join([str(T / "bin"), os.environ["PATH"]]))
        try:
            check_resume(server)
        finally:
            terminal("shutdown")
            shutil.rmtree(T, ignore_errors=True)
            shutil.rmtree(SOCKET, ignore_errors=True)
    print(f"resume: {len(passed)} passed, {len(failed)} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
