#!/usr/bin/env python3
import json
from pathlib import Path

from try_command import finish, make_task, ok, rows, run, write

import cards
import publish_plan

OPENING = ("Reminders name the technician é who was first given the job, and customers open the door to a stranger. This settles "
           "two of the three things the crews wrote about; the missing phone number stays as it is, because the PRD leaves it out.")
TEXT = "The name is saved when the job is booked, and never read again.\n\n**How I will fix it**\nLook the name up when the email is sent."
ALSO = ("Text reminders use the same lookup, so they change too, and a reminder that is already waiting when this goes live "
        "names whoever has the job at that time, not the person the customer was told about on the phone.")
PLAN = f"""# Reminders

{OPENING}

## The email names the wrong technician
{TEXT}
Also: {ALSO}

## The help page spells the button "Conect"
One letter is missing; I will add it.
Also: None

Differs from what was agreed: None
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
ok("a plan needs a change with its title and text, and says whether it differs from what was agreed",
   "Start each change with a line '## " in refused("x") and "End with one line 'Differs from what was agreed: '" in refused("x")
   and "Change 1 has only a title" in refused("## Fix it\n## And this\nOne letter.\nDiffers from what was agreed: None"))
ok("an empty answer to what was agreed is refused", "who decided what" in refused(PLAN.replace("agreed: None", "agreed: ")))
MANY = "\n## One more\nOne letter is missing; I will add it.\n"
ok("more than 10 changes are too many", "has 11 changes" in refused(PLAN + MANY * 9) and "has 10 changes" not in refused(PLAN.replace("agreed: None", "agreed: ") + MANY * 8))


def pictured(tree: str, number: int = 1) -> str:
    return f"{PLAN}\n```blocks {number}\n{tree}\n```\n"


ok("a picture that is broken, or of a change that is not there, is refused by its number", "change 1: it is not JSON" in refused(pictured("[{"))
   and "change 1: blocks[0]: there is no block called" in refused(pictured('[{"type": "issue"}]'))
   and "change 3: there is no such change" in refused(pictured('["a"]', 3))
   and "change 1: this change has two" in refused(pictured('["a"]') + '```blocks 1\n["b"]\n```\n'))
ok("a picture holds no button or text box: the window adds them", all("change 1: " in refused(pictured(f'[{{"type": "{kind}", "text": "a"}}]')) for kind in ("button", "textbox")))
ok("a chart that cannot be drawn is refused by its change", "change 1: blocks[0]: " in refused(pictured('[{"type": "chart", "picture": {"title": "a"}}]')))
ok("the words in a picture pass the same checks as the plan", "points to something the user may not have seen" in refused(pictured('["The name is wrong, as discussed"]')))
ok("a missing picture file is refused", "change 1: " in refused(pictured('[{"type": "image", "path": "no.png", "text": "a"}]')))
ok("a routine action needs no yes", "routine action behind a yes" in refused(PLAN.replace("One letter is missing", "Restart the server after your yes")))
ok("nothing was shown", rows(task, "inbox.jsonl") == [])
code, out, _ = plan(write("p.md", PLAN), "by:chat1")
ok("a good plan is version 1 with its card", code == 0 and "plan version 1 is on the user's screen with its approval card c1" in out)
spec = cards.plan_spec(task.folder)
ok("the card holds what was written and nothing else: no word is cut, nothing is added, and None is not shown", spec == {
   "type": "approval", "kind": "implement", "title": "Code change approval: 2 changes (plan version 1)", "why": OPENING,
   "exact": {"plan_version": 1, "areas": [{"change": "The email names the wrong technician", "text": TEXT, "also": ALSO},
                                          {"change": 'The help page spells the button "Conect"', "text": "One letter is missing; I will add it."}]}})
saved = (task.folder / "plan.md").read_text(encoding="utf-8")
ok("it is saved, and kept by version", saved.startswith("version: 1\n") and saved.endswith("Differs from what was agreed: None\n")
   and (task.folder / "plans/1.md").read_text(encoding="utf-8") == saved)
ok("it waits for the yes", plan()[:2] == (1, "version 1 waits for the user's yes: do nothing it covers yet\n"))
DIFFERS = "Sam decided one email per job; this sends two, because crews asked"
plan(write("p.md", PLAN.replace("Differs from what was agreed: None", f"**Differs from what was agreed:** {DIFFERS}")), "by:chat2")
ok("what goes against an agreed point is on the card", cards.listing(task.folder)[-1]["exact"]["differs"] == DIFFERS)
ok("a second version replaces the card",[r["version"] for r in rows(task, "inbox.jsonl")] == [1, 2]
   and {r["card"] for r in rows(task, "inbox.jsonl")} == {"c1"})
task.append_line("plan-approvals.jsonl", {"version": 2, "at": "10:00", "text": "go"})
ok("then it is agreed", plan()[:2] == (0, 'version 2 agreed: 10:00 "go"\n'))
shots = task.folder / "shots"
shots.mkdir()
(shots / "slip.png").write_bytes(b"png")
task.file.write_text(json.dumps({**json.loads(task.file.read_text(encoding="utf-8")), "cwd": {"coordinator": str(shots)}}), encoding="utf-8")
TREE = '["The slip", {"type": "image", "path": "slip.png", "text": "The slip today"}]'
code, _, err = plan(write("p.md", pictured(TREE)), "by:chat1")
kept = cards.listing(task.folder)[-1]["exact"]["areas"][0].get("blocks", ["", {"path": ""}])[1]["path"]
ok("a change's picture is on the card, the picture file copied beside the messages", code == 0
   and "/attachments/" in kept and Path(kept).read_bytes() == b"png")
file = max((task.folder / "cards").glob("c1.v*.json"))
file.write_text(file.read_text(encoding="utf-8").replace("The slip today", "Another slip"), encoding="utf-8")
ok("a picture changed after the card was made breaks the card", cards.listing(task.folder)[-1]["invalid"])
OLD = {"change": "The shared code", "size": "Major", "how": "Look it up", "example": "Today: Ann. After: Bob.", "why": "It picks wrong", "also": "Texts", "files": ["a.py"]}
ok("a plan card made in the old form is still a valid card", cards.problems({**spec, "scope": "main issue", "what_will_happen": ["It is made"],
   "what_else_changes": ["Texts"], "exact": {"plan_version": 1, "areas": [OLD]}}) == [])
finish()
