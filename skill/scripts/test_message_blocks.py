#!/usr/bin/env python3
import json
import re
from pathlib import Path

from try_command import T, finish, make_task, ok, rows, run, write

import chat_line
import group_read
import message_blocks
import model_checks
import send_note

model_checks.check_later = lambda *_: None
task, old = make_task("t-1"), make_task("t-2", front="")


def send(tree: object, text: str = "Two ways to fix it.", *more: str) -> tuple[int, str, str]:
    return run(send_note.run, task, "chat1", "info", text, "--blocks", write("tree.json", json.dumps(tree)), *more)


def refused(tree: object, *said: str) -> bool:
    sent = len(rows(task, "inbox.jsonl"))
    code, _, err = send(tree)
    return code == 1 and all(words in err for words in said) and len(rows(task, "inbox.jsonl")) == sent


STEPS = {"type": "card", "surface": "outlined", "items": [
    {"type": "row", "items": [{"type": "icon", "name": "movie"}, {"type": "text", "role": "label", "text": "Example"}]},
    {"type": "row", "items": [{"type": "mark", "text": "1"}, "You connect Drive."]},
    {"type": "row", "items": [{"type": "mark", "text": "2", "tone": "bad"}, "Google ends the sign-in."]}]}
TABLE = {"type": "table", "columns": ["Way", "Cost"], "rows": [["Ask Google", {"type": "label", "text": "a|b"}]]}
FLOW = {"type": "flow", "boxes": ["Job done", [{"text": "Email", "arrow": "has email"}, "Text"], {"text": "Closed"}]}

code, out, err = send([STEPS, {"type": "pages", "items": ["First", "Second"]}, TABLE, FLOW])
row = rows(task, "inbox.jsonl")[-1]
item = chat_line.note_item(row, "n1", None, lambda text, _: text)
PLAIN = "\n".join(["Example", "1. You connect Drive.", "2. Google ends the sign-in.", "Page 1 of 2:", "First", "Page 2 of 2:", "Second",
                   "| Way | Cost |", "| --- | --- |", "| Ask Google | a/b |", "Job done → (has email) Email / Text → Closed"])
ok("the message keeps its text, then the blocks in words, so search, copy and a session's reading back have them",
   (code, row["kind"], row["text"]) == (0, "info", f"Two ways to fix it.\n\n{PLAIN}")
   and PLAIN in group_read.messages(task.folder)[-1]["text"])
ok("the window gets the tree and its words apart from the message's own text",
   (item["title"], item["body"], item["blocks"]["text"]) == ("Two ways to fix it.", "", PLAIN) and item["blocks"]["tree"][0] == STEPS)

PRESS = [{"type": "textbox", "text": "Note"}, {"type": "button", "text": "Fix it", "main": True}, {"type": "button", "text": "Leave it"}]
send(PRESS)
row = rows(task, "inbox.jsonl")[-1]
ok("buttons make the message a question whose choices are the buttons, so it waits for the user",
   row["kind"] == "question" and row["ask"] == [
       {"question": "Two ways to fix it.", "answer": {"type": "one", "choices": ["Fix it", "Leave it"]}}]
   and group_read.open_questions(rows(task, "inbox.jsonl"), []) == {1})

ok("an unknown block is refused at its exact place, with the types there are",
   refused([{"type": "column", "items": ["a", {"type": "issue"}]}], 'blocks[0].items[1]: there is no block called "issue"', "row, column"))
ok("an unknown property, a wrong value and a missing one are each named",
   refused([{"type": "text", "text": "a", "color": "red", "tone": "red"}, {"type": "mark"}], 'blocks[0]: a text has no "color"',
           "blocks[0].tone must be one of neutral, primary", 'blocks[1]: a mark needs "text"'))
ok("a cell too few and a broken box are refused at their place",
   refused([{**TABLE, "rows": [["one"]]}, {"type": "flow", "boxes": ["a", [{"text": ""}]]}],
           "blocks[0].rows[0] must be a list of 2 cells", "blocks[1].boxes[1][0].text must be words"))
deep: object = "end"
for _ in range(9):
    deep = {"type": "column", "items": [deep]}
ok("too deep and too many are refused", refused([deep], "9 levels deep; 8 at most") and refused(["a"] * 501, "more than 500 blocks"))
ok("what is no list of blocks is refused, never a crash", all(refused(t, "blocks") for t in ({}, [], "x", [None], [[1]], [{"type": ["row"]}],
                                                                                              [{"type": "row", "items": {"a": 1}}])))
ok("a button named as an approval is refused, saying which card to use", all(
    refused([{"type": "button", "text": words}], "blocks[0]", "ask_approval")
    for words in ("Approve", "Commit it", "Yes, push", "Allow", "Merge", "Open the PR", "Post it")))
ok("words that only look alike pass", not message_blocks.wrong_buttons([{"type": "button", "text": t} for t in
                                                                      ("Print the problem", "Same approach", "Blog post")]))
ok("two buttons with the same words, and a textbox with no button, are refused",
   refused([PRESS[1], PRESS[1]], "could not tell them apart") and refused([PRESS[0]], "needs a button"))
ok("asking with a question card and with buttons at once is refused",
   "It asks twice" in run(send_note.run, task, "chat1", "question", "Pick.", "--question", "a?", "--blocks",
                          write("tree.json", json.dumps(PRESS)))[2])
ok("the message checks read the words inside blocks",
   refused(["Say go and I push."], "asks for a yes in words") and refused(["The server is up now."], "names no address")
   and "Hint: Test case 5 may point back" in send(["Test case 5 fails."])[1])
ok("an older task has no blocks", "--blocks is for tasks started with ai_sloth" in
   run(send_note.run, old, "chat1", "info", "Done.", "--blocks", write("tree.json", "[]"))[2])

picture = Path(write("shot.png", "png"))
send([{"type": "card", "items": [{"type": "image", "path": str(picture), "text": "The page"}]}])
kept = message_blocks.pictures(rows(task, "inbox.jsonl")[-1]["blocks"]["tree"])[0]["path"]
ok("a picture in a block is copied beside the message", Path(kept).parent == task.folder / "attachments" and Path(kept).is_file())
ok("a missing picture is named", "gone.png not found" in send([{"type": "image", "path": str(T / "gone.png"), "text": "x"}])[2])

CHOICE = {"type": "choice", "text": "Fix which?", "options": ["Sign-in", "Empty name"], "many": True}
SETTINGS = {"type": "choice", "text": "Tell me when", "options": ["It fails", "It is done"], "many": True, "picked": ["It fails"]}
SPEC = {"type": "flow", "question": "What runs?", "title": "A failed test goes back", "summary": "Fix, test, and fix again until it passes.",
        "nodes": [{"id": i, "label": i} for i in ("fix", "test", "show")],
        "edges": [{"from": "fix", "to": "test"}, {"from": "test", "to": "fix", "label": "fails"}, {"from": "test", "to": "show"}]}
send([{"type": "fold", "text": "All of it", "items": [{"type": "code", "text": "a: 1\n  b: null", "language": "yaml", "marked": [2]}]},
      {"type": "row", "items": [{"type": "icon", "name": "pending"}, {"type": "progress", "text": "Rows", "value": 3, "of": 9}]},
      {"type": "progress", "text": "Upload", "value": 64}, {"type": "chart", "picture": SPEC},
      {"type": "table", "columns": ["Case"], "rows": [[{"type": "icon", "name": "check", "says": "Passed"}]]}, CHOICE, SETTINGS, PRESS[1]])
row = rows(task, "inbox.jsonl")[-1]
ok("code, progress, a chart, a fold, a choice and an icon's meaning are kept in words", row["text"].endswith("\n".join([
    "All of it", "```yaml", "a: 1\n  b: null", "```", "(marked: line 2)", "Rows: 3 of 9", "Upload: 64%",
    "(picture: A failed test goes back. Fix, test, and fix again until it passes.)", "| Case |", "| --- |", "| Passed |",
    "Fix which?: [ ] Sign-in, [ ] Empty name", "Tell me when: [x] It fails, [ ] It is done", "[Fix it]"])))
ok("a choice waits for the button beside it", row["ask"][0]["answer"]["choices"] == ["Fix it"])
ok("a line, an amount, a picked option and an icon alone that cannot be are each named", all(refused([block, PRESS[1]], words) for block, words in (
    ({"type": "code", "text": "a\nb", "marked": [3]}, "blocks[0].marked: there is no line 3; the code has 2"),
    ({"type": "progress", "text": "Rows", "value": 9, "of": 3}, "9 of 3 cannot be"),
    ({"type": "progress", "text": "Rows", "value": "9"}, "blocks[0].value must be a number"),
    ({**SETTINGS, "picked": ["Other"]}, '"Other" is not one of the options'),
    ({**SETTINGS, "many": False, "picked": SETTINGS["options"]}, "holds several"),
    ({**CHOICE, "options": ["a", "a"]}, "a list of different words"),
    ({"type": "table", "columns": ["Case"], "rows": [[{"type": "icon", "name": "check"}]]}, 'blocks[0].rows[0][0]: an icon alone'),
    ({"type": "chart", "picture": {"type": "flow"}}, "blocks[0]: The picture"))))
ok("with buttons on several pages, a choice belongs on one of them",
   refused([{"type": "pages", "items": [{"type": "row", "items": [PRESS[1]]}, {"type": "row", "items": [PRESS[1]]}]}, CHOICE],
           "blocks[1]: with buttons on several pages, "))
ok("a choice needs a button, and none of its options approves anything",
   refused([CHOICE], "a choice needs a button") and refused([{**CHOICE, "options": ["Push it", "Wait"]}, PRESS[1]], "ask_approval"))

guide = (Path(__file__).resolve().parents[1] / "roles/writing.md").read_text(encoding="utf-8")
examples = [json.loads(found) for found in re.findall(r"```json\n(.*?)```", guide.split("#### Building blocks")[1], re.DOTALL)]
ok("the examples sessions read are ones the engine takes, and every block is explained there",
   len(examples) == 3 and [message_blocks.problems(tree) for tree in examples] == [[], [], []]
   and all(f"`{kind}`" in guide for kind in message_blocks.BLOCKS))
finish()
