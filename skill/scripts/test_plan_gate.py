#!/usr/bin/env python3
"""A Build session's code opens on the approved Code change approval of the current plan version; a view session never edits code."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


W, G = T / "w", T / "sloth-build"
(W / "app").mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(W)}, "agents": {"chat1": {"helper": True, "step": "implement"}}}))
subprocess.run(["git", "-C", str(W / "app"), "init", "-q"], check=True)
CODE = W / "app" / "a.py"


def plan(version):
    (G / "plan.md").write_text(f"version: {version}\n---\n**What I understood:** fix the reminder\n"
                               "| What changes | Why | Side effect |\n|---|---|---|\n| The reminder goes out once | asked | none |\n")


plan(1)
spec = cards.plan_spec(G)
ok("G1 the card is titled as a code change approval", spec["title"] == "Code change approval: 1 change (plan version 1)")
ok("G2 before the approval the code stays closed, and the reason says how to open it", cards.code_refusal(G, CODE, "build") == cards.PLAN_CLOSED)
c = cards.new(G, spec)
issued = json.loads((G / "cards" / f"{c['id']}.v{c['version']}.json").read_text())
with open(G / "card-answers.jsonl", "a") as f:
    f.write(json.dumps({**{k: issued[k] for k in ("id", "version", "hash", "kind")}, "choice": "approve", "text": "",
                        "at": "2026-12-14T00:00:00Z", "by": "window"}) + "\n")
done = cards.do(G, c["id"])
ok("G3 approving it opens the code", done[0] and "the code is open" in done[1] and cards.code_refusal(G, CODE, "build") is None)
ok("G3b a session whose type does not change code stays closed", cards.code_refusal(G, CODE, "view") == cards.VIEW_ONLY)
plan(2)
ok("G4 a new plan version closes the code again until it is approved", cards.code_refusal(G, CODE, "build") == cards.PLAN_CLOSED)

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
