#!/usr/bin/env python3
"""The task's stage (ai_sloth tasks): the one owner of <group>/stage.json. The stages are docs/STAGES.md.

A stage moves forward only when the agent signed it off (`sign`) and the user approved a stage card (cards.py do calls
`move`); a stage passed over needs the user's "not needed" on that card. A move back needs only the card and its reason,
which stays listed as work to pick up until the task moves on past that stage again. Code is edited only in stages 3
and 5. A task with no stage.json (started before the stages) has no stage gate.

  stages.py start <group> [--no-code]   make stage.json at stage 1 (a task with no code ends after stage 5)
  stages.py show <group>                the stage record and its line for the status (JSON)
  stages.py sign <group> "<what>"       the agent signs off the current stage, saying what it checked"""
import fcntl
import json
import os
import sys
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

NAMES = ("Gaps and dependencies", "Plan", "Implementation", "Testing", "Revisions", "Review", "Publish", "Deploy to staging", "Deploy live")
EDITS = (3, 5)  # Implementation and Revisions
NO_CODE_LAST = 5


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def path(g):
    return Path(g) / "stage.json"


BROKEN = {"broken": True}  # stage.json is there but cannot be read: the gate stays shut rather than open


def load(g):
    """The task's stage record; None for a task without stages; BROKEN when stage.json cannot be read."""
    if not path(g).exists():
        return None
    try:
        s = json.loads(path(g).read_text())
        return s if isinstance(s, dict) and isinstance(s.get("stage"), int) else BROKEN
    except (OSError, ValueError):
        return BROKEN


def save(g, s):
    fd, tmp = tempfile.mkstemp(prefix=".stage.", dir=g)  # a fresh file each time: nothing set up in advance is written through
    with os.fdopen(fd, "w") as fh:
        fh.write(json.dumps(s, indent=1) + "\n")
    os.replace(tmp, path(g))


@contextmanager
def locked(g, name=".stage.lock"):
    fd = os.open(Path(g) / name, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)  # never through a link
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def stage_at(s, at):
    """The name of the stage a task was at, at that time, as a slug ('plan'); None for a task without stages."""
    if not s or "history" not in s:
        return None
    history = s["history"]
    n = next((h["to"] for h in reversed(history) if h["at"] <= at), history[0]["from"] if history else s["stage"])
    return NAMES[n - 1].lower().replace(" ", "-")


def last(s):
    return len(NAMES) if s.get("code", True) else NO_CODE_LAST


def line(s):
    """'Stage 3 of 9: Implementation', with who has signed it off."""
    n, signed = s["stage"], s.get("signed") or {}
    open_work = sum(1 for r in s.get("reopened") or [] if not r.get("done"))
    return (f"Stage {n} of {last(s)}: {NAMES[n - 1]}; agent sign-off: {'yes' if signed.get('agent') else 'not yet'}"
            + (f"; {open_work} reason{'s' if open_work != 1 else ''} to pick up from moves back" if open_work else ""))


def start(g, code=True):
    with locked(g):
        if load(g) is None:
            save(g, {"stage": 1, "code": code, "signed": {"agent": None, "user": None}, "skipped": [], "history": [], "reopened": []})
    return load(g)


def sign(g, what, stage=None):
    """The agent signs off the current stage (the one named, when given): it says what it checked. A new move clears it."""
    if not str(what).strip():
        return False, "Say what you checked: stages.py sign <group> \"<what>\"."
    with locked(g):
        s = load(g)
        if s is None or s is BROKEN:
            return False, "This task has no stages, or its stage.json cannot be read."
        if stage is not None and (type(stage) is not int or stage != s["stage"]):
            return False, f"The task is at stage {s['stage']}; you sign off only the stage it is at."
        s["signed"]["agent"] = {"at": now(), "what": str(what).strip()}
        save(g, s)
    return True, f"signed off stage {s['stage']} ({NAMES[s['stage'] - 1]}): the user's stage card moves it on"


REVIEW = 6


def problems(s, frm, to, why, not_needed, g=None):
    """Why this move may not happen; [] when it may. frm is the stage the card was issued at. With the group folder, a
    move past Review also waits for every blocking review comment to end (comments.py)."""
    if s is None or s is BROKEN:
        return ["This task has no stages, or its stage.json cannot be read."]
    cur, end = s["stage"], last(s)
    if frm != cur:
        return [f"This card moves from stage {frm}, but the task is at stage {cur} ({NAMES[cur - 1]}): issue a new card."]
    if not isinstance(to, int) or isinstance(to, bool) or not 1 <= to <= end:
        return [f"\"to\" is a stage from 1 to {end}."]
    if not str(why or "").strip():
        return ["Every move says why."]
    if not (isinstance(not_needed, list) and all(isinstance(n, int) and not isinstance(n, bool) for n in not_needed)):
        return ["\"not_needed\" is a list of stage numbers."]
    if to == cur:
        return [f"The task is already at stage {cur} ({NAMES[cur - 1]})."]
    if to < cur:
        return [] if not not_needed else ["A move back marks nothing not needed."]
    passed = set(range(cur + 1, to))
    if not set(not_needed) <= passed | {cur}:
        return [f"\"not_needed\" names only the stages this move passes over ({', '.join(map(str, sorted(passed | {cur})))})."]
    bad = [f"Stage {n} ({NAMES[n - 1]}) is passed over: the user marks it not needed on this card, or the task goes through it."
           for n in sorted(passed - set(not_needed))]
    if not (s.get("signed") or {}).get("agent") and cur not in not_needed:
        bad.append(f"The agent has not signed off stage {cur} ({NAMES[cur - 1]}): it runs stages.py sign first, or the user marks it not needed.")
    if g is not None and cur <= REVIEW < to:
        import comments
        held = [c["id"] for c in comments.open_blocking(g)]
        if held:
            bad.append(f"{len(held)} blocking review comment{'s are' if len(held) > 1 else ' is'} still open ({', '.join(held)}): "
                       "Review moves on when the user has resolved, closed or cancelled each one.")
    return bad


def move(g, frm, to, why, card, not_needed=()):
    """Move the task on an approved stage card. Returns (ok, what happened)."""
    with locked(g):
        s = load(g)
        bad = problems(s, frm, to, why, list(not_needed), g)
        if bad:
            return False, " ".join(bad)
        cur, at = s["stage"], now()
        if to > cur:
            s["skipped"] += [{"stage": n, "card": card, "why": why, "at": at} for n in sorted(not_needed)]
            for r in s["reopened"]:
                if not r["done"] and r["stage"] < to:
                    r["done"] = True
        else:
            s["reopened"].append({"stage": to, "from": cur, "why": why, "at": at, "card": card, "done": False})
        s["history"].append({"at": at, "from": cur, "to": to, "why": why, "card": card,
                             "agent": (s.get("signed") or {}).get("agent"), "not_needed": sorted(not_needed)})
        s["stage"], s["signed"] = to, {"agent": None, "user": None}
        save(g, s)
    return True, f"the task moved from stage {cur} ({NAMES[cur - 1]}) to stage {to} ({NAMES[to - 1]})"


def edit_refusal(g):
    """Why the task's code may not be edited at its stage; None when it may (or the task has no stages)."""
    s = load(g)
    if s is BROKEN:
        return "The task's stage.json cannot be read, so no code is edited until it is mended. Tell the user in a note."
    if s is None or s["stage"] in EDITS:
        return None
    return (f"The task is at stage {s['stage']} ({NAMES[s['stage'] - 1]}): code is edited only in stage 3 (Implementation) and stage 5 "
            "(Revisions). Message the coordinator to move the task with a stage card the user approves.")


def main(argv):
    if len(argv) >= 2 and argv[0] == "start":
        s = start(argv[1], code="--no-code" not in argv[2:])
        print(json.dumps({**s, "line": line(s)}))
        return 0
    if len(argv) == 2 and argv[0] == "show":
        s = load(argv[1])
        print(json.dumps({"line": "stage.json cannot be read"} if s is BROKEN else {**s, "line": line(s)} if s else {"line": "no stages (a task started before them)"}))
        return 0
    if len(argv) == 3 and argv[0] == "sign":
        ok, text = sign(argv[1], argv[2])
        print(text, file=sys.stdout if ok else sys.stderr)
        return 0 if ok else 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
