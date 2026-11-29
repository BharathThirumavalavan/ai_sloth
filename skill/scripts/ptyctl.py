#!/usr/bin/env python3
"""The terminal command the engine uses for every session (skill/scripts/hc runs this with the app's Python). It talks
to the app's pty host (desktop/ptyhost.js) over its local socket, and starts the host when a terminal is run and none
answers. The commands are the ones herdr had, so the engine's calls stay as they were:

  hc run [--bg] [--name N] [--label k=v]... [--cwd DIR] [--parent T --outlive-parent --no-parent --no-notify] CMD ARG...
  hc get <t>                 one terminal as JSON (exit 1: there is none)
  hc ls [--all] [--label k=v] [--json]   the live terminals (--all: ended ones too) as JSON
  hc read [--lines N] <t>    its screen and history as text
  hc send <t> <text>         paste the text and press Enter
  hc keys <t> <key>...       press keys: enter, esc, up, down, left, right, tab, ctrl+c, or a character
  hc attach [--history N] <t>   put this terminal on it (ctrl+\\ detaches)
  hc kill <t>                end its program (its screen stays until rm)
  hc rm <t>                  remove it (ending it first if it runs)
  hc ping | hc shutdown      is the host up / end it and every terminal in it
"""
import codecs
import json
import os
import re
import select
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
START_WAIT = float(os.environ.get("AI_SLOTH_PTY_START_WAIT", "15"))  # seconds a new host may take to answer


def sock_path(env=os.environ):
    """The host's socket: the same rule as ptyhost.js ptySocket."""
    if env.get("AI_SLOTH_PTY_SOCK"):
        return env["AI_SLOTH_PTY_SOCK"]
    app = env.get("AI_SLOTH_APP_NAME", "")
    app = app if re.fullmatch(r"[a-z][a-z0-9_]{0,31}", app) else "ai_sloth"
    base = env.get("XDG_RUNTIME_DIR") or os.path.join(os.environ.get("TMPDIR", "/tmp"), f"ai_sloth-{os.getuid()}")
    return os.path.join(base, f"{app}-pty.sock")


def connect():
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.connect(sock_path())
    return s


def host_command():
    """How the host is started: the AppImage runs it as its own program (main.js --pty-host), so it keeps the image
    mounted for as long as it runs; a checkout runs ptyhost.js with Electron as Node."""
    electron = os.environ.get("AI_SLOTH_ELECTRON", "")
    desktop = os.environ.get("AI_SLOTH_DESKTOP") or str(HERE.parent.parent / "desktop")
    if electron and electron == os.environ.get("APPIMAGE"):
        return [electron, "--no-sandbox", "--pty-host"], {}
    return [electron or os.path.join(desktop, "node_modules/electron/dist/electron"), os.path.join(desktop, "ptyhost.js")], {"ELECTRON_RUN_AS_NODE": "1"}


def start_host():
    cmd, extra = host_command()
    if len(sock_path().encode()) > 107:
        sys.exit(f"hc: the pty host's socket path is too long for the system (107 bytes at most): {sock_path()}")
    if not os.access(cmd[0], os.X_OK):
        sys.exit(f"hc: the pty host cannot start: no program at {cmd[0]}")
    log = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "ai_sloth" / "pty-host.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "ab") as out:
        subprocess.Popen(cmd, env={**os.environ, **extra}, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                         start_new_session=True, cwd="/")
    end = time.time() + START_WAIT
    while time.time() < end:
        try:
            return connect()
        except OSError:
            time.sleep(0.1)
    sys.exit(f"hc: the pty host did not start (its log: {log})")


def ask(req, start=False, timeout=None):
    """One request, one answer (a dict). None when no host runs and none was to be started. timeout: seconds the
    answer may take (a socket.timeout, which is an OSError, past it)."""
    try:
        s = connect()
    except OSError:
        if not start:
            return None
        s = start_host()
    with s:
        s.settimeout(timeout)
        s.sendall((json.dumps(req) + "\n").encode())
        buf = b""
        while not buf.endswith(b"\n"):
            part = s.recv(65536)
            if not part:
                break
            buf += part
    try:
        return json.loads(buf.decode("utf-8", "replace") or "{}")
    except ValueError:
        return {"ok": False, "error": "the pty host sent no answer"}


def done(r, quiet=False):
    """(exit code, output, error) as the answer says: 0 when it worked; its error otherwise."""
    if r is None:
        return 1, "", "hc: no pty host is running (nothing is)"
    if not r.get("ok"):
        return 1, "", f"hc: {r.get('error', 'failed')}"
    return 0, "" if quiet else json.dumps({k: v for k, v in r.items() if k != "ok"}) + "\n", ""


def opts(args, takes, flags=()):
    """Leading options: those in takes take a value (repeatable ones collect a list), those in flags take none."""
    got, rest = {}, list(args)
    while rest and rest[0].startswith("--"):
        a = rest.pop(0)
        key, _, val = a[2:].partition("=")
        if key in takes:
            v = val if _ else (rest.pop(0) if rest else "")
            got.setdefault(key, []).append(v)
        elif key in flags or key == "json":
            got[key] = True
        else:
            sys.exit(f"hc: unknown option {a}")
    return got, rest


def attach(name, history):
    """This terminal on the session: raw keys go in, its screen comes out; ctrl+\\ leaves it running."""
    import termios
    import tty
    tty_in = sys.stdin.isatty()
    cols, rows = os.get_terminal_size() if tty_in else (120, 40)
    try:
        s = connect()
    except OSError:
        sys.exit("hc: no pty host is running (nothing is)")
    s.sendall((json.dumps({"cmd": "attach", "name": name, "history": history, "cols": cols, "rows": rows}) + "\n").encode())
    first, buf = True, b""
    saved = termios.tcgetattr(0) if tty_in else None
    resized = []
    signal.signal(signal.SIGWINCH, lambda *_: resized.append(1))
    decode = codecs.getincrementaldecoder("utf-8")("replace")
    try:
        if tty_in:
            tty.setraw(0)
        while True:
            if resized:
                resized.clear()
                c, r = os.get_terminal_size()
                s.sendall((json.dumps({"r": [c, r]}) + "\n").encode())
            try:
                ready, _, _ = select.select([s, 0], [], [])
            except InterruptedError:
                continue
            if s in ready:
                part = s.recv(65536)
                if not part:
                    return 0
                buf += part
                *lines, buf = buf.split(b"\n")
                for line in lines:
                    msg = json.loads(line)
                    if first:
                        first = False
                        if not msg.get("ok"):
                            raise SystemExit(f"hc: {msg.get('error')}")
                    elif "o" in msg:
                        os.write(1, msg["o"].encode("utf-8", "replace"))
                    elif "x" in msg:
                        return 0
            if 0 in ready:
                data = os.read(0, 4096)
                if not data:
                    if tty_in:
                        return 0
                    ready = []  # input ended (a pipe): keep showing the screen until the session ends
                    continue
                if b"\x1c" in data:  # ctrl+\
                    return 0
                s.sendall((json.dumps({"i": decode.decode(data)}) + "\n").encode())
    finally:
        if saved:
            termios.tcsetattr(0, termios.TCSADRAIN, saved)
        s.close()


def call(argv, timeout=None):
    """(exit code, output, error) of one command that asks once and answers once (all but run and attach), in the
    calling process: the window's bridge asks the host so, with no program started per question."""
    cmd, args = argv[0], argv[1:]
    if cmd == "ls":
        o, _ = opts(args, {"label"}, {"all"})
        r = ask({"cmd": "ls", "label": (o.get("label") or [None])[0], "all": bool(o.get("all"))}, timeout=timeout)
        return 0, json.dumps({"terminals": (r or {}).get("terminals", [])}) + "\n", ""  # no host: nothing runs
    if cmd in ("ping", "shutdown"):
        return done(ask({"cmd": cmd}, timeout=timeout))
    o, rest = opts(args, {"lines"})
    if not rest:
        return 1, "", f"hc: {cmd} needs a terminal name"
    name = rest[0]
    if cmd == "read":
        r = ask({"cmd": "read", "name": name, "lines": int((o.get("lines") or ["0"])[0] or 0)}, timeout=timeout)
        return (0, r["text"], "") if r and r.get("ok") else done(r)
    if cmd == "get":
        return done(ask({"cmd": "get", "name": name}, timeout=timeout))
    req = {"send": {"text": " ".join(rest[1:])}, "keys": {"keys": rest[1:]}, "kill": {}, "rm": {}}.get(cmd)
    if req is None:
        return 1, "", f"hc: unknown command {cmd} (hc help lists them)"
    return done(ask({"cmd": cmd, "name": name, **req}, timeout=timeout), quiet=True)


def main(argv):
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(__doc__)
        return 0
    cmd, args = argv[0], argv[1:]
    if cmd == "run":
        o, rest = opts(args, {"name", "label", "cwd", "parent"}, {"bg", "no-parent", "outlive-parent", "no-notify", "keep"})
        if not rest:
            sys.exit("hc: run needs a command")
        name = (o.get("name") or [f"t{int(time.time() * 1000) % 100000}"])[0]
        labels = dict(l.split("=", 1) for l in o.get("label", []) if "=" in l)
        size = os.get_terminal_size() if sys.stdout.isatty() else os.terminal_size((120, 40))
        r = ask({"cmd": "run", "name": name, "argv": rest, "cwd": (o.get("cwd") or [os.getcwd()])[0],
                 "env": dict(os.environ), "labels": labels, "cols": size.columns, "rows": size.lines}, start=True)
        if o.get("bg") or not r or not r.get("ok"):
            return said(*done(r))
        return attach(name, 0)
    if cmd == "attach":
        o, rest = opts(args, {"history"})
        if not rest:
            sys.exit("hc: attach needs a terminal name")
        return attach(rest[0], int((o.get("history") or ["1000"])[0] or 0))
    return said(*call(argv))


def said(code, out, err):
    sys.stdout.write(out)
    if err:
        sys.stderr.write(err + "\n")
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
