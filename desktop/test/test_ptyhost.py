#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path, PureWindowsPath
from unittest import mock

import portable
from portable import system

portable.limit_run()
HERE = Path(__file__).resolve().parent
os.environ.pop("HC", None)
SCRIPTS = HERE.parent.parent / "skill" / "scripts"
HC = system.terminal_command() if system.WINDOWS else [str(SCRIPTS / "hc")]
D = Path(tempfile.mkdtemp(prefix="sloth-pty-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
SOCK = D if system.WINDOWS else Path(tempfile.mkdtemp(prefix="slp.", dir="/tmp"))
ADDRESS = rf"\\.\pipe\slp-{os.getpid()}" if system.WINDOWS else str(SOCK / "pty.sock")
ENV = {**os.environ, "AI_SLOTH_PTY_SOCK": ADDRESS, "XDG_STATE_HOME": str(D / "state")}
BASH = system.bash_program()
SHELL = (BASH, "--norc", "--noprofile", "-c")
# Git's bash on Windows calls a folder /c/x; pwd -W gives the name Windows has for it.
FOLDER_SHOWN = "$(pwd -W)" if system.WINDOWS else "$PWD"
SLEEPER = (sys.executable, "-c", "import time; time.sleep(60)")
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
    r = subprocess.run([*HC, *args], env=ENV, capture_output=True, encoding="utf-8", input=inp, timeout=timeout)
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
                        "--cwd", str(D), *SHELL, f'echo "ready in {FOLDER_SHOWN}"; read -r x; echo "got:$x"; read -r y; echo "key:$y"; sleep 60')
    check("run starts the host and the program in the folder named, in the background", (code, json.loads(out)["name"]), (0, "g1-builder"))
    check("read gives its screen as text", until(lambda: f"ready in {system.shell_path(D)}" in hc("read", "g1-builder")[1]), True)
    info = json.loads(hc("get", "g1-builder")[1])
    check("get: live, its labels, folder and command line (the bridge reads --model from argv)",
          (info["state"], info["labels"], info["cwd"], info["argv"][0]), ("live", {"group": "g1", "role": "builder"}, str(D), BASH))
    check("ls --label group=g1 lists it; another group's label does not",
          ([t["name"] for t in json.loads(hc("ls", "--json", "--label", "group=g1")[1])["terminals"]], json.loads(hc("ls", "--label", "group=g2")[1])),
          (["g1-builder"], {"terminals": []}))
    check("send pastes a line and presses Enter", (hc("send", "g1-builder", "hello there")[0], until(lambda: "got:hello there" in hc("read", "g1-builder")[1])), (0, True))
    check("keys types a character and Enter", (hc("keys", "g1-builder", "7", "enter")[0], until(lambda: "key:7" in hc("read", "g1-builder")[1])), (0, True))
    check("read --lines 1 gives only the last line", hc("read", "--lines", "1", "g1-builder")[1], "key:7\n")
    os.environ["AI_SLOTH_PTY_SOCK"] = ADDRESS
    import group_read as R
    asks = (("ls", "--json", "--label", "group=g1"), ("read", "--lines", "1", "g1-builder"), ("get", "g1-builder"))
    check("the bridge asks the host in its own process (group_read.hc) and gets what hc prints; a missing one is '' and not ok",
          ([R.hc(*a) for a in asks], R.hc("read", "nope"), R.hc_ok("keys", "nope", "x")), ([hc(*a)[1] for a in asks], "", False))
    check("a second run under a live name is refused", hc("run", "--bg", "--name", "g1-builder", "true")[0], 1)

    hc("run", "--bg", "--name", "g1-shell", "--cwd", str(D), *SHELL, 'echo first; read -r a; echo "echo:$a"; sleep 1')
    until(lambda: "first" in hc("read", "g1-shell")[1])
    code, out, _ = hc("attach", "--history", "100", "g1-shell", inp="typed\n")
    check("attach replays the screen, passes typed input, and returns when the program ends", (code, "first" in out, "echo:typed" in out), (0, True, True))
    check("an ended terminal is listed by ls --all only, and keeps its screen until rm",
          ("g1-shell" in hc("ls")[1], "g1-shell" in hc("ls", "--all")[1], "echo:typed" in hc("read", "g1-shell")[1]), (False, True, True))

    check("kill ends its program; get says it ended", (hc("kill", "g1-builder")[0], json.loads(hc("get", "g1-builder")[1])["state"]), (0, "exited"))
    check("rm removes it", (hc("rm", "g1-builder")[0], hc("get", "g1-builder")[0]), (0, 1))
    check("rm of a running terminal ends it first", (hc("run", "--bg", "--name", "t2", *SLEEPER)[0], hc("rm", "t2")[0], hc("get", "t2")[0]), (0, 0, 1))
    check("send to a terminal that does not exist fails", hc("send", "nope", "x")[0], 1)

    hc("run", "--bg", "--name", "slow", *SHELL, "sleep 1; echo 'Trust this folder?'; sleep 60")
    check("read --drawn waits for a first screen; a plain read does not", (hc("read", "slow")[1].strip(), hc("read", "--drawn", "4", "slow")[1].strip()),
          ("", "Trust this folder?"))
    hc("rm", "slow")
    hc("run", "--bg", "--name", "mute", *SHELL, "sleep 60")
    check("it gives up on a session that draws nothing", hc("read", "--drawn", "1", "mute")[1], "\n")
    hc("rm", "mute")

    watcher, unread = system.connect(ADDRESS), bytearray()
    watcher.sendall(b'{"cmd": "watch"}\n')
    watcher.settimeout(10)
    hc("run", "--bg", "--name", "w1", *SHELL, 'read -r a; echo "Trust this folder?"; read -r a; echo "esc to interrupt"; read -r b; seq 30; sleep 60')

    def next_event() -> dict:
        while b"\n" not in unread:
            part = watcher.recv(65536)
            if not part:
                raise EOFError("the terminal host closed the watcher's connection")
            unread.extend(part)
        line, _, unread[:] = unread.partition(b"\n")
        return json.loads(line)

    def flips(n: int) -> list:
        heard = (next_event() for _ in range(n))
        return [m.get("status") for m in heard if m.get("changed") == "w1"]

    check("a watcher hears the spawn, with no status", flips(2), [None])
    hc("send", "w1", "draw")
    check("its first screen is a plain change, so a question there is seen", flips(1), [None])
    hc("send", "w1", "go")
    check("the moment the screen shows it is working, the watcher hears 'working'", flips(1), ["working"])
    hc("send", "w1", "on")
    check("then 'idle' when the working line leaves the screen, once each, no repeats", flips(1), ["idle"])
    hc("rm", "w1")
    check("ending it is a plain change again", flips(1), [None])
    redraw = (r'for i in 1 2 3 4 5; do printf "esc to interrupt"; sleep 0.2; printf "\r\033[2K"; sleep 0.05; done; '
              r'printf "esc to interrupt"; read -r a; sleep 60')
    hc("run", "--bg", "--name", "w1", *SHELL, redraw)
    heard = flips(3)
    time.sleep(2)
    hc("rm", "w1")
    check("a session that redraws its working line stays working: no 'idle' in between",
          heard + flips(1), [None, None, "working", None])
    reply = {"folder": "/a task", "item": {"msg": "n1", "title": "Bäu is done"}}
    with system.connect(ADDRESS) as teller:
        teller.sendall(json.dumps({"cmd": "said", **reply}).encode() + b"\n")
        check("a session's message goes straight to the watchers", 
              (json.loads(teller.recv(65536)), next(m for m in iter(next_event, None) if "said" in m)), ({"ok": True}, {"said": reply}))
    watcher.close()

    stop = lambda name: hc("keys", "--stop", name, "esc")[::2]
    shows = lambda name, text: until(lambda: text in hc("read", name)[1])
    hc("run", "--bg", "--name", "busy", *SHELL,
       r'read -r a; echo "esc to interrupt"; read -rsn1 k; printf "\033[2J\033[Hgot:%q" "$k"; read -rsn1 k; echo "second key"; sleep 60')
    check("a stop key is refused while the session is idle", stop("busy"), (1, "hc: busy is not working"))
    hc("send", "busy", "go")
    shows("busy", "esc to interrupt")
    check("while it works Esc goes out, and the answer comes once it no longer works", (stop("busy"), r"got:$'\E'" in hc("read", "busy")[1]), ((0, ""), True))
    check("a second stop is refused and presses nothing", (stop("busy"), "second key" in hc("read", "busy")[1]), ((1, "hc: busy is not working"), False))
    hc("rm", "busy")
    hc("run", "--bg", "--name", "asks", *SHELL, 'echo "esc to interrupt"; echo "Do you want to proceed?"; echo "esc to cancel"; read -rsn1 k; echo "pressed"; sleep 60')
    shows("asks", "esc to cancel")
    check("a question on the screen is never answered with Esc", (stop("asks"), "pressed" in hc("read", "asks")[1]), ((1, "hc: asks is not working"), False))
    hc("rm", "asks")
    hc("run", "--bg", "--name", "deaf", *SHELL, 'echo "esc to interrupt"; sleep 60')
    shows("deaf", "esc to interrupt")
    check("a session that works on after Esc is not called stopped", stop("deaf"), (1, "hc: deaf is still working"))
    hc("rm", "deaf")

    import app_paths
    import ptyctl

    ASKED = """const s = require(process.argv[1]), [dir, folder, user] = process.argv.slice(2), app = { AI_SLOTH_APP_NAME: 'ai_sloth_beta' };
    process.stdout.write(JSON.stringify([s.terminalHostAddress({ ...app, XDG_RUNTIME_DIR: dir }), s.terminalHostAddress({ ...app, TMPDIR: `${dir}/` }),
      s.terminalHostAddress(app, 'win32', { username: user }), s.browserAddress(dir), s.browserAddress(folder, 'win32')]))"""
    FOLDER, USER = r"C:\Users\Björn\.claude\shared-spaces\sloth-1", "Björn"
    node = json.loads(subprocess.run([str(app_paths.electron_of(HERE.parent)), "-e", ASKED, str(HERE.parent / "systems.js"), str(D), FOLDER, USER],
                                     env={**ENV, "ELECTRON_RUN_AS_NODE": "1"}, capture_output=True, encoding="utf-8", check=True, timeout=60).stdout)

    def python_address(windows: bool = False, **env: str) -> str:
        with mock.patch.dict(os.environ, {"AI_SLOTH_APP_NAME": "ai_sloth_beta", **env}), mock.patch.object(system, "WINDOWS", windows), \
                mock.patch.object(os, "getlogin", lambda: USER), mock.patch.object(system.tempfile, "gettempdir", lambda: str(D)):
            for name in {"AI_SLOTH_PTY_SOCK", "XDG_RUNTIME_DIR"} - env.keys():
                os.environ.pop(name, None)
            return system.terminal_host_address()

    with mock.patch.object(system, "WINDOWS", True):
        windows_browser = system.browser_address(PureWindowsPath(FOLDER))
    python, SHARED = [python_address(windows=True), windows_browser], "the terminal host and the browser have one address in JavaScript and in Python"
    if system.WINDOWS:
        portable.skip(f"{SHARED}, on Linux and macOS", "a socket's path is made with the slashes and user numbers of those systems")
        check(f"{SHARED}, on Windows", [node[2], node[4]], python)
    else:
        runtime, temporary = python_address(XDG_RUNTIME_DIR=str(D)), python_address()
        check(f"{SHARED}, on Linux, macOS and Windows", node, [runtime, temporary, python[0], system.browser_address(D), python[1]])
        check("the address is one per app name, on Linux and macOS", runtime, str(D / "ai_sloth_beta-pty.sock"))
    check("the address is one per app name", python[0], rf"\\.\pipe\ai_sloth_beta-pty-{USER}")

    keys = iter("a\xe0H\b\x00;\ud83d\ude00")
    check("a Windows console's key codes become what a terminal sends: arrows, backspace, an emoji in two halves",
          [ptyctl.console_key(lambda: next(keys)) for _ in range(5)], ["a", "\x1b[A", "\x7f", "", "\ud83d\ude00"])

    slow = D / "slow.py"
    slow.write_text("import sys, time\nprint('drawn', flush=True)\ntime.sleep(2)\nprint('\\x1b[?2004hopen', flush=True)\nprint('got:' + input(), flush=True)\ntime.sleep(60)\n", encoding="utf-8")
    claude = D / ("claude.cmd" if system.WINDOWS else "claude")
    claude.write_text(f'@"{sys.executable}" "{slow}"\n' if system.WINDOWS else f'#!/bin/sh\nexec "{sys.executable}" "{slow}"\n', encoding="utf-8")
    claude.chmod(0o755)
    hc("run", "--bg", "--name", "early", str(claude))
    until(lambda: "drawn" in hc("read", "early")[1])
    before = time.monotonic()
    hc("send", "early", "hello")
    took, screen = time.monotonic() - before, until(lambda: "got:" in hc("read", "early")[1] and hc("read", "early")[1])
    check("a message for a Claude that is still starting waits until it takes typing, and no longer",
          (0.5 < took < 6, bool(screen) and screen.index("open") < screen.index("hello")), (True, True))
    print(f"     waited {took:.1f} s")
    hc("rm", "early")

    pid = json.loads(hc("ping")[1])["pid"]
    hc("run", "--bg", "--name", "t3", *SLEEPER)
    sleeper = json.loads(hc("get", "t3")[1])["pid"]
    check("shutdown ends the host and every program in it", (hc("shutdown")[0], until(lambda: portable.ended(pid), 5),
                                                             until(lambda: portable.ended(sleeper), 5)), (0, True, True))
finally:
    subprocess.run([*HC, "shutdown"], env=ENV, capture_output=True, timeout=60)
    shutil.rmtree(D, ignore_errors=True)
    shutil.rmtree(SOCK, ignore_errors=True)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
