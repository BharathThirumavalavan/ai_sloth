#!/usr/bin/env python3
from try_command import finish, make_task, ok

import text_checks

task, old = make_task("t-1"), make_task("t-2", front="")


def flagged(text: str) -> bool:
    return text_checks.labels_back(text) != []


ok("labels that point back are found, each once, in order",
   text_checks.labels_back("option B, Test case 1; TC2, option B")[0].startswith("option B, TC2, Test case 1 may point back"))
ok("a label explained beside it is fine", not any(flagged(t) for t in ("case 5 (why)", "case 6: ok", "case 7 — ok", "in case 5 it holds")))
ok("table rows and code are left out", not flagged("| case 9 |\n```\ncase 10\n```"))
ok("letters of any language are part of a word", not flagged("écase 5") and not flagged("case 5é"))
ok("pointing above is found on any line", text_checks.readable("x\nSEE ABOVE") != [] and text_checks.readable("seen above") == [])
ok("an icon alone in a cell is found", text_checks.readable("| a | ✅ |") != [] and text_checks.readable("| ✅ passed |") == [])
BULLETS = "- a: b\n- c: d\n- e: f\n"
ok("three bullets of one shape belong in a table, where tables are asked for",
   text_checks.readable(BULLETS, tables=True) != [] and text_checks.readable(BULLETS) == [])
ok("a yes is asked with a card", text_checks.asks_yes(task, "Shall I push?") != [] and text_checks.asks_yes(task, "Approve the card.") == [])
MENTIONS = ("Understood: You want me to test both changes.", "Understood: You want me to push the branch.", "What did they approve?",
            "It goes out when you press Approve in the Agent Smith chat", "They want me to start with the emails.", "A manager can approve the request.")
ok("words that only mention a yes are let through", [t for t in MENTIONS if text_checks.asks_yes(task, t)] == [])
REQUESTS = ("Do you want me to commit?", "Done. Want me to push app.py now?", "Would you still want me to start?", "Approve this and I start",
            "**Approve the plan** and I build it", "Please approve", "Can you approve it?", "Reply approve", "Once you approve, I'll push.")
ok("a request for a typed yes is still refused", [t for t in REQUESTS if not text_checks.asks_yes(task, t)] == [])
ok("older tasks may ask in words", text_checks.asks_yes(old, "Shall I push?") == [])
ok("filler is found", text_checks.filler("Happy to help") != [] and text_checks.filler("Done") == [])
ok("one_line joins lines and trims", text_checks.one_line(" a\t b\r\n c ") == "a b c")
finish()
