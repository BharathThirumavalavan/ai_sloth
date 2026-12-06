from pathlib import Path

import cards
import db
import group_read
import stages
import steps


def waiting(d: Path) -> int:
    asked = group_read.open_questions(group_read.jsonl(d / "inbox.jsonl"), group_read.jsonl(d / "talk-sent.jsonl"))
    return (len(asked)
            + sum(1 for c in cards.listing(d) if c.get("state") == "waiting" and c.get("newest"))
            + sum(1 for p in cards.permission_cards(d) if p.get("state") == "waiting"))


def workflow_order() -> list:
    f, _ = steps.read(steps.ROOT / "flows.json")
    flows = (f or {}).get("flows") or []
    lists = [got for fl in flows for got in (fl.get("steps") or {}).values() if isinstance(got, list) and got]
    places, first = {}, []
    for got in lists:
        for i, sid in enumerate(got):
            places.setdefault(sid, []).append(i / len(got))
            if sid not in first:
                first.append(sid)
    return sorted(first, key=lambda sid: (sum(places[sid]) / len(places[sid]), first.index(sid)))


def last_step_done(d: Path, sid: str) -> bool:
    if not (d / "ai_sloth.db").exists():
        return False
    sql = "SELECT 1 FROM steps WHERE step_id = ? AND status = 'done'"
    return bool(db.with_task(d, lambda c: db.rows(c, sql, (sid,))))


def card(d: Path, j: dict) -> dict:
    s = stages.load(d)
    row = {"id": j.get("name") or d.name[len("sloth-"):], "issue": d.name,
           "title": j.get("task_title") or j.get("name") or d.name, "folder": str(d),
           "archived": bool(j.get("archived_at")), "waiting_for_you": waiting(d),
           "column": "chat", "step_id": None, "step_name": None, "step_index": None, "step_count": None}
    if not s or s is stages.BROKEN:
        return row
    ids, n = stages.ids(s), s["stage"]
    done = (d / "published.json").exists() or (n == len(ids) and last_step_done(d, ids[-1]))
    row.update(step_id=stages.current(s), step_name=stages.name(s), step_index=n, step_count=len(ids))
    row["column"] = "done" if done else row["step_id"]
    return row


def step_name(files: dict, sid: str) -> str:
    return (files.get(sid) or {}).get("name") or sid.replace("-", " ").capitalize()


def board(issue: str, g: Path) -> dict:
    tasks = []
    for d in sorted(Path(g).parent.glob("sloth-*")):
        j = group_read.load(d / "group.json", {})
        if isinstance(j, dict) and j.get("front") == "ai_sloth":
            tasks.append(card(d, j))
    files, order = steps.load()[0], workflow_order()
    used = {t["column"] for t in tasks} - {"chat", "done"}
    used_steps = sorted(used, key=lambda sid: order.index(sid) if sid in order else len(order))
    return {"ok": True, "steps": [{"id": sid, "name": step_name(files, sid)} for sid in used_steps],
            "tasks": tasks, "archived_count": sum(1 for t in tasks if t["archived"])}


COMMANDS = {"board": board}
