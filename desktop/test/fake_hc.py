#!/usr/bin/env python3
"""A stand-in for herdr (hc) in tests: answers ls and read from files in FAKE_HC_DIR and logs every send and keys
call there as one JSON line (calls.jsonl). A file named 'fail' in that folder makes send and keys fail."""
import json
import os
import sys
from pathlib import Path

D = Path(os.environ["FAKE_HC_DIR"])
args = sys.argv[1:]
cmd = args[0] if args else ""

if cmd == "ls":
    issue = next((a.split("=", 1)[1] for a in args if a.startswith("group=")), "")
    states = json.loads((D / "states.json").read_text())
    gone = json.loads((D / "gone.json").read_text()) if (D / "gone.json").exists() else []  # tasks whose sessions are stopped
    print(json.dumps({"terminals": [] if issue in gone else [{"name": f"{issue}-{role}", "state": "live", "status": status}
                                                             for role, status in states.items()]}))
elif cmd == "get":
    states = json.loads((D / "states.json").read_text())
    sys.exit(0 if args[1].rsplit("-", 1)[1] in states else 1)
elif cmd == "run":  # a new plain shell (the Team's +): listed from now on as idle
    with open(D / "calls.jsonl", "a") as fh:
        fh.write(json.dumps(args) + "\n")
    states = json.loads((D / "states.json").read_text())
    states[args[args.index("--name") + 1].rsplit("-", 1)[1]] = "idle"
    (D / "states.json").write_text(json.dumps(states))
elif cmd == "read":
    name = args[-1]
    screen = D / f"{name}.screen"
    sys.stdout.write(screen.read_text() if screen.exists() else "")
elif cmd in ("send", "keys"):
    if (D / "fail").exists():
        sys.exit(1)
    with open(D / "calls.jsonl", "a") as fh:
        fh.write(json.dumps(args) + "\n")
    if cmd == "keys":  # the prompt is answered: that session's screen moves on
        (D / f"{args[1]}.screen").write_text("● Bash(npm install date-fns)\n  ⎿  added 1 package\n✻ Working… (esc to interrupt)\n")
        states = json.loads((D / "states.json").read_text())
        states[args[1].rsplit("-", 1)[1]] = "working"
        (D / "states.json").write_text(json.dumps(states))
elif cmd == "attach" and (D / "attach.txt").exists():  # a session's own terminal: says a line, then answers what is typed
    sys.stdout.write((D / "attach.txt").read_text())
    sys.stdout.flush()
    for line in sys.stdin:
        sys.stdout.write(f"got:{line.strip()}\n")
        sys.stdout.flush()
elif cmd in ("kill", "rm"):  # that session's terminal is gone: it reads as stopped
    if cmd == "rm":
        with open(D / "calls.jsonl", "a") as fh:
            fh.write(json.dumps(args) + "\n")
    states = json.loads((D / "states.json").read_text())
    states.pop(args[1].rsplit("-", 1)[1], None)
    (D / "states.json").write_text(json.dumps(states))
else:
    sys.exit(2)
