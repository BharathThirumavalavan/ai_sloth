#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

T = Path(tempfile.mkdtemp())
(T / "check").write_text('#!/bin/sh\necho \'{"jargon": [], "unknown_terms": [], "stands_alone": true, "missing": ""}\'\n')
(T / "check").chmod(0o755)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), SHARED_SPACE_ROOT=str(T), CLAUDE_GROUP_CHECK_CMD=str(T / "check"),
                  READABLE_PY=str(T / "none.py"), HC=str(T / "none"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import comments
import notepad_mcp
import window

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
git = lambda *a: subprocess.run(["git", "-C", str(W), *a], check=True, capture_output=True, text=True).stdout
git("init", "-q")
git("add", "-A")
git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init")
(G / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-28T10:00:00Z", "text": "are the links done?"}) + "\n")
call = lambda role, tool, **a: notepad_mcp.call(str(HERE / "group.sh"), G.name, role, tool, a)
NOTE = "Job links in reminder emails are tested: 4 of 4 cases pass\n- The fix is on this machine only."
inbox = lambda: [json.loads(line) for line in (G / "inbox.jsonl").read_text().splitlines()] if (G / "inbox.jsonl").exists() else []

ok("W0 the window tools are listed (lint_repo among them), with add_comment and add_doc on the same code; list_comments is gone",
   notepad_mcp.WINDOW <= {t["name"] for t in notepad_mcp.TOOLS} and len(notepad_mcp.WINDOW) == 15
   and "list_comments" not in {t["name"] for t in notepad_mcp.TOOLS})

got = call("coordinator", "send_message", text=NOTE, reply_to="u1")
ok("W1 send_message: a note in the chat that answers u1; the answer is a short line naming it",
   got == (True, "Sent message n1") and inbox()[-1]["re"] == 1 and inbox()[-1]["text"].startswith("Job links"))
ok("W1b send_message: a question to the user outside the question card, or a reply_to that is no user message, is refused",
   not call("coordinator", "send_message", text="Which colour should the button be?")[0] and len(inbox()) == 1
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

REPORT = ("## For the human\nThe job links are tested: 4 of 4 cases pass. The user approves the last step.\n\n"
          "```mermaid\nflowchart LR\n  job[Job] --> mail[Email]\n```\n")
got = call("builder", "write_report", title="Job links test", markdown=REPORT)
entry = json.loads(got[1]) if got[0] else {}
ok("W5 write_report: a report page with a Mermaid diagram, kept as a report, its first line as the summary; 'approves' is fine on a page",
   (entry.get("slug"), entry.get("kind"), entry.get("summary")) == ("job-links-test", "report", "For the human")
   and "flowchart LR" in (G / "docs" / "job-links-test.md").read_text())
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
finding = {"path": "src/a.ts", "lines": [4, 4], "rule": "no-c", "words": "c", "what": "c says nothing"}
first, again = comments.from_lint(G, [finding], str(W)), comments.from_lint(G, [finding], str(W))
ok("W7b lint: the same finding on the same line and rule keeps its open comment instead of adding another",
   first[0]["id"] == again[0]["id"] and sum(c["rule"] == "no-c" for c in comments.listing(G)) == 1)

(W / "package.json").write_text(json.dumps({"scripts": {"build": "echo built", "test": "echo tested"}}))
(W / "src" / "a.test.ts").write_text("test")
(W / "src" / "gone.test.ts").write_text("test")
git("add", "src/gone.test.ts")
git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "gone")
(W / "src" / "gone.test.ts").unlink()
(W / "desktop").mkdir()
(W / "desktop" / "package.json").write_text(json.dumps({"scripts": {"test": "echo tested"}}))
(W / "desktop" / "b.test.js").write_text("test")
got = json.loads(call("builder", "run_checks")[1])
ok("W8 run_checks: lint, then each project's build and changed test files (one folder down too); a deleted test is not run",
   [(Path(r["folder"]).name, r["step"], r["command"], r["passed"]) for r in got["runs"]]
   == [("w", "build", "npm run build", True), ("w", "test", "npm test -- src/a.test.ts", True), ("desktop", "test", "npm test -- b.test.js", True)]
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

with ThreadPoolExecutor(4) as pool:
    reviews = list(pool.map(lambda i: json.loads(call("tester", "submit_review", summary=f"Pass {i}", comments=[
        {"file": "src/a.ts", "line": 2, "body": f"b, pass {i}", "kind": "info", "severity": "info"}])[1])["review"], range(4)))
    sent = list(pool.map(lambda i: call("coordinator", "send_message", text=NOTE.replace("4 of 4", f"{i} of 4"))[1], range(3)))
ok("W13 ids under a lock: reviews and messages sent at the same moment each get their own id",
   sorted(reviews) == ["r2", "r3", "r4", "r5"] and sorted(sent) == ["Sent message n3", "Sent message n4", "Sent message n5"])
ok("W14 the guide fills in a folder whose name holds & and | as it is",
   "| Folder | /w/a&b|c |" in window.guide("t1", "builder", "/w/a&b|c") and "| You | builder |" in window.guide("t1", "builder", "/w/a&b|c"))

with (G / "talk-sent.jsonl").open("a") as f:
    f.write(json.dumps({"at": "2026-11-28T10:05:00Z", "text": "what's the progress on the links?"}) + "\n")
got = call("coordinator", "send_message", text=NOTE, reply_to="u2")
u2 = next(m for m in json.loads(call("coordinator", "list_messages")[1]) if m["id"] == "u2")
ok("W15 a progress question answered with send_message is the reply: accepted, and the message reads as answered",
   got == (True, "Sent message n6") and inbox()[-1]["re"] == 2 and u2["is_replied"] is True)

with (G / "talk-sent.jsonl").open("a") as f:
    f.write(json.dumps({"at": window.R.now(), "text": "and the tests?"}) + "\n")
got = call("coordinator", "say", text="Running the **tests** now; the answer follows as a note.", reply_to="u3")
u3 = next(m for m in json.loads(call("coordinator", "list_messages")[1]) if m["id"] == "u3")
ok("W16 say: the coordinator's words land in the chat record as a said row, any markdown, tied to u3; they are no reply",
   got == (True, "Sent message n7") and {k: inbox()[-1][k] for k in ("from", "kind", "text", "re")}
   == {"from": "coordinator", "kind": "said", "text": "Running the **tests** now; the answer follows as a note.", "re": 3} and u3["is_replied"] is False)
ok("W16b say: only the coordinator, with text of 1 to 4000 characters and a reply_to that is a user message",
   not call("builder", "say", text="hi")[0] and not call("coordinator", "say", text=" ")[0] and not call("coordinator", "say", text="x" * 4001)[0]
   and not call("coordinator", "say", text="hi", reply_to="n1")[0] and len(inbox()) == 7)

import base64
import http.server
import threading
from urllib.parse import quote

import cards

FAKE = "fake/token+for-tests=only"
os.environ.update(PYTHON_KEYRING_BACKEND="fake_keyring.Keyring", PYTHONPATH=str(HERE.parents[1] / "desktop/test"), FAKE_KEYRING_FILE=str(T / "keyring.json"))
(T / "keyring.json").write_text(json.dumps({f"ai_sloth|{G.name}/API_TOKEN": FAKE}))
(G / "credentials").mkdir()
(G / "credentials" / "API_TOKEN.keyring").write_text('{"saved": "2026-11-29T00:00:00Z"}')
(G / "secrets.sh").symlink_to(HERE.parents[1] / "desktop/secrets.sh")


class Echo(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        v = self.headers["X-Token"]
        body = f"plain={v} b64={base64.b64encode(v.encode()).decode()} url={quote(v, safe='')} hex={v.encode().hex()}\n".encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


server = http.server.HTTPServer(("127.0.0.1", 0), Echo)
threading.Thread(target=server.serve_forever, daemon=True).start()
CURL = f'curl -s -H "X-Token: $API_TOKEN" http://127.0.0.1:{server.server_port}/'
secret_cards = lambda: [c for c in cards.listing(G) if c.get("kind") == "secret-use"]


def answer(card, choice):
    with (G / "card-answers.jsonl").open("a") as f:
        f.write(json.dumps({"id": card["id"], "version": card["version"], "hash": card["hash"], "choice": choice, "at": "2026-11-29T00:00:00Z"}) + "\n")


b64 = base64.b64encode(FAKE.encode()).decode()
shown = [FAKE, b64, b64.rstrip("="), base64.urlsafe_b64encode(FAKE.encode()).decode(), quote(FAKE, safe=""), quote(FAKE), FAKE.encode().hex(), FAKE.encode().hex().upper()]
ok("S1 masking: the plain, base64 (padded or not, URL-safe), URL-encoded and hex forms each become [secret]; other text stays",
   notepad_mcp.mask("a " + " | ".join(shown) + " z", [FAKE]) == "a " + " | ".join(["[secret]"] * len(shown)) + " z")
got = call("builder", "list_secrets")
ok("S2 list_secrets: the names, never a value", got[0] and "API_TOKEN" in got[1] and FAKE not in got[1])
got = call("builder", "use_secret", names=["API_TOKEN"], command=CURL)
ok("S3 the first use of a secret with a program is refused, and an approval card for it is put up",
   not got[0] and "Not run yet" in got[1] and FAKE not in got[1] and [(c["state"], c["exact"]["secrets"], c["exact"]["programs"]) for c in secret_cards()]
   == [("waiting", ["API_TOKEN"], ["curl"])])
ok("S4 refused again while the card waits; no second card", not call("builder", "use_secret", names=["API_TOKEN"], command=CURL)[0] and len(secret_cards()) == 1)
answer(secret_cards()[0], "approve")
got = call("builder", "use_secret", names=["API_TOKEN"], command=CURL)
ok("S5 once approved it runs: the value comes back masked in every form, never as it is",
   got == (True, "exit 0\nplain=[secret] b64=[secret] url=[secret] hex=[secret]\n"))
got = call("tester", "use_secret", names=["API_TOKEN"], command=CURL)
ok("S6 the approval is remembered for the task: another session, a later call, no new card", got[0] and len(secret_cards()) == 1)
got = call("builder", "use_secret", names=["API_TOKEN"], command=CURL + " | sed s/a/b/")
ok("S7 a program not approved with that secret asks again, for that program only", not got[0] and secret_cards()[-1]["exact"]["programs"] == ["sed"])
answer(secret_cards()[-1], "reject")
ok("S8 after the user rejects it, it is refused without a new card", "rejected" in call("builder", "use_secret", names=["API_TOKEN"], command=CURL + " | sed s/a/b/")[1]
   and len(secret_cards()) == 2)
call("builder", "use_secret", names=["API_TOKEN"], command="sleep 30")
answer(secret_cards()[-1], "approve")
ok("S8b a command past its timeout is stopped and says so", call("builder", "use_secret", names=["API_TOKEN"], command="sleep 30", timeout=1) == (False, "stopped after 1 s\n"))
ok("S9 an unknown name is refused by name", call("builder", "use_secret", names=["NOPE"], command=CURL)[1].startswith("No saved secret named NOPE."))
for leak in ("echo $API_TOKEN", "printenv", "env", "source secrets.sh && " + CURL, "python3 -c 'import os; print(os.environ)'", "curl -v -H \"X: $API_TOKEN\" http://x/"):
    got = call("builder", "use_secret", names=["API_TOKEN"], command=leak)
    ok(f"S10 the guard judges use_secret's command: refused, {leak}", not got[0] and "never shown to a session" in got[1])
    ok(f"S10 the hook refuses it too: {leak}", "never shown to a session" in (cards.refuse(G, G.name, "group.sh", "mcp__notepad__use_secret", {"command": leak}, str(W)) or ""))
for direct in (f"source {G}/secrets.sh && {CURL}", f". {G}/secrets.sh; curl -s http://x/", f"gpg -d {G}/credentials/API_TOKEN.gpg", f"gpg {T}/shared-secrets/X.gpg",
               f"python3 {HERE.parents[1]}/desktop/keyring_helper.py get {G.name}/API_TOKEN", "secret-tool lookup service ai_sloth", "printenv API_TOKEN"):
    ok(f"S11 a session's own shell never reaches a value: {direct}", "never shown to a session" in (cards.refuse(G, G.name, "group.sh", "Bash", {"command": direct}, str(W)) or ""))
ok("S12 the guard lets an ordinary command run", cards.refuse(G, G.name, "group.sh", "Bash", {"command": "git status"}, str(W)) is None)
wrapped = lambda c: cards.refuse(G, G.name, "group.sh", "mcp__notepad__use_secret", {"command": c}, str(W))
ok("S13 a wrapper (timeout, env, nice) in front of a command that sends a secret on is looked past; one that prints it stays refused",
   wrapped("timeout 30 " + CURL) is None and wrapped("env -u X nice -n 5 " + CURL) is None and "never shown" in (wrapped("timeout 5 echo $API_TOKEN") or ""))
server.shutdown()

(T / "hc").write_text("""#!/usr/bin/env python3
import json, sys
from pathlib import Path
D = Path(__file__).parent
live = json.loads((D / "hc-live.json").read_text()) if (D / "hc-live.json").exists() else []
with open(D / "hc-calls.jsonl", "a") as f:
    f.write(json.dumps(sys.argv[1:]) + "\\n")
cmd = sys.argv[1]
if cmd == "ls":
    print(json.dumps({"terminals": [{"name": n, "state": "live"} for n in live]}))
elif cmd == "run":
    live.append(sys.argv[sys.argv.index("--name") + 1])
elif cmd == "rm":
    live.remove(sys.argv[2])
(D / "hc-live.json").write_text(json.dumps(live))
""")
(T / "hc").chmod(0o755)
window.R.HC = str(T / "hc")
hc_calls = lambda: [json.loads(line) for line in (T / "hc-calls.jsonl").read_text().splitlines()] if (T / "hc-calls.jsonl").exists() else []
acts = lambda: [c for c in hc_calls() if c[0] != "ls"]
RUN = lambda name, cwd: ["run", "--bg", "--no-parent", "--name", f"{G.name}-run-{name}", "--label", f"shell={G.name}", "--label", "by=builder", "--cwd", cwd, "bash"]

got = call("builder", "open_terminal", name="dev")
ok("T1 open_terminal: a bash in the builder's folder under the panel's label, named for the task; the answer says how to read it",
   got[0] and acts() == [RUN("dev", str(W))] and f"read --lines 80 {G.name}-run-dev" in got[1])
got = call("builder", "open_terminal", name="srv", command="npm run dev", cwd="src")
ok("T2 with a command and a cwd inside the task: opened there, the command typed in", got[0] and acts()[-2:] == [RUN("srv", str(W / "src")), ["send", f"{G.name}-run-srv", "npm run dev"]])
got = call("builder", "open_terminal", name="srv", command="npm test")
ok("T3 a name already open is reused: the command typed in, nothing started", got[0] and acts()[-1] == ["send", f"{G.name}-run-srv", "npm test"] and len(acts()) == 4)
n = len(acts())
for c in ("git push", "git commit -m x", "cat secrets.sh; source secrets.sh"):
    got = call("builder", "open_terminal", name="bad", command=c)
    ok(f"T4 a command the guard refuses opens nothing: {c}", not got[0] and got[1].startswith("Nothing opened") and len(acts()) == n)
for bad in ("", "a b", "x" * 33, "builder", "coordinator", "a/b"):
    ok(f"T5 a bad name is refused: {bad!r}", not call("builder", "open_terminal", name=bad)[0] and len(acts()) == n)
for where in ("..", str(G), "/tmp", "nope"):
    ok(f"T6 a cwd outside the task's folder is refused: {where}", "inside the task's folder" in call("builder", "open_terminal", name="x", cwd=where)[1] and len(acts()) == n)
call("builder", "open_terminal", name="three")
call("builder", "open_terminal", name="four")
got = call("builder", "open_terminal", name="five")
ok("T7 at most 4 open at once", not got[0] and "close one" in got[1] and len(acts()) == n + 2)
got = call("builder", "close_terminal", name="dev")
ok("T8 close_terminal ends it in the terminal host; one not open is refused", got[0] and acts()[-1] == ["rm", f"{G.name}-run-dev"]
   and not call("builder", "close_terminal", name="dev")[0] and acts()[-1] == ["rm", f"{G.name}-run-dev"])
hc_guard = lambda c: cards.refuse(G, G.name, "group.sh", "Bash", {"command": c}, str(W))
ok("T9 the guard: hc send and keys reach sessions only, not a terminal a session opened (that goes through open_terminal)",
   "open_terminal" in (hc_guard(f'{HERE}/hc send {G.name}-run-srv "git push"') or "") and hc_guard(f"{HERE}/hc keys {G.name}-terminal-1 y") is not None
   and hc_guard(f'{HERE}/hc send {G.name}-builder "BUILD Point 1"') is None and hc_guard(f"{HERE}/hc read --lines 80 {G.name}-run-srv") is None)
ok("T10 the hook judges open_terminal's command as Bash; no command is fine",
   "card the user approved" in (cards.refuse(G, G.name, "group.sh", "mcp__notepad__open_terminal", {"name": "x", "command": "git push"}, str(W)) or "")
   and cards.refuse(G, G.name, "group.sh", "mcp__notepad__open_terminal", {"name": "x"}, str(W)) is None)

n0 = len(inbox())
ASK = {"question": "Which reminders get the job link: emails only, or emails and texts?",
       "why": "Texts cost per message.",
       "changes": "Emails only: texts stay as they are. Emails and texts: every reminder carries the link.",
       "if_no_answer": "Emails only.", "choices": ["Emails only", "Emails and texts"], "answer": "one"}
got = call("coordinator", "send_message", ask=ASK,
           text="The job link works in emails; one question for you, on the card below.")
ok("W20 send_message with ask: a question note whose card fields, what happens with no answer and choices are stored on the record",
   got == (True, f"Sent message n{n0 + 1}") and inbox()[-1]["kind"] == "question"
   and inbox()[-1]["ask"] == {k: ASK[k] for k in ("question", "why", "changes", "if_no_answer")}
   and inbox()[-1]["answer"] == {"type": "one", "choices": ["Emails only", "Emails and texts"]})
bad = call("coordinator", "send_message", text="One question for you, on the card below.",
           ask={"question": "Which reminders?"})
ok("W20b send_message with ask: a card without why, what it changes or what happens with no answer is sent, with a hint naming each",
   bad == (True, f"Sent message n{n0 + 2}\nHint: the card has no --why --changes --if-no-answer. The user often decides "
           "faster seeing why you ask, what each answer changes and what happens with no answer."))
back = call("coordinator", "send_message", text="Done, see above.")
ok("W20c send_message: a note that points back is sent, with a hint", back[0] and "\nHint: " in back[1])
LONG = "The retry fix is built and tested. Great question!\n" + "\n".join(
    f"- Step {i} of the retry runs and its log line is written." for i in range(40))
got = call("coordinator", "send_message", text=LONG)
ok("W21 a long message with no headings and a filler phrase is sent with no hint about its form",
   got == (True, f"Sent message n{n0 + 4}") and len(inbox()) == n0 + 4)
OLD = {**{k: v for k, v in ASK.items() if k != "if_no_answer"}, "default": "Emails only."}
got = call("coordinator", "send_message", ask=OLD, text="The job link works in emails; one question for you, on the card below.")
ok("W22 an old caller's ask.default is taken as what happens with no answer",
   got[0] and inbox()[-1]["ask"]["if_no_answer"] == "Emails only." and "default" not in inbox()[-1]["ask"])
n1 = len(inbox())
for outcome in ("I commit and push the fix.", "I open a pull request for it.", "I edit the file past the guard."):
    got = call("coordinator", "send_message", ask={**ASK, "if_no_answer": outcome}, text="One question for you, on the card below.")
    ok(f"W23 a card whose no-answer outcome needs the user's yes is refused, saying it waits: {outcome}",
       not got[0] and "With no answer, the card would commit, push, open a pull request or edit past the guard" in got[1]
       and "it waits for your answer" in got[1] and len(inbox()) == n1)
got = call("coordinator", "send_message", ask={**ASK, "if_no_answer": "Nothing is committed or pushed; it waits for your answer."},
           text="One question for you, on the card below.")
ok("W23b a card whose no-answer outcome waits for the user passes", got[0] and len(inbox()) == n1 + 1)
BAR = {"type": "chart", "question": "Which lookup is slowest?", "title": "Custom fields take most of the time",
       "summary": "Custom fields take 1,840 ms, far more than the other two lookups.", "tag": "illustrative", "mark": "bar",
       "data": {"values": [{"part": "Job", "ms": 120}, {"part": "Custom fields", "ms": 1840}, {"part": "Customer", "ms": 310}]},
       "encoding": {"x": {"field": "part", "type": "nominal", "title": "Lookup"},
                    "y": {"field": "ms", "type": "quantitative", "title": "Milliseconds"}}}
got = call("coordinator", "send_message", text="Custom fields make the reminder slow", chart=BAR)
ok("W24 send_message with chart: it passes the picture check and is stored on the note as its picture",
   got == (True, f"Sent message n{n1 + 2}") and inbox()[-1]["picture"] == BAR
   and not list((G / "notes").glob(".chart-*")))
got = call("coordinator", "send_message", text="Custom fields make the reminder slow", chart={**BAR, "mark": "pie"})
ok("W24b a chart the picture check refuses is not sent, with the check's reason",
   not got[0] and '"mark" must be "bar" or "line".' in got[1] and len(inbox()) == n1 + 2)
SPEC = {t["name"]: t for t in notepad_mcp.TOOLS}
ok("W25 each chat tool says when it helps: send_message (text, ask, chart), send_diagram, write_report (with Sources), add_word",
   "Link what you mention" in SPEC["send_message"]["inputSchema"]["properties"]["text"]["description"]
   and "Sources" in SPEC["send_message"]["inputSchema"]["properties"]["text"]["description"]
   and SPEC["send_message"]["inputSchema"]["properties"]["ask"]["description"].startswith("Helps for a decision only the user can make")
   and SPEC["send_message"]["inputSchema"]["properties"]["chart"]["description"].startswith("Helps when the shape of numbers is the point")
   and "if_no_answer" in SPEC["send_message"]["inputSchema"]["properties"]["ask"]["properties"]
   and "Helps when several parts call each other" in SPEC["send_diagram"]["description"]
   and "Helps when an answer is longer than a screen" in SPEC["write_report"]["description"]
   and "end it with a Sources list" in SPEC["write_report"]["description"]
   and "Helps when you need a short name" in SPEC["add_word"]["description"])

print(f"{passed} of {passed + len(failed)} pass")
sys.exit(1 if failed else 0)
