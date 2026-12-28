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
blank, _ = D.add(G, "user", "Empty one", "")
ok("D4b the user makes and saves an empty doc; a session's empty text is still refused",
   (G / "docs" / "empty-one.md").read_text() == "" and D.update(G, "user", blank["slug"], "")[0] is not None
   and (G / "docs" / "empty-one.md").read_text() == "" and D.update(G, "agent:builder", blank["slug"], "")[0] is None)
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
(N / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {"chat1": {"helper": True, "step": "implement"}, "chat2": {"helper": True, "step": "review"}}}))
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
said = task_pad.change(N, "chat1", ["write", "Test report", "line one\nline two\nline three"])
refused = []
TRIES = (("chat2", ["edit", "test-report", "", "mine now"]), ("chat1", ["remove", "test-report"]),
         ("chat1", ["edit", "nope", "", "x"]))
for who, args in TRIES:
    try:
        task_pad.change(N, who, args)
    except task_pad.Refused as e:
        refused.append(str(e))
changed = task_pad.change(N, "chat1", ["edit", "test-report", "Test report v2", "a\nb\nc"])
ok("D8 a session's write is a task document by agent:<role>; another session cannot change it; only the user removes one",
   said == "saved in the task documents as test-report" and D.index(N)[-1]["by"] == "agent:chat1"
   and changed == "changed the task document test-report" and D.index(N)[-1]["title"] == "Test report v2"
   and len(refused) == 3 and "there is no task document" in refused[2])


def at(address: str) -> tuple:
    return D.at_address(N, address)


ok("D9 a document address takes a heading, a line or a line range; a line outside it or a bad address is refused",
   at("doc:test-report#L2")[0]["text"] == "b" and at("doc:test-report#L2-L3")[0]["text"] == "b\nc"
   and at("doc:test-report#a-heading")[0]["heading"] == "a-heading" and "lines 1 to 3" in at("doc:test-report#L4")[1]
   and "#L12-L20" in at("doc:../x")[1] and "no document nope" in at("doc:nope#L1")[1])

H = Path(tempfile.mkdtemp())
kept, _ = D.add(H, "user", "Kept", "# Kept\n")
(H / "docs" / "handoffs").mkdir()
(H / "docs" / "handoffs" / "chat1.md").write_text("## Decisions\n")
(H / "docs" / "loose.md").write_text("# Loose\n")
(H / "docs" / "run.log").write_text("log\n")
(H / "docs" / "handoffs" / "run.jsonl").write_text("{}\n")
(H / "outside.md").write_text("# Outside\n")
(H / "docs" / "link.md").symlink_to(H / "outside.md")
listed = {e["path"]: (e["slug"], e["kind"], e["by"], e["indexed"]) for e in D.listing(H)}
ok("D10 the listing adds .md files under docs/ with no index row: handoffs as kind handoff, others as doc; "
   "logs, files outside docs/ and links out are left out",
   listed == {"docs/kept.md": ("kept", "doc", "user", True),
              "docs/handoffs/chat1.md": ("handoffs-chat1", "handoff", "agent:chat1", False),
              "docs/loose.md": ("loose", "doc", "", False)}
   and [e["slug"] for e in D.index(H)] == ["kept"])

F = Path(tempfile.mkdtemp())
how, _ = D.add(F, "user", "howitworks", "# How\nsecond\n", "", "doc", "report/20261209/howitworks.doc")
top, _ = D.add(F, "user", "Top", "# Top\n", "", "doc", "top.html")
ok("D11 a path makes its missing folders, keeps the name, and turns an extension other than .md or .html into .md",
   (F / "docs/report/20261209/howitworks.md").read_text() == "# How\nsecond\n" and how["slug"] == "howitworks"
   and (F / "docs/top.html").exists() and top["slug"] == "top")
deep, _ = D.add(F, "agent:chat2", "Deep one", "# Deep\n", "", "doc", "a/b/c/d/e/Deep one")
ok("D12 a session's doc in a folder keeps its chat; the user's has none; spaces and 5 folders are allowed",
   (F / "docs/a/b/c/d/e/Deep one.md").exists()
   and {e["slug"]: (e["origin"]["made_in"], e["folder"]) for e in D.listing(F)}
   == {"howitworks": (None, "report/20261209"), "top": (None, ""), "deep-one": ("chat:chat2", "a/b/c/d/e")})
BAD = ["../x", "/x", "a//x", "a/ /x", "a/b/c/d/e/f/x", "a/x.y/z", " ", "a/", "rep\\x", "a/$x"]
ok("D13 a bad path is refused in words and writes nothing; a name in use in that folder is refused, another folder is fine",
   all(D.add(F, "user", "t", "t", "", "doc", p) == (None, D.BAD_PATH) for p in BAD)
   and "report/20261209 already has a document named howitworks" in D.add(F, "user", "t", "t", "", "doc", "report/20261209/howitworks.html")[1]
   and D.add(F, "user", "howitworks", "# Other\n", "", "doc", "report/howitworks")[0]["slug"] == "howitworks-2"
   and len(D.index(F)) == 4)
(F / "docs/empty/inner").mkdir(parents=True)
ok("D14 folders lists every folder under docs/, empty ones included",
   D.folders(F) == ["a", "a/b", "a/b/c", "a/b/c/d", "a/b/c/d/e", "empty", "empty/inner", "report", "report/20261209"])
uid = D.query(F, lambda c: D.ids.read(c, "doc", "howitworks")["uid"])
ok("D15 doc:<slug> and doc:<uid> open a doc in a folder; an update writes to its own file",
   D.at_address(F, "doc:howitworks#L2")[0]["text"] == "second" and D.at_address(F, f"doc:{uid}")[0]["slug"] == "howitworks"
   and D.update(F, "user", "howitworks", "# New\n")[0] and (F / "docs/report/20261209/howitworks.md").read_text() == "# New\n"
   and task_pad.text_of(F, "howitworks") == "# New\n")

print(f"test_task_docs: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
