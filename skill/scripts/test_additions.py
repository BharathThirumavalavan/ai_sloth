#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"),
                  CLAUDE_USER_SETTINGS=str(T / "none.json"), SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_PY=sys.executable)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import additions
import launch_session
import session_permissions
import settings
import skills
from task_record import TaskRecord

passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def new_task(name: str) -> TaskRecord:
    task = TaskRecord(name)
    (task.folder / "prompts").mkdir(parents=True)
    task.change(lambda record: record.update(
        front="ai_sloth", claude_folder=str(T / "config/claude"), cwd={"coordinator": str(T), "chat1": str(T), "chat2": str(T)},
        sessions={"chat1": "1", "chat2": "2"},
        agents={"chat1": {"helper": True, "step": "implement"}, "chat2": {"helper": True, "step": "review"}}))
    return task


def put_skill(group: Path | None, name: str, types: list[str]) -> None:
    folder = additions.plugin_ready(group) / "skills" / name
    folder.mkdir(parents=True)
    (folder / "SKILL.md").write_text(f"---\nname: {name}\ndescription: Does it.\n---\n")
    additions.change_record(group, "skills", name, {"types": types})


def server_names(task: TaskRecord, session: str) -> dict:
    words = launch_session.tool_server_words(task, session, {"mcp": {"mcpServers": {"preset": {"command": "preset"}}}})
    return json.loads(Path(words[1]).read_text(encoding="utf-8"))["mcpServers"]


def check_servers(task: TaskRecord, other: TaskRecord) -> None:
    g = task.folder
    ok("a task without additions gets the preset's servers and ai_sloth's own", list(server_names(task, "chat1")) == ["preset", "notepad"])
    for name in ("shared", "both", "preset", "notepad"):
        additions.save_server(None, name, {"command": f"global-{name}"})
    additions.save_server(g, "both", {"command": "task-both"})
    additions.save_server(g, "reviewer", {"command": "reviewer"})
    additions.change_record(g, "servers", "reviewer", {"types": ["review"]})
    got = server_names(task, "chat1")
    ok("the task's server wins over the global one, and the preset's over both", (got["both"]["command"], got["preset"]["command"]) == ("task-both", "preset"))
    ok("ai_sloth's own server cannot be replaced", got["notepad"]["command"] == sys.executable)
    ok("a server for one session type reaches only that type", "reviewer" not in got and "reviewer" in server_names(task, "chat2"))
    ok("a task's server stays in that task", server_names(other, "chat1")["both"]["command"] == "global-both" and "reviewer" not in server_names(other, "chat2"))
    additions.switch(g, "servers", "shared", False)
    ok("a task switches a global server off for itself only", "shared" not in server_names(task, "chat1") and "shared" in server_names(other, "chat1"))
    additions.switch(g, "servers", "shared", True)
    additions.save_server(g, "both", None)
    got = server_names(task, "chat1")
    ok("switching it on again and removing the task's own brings the global ones back", "shared" in got and got["both"]["command"] == "global-both")


def check_skills(task: TaskRecord, other: TaskRecord) -> None:
    put_skill(None, "everywhere", [])
    put_skill(None, "for-review", ["review"])
    put_skill(task.folder, "here", [])
    build, review = skills.overrides(task.folder, "chat1"), skills.overrides(task.folder, "chat2")
    ok("an added skill is on in every session type unless it is limited", "aisloth:everywhere" not in {*build, *review}
       and "aisloth:for-review" in build and "aisloth:for-review" not in review)
    words = launch_session.ai_sloth_words(task, "chat1")
    ok("a task's skill is loaded and on in that task only", "task:here" not in build and str(additions.plugin(task.folder)) in words
       and str(additions.plugin(task.folder)) not in launch_session.ai_sloth_words(other, "chat1"))
    additions.switch(task.folder, "skills", "aisloth:everywhere", False)
    ok("a task switches a global skill off for itself only", "aisloth:everywhere" in skills.overrides(task.folder, "chat1")
       and "aisloth:everywhere" not in skills.overrides(other.folder, "chat1"))


def check_rules(task: TaskRecord, other: TaskRecord) -> None:
    additions.add_never(None, "Bash(rm -rf*)")
    additions.add_never(None, "Bash(rm -rf*)")
    additions.add_never(task.folder, "Bash(npm publish*)")
    parts = settings.parts(task.folder)
    denied, elsewhere = (json.loads(session_permissions.session_settings(t, "chat1", parts))["permissions"]["deny"] for t in (task, other))
    ok("rules under Never allow reach every session, a task's own rule only that task", denied.count("Bash(rm -rf*)") == 1
       and "Bash(npm publish*)" in denied and "Bash(rm -rf*)" in elsewhere and "Bash(npm publish*)" not in elsewhere)


def check_removal(task: TaskRecord) -> None:
    group = task.folder
    additions.save_server(None, "again", {"command": "one"})
    additions.switch(group, "servers", "again", False)
    additions.remove(group, "servers", "every", "again")
    additions.save_server(None, "again", {"command": "two"})
    ok("a server removed while off is on when it is added again", additions.find(group, "servers", "every", "again")["on"])
    additions.save_server(None, "again", {"command": "three"})
    kept = additions.plugin(None).parent / ".prev/servers/again.json"
    ok("a replaced server is kept aside", json.loads(kept.read_text())["again"] == {"command": "two"})
    for command in ("a", "b", "c"):
        additions.add_hook(None, "Stop", "", {"type": "command", "command": command})
    additions.drop_hook(None, "Stop: b")
    ok("removing one hook keeps the others", [e[2]["command"] for e in additions.hook_entries(additions.hooks_file(None))][-2:] == ["a", "c"])


def check_broken(task: TaskRecord) -> None:
    additions.record_file(task.folder).write_text("{broken")
    try:
        launch_session.tool_server_words(task, "chat1", {"mcp": {}})
        stopped = False
    except SystemExit:
        stopped = True
    ok("a file that cannot be read stops the start instead of dropping the additions", stopped)


first, second = new_task("sloth-a"), new_task("sloth-b")
check_servers(first, second)
check_skills(first, second)
check_rules(first, second)
check_removal(first)
check_broken(first)
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
