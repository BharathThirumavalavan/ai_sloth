#!/usr/bin/env python3
from pathlib import Path

import db
import step_files

KINDS = ("case", "slice", "plan-item")
STATES = ("todo", "doing", "done", "changed", "dropped", "assumed")
FIELDS = ("kind", "title", "state", "note", "slice")
TOOL = {"name": "progress",
        "description": "Create or update items of the 'where we are' list, and your step's doing-now line. An item with an id is updated "
                       "(only the fields you give); without one it is created and needs kind and title. Say assumed for what you took "
                       "as given without the user's word, changed for what is done but differs from the plan (note says how and why).",
        "inputSchema": {"type": "object", "properties": {
            "items": {"type": "array", "items": {"type": "object", "properties": {
                "id": {"type": "string", "description": "The item's id, as p-3; leave out to create one"},
                "kind": {"type": "string", "enum": list(KINDS)}, "title": {"type": "string", "description": "One small change, in the user's words, as what now happens: "
                                                                               "'Says \"took too long to open\" for a slow file, not \"broken\"'. Two changes are two items"},
                "state": {"type": "string", "enum": list(STATES)}, "note": {"type": "string"},
                "slice": {"type": "string", "description": "A case's slice: the slice item's id"}}}},
            "doing_now": {"type": "string", "description": "One line: what you are doing now"}}}}
TOOLS = [TOOL]
NAMES = {"progress"}


def item_problem(x, have):
    if not isinstance(x, dict) or any(k in x and not isinstance(x[k], str) for k in ("id", *FIELDS)):
        return "each item is an object of text fields"
    if x.get("id") and x["id"] not in have:
        return f"there is no item {x['id']}"
    if not x.get("id") and not (x.get("kind") and str(x.get("title") or "").strip()):
        return "a new item needs kind and title"
    if x.get("kind", "case") not in KINDS or x.get("state", "todo") not in STATES:
        return f"kind is one of {', '.join(KINDS)}; state is one of {', '.join(STATES)}"
    if x.get("slice") and have.get(x["slice"]) != "slice":
        return f"{x['slice']} is not a slice item"
    return None


def save_item(c, x, step, role):
    cols = {k: x[k].strip() if k == "title" else x[k] for k in FIELDS if k in x}
    if not x.get("id"):
        return db.insert(c, "progress", {**cols, "step": step, "session": role}), "create"
    with c:
        sets = {**cols, "updated_at": db.now()}
        c.execute(f"UPDATE progress SET {', '.join(f'{k} = ?' for k in sets)} WHERE id = ?", [*sets.values(), x["id"]])
    return x["id"], "update"


def update(g, role, a):
    items, doing = a.get("items") or [], a.get("doing_now")
    if not isinstance(items, list) or (doing is not None and not isinstance(doing, str)) or (not items and doing is None):
        return False, "progress takes items (a list) and or doing_now (one line)."
    session = step_files.step_of(g, role)

    def go(c):
        have = {r["id"]: r["kind"] for r in db.rows(c, "SELECT id, kind FROM progress")}
        bad = [f"item {n}: {p}" for n, x in enumerate(items, 1) if (p := item_problem(x, have))]
        if bad:
            return False, "Nothing saved: " + "; ".join(bad) + "."
        step = db.keep_step(c, session)
        done = [save_item(c, x, step, role) for x in items]
        for pid, act in done:
            db.insert(c, "changes", {"by": f"agent:{role}", "address": f"progress:{pid}", "action": act})
        said = f"Saved {', '.join(f'progress:{p}' for p, _ in done)}." if done else ""
        if doing is not None and step:
            with c:
                c.execute("UPDATE steps SET doing_now = ? WHERE id = ?", (doing.strip(), step))
            said += " The doing-now line is saved."
        elif doing is not None:
            said += " This session has no type, so the doing-now line is not saved."
        return True, said.strip()
    return db.with_task(Path(g), go)


def listing(g):
    def go(c):
        items = db.rows(c, "SELECT * FROM progress ORDER BY rowid")
        proof = db.rows(c, "SELECT * FROM evidence ORDER BY rowid")
        run = db.rows(c, "SELECT doing_now FROM steps WHERE status = 'running'")
        for x in items:
            x["evidence"] = [e for e in proof if e["progress"] == x["id"]]
        return {"items": items, "doing_now": run[0]["doing_now"] if run else None}
    return db.with_task(Path(g), go)


def writer(x):
    return x.get("session") or x.get("step")


def assumed_item(g, pid):
    found = db.with_task(Path(g), lambda c: db.rows(c, "SELECT * FROM progress WHERE id = ? AND state = 'assumed'", (pid,)))
    return found[0] if found else None


def answer_text(x, answer):
    return f"About your assumption \"{x['title']}\": {answer}"


def keep_answer(g, pid, answer, waiting):
    def go(c):
        with c:
            c.execute("UPDATE progress SET answer = ?, answer_waiting = ? WHERE id = ?", (answer, int(waiting), pid))
    db.with_task(Path(g), go)


def answers_waiting(g, role):
    if not (Path(g) / "ai_sloth.db").exists():
        return ""

    def go(c):
        rows = [x for x in db.rows(c, "SELECT * FROM progress WHERE answer_waiting = 1 ORDER BY rowid") if writer(x) == role]
        with c:
            c.executemany("UPDATE progress SET answer_waiting = 0 WHERE id = ?", [(x["id"],) for x in rows])
        return "\n".join(answer_text(x, x["answer"]) for x in rows)
    return db.with_task(Path(g), go)


def call(g, role, name, a):
    return update(g, role, a)
