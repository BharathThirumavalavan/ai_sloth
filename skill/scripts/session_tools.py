#!/usr/bin/env python3
import json
import subprocess
import sys
from pathlib import Path

import activity
import card_tools
import cards
import comments
import db
import handoffs

TEXT = {"type": "string"}
EVIDENCE = ("request", "response", "screenshot", "log")
TOOLS = [
    {"name": "comment_resolve",
     "description": "After you did what a user's comment on a document asks, mark it resolved, saying what was done. Review findings "
                    "are resolved or closed by the user only.",
     "inputSchema": {"type": "object", "required": ["id", "how"], "properties": {
         "id": {**TEXT, "description": "The comment's id, as k12"}, "how": {**TEXT, "description": "What was done, in plain words"}}}},
    {"name": "handoff_read",
     "description": "The previous step's handoff, with the resume check against git: each repository's branch and last commit against its "
                    "Header, each file and line in Changes still there. Tell the user any mismatch in the chat before any work starts.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "handoff_write",
     "description": "Save your session's handoff, one markdown text per heading (a heading with nothing says None). The user sees it "
                    "as a card and picks the session it goes to.",
     "inputSchema": {"type": "object", "required": ["sections"], "properties": {
         "sections": {"type": "object", "description": "Heading -> markdown text, for every heading: Header, Agreed, Your words, State, Decisions, "
                                                       "Changes, Learnings, Not verified, Words we use, Linked, How to check, Next"}}}},
    {"name": "decision_add",
     "description": "Save a decision made in the chat, with its reason, so the next steps and the handoff carry it.",
     "inputSchema": {"type": "object", "required": ["what", "reason"], "properties": {"what": TEXT, "reason": TEXT}}},
    {"name": "evidence_add",
     "description": "Attach test evidence to a case: a file already in the task's folder (a request, a response, a screenshot or a log), "
                    "passed or failed. The file is pointed to, never copied.",
     "inputSchema": {"type": "object", "required": ["case", "kind", "path", "passed"], "properties": {
         "case": {**TEXT, "description": "The case's progress id, as p-3"}, "kind": {"type": "string", "enum": list(EVIDENCE)},
         "path": {**TEXT, "description": "The file, inside the task's folder"}, "passed": {"type": "boolean"}}}},
    {"name": "list",
     "description": "List records of one module in this task, optionally filtered. Learnings are this task's own plus those kept for its "
                    "repositories or everyone; a stopped one has in_use false and is no longer followed.",
     "inputSchema": {"type": "object", "required": ["module"], "properties": {
         "module": {"type": "string", "enum": ["learning", "decision", "word"]},
         "where": {"type": "object", "description": "Field -> value; only records with those values come back"}}}},
]
TOOLS += card_tools.TOOLS
NAMES = {t["name"] for t in TOOLS}


def comment_resolve(g: Path, by: str, a: dict) -> tuple:
    found = next((r for r in comments.records(g) if r["id"] == str(a.get("id") or "")), None)
    if found and not found["file"].startswith("doc:"):
        return False, "Only the user resolves or closes a review finding."
    r, why = comments.set_status(g, str(a.get("id") or ""), by, "resolved_by_ai", a.get("how"))
    if why:
        return False, why
    db.add_change(g, by, f"comment:{r['id']}", "update")
    return True, f"Comment {r['id']} is resolved by you, waiting for the user to accept it or reopen it."


def decision_add(g: Path, by: str, a: dict) -> tuple:
    what, why = str(a.get("what") or "").strip(), str(a.get("reason") or "").strip()
    if not what or not why:
        return False, "decision_add needs what was decided and its reason."
    did = db.add_decision(g, what=what, reason=why, by=by)
    db.add_change(g, by, f"decision:{did}", "create")
    return True, f"Decision {did} is saved: {what}."


def evidence_file(g: Path, path: str) -> Path | None:
    homes = [Path(g).resolve(), *([cards.work(g)] if cards.work(g) else [])]
    found = [(h / path).resolve() for h in homes if (h / path).is_file()]
    return next((f for f in found if any(cards.inside(f, h) for h in homes)), None)


def evidence_add(g: Path, by: str, a: dict) -> tuple:
    case, kind, passed = str(a.get("case") or ""), a.get("kind"), a.get("passed")
    known = db.with_task(g, lambda c: db.rows(c, "SELECT id FROM progress WHERE id = ? AND kind = 'case'", (case,)))
    if not known:
        return False, f"There is no case {case}; a case is a progress item of kind case, as p-3."
    if kind not in EVIDENCE or type(passed) is not bool:
        return False, f"kind is one of {', '.join(EVIDENCE)}, and passed is true or false."
    f = evidence_file(g, str(a.get("path") or ""))
    if f is None:
        return False, "path is a file inside the task's folder; save it there first."
    eid = db.add_evidence(g, progress=case, kind=kind, path=str(f), passed=int(passed), by=by)
    db.add_change(g, by, f"progress:{case}", "update")
    return True, f"Evidence {eid} ({kind}, {'passed' if passed else 'failed'}) is attached to progress:{case}."


def repository_urls(g: Path) -> list:
    found = [subprocess.run(["git", "-C", f, "remote", "get-url", "origin"], capture_output=True, text=True, timeout=20, check=False)
             for f in cards.folders(g) if (Path(f) / ".git").exists()]
    return [r.stdout.strip() for r in found if r.returncode == 0 and r.stdout.strip()]


def learnings_block(g: Path) -> str:
    kept = [r for r in db.learnings_for(repository_urls(g), None) if r["scope"] != "task"]
    lines = [f"- learning:{r['id']} ({r['repository'] if r['scope'] == 'repository' else 'everyone'}): {r['body']}" for r in kept]
    return "\n".join(["", "## Learnings", "", "Kept by the user for this task's repositories or everyone. Follow them; "
                      "`list` with module learning shows more.", "", *lines, ""]) if lines else ""


def words_block(g: Path) -> str:
    lines = [f"- {w['word']}: {w['meaning']}" for w in db.list_words(g)] if (g / "ai_sloth.db").exists() else []
    return "\n".join(["", "## Words", "", "The task's word list: use each word with the meaning given here. "
                      "A meaning the user changes later reaches you as a line \"Word: <word> now means <meaning>.\"", "", *lines, ""]) if lines else ""


BLOCKS = {"learnings": learnings_block, "words": words_block}


RECORDS = {"learning": lambda g: [{**r, "in_use": r["stopped_at"] is None} for r in db.learnings_for(repository_urls(g), g.name, True)],
           "decision": db.list_decisions, "word": db.list_words}


def list_records(g: Path, by: str, a: dict) -> tuple:
    where = a.get("where") or {}
    if a.get("module") not in RECORDS or not isinstance(where, dict):
        return False, f"list needs module, one of {', '.join(RECORDS)}, and where as an object of field -> value."
    found = [r for r in RECORDS[a["module"]](g) if all(str(r.get(k)) == str(v) for k, v in where.items())]
    return True, json.dumps(found, ensure_ascii=False)


HANDLERS = {"comment_resolve": comment_resolve, "decision_add": decision_add, "evidence_add": evidence_add, "list": list_records}
BY_ROLE = {"handoff_read": lambda g, role, a: handoffs.read(g, role), "handoff_write": handoffs.write, **card_tools.HANDLERS}


def call(g: Path, role: str, name: str, a: dict) -> tuple:
    if name in BY_ROLE:
        return BY_ROLE[name](g, role, a)
    return HANDLERS[name](g, f"agent:{role}", a)


if __name__ == "__main__":
    if sys.argv[1:2] not in (["learnings"], ["words"]) or len(sys.argv) != (4 if sys.argv[1] == "words" else 3):
        sys.exit("session_tools.py learnings <task folder> | words <task folder> <session>: the session's word changes count from now")
    if sys.argv[1] == "words":
        activity.mark_words_seen(Path(sys.argv[2]), sys.argv[3])
    print(BLOCKS[sys.argv[1]](Path(sys.argv[2])), end="")
