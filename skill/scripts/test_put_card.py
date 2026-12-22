#!/usr/bin/env python3
import json

from try_command import T, finish, make_task, ok, rows, run, write

import put_card

task = make_task("t-1")
CARD = {"type": "approval", "kind": "risky-command", "title": "Run é", "why": "needed", "scope": "main issue",
        "what_will_happen": ["it runs"], "what_else_changes": [], "after_approve_you_will_be_asked": [],
        "exact": {"command": "rm x", "cwd": str(T / "work/t-1"), "risk": "r", "why": "w", "undo": "u"}}


def card(spec: object, *args: str) -> tuple[int, str, str]:
    return run(put_card.run, task, write("c.json", json.dumps(spec)), *args)


ok("a card needs its file", "give the card's JSON file" in run(put_card.run, task, "no.json")[2])
ok("and whose it is", "say whose card it is" in card(CARD)[2])
ok("an unknown word is refused", "unknown argument huh" in card(CARD, "huh")[2])
ok("a list is not a card", "is not JSON" in card([1], "by:chat1")[2])
code, _, err = card({**CARD, "why": "as discussed"}, "by:chat1")
ok("text that points back is refused", code == 1 and err.startswith("card refused; the user has not seen it."))
ok("nothing was shown", rows(task, "inbox.jsonl") == [])
code, out, _ = card(CARD, "by:chat1", "re:3")
ok("a good card is shown", code == 0 and out.startswith("card c1 version 1 is on the user's screen."))
shown = rows(task, "inbox.jsonl")[-1]
ok("and is in the inbox", (shown["card"], shown["version"], shown["re"], shown["from"]) == ("c1", 1, 3, "chat1"))
ok("--replaces makes the next version", "card c1 version 2" in card(CARD, "by:chat2", "--replaces", "c1")[1])
ok("older tasks have no cards", "tasks started with ai_sloth" in run(put_card.run, make_task("t-2", front=""), "x")[2])
finish()
