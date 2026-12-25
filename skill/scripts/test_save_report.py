#!/usr/bin/env python3
from try_command import finish, make_task, ok, run, write

import save_report
import task_docs

task = make_task("t-1")
REPORT = "# Head é\n\nThe reminder goes once.\n\n```mermaid\nflowchart LR\n a-->b\n```\n"


def report(text: str, *args: str) -> tuple[int, str, str]:
    title = f"Title {len(summaries())}"
    return run(save_report.run, task, "chat1", "report", title, write("r.md", text), *args)


def summaries() -> list[str]:
    return [doc["summary"] for doc in task_docs.index(task.folder)]


ok("the kind is checked first", "the kind is report, plan or doc" in run(save_report.run, task, "chat1", "x")[2])
ok("a file is needed", "give the markdown in a file" in run(save_report.run, task, "chat1", "doc", "t", "no.md")[2])
ok("a report with a diagram is saved, its first line the summary", report(REPORT)[0] == 0 and summaries() == ["Head é"])
ok("a given summary wins", report(REPORT, "Short")[0] == 0 and "Short" in summaries())
ok("a broken diagram is refused", "A diagram: " in report(REPORT.replace("flowchart", "nope"))[2])
ok("filler is refused", "It has filler" in report("Great question! It works.")[2])
ok("a page is read without its tags", report("<h1>Head</h1>\n<p title='x'>Body</p>", "", "", "html")[0] == 0 and "Head" in summaries())
ok("a report with no words says so", "it has no words" in report("```mermaid\npie\n```\n")[2])
finish()
