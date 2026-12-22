#!/usr/bin/env python3
from try_command import finish, make_task, ok, rows, run, write

import publish_plan

PLAN = """**What I understood:** Reminders name the technician é.
**Main issue or side work:** Main issue.
**Side effects:** Texts change too.
**Rules:** Local edits only.

| What changes | Why | Side effect |
|---|---|---|
| The shared code | It picks wrong | Texts |
"""
task = make_task("t-1")


def plan(*args: str) -> tuple[int, str, str]:
    return run(publish_plan.run, task, *args)


def refused(text: str) -> str:
    code, _, err = plan(write("p.md", text), "by:chat1")
    return err if code == 1 and err.startswith("plan refused; the user has not seen it.") else ""


ok("no plan yet", plan()[0] == 1 and "no plan yet" in plan()[2])
ok("a plan has an author of this task", "say whose plan" in plan(write("p.md", PLAN))[2] and "by:x" not in plan("p", "by:x")[1]
   and "x is not a session" in plan("p", "by:x")[2])
ok("a missing file is named", "plan file no.md is missing or empty" in plan("no.md", "by:chat1")[2])
ok("each missing line is asked for", refused("x").count("Add the line") == 4 and "Add the plan table" in refused("x"))
ok("more than 5 rows are too many", "has 6 rows" in refused(PLAN + "| b |\n" * 5))
ok("a routine action needs no yes", "routine action behind a yes" in refused(PLAN.replace("Local edits only", "Restart the server after your yes")))
ok("row details name a row and what it touches", all(line in refused(PLAN + "**Row details:**\nfoo\n3. x\n") for line in (
    "not: foo", "row 3 does not exist; the table has 1 rows", "row 3 needs 'Touches:")))
ok("nothing was shown", rows(task, "inbox.jsonl") == [])
code, out, _ = plan(write("p.md", PLAN + "\n**Row details:**\n1. because Touches: a.py\n"), "by:chat1")
ok("a good plan is version 1 with its card", code == 0 and "plan version 1 is on the user's screen with its approval card c1" in out)
saved = (task.folder / "plan.md").read_text(encoding="utf-8")
ok("it is saved, and kept by version", saved.startswith("version: 1\n") and saved.endswith("**Row details:**\n1. because Touches: a.py\n")
   and (task.folder / "plans/1.md").read_text(encoding="utf-8") == saved)
ok("it waits for the yes", plan()[:2] == (1, "version 1 waits for the user's yes: do nothing it covers yet\n"))
plan(write("p.md", PLAN), "by:chat2")
ok("a second version replaces the card", [r["version"] for r in rows(task, "inbox.jsonl")] == [1, 2]
   and {r["card"] for r in rows(task, "inbox.jsonl")} == {"c1"})
task.append_line("plan-approvals.jsonl", {"version": 2, "at": "10:00", "text": "go"})
ok("then it is agreed", plan()[:2] == (0, 'version 2 agreed: 10:00 "go"\n'))
finish()
