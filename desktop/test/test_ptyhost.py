#!/usr/bin/env python3
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path, PureWindowsPath
from unittest import mock

HERE = Path(__file__).resolve().parent
HC = str(HERE.parent.parent / "skill" / "scripts" / "hc")
D = Path(tempfile.mkdtemp(prefix="sloth-pty-", dir=os.environ.get("SLOTH_TEST_TMP")))
SOCK = Path(tempfile.mkdtemp(prefix="slp.", dir="/tmp"))
ENV = {**os.environ, "AI_SLOTH_PTY_SOCK": str(SOCK / "pty.sock"), "XDG_STATE_HOME": str(D / "state")}
ENV.pop("HC", None)
passed = failed = 0


def check(what, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {what}")
    else:
        failed += 1
        print(f"FAIL {what}\n     got  {got!r}\n     want {want!r}")


def hc(*args, inp=None, timeout=20):
    r = subprocess.run([HC, *args], env=ENV, capture_output=True, text=True, input=inp, timeout=timeout)
    return r.returncode, r.stdout, r.stderr.strip()


def until(fn, secs=10):
    end = time.time() + secs
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(0.1)
    return fn()


try:
    check("no host yet: ls lists nothing, get finds nothing", (hc("ls")[:2], hc("get", "x")[0]), ((0, '{"terminals": []}\n'), 1))
    code, out, err = hc("run", "--bg", "--no-parent", "--name", "g1-builder", "--label", "group=g1", "--label", "role=builder",
                        "--cwd", str(D), "bash", "--norc", "--noprofile", "-c", 'echo "ready in $PWD"; read -r x; echo "got:$x"; read -r y; echo "key:$y"; sleep 60')
    check("run starts the host and the program in the folder named, in the background", (code, json.loads(out)["name"]), (0, "g1-builder"))
    check("read gives its screen as text", until(lambda: f"ready in {D}" in hc("read", "g1-builder")[1]), True)
    info = json.loads(hc("get", "g1-builder")[1])
    check("get: live, its labels, folder and command line (the bridge reads --model from argv)",
          (info["state"], info["labels"], info["cwd"], info["argv"][0]), ("live", {"group": "g1", "role": "builder"}, str(D), "bash"))
    check("ls --label group=g1 lists it; another group's label does not",
          ([t["name"] for t in json.loads(hc("ls", "--json", "--label", "group=g1")[1])["terminals"]], json.loads(hc("ls", "--label", "group=g2")[1])),
          (["g1-builder"], {"terminals": []}))
    check("send pastes a line and presses Enter", (hc("send", "g1-builder", "hello there")[0], until(lambda: "got:hello there" in hc("read", "g1-builder")[1])), (0, True))
    check("keys types a character and Enter", (hc("keys", "g1-builder", "7", "enter")[0], until(lambda: "key:7" in hc("read", "g1-builder")[1])), (0, True))
    check("read --lines 1 gives only the last line", hc("read", "--lines", "1", "g1-builder")[1], "key:7\n")
    os.environ["AI_SLOTH_PTY_SOCK"] = ENV["AI_SLOTH_PTY_SOCK"]
    os.environ.pop("HC", None)
    sys.path.insert(0, str(Path(HC).parent))
    import group_read as R
    asks = (("ls", "--json", "--label", "group=g1"), ("read", "--lines", "1", "g1-builder"), ("get", "g1-builder"))
    check("the bridge asks the host in its own process (group_read.hc) and gets what hc prints; a missing one is '' and not ok",
          ([R.hc(*a) for a in asks], R.hc("read", "nope"), R.hc_ok("keys", "nope", "x")), ([hc(*a)[1] for a in asks], "", False))
    check("a second run under a live name is refused", hc("run", "--bg", "--name", "g1-builder", "true")[0], 1)

    hc("run", "--bg", "--name", "g1-shell", "--cwd", str(D), "bash", "--norc", "--noprofile", "-c", 'echo first; read -r a; echo "echo:$a"; sleep 1')
    until(lambda: "first" in hc("read", "g1-shell")[1])
    code, out, _ = hc("attach", "--history", "100", "g1-shell", inp="typed\n")
    check("attach replays the screen, passes typed input, and returns when the program ends", (code, "first" in out, "echo:typed" in out), (0, True, True))
    check("an ended terminal is listed by ls --all only, and keeps its screen until rm",
          ("g1-shell" in hc("ls")[1], "g1-shell" in hc("ls", "--all")[1], "echo:typed" in hc("read", "g1-shell")[1]), (False, True, True))

    check("kill ends its program; get says it ended", (hc("kill", "g1-builder")[0], json.loads(hc("get", "g1-builder")[1])["state"]), (0, "exited"))
    check("rm removes it", (hc("rm", "g1-builder")[0], hc("get", "g1-builder")[0]), (0, 1))
    check("rm of a running terminal ends it first", (hc("run", "--bg", "--name", "t2", "sleep", "60")[0], hc("rm", "t2")[0], hc("get", "t2")[0]), (0, 0, 1))
    check("send to a terminal that does not exist fails", hc("send", "nope", "x")[0], 1)

    watcher = socket.socket(socket.AF_UNIX)
    watcher.connect(ENV["AI_SLOTH_PTY_SOCK"])
    watcher.sendall(b'{"cmd": "watch"}\n')
    watcher.settimeout(10)
    events = watcher.makefile()
    hc("run", "--bg", "--name", "w1", "bash", "--norc", "--noprofile", "-c", 'read -r a; echo "esc to interrupt"; read -r b; seq 30; sleep 60')

    def flips(n: int) -> list:
        heard = (json.loads(events.readline()) for _ in range(n))
        return [m.get("status") for m in heard if m.get("changed") == "w1"]

    check("a watcher hears the spawn, with no status", flips(2), [None])
    hc("send", "w1", "go")
    check("the moment the screen shows it is working, the watcher hears 'working'", flips(1), ["working"])
    hc("send", "w1", "on")
    check("then 'idle' when the working line leaves the screen, once each, no repeats", flips(1), ["idle"])
    hc("rm", "w1")
    check("ending it is a plain change again", flips(1), [None])
    watcher.close()

    import app_paths
    import ptyctl
    import system

    ASKED = """const s = require(process.argv[1]), [dir, folder, user] = process.argv.slice(2), app = { AI_SLOTH_APP_NAME: 'ai_sloth_beta' };
    process.stdout.write(JSON.stringify([s.terminalHostAddress({ ...app, XDG_RUNTIME_DIR: dir }), s.terminalHostAddress({ ...app, TMPDIR: `${dir}/` }),
      s.terminalHostAddress(app, 'win32', { username: user }), s.browserAddress(dir), s.browserAddress(folder, 'win32')]))"""
    FOLDER, USER = r"C:\Users\Björn\.claude\shared-spaces\sloth-1", "Björn"
    node = json.loads(subprocess.run([str(app_paths.electron_of(HERE.parent)), "-e", ASKED, str(HERE.parent / "systems.js"), str(D), FOLDER, USER],
                                     env={**ENV, "ELECTRON_RUN_AS_NODE": "1"}, capture_output=True, text=True, check=True).stdout)

    def python_address(windows: bool = False, **env: str) -> str:
        with mock.patch.dict(os.environ, {"AI_SLOTH_APP_NAME": "ai_sloth_beta", **env}), mock.patch.object(system, "WINDOWS", windows), \
                mock.patch.object(os, "getlogin", lambda: USER), mock.patch.object(system.tempfile, "gettempdir", lambda: str(D)):
            for name in {"AI_SLOTH_PTY_SOCK", "XDG_RUNTIME_DIR"} - env.keys():
                os.environ.pop(name, None)
            return system.terminal_host_address()

    with mock.patch.object(system, "WINDOWS", True):
        windows_browser = system.browser_address(PureWindowsPath(FOLDER))
    python = [python_address(XDG_RUNTIME_DIR=str(D)), python_address(), python_address(windows=True), system.browser_address(D), windows_browser]
    check("the terminal host and the browser have one address in JavaScript and in Python, on Linux, macOS and Windows", node, python)
    check("the address is one per app name", (python[0], python[2]), (str(D / "ai_sloth_beta-pty.sock"), rf"\\.\pipe\ai_sloth_beta-pty-{USER}"))

    keys = iter("a\xe0H\b\x00;\ud83d\ude00")
    check("a Windows console's key codes become what a terminal sends: arrows, backspace, an emoji in two halves",
          [ptyctl.console_key(lambda: next(keys)) for _ in range(5)], ["a", "\x1b[A", "\x7f", "", "\ud83d\ude00"])

    pid = json.loads(hc("ping")[1])["pid"]
    hc("run", "--bg", "--name", "t3", "sleep", "60")
    sleeper = json.loads(hc("get", "t3")[1])["pid"]
    check("shutdown ends the host and every program in it", (hc("shutdown")[0], until(lambda: not Path(f"/proc/{pid}").exists(), 5),
                                                             until(lambda: not Path(f"/proc/{sleeper}").exists(), 5)), (0, True, True))
finally:
    subprocess.run([HC, "shutdown"], env=ENV, capture_output=True)
    shutil.rmtree(D, ignore_errors=True)
    shutil.rmtree(SOCK, ignore_errors=True)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
