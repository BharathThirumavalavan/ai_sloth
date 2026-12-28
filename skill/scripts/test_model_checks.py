#!/usr/bin/env python3
import os
import subprocess
import sys

from try_command import finish, make_task, ok, write

import model_checks

task = make_task("t-1")
answer = {}


def answering(said: str, code: int = 0, seconds: int = 0) -> None:
    os.environ["CLAUDE_GROUP_CHECK_CMD"] = write("model.py", f"import sys, time\ntime.sleep({seconds})\n"
                                                             f"print({said!r})\nsys.exit({code})\n")


def log() -> str:
    return (task.folder / "notes/model-check.log").read_text(encoding="utf-8").splitlines()[-1]


answering('{"jargon": ["ZEPHYR path"]}')
found = model_checks.term_check(task, "The zephyr path runs.", ["zephyr path", "test run"])
ok("a word the model does not know is named", len(found) == 1 and found[0].startswith("A newcomer would not know: zephyr path. "))
ok("and logged", log().endswith('terms {"jargon":["ZEPHYR path"]} of 2 phrases'))
answering("no idea")
ok("an answer that is not JSON lets the note through", model_checks.term_check(task, "x", ["y"]) == [] and "let through" in log())
answering('{"jargon": ["y"]}', code=3)
ok("so does a failed check", model_checks.term_check(task, "x", ["y"]) == [])
os.environ["CLAUDE_GROUP_CHECK_TIMEOUT"] = "1"
answering('{"jargon": ["y"]}', seconds=20)
ok("so does one that takes too long", model_checks.term_check(task, "x", ["y"]) == [] and "took over 1s" in log())
os.environ["CLAUDE_GROUP_CHECK_TIMEOUT"] = "20"
answering('{"unknown_terms": ["TRX"], "stands_alone": false, "missing": "which é"}')
_, problems = model_checks.model_check(task, "The TRX broke.")
ok("a note that does not stand alone says what is missing", len(problems) == 2 and "TRX" in problems[0] and problems[1].endswith("Missing: which é"))

started = []
real, subprocess.Popen = subprocess.Popen, lambda *a, **k: started.append(real(*a, **k)) or started[-1]
model_checks.check_later(task, "chat1", {"text": "Größe", "phrases": ["Größe"]})
subprocess.Popen = real
ok("the check after a note runs by itself and reads the note as sent", started[0].wait(timeout=60) == 0 and "terms not checked" in log())
model_checks.add_advice(task, "chat1", ["one é", "two"])
ok("advice is one line each", model_checks.advice_file(task, "chat1").read_text(encoding="utf-8") == "one é\ntwo\n")
ok("a wrong call explains itself", model_checks.main([]) == 2 and sys.stderr is not None)
finish()
