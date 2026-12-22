#!/usr/bin/env python3
import re

from try_command import finish, make_task, ok, run

import park_item
import parked

task = make_task("t-1")


def park(*args: str) -> tuple[int, str, str]:
    return run(park_item.run, task, *args)


ok("who parks is a session of this task", "x is not a session" in park("x", "a")[2])
ok("it says what is parked", "say in one line" in park("chat1", " \n ")[2])
ok("300 characters at most", "300 characters at most" in park("chat1", "é" * 301)[2] and park("chat1", "é" * 300)[0] == 0)
ok("it is one line under the session's label", park("chat2", " the retry\t sends\n twice ")[1] == "parked: the retry sends twice\n"
   and re.search(r"\n- \d{4}-\d\d-\d\d · Bäu: the retry sends twice\n$", parked.parked_file(task.folder).read_text(encoding="utf-8")))
ok("the list has one heading", parked.parked_file(task.folder).read_text(encoding="utf-8").count("# Parked") == 1)
finish()
