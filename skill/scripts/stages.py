#!/usr/bin/env python3
HELP = """The task's steps (ai_sloth tasks): the one owner of <group>/stage.json. A task starts as a plain chat with no steps;
when the user picks a flow and a size, `start` records them with the step list flows.json gives (steps.py). "Stage n"
is the task's n-th step.

A step moves forward only when its session signed it off (`sign`) and the user approved a stage card (cards.py do calls
`move`); a step passed over needs the user's "not needed" on that card. A move back needs only the card and its reason,
which stays listed as work to pick up until the task moves on past that step again; after a failed test or review the
user's Back to Implement / Back to Plan click is one too (`back`). Code is edited only in a step whose file says
may_change_code. A task with no stage.json (a plain chat) has no step gate.

  stages.py start <group> <flow> <size>     record the flow and size; the task is at its first step
  stages.py show <group>                    the record, its current step and its line for the status (JSON)
  stages.py sign <group> "<what>"           the step's session signs it off, saying what it checked
  stages.py back <group> <step id> "<why>"  the user's click after a failed test or review: back to Implement or Plan"""
import json
import re
import sys
from pathlib import Path

import disk
import steps as S
from disk import now

BACK_FROM = ("test", "review")
BACK_TO = ("implement", "plan", "case-plan-change")


def default_ids():
    return S.flow_steps("feature", "journey")[0] or []


DEFAULT = default_ids()


def ids(s):
    return list(s.get("steps") or DEFAULT)


def names(s):
    files = S.load()[0]
    return [(files.get(i) or {}).get("name") or i.replace("-", " ").capitalize() for i in ids(s)]


def name(s, n=None):
    ns, n = names(s), s["stage"] if n is None else n
    return ns[min(max(n, 1), len(ns)) - 1] if ns else f"step {n}"


def current(s):
    i = ids(s)
    return i[min(max(s["stage"], 1), len(i)) - 1] if i else ""


def may_change_code(s: dict) -> bool:
    return bool((S.load()[0].get(current(s)) or {}).get("may_change_code"))


def path(g):
    return Path(g) / "stage.json"


BROKEN = {"broken": True}


def load(g):
    if not path(g).exists():
        return None
    try:
        s = json.loads(path(g).read_text())
        return s if isinstance(s, dict) and isinstance(s.get("stage"), int) else BROKEN
    except (OSError, ValueError):
        return BROKEN


def save(g, s):
    disk.save(path(g), json.dumps(s, indent=1) + "\n")


def locked(g, name=".stage.lock"):
    return disk.locked(Path(g) / name)


def stage_at(s, at):
    if not s or "history" not in s:
        return None
    history = s["history"]
    n = next((h["to"] for h in reversed(history) if h["at"] <= at), history[0]["from"] if history else s["stage"])
    return name(s, n).lower().replace(" ", "-")


def last(s):
    return len(ids(s))


def line(s):
    signed = s.get("signed") or {}
    open_work = sum(1 for r in s.get("reopened") or [] if not r.get("done"))
    return (f"Step {s['stage']} of {last(s)}: {name(s)}; agent sign-off: {'yes' if signed.get('agent') else 'not yet'}"
            + (f"; {open_work} reason{'s' if open_work != 1 else ''} to pick up from moves back" if open_work else ""))


def start(g, flow, size):
    got, why = S.flow_steps(flow, size)
    if why:
        return None, why
    with locked(g):
        s = load(g)
        if s is None:
            save(g, {"flow": flow, "size": size, "steps": got, "stage": 1, "started": now(), "signed": {"agent": None, "user": None},
                     "skipped": [], "history": [], "reopened": []})
        elif s is BROKEN or (s.get("flow"), s.get("size")) != (flow, size):
            return None, ("The task's stage.json cannot be read." if s is BROKEN else
                          f"This task already runs {s.get('flow') or 'the steps made before flows'} at size {s.get('size') or 'none'}; "
                          "its steps are changed with + and Remove, not by starting again.")
    return load(g), None


def sign(g, what, stage=None):
    if not str(what).strip():
        return False, "Say what you checked: stages.py sign <group> \"<what>\"."
    with locked(g):
        s = load(g)
        if s is None or s is BROKEN:
            return False, "This task has no steps, or its stage.json cannot be read."
        if stage is not None and (type(stage) is not int or stage != s["stage"]):
            return False, f"The task is at stage {s['stage']}; you sign off only the stage it is at."
        s["signed"]["agent"] = {"at": now(), "what": str(what).strip()}
        save(g, s)
    return True, f"signed off stage {s['stage']} ({name(s)}): the user's stage card moves it on"


def problems(s, frm, to, why, not_needed, g=None):
    if s is None or s is BROKEN:
        return ["This task has no steps, or its stage.json cannot be read."]
    cur, end = s["stage"], last(s)
    if frm != cur:
        return [f"This card moves from stage {frm}, but the task is at stage {cur} ({name(s)}): issue a new card."]
    if not isinstance(to, int) or isinstance(to, bool) or not 1 <= to <= end:
        return [f"\"to\" is a stage from 1 to {end}."]
    if not str(why or "").strip():
        return ["Every move says why."]
    if not (isinstance(not_needed, list) and all(isinstance(n, int) and not isinstance(n, bool) for n in not_needed)):
        return ["\"not_needed\" is a list of stage numbers."]
    if to == cur:
        return [f"The task is already at stage {cur} ({name(s)})."]
    if to < cur:
        return [] if not not_needed else ["A move back marks nothing not needed."]
    passed = set(range(cur + 1, to))
    if not set(not_needed) <= passed | {cur}:
        return [f"\"not_needed\" names only the stages this move passes over ({', '.join(map(str, sorted(passed | {cur})))})."]
    bad = [f"Stage {n} ({name(s, n)}) is passed over: the user marks it not needed on this card, or the task goes through it."
           for n in sorted(passed - set(not_needed))]
    if not (s.get("signed") or {}).get("agent") and cur not in not_needed:
        bad.append(f"The agent has not signed off stage {cur} ({name(s)}): it runs stages.py sign first, or the user marks it not needed.")
    review = ids(s).index("review") + 1 if "review" in ids(s) else 0
    if g is not None and review and cur <= review < to:
        import comments
        held = [c["id"] for c in comments.open_blocking(g)]
        if held:
            bad.append(f"{len(held)} blocking review comment{'s are' if len(held) > 1 else ' is'} still open ({', '.join(held)}): "
                       "Review moves on when the user has resolved, closed or cancelled each one.")
    return bad


def move(g, frm, to, why, card, not_needed=()):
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
    return True, f"the task moved from stage {cur} ({name(s, cur)}) to stage {to} ({name(s, to)})"


def back(g, to, why):
    s = load(g)
    if s is None or s is BROKEN:
        return False, "This task has no steps, or its stage.json cannot be read."
    if current(s) not in BACK_FROM:
        return False, f"Going back is offered after a failed test or review; the task is at stage {s['stage']} ({name(s)})."
    i = ids(s)
    if to not in BACK_TO or to not in i or i.index(to) + 1 >= s["stage"]:
        return False, f"From here the task goes back to one of: {', '.join(x for x in BACK_TO if x in i[:s['stage'] - 1]) or 'none'}."
    if not str(why or "").strip():
        return False, "Say what failed: it stays listed as work to pick up."
    return move(g, s["stage"], i.index(to) + 1, str(why).strip(), "back")


MODEL = re.compile(r"[a-z0-9][a-z0-9.\-\[\]]{0,59}")


def edit_steps(g, change):
    with locked(g):
        s = load(g)
        if s is None or s is BROKEN:
            return False, "This task runs no steps yet, or its stage.json cannot be read."
        why = change(s)
        if why:
            return False, why
        save(g, s)
    return True, f"The steps are now: {', '.join(names(s))}. The task stays at stage {s['stage']}."


def later(s, n):
    if type(n) is int and s["stage"] < n <= last(s):
        return None
    if s["stage"] >= last(s):
        return "Every step of this task has started; a started step stays."
    return f"Only a step not yet started changes: a stage from {s['stage'] + 1} to {last(s)}."


def add_step(g, sid, after):
    def change(s):
        if sid not in S.load()[0]:
            return f"There is no step file {sid}; the steps are {', '.join(S.load()[0])}."
        if type(after) is not int or not s["stage"] <= after <= last(s):
            return f"A step is added after a stage from {s['stage']} (the stage the task is at) to {last(s)}."
        s["steps"] = ids(s)[:after] + [sid] + ids(s)[after:]
        return None
    return edit_steps(g, change)


def remove_step(g, n):
    def change(s):
        why = later(s, n)
        if not why:
            s["steps"] = ids(s)[:n - 1] + ids(s)[n:]
        return why
    return edit_steps(g, change)


def set_model(g, n, model):
    def change(s):
        why = later(s, n) or (None if isinstance(model, str) and MODEL.fullmatch(model) else
                              "A model is its id in small letters, digits, dots and dashes, as claude-opus-5-5.")
        if not why:
            s["models"] = {**(s.get("models") or {}), ids(s)[n - 1]: model}
        return why
    return edit_steps(g, change)


EFFORTS = ("low", "medium", "high", "xhigh", "max")


def set_effort(g, n, effort):
    def change(s):
        why = later(s, n) or (None if effort in EFFORTS else f"An effort is one of {', '.join(EFFORTS)}.")
        if not why:
            s["efforts"] = {**(s.get("efforts") or {}), ids(s)[n - 1]: effort}
        return why
    return edit_steps(g, change)


def reached_at(g, sid):
    s = load(g)
    if not s or s is BROKEN or sid not in ids(s):
        return None
    n = ids(s).index(sid) + 1
    if n == 1:
        return s.get("started") or True
    return next((h["at"] for h in s.get("history") or [] if h.get("to") == n), None)


def edit_refusal(g):
    s = load(g)
    if s is BROKEN:
        return "The task's stage.json cannot be read, so no code is edited until it is mended. Tell the user in a note."
    if s is None:
        return None
    sid = current(s)
    f = S.load()[0].get(sid)
    if f is None:
        return f"The task's step {sid} has no step file that can be read, so no code is edited until it is mended. Tell the user in a note."
    if f.get("may_change_code"):
        return None
    return (f"The task is at stage {s['stage']} ({name(s)}), whose goal is: {f.get('goal') or 'see your step'} This step does not "
            "change code, so the edit was not made. If you think the change is needed now, tell the user in the chat what and why, "
            "and suggest moving on to a step that changes code; the user decides.")


def main(argv):
    if len(argv) in (2, 4) and argv[0] == "start":
        s, why = start(argv[1], *(argv[2:] or ["feature", "journey"]))
        print(why or json.dumps({**s, "line": line(s)}), file=sys.stderr if why else sys.stdout)
        return 1 if why else 0
    if len(argv) == 2 and argv[0] == "show":
        s = load(argv[1])
        print(json.dumps({"line": "stage.json cannot be read"} if s is BROKEN else
                         {**s, "line": line(s), "step": current(s), "name": name(s), "names": names(s)} if s else {"line": "no steps (a plain chat)"}))
        return 0
    if len(argv) == 3 and argv[0] == "sign":
        ok, text = sign(argv[1], argv[2])
        print(text, file=sys.stdout if ok else sys.stderr)
        return 0 if ok else 1
    if len(argv) == 4 and argv[0] == "back":
        ok, text = back(argv[1], argv[2], argv[3])
        print(text, file=sys.stdout if ok else sys.stderr)
        return 0 if ok else 1
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
