#!/usr/bin/env python3
"""The window tools (window.py through notepad_mcp.py) against a stand-in task with a git repository, the real group.sh
and a stand-in small model. Nothing outside a temp folder."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
(T / "check").write_text('#!/bin/sh\necho \'{"jargon": [], "unknown_terms": [], "stands_alone": true, "missing": ""}\'\n')
(T / "check").chmod(0o755)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), SHARED_SPACE_ROOT=str(T), CLAUDE_GROUP_CHECK_CMD=str(T / "check"),
                  READABLE_PY=str(T / "none.py"), HC=str(T / "none"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import notepad_mcp  # noqa: E402
import window  # noqa: E402

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


W, G = T / "w", T / "sloth-w"
(W / "src").mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "task_title": "Job links", "roles": ["coordinator", "builder", "tester"],
                                          "cwd": {"coordinator": str(W), "builder": str(W), "tester": str(W)}}))
(W / "src" / "a.ts").write_text("const a = 1;\nconst b = 2;\nexport { a, b };\n")
git = lambda *a: subprocess.run(["git", "-C", str(W), *a], check=True, capture_output=True, text=True).stdout  # noqa: E731
git("init", "-q")
git("add", "-A")
git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init")
(G / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-28T10:00:00Z", "text": "are the links done?"}) + "\n")
call = lambda role, tool, **a: notepad_mcp.call(str(HERE / "group.sh"), G.name, role, tool, a)  # noqa: E731
NOTE = "**Job links in reminder emails: tested**\n**What happened:**\n- The fix is tested: 4 of 4 cases pass.\n**Nothing needed**"
inbox = lambda: [json.loads(line) for line in (G / "inbox.jsonl").read_text().splitlines()] if (G / "inbox.jsonl").exists() else []  # noqa: E731

ok("W0 the eleven window tools are listed", notepad_mcp.WINDOW <= {t["name"] for t in notepad_mcp.TOOLS} and len(notepad_mcp.WINDOW) == 11)

got = call("coordinator", "send_message", text=NOTE, reply_to="u1")
ok("W1 send_message: a note in the chat that answers u1; the answer is a short line naming it",
   got == (True, "Sent message n1") and inbox()[-1]["re"] == 1 and inbox()[-1]["text"].startswith("**Job links"))
ok("W1b send_message: a note that fails the note checks, or a reply_to that is no user message in the chat, is refused",
   not call("coordinator", "send_message", text="done")[0] and len(inbox()) == 1
   and call("coordinator", "send_message", text=NOTE, reply_to="n1") == (False, "reply_to is a message of the user's in the chat, as u12; n1 is not one."))

got = call("coordinator", "send_diagram", mermaid="flowchart TD\n  job[Job] --> mail[Email]", caption=NOTE)
ok("W2 send_diagram: the note carries the Mermaid text for the window", got[0] and inbox()[-1]["mermaid"] == "flowchart TD\n  job[Job] --> mail[Email]")
ok("W2b send_diagram: a diagram with no type is refused, naming why", "The diagram: It starts with its type" in
   call("coordinator", "send_diagram", mermaid="job --> mail", caption=NOTE)[1] and len(inbox()) == 2)

got = call("coordinator", "ask_approval", card={"type": "approval", "kind": "stage"})
ok("W3 ask_approval: a card goes through group.sh card and its checks", not got[0] and '"title" is missing' in got[1])

got = call("tester", "submit_review", summary="Two names to fix", comments=[
    {"file": "src/a.ts", "line": 1, "body": "a says nothing", "severity": "major"}, {"file": "src/a.ts", "line": 9, "body": "past the end"}])
review = json.loads(got[1])
ok("W4 submit_review: a review with its summary; each finding a comment on its line, one past the end named, not placed",
   got[0] and review["review"] == "r1" and review["comments"] == ["k1"] and "has 3 lines" in review["not_placed"][0]
   and json.loads((G / "reviews.jsonl").read_text())["summary"] == "Two names to fix")

REPORT = ("## For the human\nThe job links are tested: 4 of 4 cases pass.\n\n```mermaid\nflowchart LR\n  job[Job] --> mail[Email]\n```\n")
got = call("builder", "write_report", title="Job links test", markdown=REPORT)
ok("W5 write_report: a report page with a Mermaid diagram, kept as a report", got == (True, "Written; point to it as doc:job-links-test")
   and json.loads((G / "docs" / "index.json").read_text())[0]["kind"] == "report" and "flowchart LR" in (G / "docs" / "job-links-test.md").read_text())
bad = call("builder", "write_report", title="Plan", kind="plan", markdown="## Plan\nGreat question! See above.\n\n```mermaid\nnot a diagram\n```\n")
ok("W5b write_report: it passes the chat notes' checks (filler, pointing back) and every diagram's; refused with the reasons",
   not bad[0] and "filler" in bad[1] and "points to something" in bad[1] and "A diagram: It starts with its type" in bad[1])

subprocess.run([sys.executable, str(HERE / "comments.py"), "add", str(G), "user", "doc:job-links-test", "2", "Say which cases"], capture_output=True)
got = json.loads(call("coordinator", "read_comments", target="doc:job-links-test")[1])
ok("W6 read_comments: the user's comment on a report line; the code's and a review's comments apart",
   [(c["by"], c["line"], c["body"]) for c in got] == [("user", 2, "Say which cases")]
   and [c["id"] for c in json.loads(call("coordinator", "read_comments", target="r1")[1])] == ["k1"]
   and [c["id"] for c in json.loads(call("coordinator", "read_comments", target="code")[1])] == ["k1"]
   and not call("coordinator", "read_comments", target="nothing")[0])

(W / "src" / "a.ts").write_text("const a = 1;\nconst b = 2;\nexport { a, b };\nconst c = 3;\n")
got = json.loads(call("builder", "run_lint", files=["src/a.ts"])[1])
ok("W7 run_lint: runs on the named changed files and reports what it placed and could not check", set(got) == {"lint_comments", "not_placed", "not_checked"})
(W / "package.json").write_text(json.dumps({"scripts": {"build": "echo built", "test": "echo tested"}}))
(W / "src" / "a.test.ts").write_text("test")
got = json.loads(call("builder", "run_checks")[1])
ok("W8 run_checks: lint, then the repository's build and its changed test files, each with its result",
   [(r["step"], r["command"], r["passed"]) for r in got["runs"]] == [("build", "npm run build", True), ("test", "npm test -- src/a.test.ts", True)]
   and "built" in got["runs"][0]["output_end"])

ok("W9 show_file: an event row the window reads; a line past the end or a path outside the task is refused",
   call("coordinator", "show_file", path="src/a.ts", line=2) == (True, "Asked the window to open src/a.ts:2")
   and json.loads((G / "window-events.jsonl").read_text())["kind"] == "show_file"
   and not call("coordinator", "show_file", path="src/a.ts", line=40)[0] and not call("coordinator", "show_file", path="../x")[0])

subprocess.run([sys.executable, str(HERE / "stages.py"), "start", str(G)], capture_output=True)
got = json.loads(call("coordinator", "stage_status")[1])
ok("W10 stage_status: the stage, its sign-off and whether code may be edited", (got["stage"], got["signed_by_agent"], got["code_edits"]) == (1, None, False))
ok("W11 sign_stage: only the stage the task is at, saying what was checked",
   not call("coordinator", "sign_stage", stage=2, what="x")[0] and call("coordinator", "sign_stage", stage=1, what="gaps listed")[0]
   and json.loads(call("coordinator", "stage_status")[1])["signed_by_agent"]["what"] == "gaps listed")

print(f"{passed} of {passed + len(failed)} pass")
sys.exit(1 if failed else 0)
