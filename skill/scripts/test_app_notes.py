#!/usr/bin/env python3
import json
import os
import re
import socket
import subprocess
import sys
from pathlib import Path

import system
from app_test_kit import (
    N1,
    PLAIN,
    PLAIN_GROUP,
    PLAN,
    SCRIPTS,
    SECOND,
    SECOND_GROUP,
    SECOND_WORK,
    Reader,
    T,
    app,
    case,
    drop_ai_sloth_mark,
    group,
    held_back,
    let_through,
    make_plain_task,
    missing,
    note,
    prompt_of,
    read,
    read_json,
    rows,
    run,
    run_cases,
    said,
    skip,
    start_three,
    write,
    write_json,
)

INBOX, SECOND_INBOX = PLAIN_GROUP / "inbox.jsonl", SECOND_GROUP / "inbox.jsonl"
OK = "ok\n"
AT_ONCE = {"CLAUDE_GROUP_CHECK_MODE": "refuse"}
NQ = "The job link button needs a colour; one question for you, on the card below."
ASKED = ("--question", "Which colour should the job link button be?", "--why", "It is a product choice.",
         "--changes", "Blue matches the email; green matches the app.")
NF = ("**Yes.** The job links in reminder emails are fixed and tested\n- [x] 4 of 4 reminder cases pass\n"
      "- [ ] Push, once you approve its card\n\n| Reminder | Link |\n|---|---|\n| Email | ✅ passed |\n"
      "| Text | ✅ passed |")
NB = ("**Job links in reminder emails: written down**\n**What happened:**\n- The brief is written and the board shows "
      "it. The zephyr path is next.\n**Nothing needed**")
NU = ("**Reminder emails: the test copy is ready**\n**What happened:**\n- The api is up{} for testing.\n"
      "**Nothing needed**")
NJ = ("**Reminder emails: sign-in checked**\n**What happened:**\n- Technicians use the scanner login before the work "
      "list opens.\n**Nothing needed**")
FLOW = {
    "type": "flow", "question": "Where does a reminder email get the technician name?",
    "title": "The name comes from the job, not the schedule",
    "summary": "The reminder job reads the job record and fills the email template.",
    "nodes": [{"id": "cron", "label": "Reminder job"}, {"id": "job", "label": "Job record"},
              {"id": "tpl", "label": "Email template", "mark": "good"}],
    "edges": [{"from": "cron", "to": "job", "label": "1 reads"}, {"from": "job", "to": "tpl", "label": "2 fills"}]}
CHART = {
    "type": "chart", "question": "Which step takes the longest?", "title": "The lookup takes most of the time",
    "summary": "Of three steps the lookup takes 41 seconds, the others under ten.",
    "tag": "illustrative", "mark": "bar",
    "data": {"values": [{"step": "lookup", "seconds": 41}, {"step": "render", "seconds": 8},
                        {"step": "send", "seconds": 3}]},
    "encoding": {"x": {"field": "step", "type": "nominal", "title": "Step"},
                 "y": {"field": "seconds", "type": "quantitative", "title": "Seconds"}}}
QN = "The fix is tested: 4 of 4 reminder cases pass. One question for you, on the card below."
WHICH = "Which reminders get the fix: emails only, or emails and texts?"
SCOPE = ("--question", WHICH, "--why", "Texts and emails share the code", "--changes",
         "Emails only: texts stay as they are. Both: texts change too", "--default", "Emails only")
CHOICES = ("--answer", "one", "--choice", "Emails only", "--choice", "Emails and texts")
READABLE_IS_HERE = all((Path.home() / ".claude/readable" / name).is_file() for name in ("readable.py", "rules.md"))


def fresh_inbox() -> None:
    INBOX.unlink(missing_ok=True)


def is_sent(answer: str) -> bool:
    return answer.splitlines()[0] == "ok"


def advice(session: str, folder: Path = PLAIN_GROUP) -> str:
    path = folder / "notes" / f"advice-{session}.txt"
    return read(path) if path.exists() else ""


def second_note(*args: str, env: dict | None = None) -> str:
    return note("chat1", *args, issue=SECOND, env=env)


def check_question_notes() -> None:
    make_plain_task()
    start_three(PLAIN)
    drop_ai_sloth_mark()
    with case("a question note with no question for its card is refused, pointed to --question; one with only a "
              "question is sent with no hint asking for more"):
        assert "goes on the question card: add --question" in note("chat1", "question", NQ)
        assert not INBOX.exists()
        answer = note("chat1", "question", NQ, "--question", "Which colour?")
        assert is_sent(answer)
        assert not re.search("why|changes|if-no-answer", answer)
    fresh_inbox()
    with case("a question card whose no-answer outcome commits, pushes, opens a pull request or edits past the guard "
              "is refused, saying it waits; a waiting outcome passes and is stored as if_no_answer (--default still "
              "read)"):
        for outcome in ("I commit and push the fix.", "I open the pull request.", "I edit past the guard."):
            assert ("With no answer, the card would commit, push, open a pull request or edit past the guard"
                    in note("chat1", "question", NQ, *ASKED, "--if-no-answer", outcome))
        assert not INBOX.exists()
        waits = "Nothing is pushed; it waits for your answer."
        assert note("chat1", "question", NQ, *ASKED, "--if-no-answer", waits) == OK
        assert note("chat1", "question", NQ, *ASKED, "--default", "Blue.") == OK
        assert [row["ask"][0]["if_no_answer"] for row in rows(INBOX)] == [waits, "Blue."]
    fresh_inbox()
    with case("an unknown kind or sender is refused"):
        assert "kind must be" in note("chat2", "shout", "x")
        assert ("must be one of this task's sessions: chat1 chat2 chat3"
                in note("coordinator", "info", "x"))
        assert not INBOX.exists()


def check_free_form() -> None:
    with case("gate: a free-form note passes as written: no bold line, no fixed parts, a checklist and a table; its "
              "first line is its title"):
        assert note("chat1", "info", NF) == OK
        assert rows(INBOX)[0]["text"] == NF
        show_title = ("import sys, json, group_read as R; "
                      "print(R.note_heading(json.loads(sys.stdin.readline()), None)[0])")
        title = run([os.environ["AI_SLOTH_PY"], *system.UTF8, "-c", show_title], cwd=SCRIPTS, stdin=read(INBOX))
        assert title.stdout == "Yes. The job links in reminder emails are fixed and tested\n", said(title)
    with case("gate: no word limit and no form hint: a long note with no headings passes with no hint"):
        assert note("chat1", "info", f"{N1} {'word ' * 400}") == OK
    with case("gate: a status icon with no word is sent, with a hint"):
        answer = note("chat1", "info", N1.replace("**Nothing needed**", "| Case | Result |\n|---|---|\n| a | ✅ |"))
        assert is_sent(answer)
        assert missing(answer, "^Hint: .*icon plus a word") == []
    with case("gate: a note that points back is sent with a hint; filler gets none; a one-line note gets none"):
        answer = note("chat1", "info", "Done, see above. Great question!")
        assert is_sent(answer)
        assert missing(answer, "^Hint: .*may not have seen") == []
        assert "filler" not in answer
        assert note("chat1", "info", "Done.") == OK


def check_labels() -> None:
    with case("gate: a label that may point back (test case 1, TC2, option B, item 3, the second issue) gets a hint "
              "naming each, and is sent; spelled out beside it or in a table row there is no hint"):
        answer = note("chat1", "info", "Test case 1 and TC2 fail; option B fixes item 3 and the second issue.")
        assert is_sent(answer)
        [hint] = [line for line in answer.splitlines() if re.match("Hint: .* may point back", line)]
        assert missing(hint, "Test case 1", "TC2", "option B", "item 3", "the second issue") == []
        assert note("chat1", "info", "Option B (keep the old column) fixes it\n| Case | Result |\n|---|---|\n"
                                     "| case 1: a reminder to the wrong technician | ❌ failed |") == OK
    unexplained = ("gate: an unexplained issue key or label gets a hint, and is sent; one explained in place gets none")
    if READABLE_IS_HERE:
        with case(unexplained):
            answer = note("chat1", "info", N1.replace("4 of 4 cases pass", "the TRX flow and ABC-12 pass"))
            assert is_sent(answer)
            assert missing(answer, "^Hint: Unexplained terms: .*ABC-12", "TRX") == []
            explained = "ABC-12 (the login timeout bug) passes too"
            assert note("chat1", "info", N1.replace("4 of 4 cases pass", explained)) == OK
    else:
        skip(unexplained, "no readable rules in ~/.claude/readable here")
    with case("gate: an internal id the user cannot read (card a1, msg n15, step1) gets a hint naming each, and is "
              "sent; a link in words is not an id"):
        with_ids = "4 of 4 cases on card a1 from step1 and msg n15 pass"
        answer = note("chat1", "info", N1.replace("4 of 4 cases pass", with_ids))
        assert is_sent(answer)
        assert missing(answer, r"^Hint: Ids the user cannot read: card a1, msg n15, step1\.") == []
        linked = "4 of 4 cases pass, as [you asked](msg:u12)"
        assert "Ids the user" not in note("chat1", "info", N1.replace("4 of 4 cases pass", linked))


def check_model_check() -> None:
    reader = Reader({"unknown_terms": ["work list"], "stands_alone": False,
                     "missing": "which task the result is about"})
    with case("model check: unknown terms and missing context come back as hints, named, and the note is sent; the "
              "model runs as haiku with no tools"):
        answer = note("chat1", "info", N1, env=AT_ONCE | reader.env)
        assert is_sent(answer)
        assert missing(answer, "^Hint: .*would not know: work list",
                       "^Hint: .*Missing: which task the result is about") == []
        asked = reader.asked()
        assert "haiku" in asked
        assert asked[asked.index("--tools") + 1] == ""
        assert "only this note" in " ".join(asked)
    with case("model check: a slow or failed check lets the note through and logs it as not checked"):
        slow = {**AT_ONCE, **Reader(seconds=5).env, "CLAUDE_GROUP_CHECK_TIMEOUT": "1"}
        assert note("chat1", "info", N1, env=slow) == OK
        assert "not checked" in read(PLAIN_GROUP / "notes/model-check.log")
    with case("model check: it is skipped when the fixed checks already found something (no spend twice)"):
        reader = Reader()
        assert is_sent(note("chat1", "info", "Done, see above.", env=AT_ONCE | reader.env))
        assert reader.asked() == []


def check_title_and_refusals() -> None:
    with case("title: one plain task name is saved; a long one is refused"):
        assert said(group("title", PLAIN, "Job links in reminder emails")) == OK
        assert read_json(PLAIN_GROUP / "group.json")["task_title"] == "Job links in reminder emails"
        assert "10 words" in said(group("title", PLAIN, "word " * 11))
    with case("title: a name the user typed is never replaced by a session"):
        record = read_json(PLAIN_GROUP / "group.json")
        write(PLAIN_GROUP / "group.json", json.dumps({**record, "task_title": "My name", "title_by": "user"}))
        assert "its name stays" in said(group("title", PLAIN, "Another name"))
        assert read_json(PLAIN_GROUP / "group.json")["task_title"] == "My name"
        write(PLAIN_GROUP / "group.json", json.dumps(record))
    with case("gate: an info note that asks the user a question is sent, and the next note brings advice to use the "
              "question card; a quoted question or one in a code block gets none"):
        answer = note("chat1", "info", N1.replace("pass.", "pass. Which colour should the button be?"))
        assert is_sent(answer)
        assert "question card" not in answer
        assert "put it on the question card" in advice("chat1")
        answer = note("chat1", "info", "The answer to your question is yes\n> Is the fix pushed?\n```\nwhy?\n```")
        assert is_sent(answer)
        assert missing(answer, "^- It asked the user a question in the text") == []
        assert "asked the user a question" not in advice("chat1")
    fresh_inbox()
    with case("gate: only the hard checks hold a note back, all listed at once; every refusal is logged with its "
              "problems"):
        answer = note("chat1", "question", "The app is running.")
        assert missing(answer, "names no address", "goes on the question card") == []
        assert not INBOX.exists()
        refused = rows(PLAIN_GROUP / "notes/refused.jsonl")
        assert len(refused) >= 3
        assert any(len(row["problems"]) > 1 for row in refused)


def check_saved_notes() -> None:
    fresh_inbox()
    write(PLAIN_GROUP / "reports/point-1-build.md", "## For the human\nPoint 1 (demo): the change is built.\n")
    with case("good notes of each kind are accepted and saved as one line each; a question keeps its card fields on "
              "the record"):
        assert note("chat3", "info", N1, "reports/point-1-build.md") == OK
        assert note("chat1", "question", NQ, *ASKED, "--default", "Blue.") == OK
        info, question = rows(INBOX)
        assert (info["kind"], info["from"], question["kind"]) == ("info", "chat3", "question")
        assert info["report"] == f"{PLAIN_GROUP}/reports/point-1-build.md"
        assert question["ask"] == [{"question": ASKED[1], "why": ASKED[3], "changes": ASKED[5],
                                    "if_no_answer": "Blue."}]
    with case("a note naming a report that does not exist is refused"):
        assert "not found" in note("chat3", "info", N1, "reports/nothing.md")


def plan(*args: str) -> subprocess.CompletedProcess:
    return group("plan", PLAIN, *args)


def check_plan_form() -> None:
    draft = PLAIN_GROUP / "notes/plan-draft.md"
    write(draft, PLAN.replace("Differs from what was agreed: None", ""))
    with case("plan: a plan that does not say whether it differs from what was agreed is refused, and nothing is shown; it must "
              "say whose plan it is"):
        assert "Differs from what was agreed:" in said(plan("notes/plan-draft.md", "by:chat2"))
        assert not (PLAIN_GROUP / "plan.md").exists()
        assert "no plan yet" in said(plan())
        assert "say whose plan it is" in said(plan("notes/plan-draft.md"))
        assert "not a session of this task" in said(plan("notes/plan-draft.md", "by:nobody"))
    unexplained = "plan: the note gate's readability checks apply (an unexplained key is refused)"
    if READABLE_IS_HERE:
        write(draft, PLAN.replace("The name is saved", "ABC-77 says the name is saved"))
        with case(unexplained):
            assert missing(said(plan("notes/plan-draft.md", "by:chat2")), "Unexplained terms: .*ABC-77") == []
            assert not (PLAIN_GROUP / "plan.md").exists()
    else:
        skip(unexplained, "no readable rules in ~/.claude/readable here")


def check_plan_versions() -> None:
    write(PLAIN_GROUP / "notes/plan-draft.md", PLAN)
    with case("plan: each publish is a new version, kept, and waits for the user's yes"):
        assert "version 1" in said(plan("notes/plan-draft.md", "by:chat2"))
        assert "version 2" in said(plan("notes/plan-draft.md", "by:chat2"))
        assert read(PLAIN_GROUP / "plan.md").splitlines()[0] == "version: 2"
        assert (PLAIN_GROUP / "plans/1.md").is_file()
        waits = plan()
        assert waits.returncode != 0
        assert "version 2 waits" in said(waits)
        assert "[chat2] plan version 2 shown" in read(PLAIN_GROUP / "decisions.md")
    approvals = PLAIN_GROUP / "plan-approvals.jsonl"
    old_yes = '{"version":1,"at":"2026-11-18T10:00:00Z","text":"yes"}\n'
    write(approvals, old_yes)
    with case("plan: a yes to an older version does not agree the current one"):
        assert plan().returncode != 0
    write(approvals, f'{old_yes}{{"version":2,"at":"2026-11-18T10:05:00Z","text":"go"}}\n')
    with case("plan: a yes to the current version agrees it, with the time and the user's words"):
        assert plan().stdout == 'version 2 agreed: 2026-11-18T10:05:00Z "go"\n'
    with case("plan: a new version after the yes waits again"):
        assert plan("notes/plan-draft.md", "by:chat2").returncode == 0
        assert plan().returncode != 0
    with case("plan: the gate refuses a plan that holds starting servers or local tests behind a yes"):
        behind_a_yes, allowed = "Run the tests only after your approval.", "Text reminders change too."
        text = PLAN.replace(allowed, behind_a_yes)
        assert "routine action behind a yes" in said(plan(str(write(T / "p-bad.md", text)), "by:chat2"))
        text = text.replace(behind_a_yes, allowed)
        assert "routine action" not in said(plan(str(write(T / "p-bad.md", text)), "by:chat2"))


def check_later_reading() -> None:
    fresh_inbox()
    reader = Reader({"unknown_terms": ["zephyr path"], "stands_alone": True, "missing": ""}, seconds=2)
    answer = note("chat1", "info", NB, env=reader.env)
    checker = reader.started()
    with case("advise (default): a note the cold reader would flag is delivered at once, before the reading ends"):
        assert reader.still_reads(checker)
        assert is_sent(answer)
        [row] = rows(INBOX)
        assert "zephyr path" in row["text"]
    reader.wait_for_end(checker)
    with case("advise: what the reader found comes back with the writer's next note, once, and nothing is refused"):
        answer = note("chat1", "info", N1)
        assert is_sent(answer)
        assert missing(answer, "do not send it again", "would not know: zephyr path") == []
        assert note("chat1", "info", N1) == OK
    write(PLAIN_GROUP / "talk-sent.jsonl", '{"at":"2026-11-18T10:10:00Z","text":"is the test session idle?"}\n')
    with case("re:N: a note that answers the user's message N carries their own words; the cold reader sees them and "
              "the task above the note"):
        reader = Reader()
        assert note("chat1", "info", N1, "re:1", env=AT_ONCE | reader.env) == OK
        assert (rows(INBOX)[-1]["asked"], rows(INBOX)[-1]["re"]) == ("is the test session idle?", 1)
        assert missing("\n".join(reader.asked()), "^Task: Job links in reminder emails$",
                       r'^You asked: "is the test session idle\?"$') == []
    with case("re:N: a number no user message has is refused; a report file still works beside it"):
        assert "no user message 9" in note("chat1", "info", N1, "re:9")
        assert note("chat1", "info", N1, "reports/point-1-build.md", "re:1", env=AT_ONCE) == OK
        assert rows(INBOX)[-1]["report"] == f"{PLAIN_GROUP}/reports/point-1-build.md"
        assert rows(INBOX)[-1]["re"] == 1
    (PLAIN_GROUP / "talk-sent.jsonl").unlink()
    with case("gate: a question's card fields get the same id and pointing-back hints as its text"):
        answer = note("chat1", "question", NQ, "--question", "Is option B right for card a1?", "--why", "x",
                      "--changes", "y", "--default", "z")
        assert is_sent(answer)
        assert missing(answer, "^Hint: Ids the user cannot read: card a1", "^Hint: option B may point back") == []


def check_addresses() -> None:
    server = [os.environ["AI_SLOTH_PY"], "-u", "-m", "http.server", "0", "--bind", "127.0.0.1"]
    with subprocess.Popen(server, cwd=T, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8") as site:
        port = re.search(r"port (\d+)", site.stdout.readline())[1]
        with case("a note that says a service is up must name its address; an address that answers passes"):
            assert "names no address" in note("chat3", "info", NU.format(""))
            assert note("chat3", "info", NU.format(f" at http://127.0.0.1:{port}")) == OK
        site.kill()
    with socket.create_server(("127.0.0.1", 0)) as taken:
        closed = taken.getsockname()[1]
    with case("a claimed address that does not answer is refused"):
        assert "does not answer" in note("chat3", "info", NU.format(f" at http://127.0.0.1:{closed}"))


def pad(*args: str) -> str:
    return said(group("pad", SECOND, *args))


def check_pad() -> None:
    app("start", "pla-9", str(SECOND_WORK))
    group("helper", SECOND, "new", "opus", "high", "plan")
    group("helper", SECOND, "new", "opus", "medium", "implement")
    pad("chat2", "Test command", "pnpm test reminders runs the six cases")
    second_note("info", N1)
    pad("chat1", "pin", "last")
    with case("pad: a session writes a task document, pins a note it sent, and reads them all back"):
        entries = read_entries()
        assert entries == [("test-command", "agent:chat2", "Test command"),
                           ("job-links-in-reminder-emails-tested", "agent:chat1",
                            "Job links in reminder emails: tested")]
        assert "4 of 4 cases pass" in pad()
        assert "tasks started with ai_sloth" in said(group("pad", PLAIN))
    with case("pad: a session changes only a document it wrote and removes none; writing as the user is refused from a "
              "session's shell"):
        assert "was written by agent:chat2" in pad("chat1", "edit", "test-command", "", "Changed by another")
        assert "only the user removes a task document" in pad("chat2", "remove", "test-command")
        assert (pad("chat2", "edit", "test-command", "", "pnpm test reminders runs the six cases")
                == "changed the task document test-command\n")
        command = f"{system.shell_path(SCRIPTS)}/group.sh pad {SECOND}"
        assert let_through(f"{command} you Title text", folder=SECOND_GROUP) == []
        assert held_back(f"{command} chat2 Title text", command, folder=SECOND_GROUP) == []


def read_entries() -> list[tuple[str, str, str]]:
    listed = write(T / "pad.json", pad("json"))
    return [(entry["id"], entry["by"], entry["title"]) for entry in read_json(listed)]


def check_pictures() -> None:
    chart, flow = write_json(T / "chart.json", CHART), write_json(T / "flow.json", FLOW)
    bad = write_json(T / "flow-bad.json", {**FLOW, "edges": [FLOW["edges"][0], {**FLOW["edges"][1], "to": "db2"}]})
    with case("picture: a note can carry a bar or line chart"):
        assert second_note("info", N1, "--with", str(chart)) == OK
        picture = rows(SECOND_INBOX)[-1]["picture"]
        assert (picture["type"], picture["mark"]) == ("chart", "bar")
        assert '"type": "chart"' in prompt_of(SECOND_GROUP, "chat1")
    shot, text = write(T / "shot.png", "not really a picture"), write(T / "notes.txt", "x")
    only_ours = "is for tasks started with ai_sloth"
    with case("screenshot: a note can carry picture files, copied into the task's folder; another kind of file or a "
              "missing one is refused"):
        assert second_note("info", N1, "--image", str(shot)) == OK
        sent = rows(SECOND_INBOX)
        kept = sent[-1]["files"][0]
        assert (kept["name"], kept["kind"]) == ("shot.png", "image")
        assert Path(kept["path"]).parent == SECOND_GROUP / "attachments"
        assert read(Path(kept["path"])) == "not really a picture"
        assert "takes a png, jpg, gif or webp file" in second_note("info", N1, "--image", str(text))
        assert "not found" in second_note("info", N1, "--image", str(T / "none.png"))
        assert only_ours in note("chat1", "info", N1, "--image", str(shot))
        assert rows(SECOND_INBOX) == sent
        assert "Answer in the chat, not on a web page" in prompt_of(SECOND_GROUP, "chat1")
    with case("picture: a note can carry one flow chart; a chart that breaks a rule is refused with the reason and "
              "nothing is sent"):
        assert second_note("info", N1, "--with", str(flow)) == OK
        sent = rows(SECOND_INBOX)
        assert (sent[-1]["picture"]["type"], len(sent[-1]["picture"]["nodes"])) == ("flow", 3)
        assert ("The picture (flow-bad.json): arrow 2 names box db2, which does not exist."
                in second_note("info", N1, "--with", str(bad)))
        assert only_ours in note("chat1", "info", N1, "--with", str(flow))
        assert rows(SECOND_INBOX) == sent


def check_reports() -> None:
    report = SECOND_GROUP / "reports/demo-report.md"
    answers = []
    for count in ("six of six", "seven of seven"):
        write(report, f"## For the human\nPoint 1: built, {count} cases pass.\n")
        answers.append(second_note("info", N1, "reports/demo-report.md"))
    with case("reports: a report file a note names becomes a task document, changed when the report changes, never "
              "added twice"):
        assert [is_sent(answer) for answer in answers] == [True, True]
        documents = pad()
        assert len(re.findall(r"^## demo-report\.md", documents, re.MULTILINE)) == 1
        assert "seven of seven" in documents
        assert "six of six" not in documents
        assert "Every report is a task document" in prompt_of(SECOND_GROUP, "chat1")


def check_question_answers() -> None:
    with case("question: a question note can say how the window lets the user answer it (one choice, several, or "
              "typed)"):
        assert second_note("question", QN, *SCOPE, *CHOICES) == OK
        assert rows(SECOND_INBOX)[-1]["ask"][0]["answer"] == {"type": "one", "choices": ["Emails only",
                                                                                         "Emails and texts"]}
        assert "needs 2 to 6" in second_note("question", QN, *SCOPE, "--answer", "one", "--choice", "Only one")
        assert "belong to a question" in second_note("info", N1, "--answer", "text")
        assert "text (the user types), one" in second_note("question", QN, "--answer", "pick")
    with case("question: several questions on one note make one card, each with its own fields and way to answer, in "
              "order"):
        assert second_note("question", "Two questions for you, on the card below.", *SCOPE, *CHOICES,
                           "--question", "Which branch name?", "--why", "It is your repository",
                           "--changes", "The fix goes on that branch", "--default", "It waits for your answer") == OK
        asked = rows(SECOND_INBOX)[-1]["ask"]
        assert [(q["question"], q["why"], q.get("answer", {}).get("type", "text")) for q in asked] == [
            (WHICH, "Texts and emails share the code", "one"), ("Which branch name?", "It is your repository", "text")]


def check_coined_words() -> None:
    reader, before = Reader({"jargon": ["scanner login"]}), len(rows(SECOND_INBOX))
    with case("words: a coined name nothing explains goes to the small model once; the note goes through at once; what "
              "it calls jargon comes with the next note as advice to cut it or say it plainly"):
        answer = second_note("info", NJ, env=reader.env)
        assert is_sent(answer)
        assert "newcomer" not in answer
        assert len(rows(SECOND_INBOX)) == before + 1
        reader.wait_for_end()
        assert missing("\n".join(reader.asked()), "Phrases: .*scanner login") == []
        assert missing(second_note("info", "Done."), r"^- A newcomer would not know: scanner login\. Cut the word or "
                                                     "say it plainly") == []
    with case("words: with the writer's meaning the note goes through, and the model is not asked again"):
        meaning, reader = "the sign-in screen on the handheld scanner", Reader()
        assert second_note("info", NJ, "--term", f"scanner login={meaning}", env=reader.env) == OK
        assert rows(SECOND_INBOX)[-1]["terms"]["scanner login"] == meaning
        assert reader.asked() == []


if __name__ == "__main__":
    sys.exit(run_cases(check_question_notes, check_free_form, check_labels, check_model_check, check_title_and_refusals,
                       check_saved_notes, check_plan_form, check_plan_versions, check_later_reading, check_addresses,
                       check_pad, check_pictures, check_reports, check_question_answers, check_coined_words))
