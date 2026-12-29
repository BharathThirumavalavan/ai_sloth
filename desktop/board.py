from pathlib import Path

import calls
import cards
import group_read
import publish
import steps
import system


def role_of(by: object) -> str:
    return str(by or "").removeprefix("agent:")


def waiting_items(d: Path) -> list:
    notes = group_read.jsonl(d / "inbox.jsonl")
    asks = [i for i, n in enumerate(notes, 1) if group_read.KINDS.get(n.get("kind"), ("", ""))[1]]
    still = group_read.open_questions(notes, group_read.jsonl(d / "talk-sent.jsonl"))
    out = [{"kind": "question", "role": role_of(notes[asks[q - 1] - 1].get("from")), "target": f"msg:n{asks[q - 1]}"}
           for q in sorted(still)]
    out += [{"kind": "card", "role": role_of(c.get("by")), "target": f"card:{c['id']}"}
            for c in cards.listing(d) if c.get("state") == "waiting" and c.get("newest")]
    out += [{"kind": "card", "role": role_of(c.get("by")), "target": f"card:{c.get('id')}"}
            for c in calls.ask_cards(d.name, d)["cards"] if "answer" in c and c["answer"] is None]
    out += [{"kind": "permission", "role": role_of(p.get("role")), "target": f"permission:{p['id']}"}
            for p in cards.permission_cards(d) if p.get("state") == "waiting"]
    return out


def waiting(d: Path) -> int:
    return len(waiting_items(d))


def changed_at(d: Path) -> float:
    return max((f.stat().st_mtime for f in d.iterdir() if f.is_file()), default=0)


def chats(d: Path, j: dict) -> list:
    reached, live = group_read.live_terminals(d.name)
    names, icons = steps.load()[0], steps.icons()
    return [{"name": n, "label": a.get("label") or "Chat", "type": step_name(names, a["step"]) if a.get("step") else None, "icon": icons[a.get("step")],
             "state": live.get(f"{d.name}-{n}", "stopped") if reached else "unknown"}
            for n, a in reversed((j.get("agents") or {}).items()) if isinstance(a, dict) and a.get("helper") and not a.get("ended")]


def card(d: Path, j: dict) -> dict:
    return {"id": j.get("name") or d.name[len("sloth-"):], "issue": d.name, "title": j.get("task_title") or j.get("name") or d.name,
            "folder": str(d), "archived": bool(j.get("archived_at")), "waiting_for_you": waiting(d), "at": changed_at(d) * 1000,
            "cwd": system.shell_path((j.get("cwd") or {}).get("coordinator") or ""), "chats": chats(d, j), "pull_requests": publish.pull_requests(d)}


def step_name(files: dict, sid: str) -> str:
    return (files.get(sid) or {}).get("name") or sid.replace("-", " ").capitalize()


def board(issue: str, g: Path) -> dict:
    tasks = []
    for d in sorted(Path(g).parent.glob("sloth-*")):
        j = group_read.load(d / "group.json", {})
        if isinstance(j, dict) and j.get("front") == "ai_sloth":
            tasks.append(card(d, j))
    return {"ok": True, "tasks": tasks, "archived_count": sum(1 for t in tasks if t["archived"])}


COMMANDS = {"board": board}
