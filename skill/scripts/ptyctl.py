#!/usr/bin/env python3
HELP = """The terminal command the engine uses for every session (skill/scripts/hc runs this with the app's Python). It talks
to the app's pty host (desktop/ptyhost.js) over its local socket, and starts the host when a terminal is run and none
answers. The commands are the ones herdr had, so the engine's calls stay as they were:

  hc run [--bg] [--name N] [--label k=v]... [--cwd DIR] [--parent T --outlive-parent --no-parent --no-notify] CMD ARG...
  hc get <t>                 one terminal as JSON (exit 1: there is none)
  hc ls [--all] [--label k=v] [--json]   the live terminals (--all: ended ones too) as JSON
  hc read [--lines N] [--drawn SECONDS] <t>   its screen and history as text (--drawn: wait that long for a first screen)
  hc send <t> <text>         paste the text and press Enter
  hc keys [--stop] <t> <key>...   press keys: enter, esc, up, down, left, right, tab, ctrl+c, or a character (--stop: only
                             while its session works, and wait until it no longer does)
  hc attach [--history N] <t>   put this terminal on it (ctrl+\\ detaches)
  hc kill <t>                end its program (its screen stays until rm)
  hc rm <t>                  remove it (ending it first if it runs)
  hc ping | hc shutdown      is the host up / end it and every terminal in it
"""
import codecs
import json
import os
import select
import shutil
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import app_paths
import system

START_WAIT = float(os.environ.get("AI_SLOTH_PTY_START_WAIT", "15"))
LONGEST_SOCKET_PATH = 103 if system.MACOS else 107
DETACH = "\x1c"
CONSOLE_KEYS = {"H": "\x1b[A", "P": "\x1b[B", "M": "\x1b[C", "K": "\x1b[D", "G": "\x1b[H", "O": "\x1b[F",
                "R": "\x1b[2~", "S": "\x1b[3~", "I": "\x1b[5~", "Q": "\x1b[6~"}


def connect():
    return system.connect(system.terminal_host_address())


def host_command():
    electron = os.environ.get("AI_SLOTH_ELECTRON", "")
    desktop = Path(os.environ.get("AI_SLOTH_DESKTOP") or HERE.parent.parent / "desktop")
    if electron and electron == os.environ.get("APPIMAGE"):
        return [electron, "--no-sandbox", "--pty-host"], {}
    return [electron or str(app_paths.electron_of(desktop)), str(desktop / "ptyhost.js")], {"ELECTRON_RUN_AS_NODE": "1"}


def start_host():
    cmd, extra = host_command()
    address = system.terminal_host_address()
    if not system.WINDOWS and len(address.encode()) > LONGEST_SOCKET_PATH:
        sys.exit(f"hc: the pty host's socket path is too long for the system ({LONGEST_SOCKET_PATH} bytes at most): {address}")
    if not shutil.which(cmd[0]):
        sys.exit(f"hc: the pty host cannot start: no program at {cmd[0]}")
    log = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "ai_sloth" / "pty-host.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "ab") as out:
        subprocess.Popen(cmd, env={**os.environ, **extra}, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                         cwd="/", **system.detached())
    end = time.time() + START_WAIT
    while time.time() < end:
        try:
            return connect()
        except OSError:
            time.sleep(0.1)
    sys.exit(f"The program that runs the terminals did not start. Its log says why: {log}")


def ask(req, start=False, timeout=None):
    try:
        s = connect()
    except OSError:
        if not start:
            return None
        s = start_host()
    with s:
        s.settimeout(timeout)
        s.sendall(frame(req))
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
    if r is None:
        return 1, "", "hc: no pty host is running (nothing is)"
    if not r.get("ok"):
        return 1, "", f"hc: {r.get('error', 'failed')}"
    return 0, "" if quiet else json.dumps({k: v for k, v in r.items() if k != "ok"}) + "\n", ""


def opts(args, takes, flags=()):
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


class Screen:
    def __init__(self) -> None:
        self.first, self.rest = True, b""

    def ended(self, part: bytes) -> bool:
        *lines, self.rest = (self.rest + part).split(b"\n")
        for line in lines:
            msg = json.loads(line)
            if self.first:
                self.first = False
                if not msg.get("ok"):
                    raise SystemExit(f"hc: {msg.get('error')}")
            elif "o" in msg:
                sys.stdout.buffer.write(msg["o"].encode("utf-8", "replace"))
                sys.stdout.buffer.flush()
            elif "x" in msg:
                return True
        return not part


def frame(message: dict) -> bytes:
    return (json.dumps(message) + "\n").encode()


def screen_size() -> os.terminal_size:
    # isatty cannot tell: on Windows output sent nowhere calls itself a screen.
    try:
        return os.get_terminal_size()
    except OSError:
        return os.terminal_size((120, 40))


def attach(name, history):
    tty_in = sys.stdin.isatty()
    cols, rows = os.get_terminal_size() if tty_in else (120, 40)
    try:
        s = connect()
    except OSError:
        sys.exit("hc: no pty host is running (nothing is)")
    s.sendall(frame({"cmd": "attach", "name": name, "history": history, "cols": cols, "rows": rows}))
    return follow_console(s, tty_in) if system.WINDOWS else follow_terminal(s, tty_in)


def console_key(read: Callable[[], str]) -> str:
    key = read()
    if key in ("\x00", "\xe0"):
        return CONSOLE_KEYS.get(read(), "")
    if "\ud800" <= key <= "\udbff":
        return key + read()
    return "\x7f" if key == "\b" else key


def send_typed(s: system.PipeChannel, tty_in: bool) -> None:
    import msvcrt

    decode, size = codecs.getincrementaldecoder("utf-8")("replace"), os.get_terminal_size() if tty_in else None
    while True:
        data = console_key(msvcrt.getwch) if tty_in else os.read(0, 4096)
        if data == DETACH or data == b"":
            return
        # Windows tells no program that its window changed size, so it is read at each key.
        if tty_in and (now := os.get_terminal_size()) != size:
            size = now
            s.sendall(frame({"r": [*size]}))
        s.sendall(frame({"i": data if tty_in else decode.decode(data)}))


def show_colours() -> None:
    import ctypes

    kernel, mode = ctypes.windll.kernel32, ctypes.c_ulong()
    screen = ctypes.c_void_p(kernel.GetStdHandle(-11))
    if kernel.GetConsoleMode(screen, ctypes.byref(mode)):
        kernel.SetConsoleMode(screen, mode.value | 4)


def follow_console(s: system.PipeChannel, tty_in: bool) -> int:
    over, failed = threading.Event(), []

    def read_screen() -> None:
        screen = Screen()
        try:
            while not screen.ended(s.recv(65536)):
                pass
        except SystemExit as e:
            failed.append(e)
        finally:
            over.set()

    def read_keys() -> None:
        try:
            send_typed(s, tty_in)
        finally:
            if tty_in:
                over.set()

    show_colours()
    for work in (read_screen, read_keys):
        threading.Thread(target=work, daemon=True).start()
    over.wait()
    if failed:
        raise failed[0]
    return 0


def follow_terminal(s, tty_in):
    import termios
    import tty
    screen = Screen()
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
                s.sendall(frame({"r": [*os.get_terminal_size()]}))
            try:
                ready, _, _ = select.select([s, 0], [], [])
            except InterruptedError:
                continue
            if s in ready and screen.ended(s.recv(65536)):
                return 0
            if 0 in ready:
                data = os.read(0, 4096)
                if not data:
                    if tty_in:
                        return 0
                    ready = []
                    continue
                if DETACH.encode() in data:
                    return 0
                s.sendall(frame({"i": decode.decode(data)}))
    finally:
        if saved:
            termios.tcsetattr(0, termios.TCSADRAIN, saved)
        s.close()


def call(argv, timeout=None):
    cmd, args = argv[0], argv[1:]
    if cmd == "ls":
        o, _ = opts(args, {"label"}, {"all"})
        r = ask({"cmd": "ls", "label": (o.get("label") or [None])[0], "all": bool(o.get("all"))}, timeout=timeout)
        return 0, json.dumps({"terminals": (r or {}).get("terminals", [])}) + "\n", ""
    if cmd in ("ping", "shutdown"):
        return done(ask({"cmd": cmd}, timeout=timeout))
    o, rest = opts(args, {"lines", "drawn"}, {"stop"})
    if not rest:
        return 1, "", f"hc: {cmd} needs a terminal name"
    name = rest[0]
    if cmd == "read":
        r = ask({"cmd": "read", "name": name, "lines": int((o.get("lines") or ["0"])[0] or 0), "drawn": int((o.get("drawn") or ["0"])[0] or 0)},
                timeout=timeout)
        return (0, r["text"], "") if r and r.get("ok") else done(r)
    if cmd == "get":
        return done(ask({"cmd": "get", "name": name}, timeout=timeout))
    req = {"send": {"text": " ".join(rest[1:])}, "keys": {"keys": rest[1:], "stop": bool(o.get("stop"))}, "kill": {}, "rm": {}}.get(cmd)
    if req is None:
        return 1, "", f"hc: unknown command {cmd} (hc help lists them)"
    return done(ask({"cmd": cmd, "name": name, **req}, timeout=timeout), quiet=True)


def main(argv):
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(HELP)
        return 0
    cmd, args = argv[0], argv[1:]
    if cmd == "run":
        o, rest = opts(args, {"name", "label", "cwd", "parent"}, {"bg", "no-parent", "outlive-parent", "no-notify", "keep"})
        if not rest:
            sys.exit("hc: run needs a command")
        app_paths.prepare()
        name = (o.get("name") or [f"t{int(time.time() * 1000) % 100000}"])[0]
        labels = dict(l.split("=", 1) for l in o.get("label", []) if "=" in l)
        size = screen_size()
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
