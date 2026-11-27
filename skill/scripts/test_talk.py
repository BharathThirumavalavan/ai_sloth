#!/usr/bin/env python3
"""Headless test of talk.py with Textual's pilot: no plan, a waiting plan with two notes, "yes", plan rows that open,
the status line, the team sidebar and its bell, the stage graph, open questions, terms, status icons, a narrow terminal.
  test_talk.py [screenshot-folder]      exits 1 on any failure; saves SVG screenshots when a folder is given."""
import asyncio
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp(dir=os.environ.get("TMPDIR")))
G = T / "trial-1"  # group.sh finds a group at $SHARED_SPACE_ROOT/<issue>
G.mkdir()
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
# Stand-in for herdr: records what would be typed into the coordinator and every other call; ls and read print files.
(T / "hc").write_text(f'''#!/bin/sh
echo "$*" >>"{T}/calls"
case "$1" in
  send) [ -f "{T}/slow" ] && sleep 1; printf "%s\\t%s\\n" "$2" "$3" >>"{T}/sent" ;;
  ls) cat "{T}/ls.json" 2>/dev/null || echo '{{"terminals":[]}}' ;;
  read) eval "last=\\${{$#}}"; cat "{T}/read.$last" 2>/dev/null ;;
esac
''')
(T / "hc").chmod(0o755)
# The small model check is stubbed: it says every text stands alone.
(T / "claude").write_text('#!/bin/sh\necho \'{"unknown_terms": [], "stands_alone": true, "missing": ""}\'\n')
(T / "claude").chmod(0o755)
os.environ.update(HC=str(T / "hc"), READABLE_STATE_DIR=str(T / "readable"), CLAUDE_GROUP_CHECK_CMD=str(T / "claude"),
                  CLAUDE_GROUP_TALK_PREFS=str(T / "talk-prefs.json"))
(T / "talk-prefs.json").write_text('{"side_width": 44}')  # a user who widened the side bar; the default is checked below
sys.path.insert(0, str(Path(__file__).resolve().parent))
import talk  # noqa: E402
from textual.selection import Selection  # noqa: E402
from textual.geometry import Offset, Region  # noqa: E402
from rich.text import Text  # noqa: E402

GS = Path(__file__).resolve().parent / "group.sh"
fails = []


passed = []


def check(name, ok):
    ok and passed.append(name)
    print(("✅ " if ok else "❌ ") + name)
    ok or fails.append(name)


def rgb(hex_colour):
    """A colour as a rendered span's style names it."""
    return "rgb(%d,%d,%d)" % tuple(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5))


def text_of(app):
    return " ".join(str(w.render()) for w in app.query("Static"))


PLAN = """**What I understood:** Reminder emails should name the technician booked for the appointment, not the job's first technician.
**Main issue or side work:** Main issue.
**Side effects:** Text message reminders use the same code, so their technician name changes too.
**Rules:** Local edits only after your yes. A commit, a push or a post each needs its own yes.
| What changes | Why | Side effect |
|---|---|---|
| The shared reminder code picks the appointment's technician | The job's first technician is often not the one booked | Texts change too |
| Two new tests: several technicians, technician removed after booking | Proves both reminder bugs are fixed | None |
**Row details:**
1. Emails and texts both ask one shared piece of code for the name, so fixing it there fixes both. Touches: app/reminders.js
2. One test per reported case, so a later change cannot bring either bug back. Touches: app/reminders.test.js
"""
NOTE_TABLE = {"at": "2026-11-18T09:20:00Z", "from": "coordinator", "kind": "info", "report": None,
              "text": "**Who reported the wrong technician name: Acme Plumbing, since 10 Nov**\n**What happened:**\n| Who | When | What they saw |\n|---|---|---|\n| Dana Lee, dispatcher at Acme Plumbing | 12 Nov call | Three emails named Sam Ortiz; Priya Shah was booked |\n**Nothing needed**"}
NOTE_Q = {"at": "2026-11-18T09:25:00Z", "from": "coordinator", "kind": "question", "report": None,
          "text": "**Wrong technician in reminder emails: the plan is ready**\n**What happened:**\n- The plan is pinned at the top of this screen, version 1.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| Go with the plan? | Only you approve work | Yes: the builder starts | Wait; nothing is built |"}


NOTE_Q2 = {"at": "2026-11-18T09:40:00Z", "from": "coordinator", "kind": "question", "report": None,
           "text": "**Wrong technician in reminder emails: one more choice**\n**What happened:**\n- The board needs a colour.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| Which colour? | Your taste | The colour | Blue |"}
NOTE_STATUS = {"at": "2026-11-18T09:50:00Z", "from": "tester", "kind": "info", "report": None,
               "text": "**Reminder tests: one case failed**\n**What happened:**\n| Case | Result |\n|---|---|\n| Several technicians | Passed |\n| Technician removed | Failed |\n- The session group keeps going.\n**Nothing needed**"}
PROMPT_SCREEN = "● Bash(rm -rf build)\n  ⎿  Running…\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n"
WORK_SCREEN = "● Read(app/reminders.js)\n  ⎿  Read 6 lines\n● Bash(npm test -- reminders)\n  ⎿  Running…\n"
(T / "task").mkdir()
(T / "task" / "ports.env").write_text("FE_PORT=2145\n")  # one folder's ports.env: never the source of what runs
# The record `servers` writes (app.sh app_record): two services per copy. Only the builder's api really listens.
import socket  # noqa: E402
LISTEN = socket.socket(); LISTEN.bind(("127.0.0.1", 0)); LISTEN.listen()
UP = LISTEN.getsockname()[1]
_s = socket.socket(); _s.bind(("127.0.0.1", 0)); DOWN = _s.getsockname()[1]; _s.close()
(G / "services.json").write_text(json.dumps([
    {"role": "builder", "service": "api", "address": f"http://127.0.0.1:{UP}", "port": UP, "pid": os.getpid()},
    {"role": "builder", "service": "worker", "address": f"http://127.0.0.1:{DOWN}", "port": DOWN, "pid": None},
    {"role": "tester", "service": "api", "address": f"http://127.0.0.1:{DOWN + 1}", "port": DOWN + 1, "pid": None},
    {"role": "tester", "service": "worker", "address": f"http://127.0.0.1:{DOWN + 2}", "port": DOWN + 2, "pid": None}]))
(G / "group.json").write_text(json.dumps({"task_title": "Wrong technician in reminder emails",
                                          "cwd": {"builder": str(T / "task"), "tester": str(T / "task-test")}}))


def ls(issue="trial-1", **roles):
    (T / "ls.json").write_text(json.dumps({"terminals": [
        {"name": f"{issue}-{r}", "state": "live", "status": st} for r, st in roles.items()]}))


async def main():
    app = talk.Talk("trial-1", str(G))
    async with app.run_test(size=(120, 40)) as pilot:
        await pilot.pause()
        check("starts with no plan and no notes, and says so", "No plan yet" in text_of(app))
        check("the team sidebar is hidden at start", not app.query_one("#side").display)
        check("the stage graph starts at Pre-plan, highlighted", "● Pre-plan" in str(app.query_one("#stages").render())
              and "○ Plan" in str(app.query_one("#stages").render()))
        line = str(app.query_one("#links").render())
        check("the status line shows each item; the missing ones say none yet",
              all(w in line for w in ("Linear none", "Pull request none yet", f"builder api {UP} ● up",
                                      f"builder worker {DOWN}", "ctrl+b side bar · ? help")))
        check("services come from the services record, checked live, not from a folder's ports.env", "2145" not in line)
        # The coordinator publishes a plan through group.sh (its checks run), and two notes arrive.
        (T / "plan-draft.md").write_text(PLAN)
        r = subprocess.run([str(GS), "plan", "trial-1", str(T / "plan-draft.md")], capture_output=True, text=True,
                           env={**os.environ, "SHARED_SPACE_ROOT": str(T), "HC": str(T / "hc")})
        check("group.sh plan accepts a readable plan with row details as version 1", r.returncode == 0 and "version 1" in r.stdout)
        asked = [json.loads(l) for l in (G / "inbox.jsonl").read_text().splitlines()]
        check("the script asks for the yes itself: the question note is built from the plan (its table, by value)",
              len(asked) == 1 and asked[0]["kind"] == "question" and asked[0].get("by") == "script"
              and "| The shared reminder code picks the appointment's technician |" in asked[0]["text"]
              and "Go with this plan?" in asked[0]["text"] and "plan version" not in asked[0]["text"])
        with open(G / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(NOTE_TABLE) + "\n")
        await app.poll()
        await pilot.pause()
        t = text_of(app)
        check("the plan is one row with its version, waiting for a yes, open while it waits",
              "Plan, version 1 · waiting for your yes" in str(app.query_one("#plan-head").render()) and app.query_one("#plan-detail").display)
        check("a note waiting for the user is marked: amber dot, Q number and word", "Q1 · waiting for you" in t
              and any(talk.AMBER in str(sp.style) for sp in app.heads[1][0].render().spans))
        check("each note is a row: its title without the task name, its time on the right",
              len(app.heads) == 2 and app.heads[0][1].startswith("Who reported")
              and not any(h[1].startswith("Wrong technician in reminder emails") for h in app.heads)
              and str(app.heads[1][0].render()).rstrip().endswith(app.heads[1][3]))
        ask = str(app.query_one("#ask").render())
        check("the question that waits is pinned above the input: dot, question, why, what yes and no do",
              app.query_one("#ask").display and "Go with this plan?" in ask and "Why I ask" in ask and "Yes:" in ask
              and app.query_one("#ask").region.bottom <= app.query_one("#say-box").region.y)
        check("tables render as tables, bold as bold (no raw marks)", len(app.query("MarkdownTable")) == 3
              and "**" not in t and "|---" not in t)
        rows = list(app.query(talk.PlanRow))
        check("each plan row is one line with a chevron, closed", len(rows) == 2 and all(r.size.height == 1 for r in rows)
              and str(rows[0].render()).startswith("▸ 1"))
        await pilot.click(rows[0])
        await pilot.pause()
        r0 = " ".join(str(rows[0].render()).split())
        check("a click opens the row: why (with its detail), side effect, what it touches",
              r0.startswith("▾ 1") and "Why" in r0 and "one shared piece of code" in r0 and "Side effect" in r0
              and "Texts change too" in r0 and "Touches" in r0 and "app/reminders.js" in r0 and rows[0].size.height >= 4)
        rows[1].focus()
        await pilot.press("enter")
        await pilot.pause()
        check("Enter on a focused row opens it; Enter again closes it", "app/reminders.test.js" in str(rows[1].render()))
        await pilot.press("enter")
        await pilot.pause()
        check("…closed again", str(rows[1].render()).startswith("▸ 2") and rows[1].size.height == 1)
        await pilot.click("#links", offset=(app.query_one("#links").size.width - 3, 0))
        await pilot.pause()
        panel = app.query_one("#links-panel")
        pt = str(panel.render())
        check("a click on the status line opens the panel with full links and port state",
              panel.display and f"http://127.0.0.1:{UP}" in pt and f"tester worker {DOWN + 2}" in pt and "none yet" in pt
              and "● up" in pt and "○ down" in pt)
        app.query_one("#plan-box").scroll_to_widget(rows[0], animate=False, top=True)
        await pilot.pause()
        SHOTS and app.save_screenshot("c-plan-row-and-status-panel.svg", str(SHOTS))
        await pilot.press("ctrl+l")
        await pilot.pause()
        check("ctrl+l closes the panel again", not panel.display)
        SHOTS and app.save_screenshot("a-start-sidebar-hidden.svg", str(SHOTS))
        # The team: the coordinator works, the builder sits at a permission prompt, the tester is not running.
        (T / "read.trial-1-coordinator").write_text(WORK_SCREEN)
        (T / "read.trial-1-builder").write_text(PROMPT_SCREEN)
        ls(coordinator="working", builder="done")
        await app.poll_team()
        await app.poll_team()
        ups = [json.loads(l) for l in (G / "inbox.jsonl").read_text().splitlines() if "is up at" in l]
        check("a server that starts answering tells the user itself, once: whose copy, the address, the role's meaning",
              len(ups) == 1 and ups[0]["from"] == "builder" and ups[0]["kind"] == "info"
              and f"the builder's copy of the api is up at http://127.0.0.1:{UP}" in ups[0]["text"]
              and "Words: builder = " in ups[0]["text"] and "worker" not in ups[0]["text"])
        await pilot.press("ctrl+b")
        await pilot.pause()
        check("ctrl+b shows the sidebar", app.query_one("#side").display)
        cards = {r: str(app.query_one(f"#card-{r}").render()) for r in talk.ROLES}
        check("each team row has a circle plus word and what it is doing under it",
              "● working" in cards["coordinator"] and "Bash(npm test -- reminders)" in cards["coordinator"]
              and "▲ at a prompt" in cards["builder"] and "■ stopped" in cards["tester"])
        top = str(app.query_one("#top").render())
        check("the bell rings for the terminal at a prompt and names the command to open it",
              "builder is stopped at a prompt" in top and "hc attach trial-1-builder" in top)
        calls = (T / "calls").read_text()
        check("the app never answers a prompt: no keys and nothing sent to the builder",
              "keys" not in calls and "send trial-1-builder" not in calls)
        await pilot.click("#card-builder")
        await app.workers.wait_for_complete()
        await pilot.pause()
        peek = str(app.query_one("#peek-body").render())
        check("a click on a team member shows it in the main area, view only: doing now, its servers, the attach command",
              app.query_one("#views").current == "peek" and "Doing now" in peek and f"● up   api {UP}" in peek
              and "hc attach trial-1-builder" in str(app.query_one("#peek-attach").render())
              and app.query_one("#card-builder").has_class("current") and isinstance(app.focused, talk.Say))
        check("…its live screen is mirrored, Claude Code's input box and status line left out",
              "Do you want to proceed?" in str(app.query_one("#peek-lines").render()))
        await pilot.press("escape")
        await pilot.pause()
        check("Esc goes back to the chat", app.query_one("#views").current == "chat")
        check("the bell also counts notes that wait", "2 wait for you · Q1" in top)
        SHOTS and app.save_screenshot("b-sidebar-open-bell-ringing.svg", str(SHOTS))
        await pilot.click("#side")  # a click on the sidebar's frame is not a toggle; ctrl+b is
        await pilot.press("ctrl+b")
        await pilot.pause()
        check("ctrl+b hides it again", not app.query_one("#side").display)
        # Open questions: a second question, then replies.
        with open(G / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(NOTE_Q2) + "\n")
        (G / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-18T09:41:00Z", "text": "blue, please"}) + "\n")
        await app.poll()
        check("a reply answers the newest open question only; the older one stays waiting",
              app.waiting_qs == {1} and "Q1 · waiting for you" in text_of(app)
              and "Q2 · ✓ answered" in text_of(app))
        with open(G / "talk-sent.jsonl", "a") as fh:
            fh.write(json.dumps({"at": "2026-11-18T09:42:00Z", "text": "is this connected to TRIAL-948?"}) + "\n")
        await app.poll()
        check("a reply that asks back does not answer it", app.waiting_qs == {1})
        await pilot.click("#say")
        await pilot.press(*"yes", "enter")
        await pilot.pause()
        sent = (T / "sent").read_text() if (T / "sent").exists() else ""
        check("yes sends the approval of version 1 to the coordinator",
              sent == "trial-1-coordinator\t[from the user, message 3] yes — approves plan version 1\n")
        ap = [json.loads(l) for l in (G / "plan-approvals.jsonl").read_text().splitlines()]
        check("the approval is recorded with version, time and the user's words",
              len(ap) == 1 and ap[0]["version"] == 1 and ap[0]["text"] == "yes" and ap[0]["at"].endswith("Z"))
        t = text_of(app)
        check("the plan now shows agreed, with the time, and folds itself", "· agreed " in str(app.query_one("#plan-head").render())
              and "waiting for your yes" not in t and not app.query_one("#plan-detail").display)
        check("the stage graph moves to Plan", "✓ Pre-plan" in str(app.query_one("#stages").render())
              and " ● Plan " in str(app.query_one("#stages").render()))
        check("the question is answered once the reply is the answer", app.waiting_qs == set()
              and not any("waiting for you" in str(h.render()) for h, *_ in app.heads) and not app.query_one("#ask").display)
        await pilot.click("#plan-head")
        await pilot.pause()
        opened = app.query_one("#plan-detail").display and str(app.query_one("#plan-head").render()).startswith("▾")
        await pilot.click("#plan-head")
        await pilot.pause()
        check("a click on the plan row opens it, and again folds it", opened and not app.query_one("#plan-detail").display)
        await pilot.press(*"yes", "enter")
        await pilot.pause()
        check("a second yes on an agreed plan is an ordinary message",
              (T / "sent").read_text().splitlines()[-1] == "trial-1-coordinator\t[from the user, message 4] yes"
              and len((G / "plan-approvals.jsonl").read_text().splitlines()) == 1)
        r = subprocess.run([str(GS), "plan", "trial-1"], capture_output=True, text=True,
                           env={**os.environ, "SHARED_SPACE_ROOT": str(T)})
        check("group.sh plan (no file) tells the coordinator version 1 is agreed", r.returncode == 0 and "version 1 agreed" in r.stdout)
        (G / "points").mkdir(exist_ok=True)
        (G / "points" / "1.md").write_text("# Point 1\nRows: 1-2\nApproved for local edits: go\n")  # one point covers both plan rows
        (G / "reports").mkdir(exist_ok=True)
        (G / "reports" / "point-1-build.md").write_text("built\n")
        await app.poll()
        st = str(app.query_one("#stages").render())
        check("built work moves the graph to Test", "✓ Build" in st and "● Test" in st and "○ Review" in st)
        check("no animation timer runs: every timer is a poll of 2 s or more, and there is no tick",
              not hasattr(app, "tick") and all(t._interval >= 2 for t in app._timers))
        st = app.query_one("#stages").render()
        lit = [str(st)[sp.start:sp.end] for sp in st.spans if f"on {rgb(talk.STAGE_BG)}" in str(sp.style)]
        check("the current stage alone has the soft grey band", "".join(lit).strip() == "● Test")
        LISTEN.close()
        await app.poll_team()
        await app.poll_team()
        await app.poll_team()
        await app.poll()
        said = [json.loads(l)["text"] for l in (G / "inbox.jsonl").read_text().splitlines() if json.loads(l).get("by") == "script"]
        check("a server that stops answering tells the user too; no state is told twice",
              sum("is up at" in x for x in said) == 1 and sum("the builder's copy of the api stopped answering" in x for x in said) == 1)
        # Status words and known terms.
        with open(G / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(NOTE_STATUS) + "\n")
        await app.poll()
        await pilot.pause()
        t = text_of(app)
        check("status words get icon plus word", "✅ Passed" in t and "❌ Failed" in t)
        md = app.query("#notes Markdown").last()
        check("a known term is a link (underlined); a click shows its meaning",
              "[session group](term:" in md.source)
        app.post_message(talk.Markdown.LinkClicked(md, "term:" + str(app.term_list.index("session group"))))
        await pilot.pause()
        check("…and the meaning shows on the line under the notes",
              "session group: Three AI sessions" in str(app.query_one("#status").render()))
        # A note that answers the user (re:N) carries their words; the screen repeats them only when they are not right above.
        ask = {"at": talk.now(), "text": "is the tester idle?"}
        with open(G / "talk-sent.jsonl", "a") as fh:
            fh.write(json.dumps(ask) + "\n")
        await app.poll()
        answer = {**NOTE_TABLE, "at": talk.now(), "re": 5, "asked": ask["text"]}
        with open(G / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(answer) + "\n")
        await app.poll()
        check("an answer right under the user's own line does not repeat the question", 'You asked: "is the tester idle?"' not in text_of(app))
        with open(G / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps({**NOTE_STATUS, "at": talk.now()}) + "\n" + json.dumps({**answer, "at": talk.now()}) + "\n")
        await app.poll()
        check("an answer that arrives after something else says what was asked", text_of(app).count('You asked: "is the tester idle?"') == 1)
    narrow = talk.Talk("trial-1", str(G))
    async with narrow.run_test(size=(80, 40)) as pilot:
        await pilot.pause()
        wide = [tb for tb in narrow.query("MarkdownTable") if tb.virtual_size.width > tb.size.width]
        cells = [c for tb in wide for c in tb.query("MarkdownTableContent > .cell")]  # the wide question tables
        check("at 80 columns table columns are not squeezed; a wider table scrolls sideways",
              "Plan, version 1" in str(narrow.query_one("#plan-head").render()) and len(cells) > 0
              and min(c.size.width for c in cells) >= 10 and len(wide) >= 1)
        await pilot.click("#plan-head")
        await pilot.pause()
        check("at 80 columns the status line stays one line and plan rows one line each",
              narrow.query_one("#links").size.height == 1 and all(r.size.height == 1 for r in narrow.query(talk.PlanRow)))
        SHOTS and narrow.save_screenshot("d-narrow-80-columns.svg", str(SHOTS))


# --- usability fixes: one fresh group each ---------------------------------------------------------------------------
# Real Claude Code prompt screens (wordings seen or reported) and screens that only mention the words.
PROMPTS = {
    "create a file (captured live)": "● Write(out/probe-target.txt)\n Create file\n  1 hi\n Do you want to create probe-target.txt?\n ❯ 1. Yes\n   2. Yes, and switch to accept edits\n   3. No\n Esc to cancel · Tab to amend\n",
    "add a directory, trust? (the one the old bell missed)": "● Bash(ls ../shared)\n\n Adding a new directory to the workspace: /home/user/shared\n Claude Code will be able to read and edit files there. Do you trust its files?\n ❯ 1. Add it for this session\n   2. Add it and remember\n   3. No, keep it out\n\n Enter to confirm · Esc to cancel\n" + "\n" * 30,
    "trust the folder at start": " Do you trust the files in this folder?\n\n /home/user/repo\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit\n",
    "run a command": "● Bash(npm test)\n Bash command\n   npm test\n Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and don't ask again for npm test commands\n   3. No, and tell Claude what to do differently (esc)\n",
    "leave plan mode, cursor on 2": " Would you like to proceed?\n   1. Yes, and auto-accept edits\n ❯ 2. Yes, and manually approve edits\n   3. No, keep planning\n",
    "a tool server": " New MCP server found in .mcp.json: tools\n ❯ 1. Use this and all future MCP servers in this project\n   2. Use this MCP server\n   3. Continue without using this MCP server\n Enter to confirm · Esc to reject\n",
}
NOT_PROMPTS = {
    "a reply that says trust, then the idle input box": "● The frontend was up when the tester checked. Do you want me to look again? You can trust that note\n  if the two disagree.\n✻ Worked for 5s\n" + "─" * 60 + "\n❯ include the CSV fix\n" + "─" * 60 + "\n  repo │ Opus │ 7% ctx\n",
    "working": WORK_SCREEN,
    "a usage limit notice under the input box": "● Usage limit reached · continuing automatically at 5:10am · esc to cancel\n✻ Worked for 41s\n" + "─" * 60 + "\n❯\n" + "─" * 60 + "\n  ⚠ Usage limit reached · limit resets 5:10am · clau.de/wrap-up\n    Continuing automatically at 5:10am · Esc to cancel\n  ~/work │ Sonnet 5.5 high │ 11% ctx\n",
}
OLD_PROMPT = __import__("re").compile(r"Do you want to (proceed|make this edit|create|allow|run)|❯\s*1\.\s*Yes|Do you trust the files|trust this folder", 2)


def fresh(name):
    g = T / name
    g.mkdir()
    (g / "group.json").write_text(json.dumps({"task_title": "Wrong technician in reminder emails"}))
    return g


def note(i, **kw):
    return {"at": f"2026-11-18T10:{i // 60:02d}:{i % 60:02d}Z", "from": "coordinator", "kind": "info", "report": None,
            "text": f"**Result {i}**\n**What happened:**\n- Step {i} finished.\n**Nothing needed**", **kw}


async def usability():
    import time
    for name, screen in PROMPTS.items():
        check(f"bell: '{name}' is a prompt", talk.at_prompt(screen))
    for name, screen in NOT_PROMPTS.items():
        check(f"bell: '{name}' is not a prompt", not talk.at_prompt(screen))
    check("bell: the old check missed the directory prompt (the reported bug)",
          not OLD_PROMPT.search("\n".join(PROMPTS["add a directory, trust? (the one the old bell missed)"].splitlines()[-15:])))

    # 1. A malformed inbox line is skipped and logged once; the rest shows.
    g = fresh("bad-1")
    (g / "inbox.jsonl").write_text(json.dumps(note(1)) + "\n{not json\n[1, 2]\n" + json.dumps({"text": "no time"}) + "\n" + json.dumps(note(2)) + "\n")
    ls(coordinator="done")
    app = talk.Talk("bad-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.poll()
        await pilot.pause()
        t = text_of(app)
        log = (g / "talk-errors.log").read_text()
        check("1. malformed inbox lines: no crash, good notes shown, each bad line logged once",
              "Result 1" in " ".join(h[1] for h in app.heads) and len(app.heads) == 2
              and log.count("skipped inbox.jsonl") == 3 and "line 2" in log)

    # 2 + 8. herdr missing: no crash, a clear message, a line is not sent and can be brought back.
    real_hc = talk.group_read.HC
    talk.group_read.HC = str(T / "no-such-hc")
    g = fresh("nohc-1")
    app = talk.Talk("nohc-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.workers.wait_for_complete()
        await pilot.pause()
        check("2. hc missing: no crash; the header says herdr does not answer", "No answer from herdr" in str(app.query_one("#top").render()))
        await pilot.press(*"hello", "enter")
        await app.workers.wait_for_complete()
        await pilot.pause()
        check("2. hc missing: a line is not sent, says so, and ↑ brings it back",
              "Not sent" in str(app.query_one("#status").render()) and not (g / "talk-sent.jsonl").exists())
        await pilot.press("up")
        check("…↑ restores it", app.query_one(talk.Say).value == "hello")
    talk.group_read.HC = real_hc

    # 8. The coordinator is not running.
    g = fresh("nocoord-1")
    ls("nocoord-1", builder="done")
    (T / "read.nocoord-1-builder").write_text(WORK_SCREEN)
    app = talk.Talk("nocoord-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.workers.wait_for_complete()
        await pilot.pause()
        check("8. coordinator not running: a clear message with the command that brings it back",
              "the coordinator is not running" in str(app.query_one("#top").render())
              and "claude-group resume nocoord-1" in str(app.query_one("#top").render()))

    # 2 + 3. A slow herdr (every call sleeps 2 s): the screen and the input line are usable at once; typing never waits.
    slow = T / "slow-hc"
    slow.write_text(f'#!/bin/sh\nsleep 2\nexec "{T}/hc" "$@"\n')
    slow.chmod(0o755)
    talk.group_read.HC = str(slow)
    g = fresh("slow-1")
    with open(g / "inbox.jsonl", "w") as fh:
        fh.writelines(json.dumps(note(i)) + "\n" for i in range(60))
    ls("slow-1", coordinator="working")
    t0 = time.perf_counter()
    app = talk.Talk("slow-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        startup = time.perf_counter() - t0
        check(f"3. the input line has focus from the first frame, before any team check (startup {startup * 1000:.0f} ms with 60 notes, hc 2 s)",
              isinstance(app.focused, talk.Say) and app.team_known is None)
        check("8. startup to a usable screen stays under 2 s with 60 notes and a 2 s herdr", startup < 2)
        await pilot.pause(1)  # the first paint of 60 notes settles
        stalls = []

        async def beat():  # the event loop's longest stall is the longest a key can wait to be handled
            while True:
                b0 = time.perf_counter()
                await asyncio.sleep(0.01)
                stalls.append(time.perf_counter() - b0 - 0.01)
        hb = asyncio.create_task(beat())
        app.start_team_poll()
        await pilot.press(*"typing while herdr is slow".replace(" ", "_"))
        busy = app.team_busy
        await pilot.press("enter")  # a send through the 2 s herdr, then type on at once
        await pilot.press(*"next")
        typed = app.query_one(talk.Say).value
        await app.workers.wait_for_complete()
        hb.cancel()
        check(f"2. typing while 2 s herdr calls run (team check, then a send): longest stall {max(stalls) * 1000:.0f} ms",
              busy and typed == "next" and max(stalls) < 0.25)  # a herdr call is 2 s; the stall left is one layout of 60 notes
        print(f"   MEASURE startup_ms={startup * 1000:.0f} loop_stall_max_ms={max(stalls) * 1000:.0f}")
        box = app.query_one("#notes")
        await pilot.pause(0.2)  # the opening scroll lands once the notes' heights are laid out
        check("4. a long history opens at the newest note", box.max_scroll_y > 0 and box.scroll_y >= box.max_scroll_y - 1)
        s0 = time.perf_counter()
        for _ in range(10):
            await pilot.press("pageup")
        for _ in range(10):
            await pilot.press("pagedown")
        per = (time.perf_counter() - s0) / 20
        check(f"8. scrolling 60 notes with PgUp/PgDn: {per * 1000:.0f} ms a page, the test driver's ~60 ms a key included", per < 0.25)
        print(f"   MEASURE page_scroll_ms={per * 1000:.1f}")
        await app.workers.wait_for_complete()
    talk.group_read.HC = real_hc

    # 4 + 5 + 6. The main flows on one group.
    g = fresh("ux-1")
    with open(g / "inbox.jsonl", "w") as fh:
        fh.writelines(json.dumps(note(i)) + "\n" for i in range(55))
    ls("ux-1", coordinator="done", builder="done")
    (T / "read.ux-1-coordinator").write_text(WORK_SCREEN)
    (T / "read.ux-1-builder").write_text(PROMPTS["add a directory, trust? (the one the old bell missed)"])
    app = talk.Talk("ux-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.workers.wait_for_complete()
        await pilot.pause()
        top = str(app.query_one("#top").render())
        check("7. bell: the directory-trust prompt rings and names the command to open it",
              "builder is stopped at a prompt" in top and "hc attach ux-1-builder" in top
              and "▲ at a prompt" in str(app.query_one("#card-builder").render()))
        box = app.query_one("#notes")
        box.scroll_home(animate=False)
        await pilot.pause()
        with open(g / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(note(70)) + "\n")
        await app.poll()
        await pilot.pause()
        check("4. scrolled up: a new note does not move the view; the 'new notes ↓' hint shows",
              box.scroll_y == 0 and app.query_one("#new-hint").display)
        await pilot.click("#new-hint")
        await pilot.pause()
        check("4. a click on the hint goes to the bottom and hides it",
              box.scroll_y >= box.max_scroll_y - 1 and not app.query_one("#new-hint").display)
        with open(g / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(note(71)) + "\n")
        await app.poll()
        await pilot.pause(0.2)  # the follow scroll lands once the new note's height is laid out (a frame or two)
        check("4. at the bottom: a new note is followed", box.scroll_y >= box.max_scroll_y - 1 and not app.query_one("#new-hint").display)
        # 5. A poll with nothing new repaints nothing and mounts nothing.
        counts = {"update": 0}
        orig = talk.Static.update

        def counting(self, *a, **k):
            counts["update"] += 1
            return orig(self, *a, **k)
        talk.Static.update = counting
        n_widgets = len(app.query("*"))
        await app.poll()
        await app.poll_team()
        talk.Static.update = orig
        check(f"5. a poll with no change updates no widget ({counts['update']} updates) and mounts none",
              counts["update"] == 0 and len(app.query("*")) == n_widgets)
        # 6. Sending: marks, history, focus.
        await pilot.press(*"first line", "enter")
        await app.workers.wait_for_complete()
        await pilot.press(*"second line", "enter")
        await app.workers.wait_for_complete()
        await pilot.pause()
        yous = [str(w.render()) for w in app.query(".you")]
        check("6. the user's bubbles hold only the message: no 'You', time or marks", yous == ["first line", "second line"])
        check("3. focus stays on the input line after sending", isinstance(app.focused, talk.Say))
        with open(g / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(note(72, re=1, asked="first line")) + "\n")
        await app.poll()
        await pilot.pause()
        yous = [str(w.render()) for w in app.query(".you")]
        check("6. …and still only the message once a note answers it (re:1)", yous == ["first line", "second line"])
        you = app.query(".you").first()
        check("your lines sit on the soft grey band", you.styles.background.hex.lower() == talk.BAND)
        copied = []
        app.copy_to_clipboard = copied.append
        talk.shutil.which = lambda _: None  # never touch the real clipboard helpers in a test
        target = app.query(".you").first()
        app.screen.selections = {target: Selection(None, None)}  # the whole bubble, as a drag across it selects
        app.screen.post_message(talk.events.TextSelected())
        await pilot.pause()
        check("copy on select: releasing a mouse selection copies the selected text, silently",
              copied == ["first line"] and not any("Copied" in str(n.message) for n in app._notifications))
        app.screen.selections = {target: Selection(None, None)}
        await pilot.press("ctrl+c")
        await pilot.pause()
        check("copy: ctrl+c with a selection copies it and does not quit", copied[-1] == "first line" and app.is_running)

        class Cell:  # a table cell as the screen sees it: its line on screen and its text
            def __init__(self, y, text, wrapped=False):
                self.region, self.text, self.wrapped, self.is_attached = Region(0, y, 10, 1), text, wrapped, True

            def get_selection(self, sel):
                if self.wrapped and sel.start is not None:
                    raise IndexError  # Textual on the second screen line of a wrapped cell
                return self.text, "\n"
        fake = type("S", (), {})()
        fake.selections = {Cell(5, "Question   "): Selection(None, None), Cell(5, "Why I ask"): Selection(None, None),
                           Cell(6, "Commit?", wrapped=True): Selection(Offset(0, 1), None)}
        check("copy: cells side by side are joined by a tab, line-end padding is dropped, a wrapped cell never crashes",
              talk.selected_text(fake) == "Question\tWhy I ask\nCommit?")
        say = app.query_one(talk.Say)
        say.value = ""
        say.focus()
        await pilot.pause()
        say.post_message(talk.events.Paste("one\ntwo\n\nthree"))
        await pilot.pause()
        check("paste: several lines all land in the input, joined", say.value == "one two three")
        say.value = ""
        talk.system_clipboard, keep = (lambda: "from the system"), talk.system_clipboard
        await pilot.press("ctrl+v")
        await pilot.pause()
        talk.system_clipboard = keep
        check("paste: ctrl+v pastes the system clipboard, not only what the app copied", say.value == "from the system")
        say.value = ""
        app.screen.clear_selection()
        await pilot.press("up")
        a1 = app.query_one(talk.Say).value
        await pilot.press("up")
        a2 = app.query_one(talk.Say).value
        await pilot.press("down", "down")
        check("6. ↑ ↑ recalls earlier lines, newest first; ↓ comes back to an empty line",
              (a1, a2) == ("second line", "first line") and app.query_one(talk.Say).value == "")
        await pilot.press("?")
        await pilot.pause()
        check("6. ? on an empty line opens the help overlay", isinstance(app.screen, talk.Help)
              and "ctrl+g" in str(app.screen.query_one("#help").render()))
        SHOTS and app.save_screenshot("e-help.svg", str(SHOTS))
        await pilot.press("escape")
        await pilot.press("f1")
        await pilot.pause()
        opened = isinstance(app.screen, talk.Help)
        await pilot.press("escape")
        await pilot.press(*"why?")
        check("6. F1 opens it too; Esc closes it; a ? inside a line is just typed",
              opened and not isinstance(app.screen, talk.Help) and app.query_one(talk.Say).value == "why?")
        app.query_one(talk.Say).value = ""
        check("6. no footer: the keys are not listed at the bottom", not app.query("Footer") and not app.query("FooterKey"))
        bottom = " ".join(str(w.render()) for w in app.query("Static") if w.region.y >= app.size.height - 2)
        check("6. no key bar on screen: no Quit / Help / Go to what waits / Team at the bottom",
              not any(k in bottom for k in ("^c", "Quit", "Go to what waits", "F1 Help")))
        top = str(app.query_one("#top").render())
        check("the header has no 'TALKING TO THE TEAM' label: it starts with the group's name, then the bell",
              "TALKING TO THE TEAM" not in top and top.startswith("claude-group · ux-1") and " · " in top)
        await pilot.press("f1")
        await pilot.pause()
        helptext = str(app.screen.query_one("#help").render())
        await pilot.press("escape")
        check("6. the help lists every key, quit included",
              all(k in helptext for k in ("Enter", "↑ / ↓", "ctrl+g", "PgUp / PgDn", "ctrl+b", "ctrl+l", "Tab", "F1", "ctrl+c or q", "quit")))
        # ctrl+g: the waiting question first, then the terminal at a prompt.
        q = {**note(80), "at": "2099-01-01T00:00:00Z", "kind": "question", "text": "**Pick a colour**\n**What I need from you:**\n- Blue or green?"}
        with open(g / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps(q) + "\n")
        await app.poll()
        await pilot.pause()
        box.scroll_home(animate=False, immediate=True)
        await pilot.pause()
        await pilot.press("ctrl+g")
        await pilot.pause()
        lit = [h for h, *_ in app.heads if h.has_class("jump")]
        check("6. ctrl+g jumps to the newest question that waits and lights it",
              len(lit) == 1 and "Q1" in str(lit[0].render()) and box.scroll_y > 0 and isinstance(app.focused, talk.Say))
        (g / "talk-sent.jsonl").open("a").write(json.dumps({"at": "2099-01-01T00:00:01Z", "text": "blue"}) + "\n")
        await app.poll()
        await pilot.click("#top")
        await pilot.pause()
        check("6. with no question left, ctrl+g (or a click on the bell) opens the team and names the terminal at a prompt",
              app.query_one("#side").display and "hc attach ux-1-builder" in str(app.query_one("#status").render()))
        # Mouse and visible focus.
        await pilot.press("escape")
        await pilot.pause()
        card = app.query_one("#card-builder")
        bg0 = card.styles.background
        await pilot.click("#card-builder")
        await pilot.pause()
        check("6. a click on a team member marks it on the grey band; the input line keeps focus",
              card.has_class("current") and card.styles.background != bg0 and isinstance(app.focused, talk.Say))
        await pilot.press("escape")
        calls = (T / "calls").read_text()
        check("7. the app never answers a prompt: nothing sent or keyed to any terminal but the coordinator",
              "keys" not in calls and "send ux-1-builder" not in calls and "send ux-1-tester" not in calls)
        # 8. Resize from 80 columns to wide and back.
        ok = True
        for size in ((80, 24), (200, 60), (80, 40), (132, 40)):
            await pilot.resize_terminal(*size)
            await pilot.pause()
            ok = ok and app.query_one("#links").size.height == 1 and app.query_one(talk.Say).size.width > 20
        check("8. resizing 80 → 200 → 80 → 132 columns keeps the layout (status line one row, input usable)", ok)
        SHOTS and app.save_screenshot("f-resized-132.svg", str(SHOTS))
        # 6. ctrl+c quits cleanly and stops no terminal.
        await pilot.press("ctrl+c")
        await pilot.pause()
    check("6. ctrl+c quits the app cleanly; no terminal is killed", app.return_code in (0, None) and "kill" not in (T / "calls").read_text())
    check("6. children outlive the talk app: the coordinator starts with --outlive-parent",
          "--parent \"$issue-conversation\" --no-notify --outlive-parent" in GS.read_text())

    # 6. Empty state; q quits when the input line is not focused.
    g = fresh("empty-1")
    app = talk.Talk("empty-1", str(g))
    async with app.run_test(size=(100, 30)) as pilot:
        await pilot.pause()
        t = text_of(app)
        check("6. empty state: 'No plan yet — tell the coordinator what you need' and an empty notes line",
              "No plan yet — tell the coordinator what you need" in t and "No notes yet" in t)
        await pilot.press("q")
        typed = app.query_one(talk.Say).value == "q"
        app.query_one(talk.Say).value = ""
        app.set_focus(None)
        await pilot.press("q")
        await pilot.pause()
    check("6. q is typed in the input line, and quits elsewhere", typed and app.return_code in (0, None) and not app.is_running)

    # 8. Unicode and long words in tables.
    g = fresh("uni-1")
    long_word = "x" * 90
    (g / "inbox.jsonl").write_text(json.dumps({**note(1), "text": f"**Ünïcödé 日本語 🚀**\n**What happened:**\n| Name | Path |\n|---|---|\n| 李小龍 🚀 Ωμέγα | {long_word} |\n**Nothing needed**"}) + "\n")
    app = talk.Talk("uni-1", str(g))
    async with app.run_test(size=(80, 30)) as pilot:
        await pilot.pause()
        cells = list(app.query("MarkdownTableContent > .cell"))
        check("8. unicode and a 90-character word in a table: shown, the column stays capped, no crash",
              len(cells) >= 2 and max(c.size.width for c in cells) <= 38 and "李小龍" in " ".join(str(c.render()) for c in cells))


async def live_fixes():
    """Two bugs seen live on a real group. Fixtures are real `hc ls --json` and `hc read` output from that group."""
    data = Path(__file__).resolve().parent / "testdata"
    (T / "ls.json").write_text((data / "final-demo-ls.json").read_text())
    (T / "read.final-demo-coordinator").write_text((data / "coordinator-done.screen").read_text())
    ok, team = talk.team_snapshot("final-demo")
    state, lines = team["coordinator"]
    check("1. a live coordinator whose screen ends in 60+ blank rows (real hc read) is read, not 'not running'",
          ok and state == "idle" and talk.glimpse(lines) == "● Plan version 1 is agreed. group.sh plan exited 0.")
    check("1. builder and tester missing from hc ls are stopped", team["builder"][0] == team["tester"][0] == "stopped")
    g = fresh("final-demo")
    app = talk.Talk("final-demo", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.poll_team()
        await pilot.press("ctrl+b")
        await pilot.pause()
        card = str(app.query_one("#card-coordinator").render())
        check("1. its card says ○ Idle with the last reply as the glimpse",
              "○ idle" in card and "Plan version 1 is agreed" in card and "not running" not in card)
        check("1. a stopped card still says not running", "■ stopped" in str(app.query_one("#card-builder").render())
              and "not running" in str(app.query_one("#card-builder").render()))
        (T / "read.final-demo-coordinator").write_text("")
        await app.poll_team()
        card = str(app.query_one("#card-coordinator").render())
        check("1. a live terminal with an empty screen is not called 'not running'", "○ idle" in card and "not running" not in card)
    # 2. yes: everything it changes is on screen in the same frame as the confirmation, even when herdr is slow.
    g = fresh("yes-now-1")
    (T / "plan-draft.md").write_text(PLAN)
    subprocess.run([str(GS), "plan", "yes-now-1", str(T / "plan-draft.md")], capture_output=True,
                   env={**os.environ, "SHARED_SPACE_ROOT": str(T), "HC": str(T / "hc")})
    ls("yes-now-1", coordinator="done")
    (T / "slow").write_text("")
    app = talk.Talk("yes-now-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await pilot.pause()
        check("2. before yes: the plan waits and the bell names Q1", "waiting for your yes" in text_of(app)
              and "Q1" in str(app.query_one("#top").render()))
        calls = len((T / "calls").read_text().splitlines())
        await pilot.click("#say")
        await pilot.press(*"yes", "enter")
        seen = None
        for _ in range(200):  # sample every 10 ms; the 2 s poll timer never fires in this window
            await asyncio.sleep(0.01)
            if "agreed and sent" in str(app.query_one("#status").render()):
                seen = (str(app.query_one("#plan-head").render()), str(app.query_one("#stages").render()),
                        str(app.query_one("#top").render()), app.heads[0][0]._shown)
                break
        check("2. the moment '✓ Plan version 1 agreed' shows, the plan head, stage graph, bell and Q1 have changed too",
              seen is not None and "agreed" in seen[0] and " ● Plan " in seen[1]
              and "nothing waits for you" in seen[2] and "✓ answered" in seen[3])
        await pilot.pause()
        check("2. the send also re-checks the team at once (no wait for the 3 s timer)",
              "ls --json --label group=yes-now-1" in "\n".join((T / "calls").read_text().splitlines()[calls:]))
    (T / "slow").unlink()


async def side_legend():
    """The side bar's legend never wraps: full when it fits, shortened when not, hidden when even that does not."""
    g = fresh("legend-1")
    for cols, want in ((160, "● working · ○ idle · ctrl+b hides"), (80, "● working ○ idle"), (40, None)):
        app = talk.Talk("chat-1", str(g))
        async with app.run_test(size=(cols, 40)) as pilot:
            await pilot.press("ctrl+b")
            await pilot.pause()
            hint = app.query_one("#side-hint")
            check(f"legend {cols}: " + (f"one line, {want!r}" if want else "too narrow for either text, hidden"),
                  (str(hint.render()) == want and hint.region.height == 1) if want else not hint.display)


async def title_layout():
    """A note title whose detail does not fit beside it takes the full width, the detail right-aligned on the line under it."""
    g = fresh("titles-1")
    q = {**NOTE_Q, "text": "**The change is ready, one decision for you**\n**What happened:**\n- Built.\n**What I need from you:**\n- Go?"}
    (g / "inbox.jsonl").write_text(json.dumps(q) + "\n")
    (g / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-18T09:30:00Z", "text": "yes"}) + "\n")
    for cols in (80, 160):
        app = talk.Talk("titles-1", str(g))
        async with app.run_test(size=(cols, 40)) as pilot:
            if cols == 80:
                await pilot.press("ctrl+b")
            await app.poll()
            await pilot.pause()
            head = app.query_one(".note-head")
            lines = head.render().plain.split("\n")
            w = head.content_region.width
            if cols == 80:
                check("titles 80: the title is one line, its detail right-aligned on the dim line under it",
                      len(lines) == 2 and lines[0].startswith("✓ The change is ready, one decision for you")
                      and "answered · 18 Nov" in lines[1] and len(lines[1]) == w
                      and "Q1" in lines[1])
            else:
                check("titles 160: one line, detail on the right as before", len(lines) == 1 and "Q1" in lines[0])
            SHOTS and app.save_screenshot(f"{cols}-titles.svg", str(SHOTS))


async def chat_layout():
    """The user's lines are grey bubbles on the right (at most 70% wide, wrapping, marks kept); the team's notes stay
    on the left; a wide table in a note still scrolls sideways. At 120 and at 80 columns."""
    g = fresh("chat-1")
    wide = {**NOTE_TABLE, "at": "2026-11-18T09:31:00Z", "re": 1, "asked": "who saw the wrong name?",
            "text": "**Who saw it**\n| Who | When | What they saw | Where | Since |\n|---|---|---|---|---|\n"
                    "| Dana Lee, dispatcher at Acme Plumbing | 12 Nov call | Three emails named Sam Ortiz; Priya Shah was booked "
                    "| The reminder email | 10 Nov |\n**Nothing needed**"}
    (g / "inbox.jsonl").write_text(json.dumps(wide) + "\n")
    (g / "talk-sent.jsonl").write_text(
        json.dumps({"at": "2026-11-18T09:30:00Z", "text": "who saw the wrong name?"}) + "\n"
        + json.dumps({"at": "2026-11-18T09:32:00Z", "text": "thanks. please also check whether the text message reminders "
                      "name the same wrong technician, and tell me which customers saw it this week"}) + "\n")
    for cols, shot in ((120, "chat-wide.svg"), (80, "chat-80-columns.svg")):
        app = talk.Talk("chat-1", str(g))
        async with app.run_test(size=(cols, 40)) as pilot:
            await pilot.pause()
            box = app.query_one("#notes").content_region
            a, b = app.query(".you")
            head = app.heads[0][0].region
            edge = box.right - app.query_one("#notes").scrollbar_size_vertical  # the scroll bar takes the last columns
            check(f"layout {cols}: each of your lines ends at the right edge of the notes",
                  all(abs(w.region.right - edge) <= 1 for w in (a, b)))
            check(f"layout {cols}: your lines are at most 70% of the notes' width; the long one wraps",
                  all(w.region.width <= 0.7 * box.width + 1 for w in (a, b)) and b.region.height >= 2)
            check(f"layout {cols}: your lines sit on a grey background, the team's note does not",
                  str(a.styles.background) != str(app.heads[0][0].styles.background) and a.styles.background.a > 0)
            check(f"layout {cols}: the team's note starts at the left edge", head.x == box.x)
            check(f"layout {cols}: your lines show only the message", str(a.render()) == "who saw the wrong name?"
                  and str(b.render()).startswith("thanks.") and "You" not in str(b.render()))
            table = app.query_one("#notes MarkdownTable")
            check(f"layout {cols}: a table wider than the notes still scrolls sideways",
                  cols == 120 or table.max_scroll_x > 0)
            SHOTS and app.save_screenshot(shot, str(SHOTS))


async def solo():
    """ai-plier: a solo group has one session, so the side bar shows one card, read from hc ls like any other."""
    g = fresh("ai-plier-demo")
    j = json.loads((g / "group.json").read_text())
    (g / "group.json").write_text(json.dumps({**j, "card": "solo", "roles": ["coordinator"]}))
    ls("ai-plier-demo", coordinator="working")
    (T / "read.ai-plier-demo-coordinator").write_text(WORK_SCREEN)
    app = talk.Talk("ai-plier-demo", str(g))
    async with app.run_test(size=(100, 30)) as pilot:
        await app.poll_team()
        await pilot.press("ctrl+b")
        await pilot.pause()
        cards = list(app.query(talk.Card))
        check("solo: the side bar has one card, the session's, its working circle (word too when it fits), its last tool call",
              len(cards) == 1 and "●" in str(cards[0].render()) and "npm test" in str(cards[0].render()))
        check("solo: the bell does not name a builder or tester", "builder" not in str(app.query_one("#top").render()))


async def redesign():
    """The agreed design: folding side bar groups, a changed file's diff, a team member's live session, several waiting
    questions one at a time, footer links."""
    repo = T / "repo"
    repo.mkdir()
    git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True)
    git("init", "-q")
    (repo / "a.txt").write_text("one\ntwo\nthree\nfour\n")
    (repo / "b.txt").write_text("keep\n")
    git("add", ".")
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start")
    (repo / "a.txt").write_text("one\nTWO\nthree\nfour\nfive\n")
    (repo / "b.txt").write_text("keep\nmore\n")
    g = fresh("ai-plier-design")
    j = json.loads((g / "group.json").read_text())
    (g / "group.json").write_text(json.dumps({**j, "card": "solo", "roles": ["coordinator"], "cwd": {"coordinator": str(repo)},
                                              "linear": "https://linear.app/x/issue/PLA-1/x"}))
    asks = [{**note(i), "kind": "question", "text": f"**Question {i}**\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n"
             f"|---|---|---|---|\n| 1. Pick {i}? | Reason {i} | Yes: do {i}. No: skip | Wait |"} for i in (1, 2)]
    (g / "inbox.jsonl").write_text("".join(json.dumps(a) + "\n" for a in asks))
    ls("ai-plier-design", coordinator="working")
    live = ("❯ [from the user, message 1] go\n\n● Bash(npm test)\n  ⎿  6 passed\n\n✻ Testing… (esc to interrupt)\n\n"
            + "─" * 60 + "\n❯ \n" + "─" * 60 + "\n  repo │ Opus │ 7% ctx\n")
    (T / "read.ai-plier-design-coordinator").write_text(live)
    index = (repo / ".git" / "index").stat().st_mtime_ns
    app = talk.Talk("ai-plier-design", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.poll_team()
        await pilot.pause()
        check("design: the header reads ai-plier · name · task, with what waits on the right",
              str(app.query_one("#top").render()).startswith("ai-plier · design · Wrong technician")
              and "● 2 wait for you" in str(app.query_one("#top").render()))
        ask = str(app.query_one("#ask").render())
        check("design: two waiting questions show one at a time, the newest first, with 1 of 2",
              "Pick 2?" in ask and "1 of 2" in ask and "Pick 1?" not in ask and "Reason 2" in ask)
        await pilot.click("#ask")
        await pilot.pause()
        ask = str(app.query_one("#ask").render())
        check("design: a click on it shows the next one, and says to answer it by its Q number",
              "Pick 1?" in ask and "2 of 2" in ask and "start your reply with Q1" in ask)
        opened = []
        app.open_url = lambda url, **k: opened.append(url)
        await pilot.click("#links", offset=(2, 1), control=True)
        await pilot.pause()
        check("design: ctrl+click on the footer's Linear link opens it (and not the panel)",
              opened == ["https://linear.app/x/issue/PLA-1/x"] and not app.query_one("#links-panel").display)
        check("design: the side bar is hidden at start", not app.query_one("#side").display)
        await pilot.press("ctrl+b")
        await pilot.pause()
        steps = [str(app.query_one(f"#step-{i}").render()) for i in range(len(talk.STAGES))]
        check("design: Steps lists every step, the current one on the grey band",
              str(app.query_one("#fold-steps").render()).startswith("⌄ Steps") and len(steps) == 6
              and steps[0].startswith("● Pre-plan") and steps[1].startswith("○ Plan") and app.query_one("#step-0").has_class("current")
              and app.query_one("#step-0").styles.background.hex.lower() == talk.BAND)
        changes = str(app.query_one("#fold-changes").render())
        files = [str(w.render()) for w in app.query(talk.FileRow)]
        check("design: Changes lists each file with +N −N (git diff of the session's folder)",
              changes.startswith("⌄ Changes") and changes.rstrip().endswith("2 files · +3 −1") and len(files) == 2 and "M a.txt" in files[0] and files[0].rstrip().endswith("+2 −1")
              and files[1].rstrip().endswith("+1 −0"))
        check("design: git is read only (the index is untouched)", (repo / ".git" / "index").stat().st_mtime_ns == index)
        for name, folded in (("steps", "0 of 6 done · Pre-plan now"), ("changes", "2 files · +3 −1"), ("team", "1 working")):
            await pilot.click(f"#fold-{name}")
            await pilot.pause()
            head = str(app.query_one(f"#fold-{name}").render())
            check(f"design: a click folds {name}: its header gives the summary, its rows hide",
                  head.startswith(f"› {name.capitalize()}") and head.rstrip().endswith(folded) and not app.query_one(f"#grp-{name}").display)
        app.query_one("#fold-team").focus()
        await pilot.press("enter")
        await pilot.pause()
        check("design: Enter on a group's header opens it again", app.query_one("#grp-team").display
              and str(app.query_one("#fold-team").render()).startswith("⌄ Team"))
        await app.poll_team()
        await app.poll()
        check("design: each group's fold is remembered across polls",
              not app.query_one("#grp-steps").display and not app.query_one("#grp-changes").display and app.query_one("#grp-team").display)
        await pilot.press("ctrl+b", "ctrl+b")
        await pilot.pause()
        check("design: …and across hiding and showing the side bar", not app.query_one("#grp-steps").display)
        await pilot.click("#fold-changes")
        await pilot.pause()
        app.query_one(talk.Say).focus()
        await pilot.click(app.query(talk.FileRow).first())
        await app.workers.wait_for_complete()
        await pilot.pause()
        one = str(app.query_one("#diff-one").render())
        check("design: a click on a changed file shows its diff in one column, numbered, + and − marked",
              app.query_one("#views").current == "diff" and "a.txt" in str(app.query_one("#diff-head").render())
              and "- two" in one and "+ TWO" in one and "+ five" in one and "    3   three" in one
              and app.query(talk.FileRow).first().has_class("current"))
        lit = app.query_one("#diff-one").render()
        check("design: added lines are green, removed red", any(str(sp.style).startswith(rgb(talk.GREEN)) for sp in lit.spans)
              and any(str(sp.style).startswith(rgb(talk.RED)) for sp in lit.spans))
        await pilot.click("#diff-mode")
        await pilot.pause()
        before, after = (str(app.query_one(f"#diff-{w}").render()).splitlines() for w in ("before", "after"))
        check("design: the toggle shows side by side: before | after, a removed line facing its replacement",
              app.query_one("#diff-two").display and not app.query_one("#diff-one").display
              and before[0] == "Before" and after[0] == "After"
              and next(i for i, l in enumerate(before) if "- two" in l) == next(i for i, l in enumerate(after) if "+ TWO" in l))
        SHOTS and app.save_screenshot("g-diff-side-by-side.svg", str(SHOTS))
        await pilot.press("escape")
        await pilot.pause()
        check("design: Esc goes back to the chat from the diff", app.query_one("#views").current == "chat")
        await pilot.click("#card-coordinator")
        await app.workers.wait_for_complete()
        await pilot.pause()
        mirror = app.query_one("#peek-lines").render()
        plain = str(mirror)
        colour = lambda mark: next(str(sp.style) for sp in mirror.spans if plain[sp.start:sp.end].lstrip().startswith(mark))
        check("design: a team member's live session is mirrored, its own input box and status line left out",
              app.query_one("#views").current == "peek" and "● Bash(npm test)" in plain and "✻ Testing" in plain
              and "7% ctx" not in plain and not plain.rstrip().endswith("❯"))
        check("design: coloured like Claude Code: ❯ and ● in normal text, ⎿ dim, ✻ orange",
              colour("❯") == rgb(talk.TEXT) and colour("●") == rgb(talk.TEXT) and colour("⎿") == rgb(talk.DIM)
              and colour("✻") == rgb(talk.WORKING))
        check("design: the session view says view only and gives the attach command",
              "view only" in str(app.query_one("#peek-head").render())
              and "hc attach ai-plier-design-coordinator" in str(app.query_one("#peek-attach").render()))
        n = {"update": 0}
        orig = talk.Static.update

        def counting(self, *a, **k):
            n["update"] += 1
            return orig(self, *a, **k)
        talk.Static.update = counting
        await app.poll_peek("coordinator")
        same = n["update"]
        (T / "read.ai-plier-design-coordinator").write_text(live.replace("✻ Testing…", "● Done: 6 of 6 pass"))
        await app.poll_peek("coordinator")
        talk.Static.update = orig
        check("design: the mirror re-renders only on a change (an unchanged screen updates nothing)",
              same == 0 and n["update"] == 1 and "Done: 6 of 6 pass" in str(app.query_one("#peek-lines").render()))
        check("design: hc read is asked for history too, and never sent keys",
              "read --lines" in (T / "calls").read_text() and "keys" not in (T / "calls").read_text())
        SHOTS and app.save_screenshot("h-session-view.svg", str(SHOTS))
        await pilot.press("escape")
    narrow = talk.Talk("ai-plier-design", str(g))
    async with narrow.run_test(size=(80, 24)) as pilot:
        await narrow.poll_team()
        await pilot.press("ctrl+b")
        await pilot.pause()
        check("design: at 80 × 24 with the side bar open the input and footer stay usable, one footer line",
              narrow.query_one("#links").size.height == 1 and narrow.query_one(talk.Say).size.width > 20
              and narrow.query_one("#say-box").region.bottom <= 23)


async def two_repos():
    """A claude-group task folder holding two repositories: Changes groups files by repository, as a folder tree."""
    task = T / "task2"
    for name in ("agent-builder", "zuper-sense-frontend"):
        r = task / name
        (r / "src" / "app").mkdir(parents=True)
        git = lambda *a: subprocess.run(["git", "-C", str(r), *a], check=True, capture_output=True)
        git("init", "-q")
        (r / "src" / "app" / "x.js").write_text("a\nb\n")
        (r / "old.js").write_text("gone\n")
        (r / "README.md").write_text("hi\n")
        git("add", ".")
        git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start")
    ab, fe = task / "agent-builder", task / "zuper-sense-frontend"
    (ab / "src" / "app" / "x.js").write_text("a\nB\nc\n")
    (ab / "old.js").unlink()
    (ab / "docs").mkdir()
    (ab / "docs" / "new.md").write_text("one\ntwo\n")
    (fe / "README.md").write_text("hello\n")
    (task / "notes.txt").write_text("not a repository\n")
    g = fresh("repos-1")
    (g / "group.json").write_text(json.dumps({"task_title": "Two repositories", "cwd": {"builder": str(task)}}))
    ls("repos-1", coordinator="working")
    app = talk.Talk("repos-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.poll_team()
        await pilot.press("ctrl+b")
        await pilot.pause()
        rows = [str(w.render()) for w in app.query("#grp-changes > *")]
        names = [r.split("  ")[0].strip() for r in rows]
        check("repos: Changes groups by repository (the task folder's git folders), each with its file count",
              rows[0].startswith("⌄ agent-builder") and rows[0].rstrip().endswith("3 files")
              and any(r.startswith("⌄ zuper-sense-frontend") and r.rstrip().endswith("1 file") for r in rows)
              and not any("notes.txt" in r for r in rows))
        check("repos: folders are rows of their own, files indented by depth, with M / A / D",
              [r.rstrip() for r in rows[:7]][1].strip().startswith("⌄ docs")
              and any(r.startswith("    A new.md") for r in rows) and any(r.startswith("  D old.js") for r in rows)
              and any(r.startswith("      M x.js") for r in rows) and any(r.strip().startswith("⌄ app") for r in rows), )
        repo_row = app.query("#grp-changes .repo").first().render()
        check("repos: repository names are side bar grey; the letters amber, green, red",
              any(str(sp.style) in (talk.DIM2, rgb(talk.DIM2)) for sp in repo_row.spans)
              and {l: any(str(sp.style) in (c, rgb(c)) and str(f.render())[sp.start:sp.end].strip() == l
                          for f in app.query(talk.FileRow) for sp in f.render().spans) for l, c in talk.LETTERS.items()}
              == {"M": True, "A": True, "D": True})
        newf = next(f for f in app.query(talk.FileRow) if f.path == "docs/new.md")
        check("repos: a new file counts its lines as added", str(newf.render()).rstrip().endswith("+2 −0"))
        await pilot.click(newf)
        await app.workers.wait_for_complete()
        await pilot.pause()
        one = str(app.query_one("#diff-one").render())
        check("repos: a click on a new file shows it, all added, under its repository's name",
              "agent-builder/docs/new.md" in str(app.query_one("#diff-head").render()) and "+ one" in one and "+ two" in one)
        fe_file = next(f for f in app.query(talk.FileRow) if f.repo.endswith("zuper-sense-frontend"))
        await pilot.click(fe_file)
        await app.workers.wait_for_complete()
        await pilot.pause()
        one = str(app.query_one("#diff-one").render())
        check("repos: a file in the second repository shows its own diff", "- hi" in one and "+ hello" in one)
        SHOTS and app.save_screenshot("i-two-repositories.svg", str(SHOTS))


async def team_views():
    """Typing to a team member directly, answering its prompt by a deliberate click or key, and its Agent Smith chat."""
    cw = T / "cw"
    cw.mkdir()
    talk.group_read.PROJECTS = T / "projects"
    tr = talk.group_read.PROJECTS / talk.re.sub(r"[^A-Za-z0-9]", "-", str(cw))
    tr.mkdir(parents=True)
    (tr / "sid-c.jsonl").write_text("\n".join(json.dumps(x) for x in [
        {"type": "user", "message": {"content": "hello"}},
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "tu1", "name": "mcp__agent-smith__ask_agent_smith",
                                                       "input": {"message": "where is the reminder code?"}}]}},
        {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "tu1",
                                                  "content": [{"type": "text", "text": "It is in app/reminders.js"}]}]}}]) + "\n")
    g = fresh("tv-1")
    (g / "group.json").write_text(json.dumps({"task_title": "Team views", "sessions": {"coordinator": "sid-c"},
                                              "cwd": {"coordinator": str(cw)}}))
    ls("tv-1", coordinator="working", builder="done", tester="working")
    (T / "read.tv-1-builder").write_text(PROMPTS["run a command"])
    (T / "read.tv-1-tester").write_text(WORK_SCREEN)
    (T / "read.tv-1-coordinator").write_text(WORK_SCREEN)
    (T / "sent").unlink(missing_ok=True)
    (T / "calls").write_text("")
    app = talk.Talk("tv-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await app.poll_team()
        await pilot.press("ctrl+b")
        await pilot.pause()
        smith = app.query_one("#smith-coordinator")
        row = str(smith.render())
        check("smith: a session with an Agent Smith chat gets its own team row: ▸ agent-smith, a dim internal tag, a circle",
              row.startswith("▸ agent-smith internal") and "└" not in row and row.rstrip().endswith("○")
              and not app.query("#smith-builder"))
        await pilot.click("#smith-coordinator")
        await pilot.pause()
        chat = str(app.query_one("#peek-lines").render())
        check("smith: a click shows its chat: each question and Agent Smith's answer",
              "❯ where is the reminder code?" in chat and "⎿  It is in app/reminders.js" in chat)
        await pilot.press(*"who owns it", "enter")
        await app.workers.wait_for_complete()
        check("smith: typing there asks Agent Smith through the owning session, marked as the user's",
              (T / "sent").read_text() == "tv-1-coordinator\t[from the user] ask Agent Smith: who owns it\n"
              and not (g / "talk-sent.jsonl").exists())
        await pilot.press("escape")
        await pilot.click("#card-tester")
        await app.workers.wait_for_complete()
        await pilot.pause()
        check("direct: a member's view says the input goes straight to it",
              "goes straight to the tester, not through the coordinator" in str(app.query_one("#target").render())
              and app.query_one("#target").display)
        await pilot.press(*"status?", "enter")
        await app.workers.wait_for_complete()
        check("direct: a line typed there goes to that session only", (T / "sent").read_text().splitlines()[-1] == "tv-1-tester\t[from the user] status?")
        await pilot.press("escape")
        await pilot.pause()
        await pilot.press(*"hi", "enter")
        await app.workers.wait_for_complete()
        check("direct: Esc goes back to the coordinator chat and normal input",
              not app.query_one("#target").display and (T / "sent").read_text().splitlines()[-1] == "tv-1-coordinator\t[from the user, message 1] hi")
        # The builder waits at a permission prompt.
        await app.poll_team()
        await app.poll()
        await pilot.click("#card-builder")
        await app.workers.wait_for_complete()
        await pilot.pause()
        for _ in range(3):  # polls and time pass; nothing may answer by itself
            app.start_peek_poll()
            await app.poll_team()
            await app.workers.wait_for_complete()
        card = str(app.query_one("#peek-prompt").render())
        labels = [str(c.render()) for c in app.query(talk.Choice)]
        check("prompt: the view shows an amber card: who asks, the question, one button per option",
              app.query_one("#peek-prompt").display and "builder asks permission" in card and "Do you want to proceed?" in card
              and len(labels) == 3 and labels[0].strip() == "1  Yes" and "don't ask again for npm test" in labels[1])
        check("prompt: no keys are sent without a user action (polls, time and the open view send nothing)",
              "keys" not in (T / "calls").read_text())
        await pilot.press(*"hello", "enter")
        await app.workers.wait_for_complete()
        check("prompt: a typed line is never sent into the prompt",
              "tv-1-builder" not in (T / "sent").read_text() and "waits at a prompt" in str(app.query_one("#status").render()))
        await pilot.press("ctrl+a", "ctrl+k")  # clear the line (the number keys answer only on an empty line)
        app.query_one(talk.Say).value = ""
        await pilot.press("1")
        await app.workers.wait_for_complete()
        await pilot.pause()
        calls = (T / "calls").read_text()
        check("prompt: its number key sends exactly that choice to that session only, then says so",
              "keys tv-1-builder 1" in calls and calls.count("keys") == 1 and "You answered: 1. Yes" in str(app.query_one("#status").render())
              and app.query_one(talk.Say).value == "")
        app.start_peek_poll()  # the fake screen still shows the prompt
        await app.workers.wait_for_complete()
        await pilot.pause()
        await pilot.click(app.query(talk.Choice).last())
        await app.workers.wait_for_complete()
        calls = (T / "calls").read_text()
        check("prompt: a click on a button sends that choice", "keys tv-1-builder 3" in calls and calls.count("keys") == 2)
        SHOTS and app.save_screenshot("j-prompt-card.svg", str(SHOTS))
        await pilot.press("escape")
        await pilot.press("ctrl+g")
        await app.workers.wait_for_complete()
        await pilot.pause()
        check("prompt: the bell lists it, and ctrl+g opens the first waiting session's view",
              "builder is stopped at a prompt" in str(app.query_one("#top").render())
              and app.query_one("#views").current == "peek" and app.peek_role == "builder")
    check("prompt: never any key without a user action: exactly the two the user pressed or clicked",
          (T / "calls").read_text().count("keys") == 2)


async def layout_fixes():
    """The layout fixes of 18 Nov, at 160x45 and 80x40, side bar hidden and open: no scroll bar, nothing of a hidden
    side bar, the plan row on one line, a divider and even spacing, no second waiting line, the bubble clear of the
    pinned question, the pinned question as short indented lines; then the resizable side bar."""
    g = fresh("lay-1")
    (g / "plan.md").write_text("version: 1\nwritten: 2026-11-18T09:00:00Z\n---\n" + PLAN)
    (g / "plan-approvals.jsonl").write_text(json.dumps({"version": 1, "at": "2026-11-18T09:01:00Z", "text": "yes"}) + "\n")
    ask = {**NOTE_Q, "at": "2026-11-18T10:30:00Z", "text": NOTE_Q["text"].replace(
        "| Go with the plan? | Only you approve work | Yes: the builder starts | Wait; nothing is built |",
        "| Commit and open a pull request? | Committing leaves this machine | Yes: I commit and open a pull request. No: the change stays here | Wait; nothing is committed |")}
    (g / "inbox.jsonl").write_text("".join(json.dumps(n) + "\n" for n in [note(i) for i in range(12)] + [NOTE_STATUS, ask]))
    (g / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-18T10:29:00Z", "text": "yes"}) + "\n")
    for size in ((160, 45), (80, 40)):
        app = talk.Talk("lay-1", str(g))
        async with app.run_test(size=size) as pilot:
            await pilot.pause(0.5)
            for side in ("hidden", "open"):
                tag = f"layout {size[0]}x{size[1]} side bar {side}:"
                notes, top, ask_box = app.query_one("#notes"), app.query_one("#top"), app.query_one("#ask")
                notes.scroll_end(animate=False, immediate=True)
                await pilot.pause()
                check(f"{tag} 1. no scroll bar shows, yet PgUp scrolls the chat",
                      notes.scrollbar_size_vertical == 0 and app.query_one("#plan-box").scrollbar_size_vertical == 0
                      and notes.max_scroll_y > 0)
                y = notes.scroll_y
                await pilot.press("pageup")
                await pilot.pause()
                check(f"{tag} 1. PgUp moved it", notes.scroll_y < y)
                notes.scroll_end(animate=False, immediate=True)
                await pilot.pause()
                if side == "hidden":
                    side_w = app.query_one("#side")
                    at_left = [app.screen.get_widget_at(x, y)[0] for x in (0, 1) for y in range(size[1])]
                    check(f"{tag} 2. nothing of the side bar renders (no ⊟, no v1 at the left edge)",
                          not side_w.display and not any(side_w in w.ancestors_with_self for w in at_left))
                head = app.query_one("#plan-head")
                check(f"{tag} 3. 'N changes' sits on the plan row, right edge level with the header's",
                      head.region.height == 1 and "Plan, version 1" in str(head.render()) and "changes" in str(head.render())
                      and head.content_region.right == top.content_region.right)
                views = app.query_one("#views")
                above = app.query_one("#stages" if app.query_one("#stages").display else "#top").region.bottom
                check(f"{tag} 4. one blank line, then a thin divider, between the header and the chat",
                      views.region.y - above == 1 and views.styles.border_top[0] == "solid"
                      and views.styles.border_top[1].hex.lower() == talk.BAND)
                kids = [w for w in notes.children if w.display]
                gaps = [b.virtual_region.y - a.virtual_region.bottom for a, b in zip(kids, kids[1:])
                        if b.has_class("note-head") or b.has_class("you-row")]
                bodies = [b.virtual_region.y - a.virtual_region.bottom for a, b in zip(kids, kids[1:]) if b.has_class("note-body")]
                check(f"{tag} 4. one blank line between notes, the body right under its title",
                      gaps and set(gaps) == {1} and set(bodies) == {0})
                await pilot.press("ctrl+g")
                await pilot.pause()
                check(f"{tag} 5. no second 'Waiting for you' line under the pinned question",
                      "Waiting for you" not in str(app.query_one("#status").render()))
                notes.scroll_end(animate=False, immediate=True)
                await pilot.pause()
                bubble = list(app.query(".you"))[-1]
                notes.scroll_to_widget(bubble, animate=False, immediate=True)
                await pilot.pause()
                check(f"{tag} 6. your line ends inside the chat, and a blank line parts the chat from the pinned question",
                      bubble.region.right <= notes.content_region.right and ask_box.display
                      and ask_box.region.y - notes.region.bottom == 1)
                lines = str(ask_box.render()).splitlines()
                order = ["Why I ask:", "Yes:", "No:", "If you say nothing:"]
                starts = [next((i for i, l in enumerate(lines) if l.startswith("  " + w)), -1) for w in order]
                check(f"{tag} 7. the pinned question: title, then Why, Yes, No, If you say nothing, each indented and fitting",
                      "● Commit and open" in lines[0] and starts == sorted(starts) and -1 not in starts
                      and all(l.startswith("  ") and len(l) <= ask_box.content_region.width for l in lines[1:])
                      and (size[0] < 120 or "Q1 · waiting for you" in lines[0]))
                await pilot.press("ctrl+b")
                await pilot.pause()
    # The resizable side bar: ctrl+→ / ctrl+← by 2, a drag on its divider, 20 to half the screen, saved for next time.
    prefs = Path(os.environ["CLAUDE_GROUP_TALK_PREFS"])
    prefs.unlink(missing_ok=True)
    app = talk.Talk("lay-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await pilot.press("ctrl+b")
        await pilot.pause()
        side = app.query_one("#side")
        w0 = side.outer_size.width
        check("side bar: with no saved width it takes 28% of the screen (34 of 120)", w0 == 34)
        await pilot.press("ctrl+right")
        await pilot.pause()
        check("side bar: ctrl+→ widens it by 2", side.outer_size.width == w0 + 2)
        await pilot.press("ctrl+left", "ctrl+left")
        await pilot.pause()
        check("side bar: ctrl+← narrows it by 2", side.outer_size.width == w0 - 2)
        for _ in range(40):
            await pilot.press("ctrl+left")
        await pilot.pause()
        check("side bar: never narrower than 20", side.outer_size.width == 20)
        await pilot.mouse_down("#side", offset=(side.region.width - 1, 5))
        await pilot.hover(None, offset=(45, 5))
        await pilot.mouse_up(None, offset=(45, 5))
        await pilot.pause()
        check(f"side bar: a drag on its divider resizes it (20 → {side.outer_size.width})", side.outer_size.width == 46)
        for _ in range(40):
            await pilot.press("ctrl+right")
        await pilot.pause()
        check("side bar: never wider than half the screen", side.outer_size.width == 60)
        check("side bar: help lists ctrl+← / →", any("ctrl+←" in k for k, _ in talk.HELP))
    check("side bar: the width is saved", json.loads(prefs.read_text()).get("side_width") == 60)
    app = talk.Talk("lay-1", str(g))
    async with app.run_test(size=(120, 40)) as pilot:
        await pilot.press("ctrl+b")
        await pilot.pause()
        check("side bar: the next run opens at the saved width", app.query_one("#side").outer_size.width == 60)
    app = talk.Talk("lay-1", str(g))
    async with app.run_test(size=(80, 40)) as pilot:
        await pilot.press("ctrl+b")
        await pilot.pause()
        check("side bar: on a small screen a saved width is held to 28% (22 of 80), and the saved width is kept",
              app.query_one("#side").outer_size.width == 22 and json.loads(prefs.read_text())["side_width"] == 60)


async def ui_fixes():
    """The fixes of 18 Nov evening: long titles wrap under their first word, a wide table says "→ more" and scrolls by
    ← → once clicked, the picked file or session is the one bright band."""
    g = fresh("uif-1")
    long_q = {**NOTE_Q, "at": "2026-11-18T10:30:00Z", "text": NOTE_Q["text"].replace(
        "| Go with the plan? |", "| Should the reminder email list every technician on a crew, or only the lead technician? |")}
    (g / "inbox.jsonl").write_text(json.dumps(long_q) + "\n")
    app = talk.Talk("uif-1", str(g))
    async with app.run_test(size=(80, 40)) as pilot:
        await pilot.pause(0.5)
        ask = app.query_one("#ask")
        lines = str(ask.render()).splitlines()
        check("titles: a long question title wraps onto a second line under its first word, nothing cut",
              "…" not in lines[0] and lines[1].startswith("  ") and "lead technician?" in " ".join(" ".join(lines[:3]).split())
              and lines[0].startswith("● Should"))
        tables = [t for t in app.query(talk.MarkdownTable) if t.max_scroll_x > 0]
        check("tables: a table wider than the chat shows a dim → more on its right edge", bool(tables)
              and tables[0].border_subtitle == "→ more")
        t = tables[0]
        app.query_one("#notes").scroll_to_widget(t, animate=False, immediate=True)
        await pilot.pause()
        await pilot.click(t, offset=(2, 1))
        await pilot.press("right")
        await pilot.pause()
        check("tables: once clicked, → scrolls it sideways; a letter goes back to the input line", t.scroll_x > 0)
        await pilot.press("a")
        await pilot.pause()
        check("tables: a letter typed on a table goes to the input line", app.query_one("#say").value.endswith("a"))
        row = talk.Row("● title", classes="file")
        row.add_class("current")
        row.parts = (Text.assemble(("M ", talk.AMBER), ("reminders.js", talk.DIM2)), Text(), None)
        await app.query_one("#grp-changes").mount(row)
        await pilot.pause()
        spans = row.render().spans
        check("picked row: its name turns bright on the band, its status letter keeps its colour",
              any(str(x.style) == talk.TEXT for x in spans) and any(str(x.style) == talk.AMBER for x in spans))


def progress_cases():
    """What each session is on (group_read.progress, note_words.py --progress), unanswered messages, and the form a
    reply to a message must take (ask_kind.py)."""
    import time
    import ask_kind
    R, saved = talk.group_read, talk.group_read.PROJECTS
    R.PROJECTS = T / "pg-projects"
    cw = T / "pg-cw"
    tr = R.PROJECTS / talk.re.sub(r"[^A-Za-z0-9]", "-", str(cw))
    (tr / "sid-pb" / "subagents").mkdir(parents=True)
    handed = lambda at, text: json.dumps({"type": "user", "timestamp": at, "message": {"content": text}}) + "\n"
    (tr / "sid-pc.jsonl").write_text(handed("2026-11-27T13:59:00.000Z", "[from the user, message 1] where are we?"))
    (tr / "sid-pb.jsonl").write_text(handed("2026-11-27T14:00:00.000Z", "[from the coordinator] BUILD Point 2 (job links)"))
    (tr / "sid-pt.jsonl").write_text(handed("2026-11-27T14:05:00.512Z", "[from the coordinator] TEST Point 1"))
    start = int(time.time()) - 240
    (tr / "sid-pb" / "subagents" / "agent-a1.meta.json").write_text(json.dumps({"description": "Run unit tests"}))
    (tr / "sid-pb" / "subagents" / "agent-a1.jsonl").write_text(json.dumps({"timestamp": R.utc(start)}) + "\n")
    g = fresh("pg-1")
    (g / "group.json").write_text(json.dumps({"task_title": "Progress", "sessions": {"coordinator": "sid-pc", "builder": "sid-pb", "tester": "sid-pt"},
                                              "cwd": {"coordinator": str(cw), "builder": str(cw), "tester": str(cw)}}))
    (g / "plan.md").write_text("version: 1\nwritten: 2026-11-27T13:00:00Z\n---\n" + PLAN)
    (g / "decisions.md").write_text("14:10 point 1 checked by the tester\n")
    (g / "doing").mkdir()
    (g / "doing" / "builder.json").write_text(json.dumps({"at": "2026-11-27T14:02:11Z", "role": "builder", "point": 2, "step": 3, "total": 5, "what": "Adding the retry"}))
    (g / "doing" / "tester.json").write_text(json.dumps({"at": "2026-11-27T14:03:00Z", "role": "tester", "point": 1, "step": 2, "total": 4, "what": "Old case"}))
    row1 = [1, "The shared reminder code picks the appointment's technician"]
    row2 = [2, "Two new tests: several technicians, technician removed after booking"]
    snap = {"coordinator": ("waiting", []), "builder": ("working", []), "tester": ("stopped", [])}
    got = R.progress(g, "pg-1", list(R.ROLES), snap)
    check("progress: one row per session, the builder's running helper right after the builder",
          [(x["who"], x["kind"], x["parent"]) for x in got] == [("coordinator", "session", None), ("builder", "session", None), ("helper", "helper", "builder"), ("tester", "session", None)])
    check("progress: a record newer than the hand-off gives its words, step 3 of 5 and its point's plan row",
          got[1] == {"who": "builder", "kind": "session", "parent": None, "state": "working", "doing": "Adding the retry",
                     "rows": [row2], "step": 3, "total": 5, "at": "2026-11-27T14:02:11Z"})
    check("progress: a record older than the hand-off gives the hand-off in words and no step; a stopped session says stopped",
          got[3] == {"who": "tester", "kind": "session", "parent": None, "state": "stopped", "doing": "Testing: piece of work 1",
                     "rows": [row1], "step": None, "total": None, "at": "2026-11-27T14:05:00Z"})
    check("progress: a running helper shows its description and start, and carries its parent's plan row, no count",
          got[2] == {"who": "helper", "kind": "helper", "parent": "builder", "state": "working", "doing": "Run unit tests",
                     "rows": [row2], "step": None, "total": None, "at": R.utc(start)})
    check("progress: the coordinator answers in words and counts plan rows done out of all",
          got[0] == {"who": "coordinator", "kind": "session", "parent": None, "state": "waiting", "doing": "Answering: where are we?",
                     "rows": [], "step": 1, "total": 2, "at": "2026-11-27T13:59:00Z"})
    r = subprocess.run([sys.executable, str(GS.parent / "note_words.py"), str(g), "--progress"], capture_output=True, text=True,
                       env={**os.environ, "CLAUDE_GROUP_PROJECTS": str(R.PROJECTS)})
    cli = json.loads(r.stdout or "[]")
    check("note_words.py --progress prints the rows as JSON, states read from herdr (here: nothing running)",
          len(cli) == 4 and cli[1]["doing"] == "Adding the retry" and cli[1]["step"] == 3 and cli[2]["doing"] == "Run unit tests"
          and [x["state"] for x in cli] == ["stopped", "stopped", "working", "stopped"])
    import note_words
    check("status table: one row per session and helper, each state in words, its plan row and its count",
          note_words.status_table(g, got) == [
              "| Session | Doing | Plan row | Progress |", "|---|---|---|---|",
              "| Coordinator | ⏳ waiting for you (a question on its screen): Answering: where are we? | — | 1 of 2 plan rows done |",
              f"| Builder | 🔄 working: Adding the retry | 2. {row2[1]} | step 3 of 5 |",
              f"| ↳ helper of the builder | 🔄 working: Run unit tests | 2. {row2[1]} | — |",
              f"| Tester | ⏹ not running | 1. {row1[1]} | — |"])
    g2 = fresh("pg-2")
    (g2 / "plan.md").write_text("version: 1\nwritten: 2026-11-27T13:00:00Z\n---\n" + PLAN)
    (g2 / "decisions.md").write_text("14:10 point 1 checked by the tester\n")
    check("status table: with nobody on them, a checked plan row says done and a row with no brief says not started",
          note_words.status_table(g2, [])[2:] == [f"| Plan row 1 | ✅ done | 1. {row1[1]} | — |", f"| Plan row 2 | ⏳ not started | 2. {row2[1]} | — |"])
    R.PROJECTS = saved

    sent = [{"at": "2026-11-27T14:00:00Z", "text": "where are we?"}, {"at": "2026-11-27T14:01:00Z", "text": "and the tests?"}]
    notes = [{"at": "2026-11-27T14:00:30Z", "kind": "info", "re": 1}, {"at": "2026-11-27T14:00:40Z", "kind": "info"}]
    check("unanswered: messages 1 and 2 sent, a note re 1: message 2 waits, late after the limit",
          R.unanswered(notes, sent, "2026-11-27T14:05:00Z") == [{"n": 2, "at": "2026-11-27T14:01:00Z", "waited": 240, "late": True}])
    check("unanswered: the same within the limit is not late yet",
          R.unanswered(notes, sent, "2026-11-27T14:02:00Z") == [{"n": 2, "at": "2026-11-27T14:01:00Z", "waited": 60, "late": False}])
    check("unanswered: a note re 2 as well leaves nothing waiting",
          R.unanswered(notes + [{"at": "2026-11-27T14:03:00Z", "re": 2}], sent, "2026-11-27T14:05:00Z") == [])

    cases = {"Can you explain in detail why login fails?": "detail", "just fix the typo": "fix", "fix the details page": "fix",
             "how did this 500 happen?": "how", "still don't get it": "again", "where are we?": "status", "thanks": "plain",
             "Thanks again!": "plain", "thank you again for the fix": "plain", "explain it again": "again"}
    check("ask_kind: detail, fix (rule 2 before rule 4), how, again, status, plain; a thank-you is plain", {m: ask_kind.kind(m) for m in cases} == cases)
    polite = {"please fix the typo": "fix", "can you fix it": "fix", "Could you please fix the header?": "fix", "Why did the deploy fail": "how",
              "why did X fail": "how", "why did the build break on main?": "how", "why did you rename it": "plain", "can you explain the fix": "detail"}
    check("ask_kind: a polite fix (please, can you) is a fix; why did <anything> fail or break is how; a why about a choice is plain",
          {m: ask_kind.kind(m) for m in polite} == polite)
    r = subprocess.run([sys.executable, str(GS.parent / "ask_kind.py"), "tell me more", "detail"], capture_output=True, text=True)
    check("ask_kind.py: detail after detail is again; tell me more alone is detail",
          r.stdout == "again\n" and ask_kind.kind("tell me more") == "detail")


asked = lambda *texts: talk.open_questions([NOTE_Q, NOTE_Q2], [{"at": f"2026-11-18T10:0{i}:00Z", "text": t} for i, t in enumerate(texts)])
check("questions: a reply answers the questions it opens with; a Q<n> further in the text is only a mention",
      asked("Q1: blue") == {2} and asked("Q1, Q2: yes to both") == set() and asked("q2 and q1: yes") == set()
      and asked("As in Q1 last week, use blue.") == {1} and asked("Is this the same as Q1 of the survey?") == {1, 2})
asyncio.run(main())
asyncio.run(live_fixes())
asyncio.run(usability())
asyncio.run(chat_layout())
asyncio.run(title_layout())
asyncio.run(side_legend())
asyncio.run(solo())
asyncio.run(redesign())
asyncio.run(two_repos())
asyncio.run(team_views())
asyncio.run(layout_fixes())
asyncio.run(ui_fixes())
progress_cases()
print(f"{len(passed)} of {len(passed) + len(fails)} pass")
sys.exit(1 if fails else 0)
