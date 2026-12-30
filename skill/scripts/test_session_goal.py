#!/usr/bin/env python3
from try_command import finish, make_task, ok, run, write

import session_goal

GOAL = ("# Goal\n**By the end:** the reminder é\n**How we'll know:**\n- [ ] one passes\n- [ ] two passes\n"
        "**Not touching:** the email\n")
task = make_task("t-1")
saved = task.folder / "docs/goals/chat1.md"


def goal(*args: str) -> tuple[int, str, str]:
    return run(session_goal.run, task, "chat1", *args)


ok("no goal, nothing to tick", "has no goal yet" in goal("tick", "1")[2])
ok("a missing file is asked for", "give the goal's file" in goal("no.md")[2])
ok("both needed parts are named", goal(write("g.md", "x"))[2].count("it needs") == 2 and not saved.exists())
ok("a long goal that names nothing to leave alone is fine", goal("propose", write("g.md", GOAL.replace("**Not touching:** the email\n", "- [ ] more\n" * 9)))[0] == 0)
ok("a proposed goal waits for the user", goal("propose", write("g.md", GOAL))[0] == 0 and not saved.exists()
   and (task.folder / "notes/goal-proposed-chat1.md").read_text(encoding="utf-8") == GOAL.removeprefix("# Goal\n"))
ok("a goal is saved without its title", goal(write("g.md", GOAL))[0] == 0 and saved.read_text(encoding="utf-8") == GOAL.removeprefix("# Goal\n"))
ok("a check is named by its number", "name the check by its number" in goal("tick", "0")[2] and "has no check 3" in goal("tick", "3")[2])
ok("a tick keeps its proof on one line", goal("tick", "2", " test\n 12 ")[1] == "check 2 ticked: two passes\n"
   and "- [ ] one passes\n- [x] two passes\n  Proof: test 12\n**Not" in saved.read_text(encoding="utf-8"))
goal("tick", "2", "again")
ok("a new proof replaces the old", "- [x] two passes\n  Proof: again\n**Not" in saved.read_text(encoding="utf-8"))
goal("tick", "2")
ok("a tick with no proof keeps it", "  Proof: again\n" in saved.read_text(encoding="utf-8"))
finish()
