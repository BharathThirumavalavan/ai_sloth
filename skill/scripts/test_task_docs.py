#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import task_docs as D
import task_pad

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


G = Path(tempfile.mkdtemp())
DESIGN = "# Reminder design\n\n```mermaid\nflowchart LR\n  A[Booking] --> B[Reminder]\n```\n"
e, _ = D.add(G, "agent:coordinator", "Reminder design: who gets it?", DESIGN, "Why the technician gets the reminder")
ok("D1 a document is saved as markdown under a plain slug, Mermaid kept as written, and listed with who and when",
   e["slug"] == "reminder-design-who-gets-it" and (G / "docs" / f"{e['slug']}.md").read_text() == DESIGN
   and D.index(G)[0]["by"] == "agent:coordinator" and D.index(G)[0]["summary"] == "Why the technician gets the reminder")
e2, _ = D.add(G, "agent:builder", "Reminder design: who gets it?", "# Second\n")
ok("D2 the same title again gets its own slug; the first is untouched", e2["slug"] == "reminder-design-who-gets-it-2"
   and (G / "docs" / "reminder-design-who-gets-it.md").read_text() == DESIGN)
u, _ = D.update(G, "agent:builder", e["slug"], "# Reminder design\n\nThe technician gets it.\n")
ok("D3 update replaces the text and records who and when; the first writer stays", u["by"] == "agent:coordinator" and u["updated_by"] == "agent:builder"
   and "technician gets it" in (G / "docs" / f"{e['slug']}.md").read_text())
ok("D4 an unknown slug, an empty title or text, and a text over the limit are refused in words",
   "no document nope" in D.update(G, "x", "nope", "t")[1] and D.add(G, "x", " ", "t")[0] is None and D.add(G, "x", "t", " ")[0] is None
   and "at most" in D.add(G, "x", "t", "x" * (D.MAX + 1))[1])
ok("D5 a slug never leaves the docs folder", D.slug_for("../../etc/passwd", set()) == "etc-passwd" and D.slug_for("///", set()) == "doc")
(G / "docs" / ".lock").unlink()
(G / "docs" / ".lock").symlink_to(G / "docs" / f"{e['slug']}.md")
try:
    D.add(G, "x", "t", "t")
    followed = True
except OSError:
    followed = False
ok("D6 the lock never follows a link: the linked document is left as it was", not followed and "technician gets it" in (G / "docs" / f"{e['slug']}.md").read_text())

N = Path(tempfile.mkdtemp())
os.environ["AI_SLOTH_BACKUPS"] = str(N / "backups")
(N / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["builder", "tester"]}))
AT = "2026-12-01T00:00:00Z"
PAD = [{"id": "n1", "at": AT, "by": "you", "title": "Mine", "text": "hello", "files": [{"path": "pad/a.png"}]},
       {"id": "n2", "at": AT, "by": "builder", "title": "Build", "text": "built"},
       {"id": "n3", "at": AT, "by": "tester", "title": "Gone", "text": "x"}, {"id": "n3", "removed": True}]
(N / "notepad.jsonl").write_text("".join(json.dumps(r) + "\n" for r in PAD))
moved = [(e["slug"], e["by"]) for e in D.index(N)]
copy = N / "backups" / N.name / "migrated" / "notepad.jsonl"
ok("D7 old notepad entries become documents once, by the same author; removed ones are dropped; a copy is kept",
   moved == [("mine", "user"), ("build", "agent:builder")]
   and "Files kept with it: pad/a.png" in (N / "docs" / "mine.md").read_text()
   and not (N / "notepad.jsonl").exists() and copy.read_text().count("\n") == 4)
said = task_pad.change(N, "builder", ["write", "Test report", "line one\nline two\nline three"])
refused = []
TRIES = (("tester", ["edit", "test-report", "", "mine now"]), ("builder", ["remove", "test-report"]),
         ("builder", ["edit", "nope", "", "x"]))
for who, args in TRIES:
    try:
        task_pad.change(N, who, args)
    except task_pad.Refused as e:
        refused.append(str(e))
changed = task_pad.change(N, "builder", ["edit", "test-report", "Test report v2", "a\nb\nc"])
ok("D8 a session's write is a task document by agent:<role>; another session cannot change it; only the user removes one",
   said == "saved in the task documents as test-report" and D.index(N)[-1]["by"] == "agent:builder"
   and changed == "changed the task document test-report" and D.index(N)[-1]["title"] == "Test report v2"
   and len(refused) == 3 and "there is no task document" in refused[2])


def at(address: str) -> tuple:
    return D.at_address(N, address)


ok("D9 a document address takes a heading, a line or a line range; a line outside it or a bad address is refused",
   at("doc:test-report#L2")[0]["text"] == "b" and at("doc:test-report#L2-L3")[0]["text"] == "b\nc"
   and at("doc:test-report#a-heading")[0]["heading"] == "a-heading" and "lines 1 to 3" in at("doc:test-report#L4")[1]
   and "#L12-L20" in at("doc:../x")[1] and "no document nope" in at("doc:nope#L1")[1])

print(f"test_task_docs: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
