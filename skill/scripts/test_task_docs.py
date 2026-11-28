#!/usr/bin/env python3
"""task_docs.py in a temp group folder: add, update, names that clash, refusals, and the lock that never follows a link."""
import json
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import task_docs as D  # noqa: E402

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
note, _ = D.note_add(N, "user", "first")
with ThreadPoolExecutor(1) as pool, D.locked(N):
    edit = pool.submit(D.note_do, N, note["id"], "edit", "second")
    time.sleep(0.3)
    D.note_write(N, {**note, "status": "done"})
ok("D7 a change made while another writer holds the notes waits for it and keeps what it wrote", D.notes(N)[0] == edit.result()[0]
   and (D.notes(N)[0]["status"], D.notes(N)[0]["body"]) == ("done", "second"))

print(f"test_task_docs: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
