from collections.abc import Callable, Iterator
from pathlib import Path

import comments
import db
import filetree as FT
import group_read as R
import skills
import task_docs

Find = Callable[[str], list[dict]]
MOST = 200


def in_chats(g: Path, find: Find) -> Iterator[dict]:
    agents = R.load(g / "group.json", {}).get("agents") or {}
    names = {n: a.get("label") or "Chat" for n, a in agents.items() if a.get("helper") and not a.get("ended")}
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    yours = {f"u{i}": x.get("to") for i, x in enumerate(sent, 1)} | {f"n{k}": x.get("to") for k, x in enumerate(notes, 1) if R.chat_comments(x) is not None}
    asked = {f"n{k}": [q["question"] for q in R.questions(x)] for k, x in enumerate(notes, 1) if x.get("ask")}
    for m in reversed(R.messages(g)):
        chat = yours.get(m["id"]) or m["author"]
        if chat not in names:
            continue
        for text in (m["text"], *(q for q in asked.get(m["id"], ()) if q not in m["text"])):
            for row in find(text):
                yield {**row, "open": f"msg:{m['id']}", "where": f"{names[chat]} · {'you' if m['id'] in yours else 'reply'}"}


def in_docs(g: Path, find: Find, goals: bool) -> Iterator[dict]:
    for d in task_docs.listing(g):
        if (d["kind"] == "goal") != goals:
            continue
        address, file = f"doc:{d['slug']}", g / d["path"]
        for row in find(d["title"]):
            yield {**row, "open": address, "where": "Title"}
        for row in find(file.read_text(encoding="utf-8", errors="replace")) if file.is_file() else ():
            yield {**row, "open": f"{address}#L{row['line']}", "where": f"{d['title']} · line {row['line']}"}


def in_decisions(g: Path, find: Find) -> Iterator[dict]:
    for d in db.list_decisions(g):
        for text, where in ((d["what"], "Decision"), (d["reason"], f"Why: {d['what']}")):
            for row in find(text or ""):
                yield {**row, "open": f"decision:{d['id']}", "where": where}


def in_dictionary(g: Path, find: Find) -> Iterator[dict]:
    for w in db.list_words(g):
        for row in find(f"{w['word']}: {w['meaning']}"):
            yield {**row, "open": f"word:{w['word']}", "where": "Word"}


def in_comments(g: Path, find: Find) -> Iterator[dict]:
    for c in comments.records(g):
        if c["status"] == "deleted":
            continue
        for text in (c["body"], *(r.get("body") or "" for r in c.get("replies") or [])):
            for row in find(text):
                yield {**row, "open": f"comment:{c['id']}", "where": f"{c['file'].removeprefix('doc:')} · line {c['line']}"}


def in_skill_names(find: Find) -> Iterator[dict]:
    listed = skills.listing()
    for s in [s for group in (*listed["plugins"], *listed["bundled"]) for s in group["skills"]]:
        for row in find(s["name"]):
            yield {**row, "open": f"skill:{s['full']}", "where": s["full"].split(":")[0]}


PLACES = {
    "chats": in_chats,
    "docs": lambda g, find: in_docs(g, find, goals=False),
    "decisions": in_decisions,
    "dictionary": in_dictionary,
    "goals": lambda g, find: in_docs(g, find, goals=True),
    "comments": in_comments,
    "skills": lambda g, find: in_skill_names(find),
}
NEEDS_TASK_DB = {"docs", "decisions", "dictionary", "goals"}


def search(g: Path, query: str, places: list[str], regex: bool, case: bool, word: bool) -> list[dict]:
    find, found = FT.line_finder(query, regex, case, word), []
    for place in [p for p in PLACES if p in places]:
        rows = [] if place in NEEDS_TASK_DB and not (g / "ai_sloth.db").exists() else list(PLACES[place](g, find))
        found.append({"place": place, "rows": rows[:MOST], "count": len(rows)})
    return found
