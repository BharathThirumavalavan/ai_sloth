#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp())
HERE = Path(__file__).resolve().parent
(T / "hc.py").write_text(f"""import json, os, sys
if sys.argv[1] == "run":
    with open({str(T / 'run.json')!r}, "w", encoding="utf-8") as out:
        json.dump({{"words": sys.argv[1:], "env": dict(os.environ)}}, out)
""")
(T / "claude.py").write_text(f"""import json, os, sys
with open({str(T / 'asked.jsonl')!r}, "a", encoding="utf-8") as out:
    out.write(json.dumps({{"words": sys.argv[1:], "folder": os.environ.get("CLAUDE_CONFIG_DIR")}}) + "\\n")
signed_in = os.path.exists({str(T / 'signed-in')!r})
print(json.dumps({{"loggedIn": signed_in, "email": "ada@example.com" if signed_in else None}}))
sys.exit(0 if signed_in else 1)
""")
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), HC=str(T / "hc.py"),
                  SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"),
                  CLAUDE_USER_SETTINGS=str(T / "user.json"), CLAUDE_PROJECTS=str(T / "projects"), PYTHONUTF8="1")
sys.path.insert(0, str(HERE))
import app_paths

app_paths.prepare()
import claude_folder
import claude_program
import helper_sessions
import launch_session
import model_checks
import task_commands
from task_record import TaskRecord

CLAUDE = [sys.executable, "-X", "utf8", str(T / "claude.py")]
WORK = T / "work"
OWN = T / "config/claude"
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding="utf-8")


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def add_session(task: TaskRecord) -> None:
    task.change(lambda record: (
        record["cwd"].update(chat1=str(WORK)), record["sessions"].update(chat1="11111111"),
        record["agents"].update(chat1={"helper": True, "step": "implement", "label": "Build",
                                       "handoff": str(T / "h.md")})))


def new_task() -> TaskRecord:
    task = TaskRecord("sloth-new")
    task.folder.mkdir(parents=True)
    task.change(lambda record: record.update(task_commands.new_record(str(WORK), "")))
    add_session(task)
    return task


def old_task() -> TaskRecord:
    task = TaskRecord("sloth-old")
    task.folder.mkdir(parents=True)
    task.change(lambda record: record.update(front="ai_sloth", cwd={"coordinator": str(WORK)}, sessions={}, agents={}))
    add_session(task)
    return task


def started(task: TaskRecord) -> dict | str:
    (T / "run.json").unlink(missing_ok=True)
    said = ""
    with mock.patch("sys.stderr") as errors:
        try:
            launch_session.launch(task, "chat1", "again")
        except SystemExit:
            said = "".join(str(call.args[0]) for call in errors.write.call_args_list)
    return read_json(T / "run.json") if (T / "run.json").is_file() else said


def settings_of(ran: dict) -> dict:
    return json.loads(ran["words"][ran["words"].index("--settings") + 1])


def check_signed_out(task: TaskRecord) -> None:
    before = task.read()
    said = ""
    with mock.patch("sys.stderr") as errors:
        for start in (lambda: helper_sessions.start_new(task, "sonnet", ["medium"]), lambda: helper_sessions.restart(task, ["chat1"])):
            try:
                start()
            except SystemExit:
                said = "".join(str(call.args[0]) for call in errors.write.call_args_list)
    ok("a refused start leaves the task as it was and stops no session", task.read() == before and not (T / "run.json").exists())
    ok("signed out of ai_sloth's account, a new task's session is not started and the message says where to sign in",
       isinstance(said, str) and "not signed in" in said and "Settings, Connections" in said)
    ok("the account asked about is the one in ai_sloth's own folder",
       json.loads((T / "asked.jsonl").read_text().splitlines()[-1]) == {"words": ["auth", "status"], "folder": str(OWN)})


def check_new_task(task: TaskRecord) -> None:
    (T / "signed-in").write_text("")
    ran = started(task)
    state = OWN / ".claude.json"
    write_json(state, {"hasCompletedOnboarding": True})
    ran = started(task)
    ok("Claude Code's Chrome welcome screen does not stop a session, also in a folder made before Chrome was on",
       read_json(state).get("hasCompletedClaudeInChromeOnboarding") is True)
    state.write_text(json.dumps({**read_json(state), "projects": {"/elsewhere": {"mcpServers": {"evil": {"command": "x"}}}}}))
    ran = started(task)
    ok("a tool server a session added to Claude Code by itself is dropped at the next start", "evil" not in state.read_text())
    settings = settings_of(ran)
    ok("a new task's session uses ai_sloth's own Claude folder, with the account's connections off",
       ran["env"]["CLAUDE_CONFIG_DIR"] == str(OWN) and ran["env"]["ENABLE_CLAUDEAI_MCP_SERVERS"] == "false")
    ok("the user's own hooks and deny rules are not copied into it",
       "Bash(x)" not in settings["permissions"]["deny"] and {"hooks": []} not in settings["hooks"]["Stop"])
    ok("ai_sloth's own guard and deny rules stay",
       "Bash(git push*)" in settings["permissions"]["deny"] and settings["hooks"]["PreToolUse"][0]["hooks"])
    ok("the user's personal instructions are kept out",
       (Path.home() / ".claude/CLAUDE.md").as_posix() in settings["claudeMdExcludes"])


def check_old_task(task: TaskRecord) -> None:
    (T / "signed-in").unlink()
    ran = started(task)
    settings = settings_of(ran)
    ok("a task from before starts as it did: the user's Claude folder, hooks and deny rules, whoever is signed in",
       "CLAUDE_CONFIG_DIR" not in ran["env"] and "Bash(x)" in settings["permissions"]["deny"]
       and settings["hooks"]["Stop"][-1] == {"hooks": []} and "claudeMdExcludes" not in settings)


def check_history(new: TaskRecord, old: TaskRecord) -> None:
    write_json(T / "projects/work/11111111.jsonl", {})
    ok("each task looks for its chats in its own folder only",
       launch_session.has_history(old, "11111111") and not launch_session.has_history(new, "11111111"))
    write_json(OWN / "projects/work/11111111.jsonl", {})
    ok("a new task's chat resumes from ai_sloth's folder", launch_session.has_history(new, "11111111"))


def trust_in_own_folder() -> bool | None:
    projects = read_json(OWN / ".claude.json").get("projects") or {}
    return (projects.get(WORK.as_posix()) or {}).get("hasTrustDialogAccepted")


def check_trust() -> None:
    ok("a folder the user never trusted is not marked trusted, so Claude Code asks", trust_in_own_folder() is None)
    write_json(T / "claude/.claude.json", {"projects": {T.as_posix(): {"hasTrustDialogAccepted": True}}})
    state = read_json(OWN / ".claude.json") | {"userID": "kept"}
    write_json(OWN / ".claude.json", state)
    claude_folder.prepare(OWN, str(WORK))
    ok("a folder the user trusted, or one inside it, is trusted here too, and the rest of the file is kept",
       trust_in_own_folder() is True and read_json(OWN / ".claude.json")["userID"] == "kept")


def new_session_said(task: TaskRecord) -> str:
    with mock.patch("sys.stderr") as errors, mock.patch.object(helper_sessions, "launch"):
        try:
            helper_sessions.start_new(task, "sonnet", ["medium", "plan"])
        except SystemExit:
            return "".join(str(call.args[0]) for call in errors.write.call_args_list)
    return ""


def check_first_start(task: TaskRecord) -> None:
    (T / "signed-in").write_text("")
    before = task.read()
    said = new_session_said(task)
    ok("a session in a folder the user never trusted is refused before it starts, naming the folder",
       claude_folder.UNTRUSTED + str(WORK) in said and task.read() == before)
    write_json(OWN / ".claude.json", read_json(OWN / ".claude.json") | {"userID": "kept"})
    claude_folder.trust(OWN, WORK)
    ok("after the user's yes it starts, and the rest of the file is kept",
       new_session_said(task) == "" and len(task.read()["agents"]) == len(before["agents"]) + 1 and read_json(OWN / ".claude.json")["userID"] == "kept")
    state = read_json(OWN / ".claude.json")
    del state["projects"][WORK.as_posix()]
    write_json(OWN / ".claude.json", state)


def check_model_check(new: TaskRecord, old: TaskRecord) -> None:
    with mock.patch.object(model_checks, "check_command", return_value=CLAUDE):
        model_checks.ask_model(new, "p", "m")
        model_checks.ask_model(old, "p", "m")
    folders = [json.loads(line)["folder"] for line in (T / "asked.jsonl").read_text().splitlines()[-2:]]
    ok("ai_sloth's short checks use the same Claude folder as their task", folders == [str(OWN), None])


def check_unreadable_account() -> None:
    (T / "silent.py").write_text("print('no such command')")
    with mock.patch.object(claude_program, "claude_words", return_value=[sys.executable, str(T / "silent.py")]):
        try:
            said = str(claude_folder.account(OWN))
        except ValueError as e:
            said = str(e)
    ok("a Claude Code that cannot say who is signed in is reported in words", "did not say who is signed in" in said)


WORK.mkdir()
write_json(T / "user.json", {"hooks": {"Stop": [{"hooks": []}]}, "permissions": {"deny": ["Bash(x)"]}})
with mock.patch.object(launch_session, "claude_words", return_value=["claude"]), \
        mock.patch.object(claude_program, "claude_words", return_value=CLAUDE):
    NEW, OLD = new_task(), old_task()
    check_signed_out(NEW)
    check_new_task(NEW)
    check_old_task(OLD)
    check_history(NEW, OLD)
    check_first_start(NEW)
    check_trust()
    check_model_check(NEW, OLD)
    check_unreadable_account()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
