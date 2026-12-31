#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

D = Path(os.environ["FAKE_HC_DIR"])
args = sys.argv[1:]
cmd = args[0] if args else ""
SHELLS = D / "shells.json"
shells = json.loads(SHELLS.read_text()) if SHELLS.exists() else []

if cmd == "ls" and any(a.startswith("shell=") for a in args):
    issue = next(a.split("=", 1)[1] for a in args if a.startswith("shell="))
    print(json.dumps({"terminals": [{"name": n, "state": "live", "labels": {"shell": issue}} for n in shells if n.startswith(f"{issue}-")]}))
elif cmd == "ls":
    issue = next((a.split("=", 1)[1] for a in args if a.startswith("group=")), "")
    states = json.loads((D / "states.json").read_text())
    gone = json.loads((D / "gone.json").read_text()) if (D / "gone.json").exists() else []
    print(json.dumps({"terminals": [] if issue in gone else [{"name": f"{issue}-{role}", "state": "live", "status": status}
                                                             for role, status in states.items()]}))
elif cmd == "get":
    states = json.loads((D / "states.json").read_text())
    sys.exit(0 if args[1].rsplit("-", 1)[1] in states else 1)
elif cmd == "run":
    with open(D / "calls.jsonl", "a") as fh:
        fh.write(json.dumps(args) + "\n")
    SHELLS.write_text(json.dumps(shells + [args[args.index("--name") + 1]]))
elif cmd in ("kill", "rm") and args[1] in shells:
    with open(D / "calls.jsonl", "a") as fh:
        fh.write(json.dumps(args) + "\n")
    SHELLS.write_text(json.dumps([n for n in shells if n != args[1]]))
elif cmd == "read":
    name = args[-1]
    screen = D / f"{name}.screen"
    sys.stdout.write(screen.read_text() if screen.exists() else "")
elif cmd in ("send", "keys"):
    if (D / "fail").exists():
        sys.exit(1)
    with open(D / "calls.jsonl", "a") as fh:
        fh.write(json.dumps(args) + "\n")
    if cmd == "keys":
        states, role = json.loads((D / "states.json").read_text()), args[1].rsplit("-", 1)[1]
        stopped = args[2:] == ["esc"] and states.get(role) == "working"
        (D / f"{args[1]}.screen").write_text(f"● Bash(npm install date-fns)\n  ⎿  {'Interrupted' if stopped else 'added 1 package'}\n"
                                             f"{'' if stopped else '✻ Working… (esc to interrupt)'}\n")
        states[role] = "idle" if stopped else "working"
        (D / "states.json").write_text(json.dumps(states))
elif cmd == "attach" and (D / "attach.txt").exists():
    sys.stdout.write((D / "attach.txt").read_text())
    sys.stdout.flush()
    for line in sys.stdin:
        sys.stdout.write(f"got:{line.strip()}\n")
        sys.stdout.flush()
elif cmd in ("kill", "rm"):
    if cmd == "rm":
        with open(D / "calls.jsonl", "a") as fh:
            fh.write(json.dumps(args) + "\n")
    states = json.loads((D / "states.json").read_text())
    states.pop(args[1].rsplit("-", 1)[1], None)
    (D / "states.json").write_text(json.dumps(states))
else:
    sys.exit(2)
