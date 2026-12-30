#!/usr/bin/env python3
import json
import os
import re
import shutil
import sys

import system
from app_test_kit import (
    CONFIG,
    DESKTOP,
    GROUP_SH,
    NAMES,
    PLAIN,
    PLAIN_GROUP,
    PROJECTS,
    SCRIPTS,
    SECOND_GROUP,
    SECOND_WORK,
    SLOTH,
    SLOTH_GROUP,
    SLOTH_WORK,
    SPACES,
    T,
    app,
    args_of,
    case,
    drop_ai_sloth_mark,
    env_of,
    group,
    hook_commands,
    live,
    make_plain_task,
    missing,
    path_without,
    prompt_of,
    put_on_path,
    put_program,
    read,
    read_json,
    run,
    run_cases,
    said,
    settings_of,
    skip,
    start_three,
    write,
    write_json,
)

UUID = "[0-9a-f-]{36}"
CCS = """import sys
if sys.argv[1:3] == ["env", "claude"]:
    print('export ANTHROPIC_BASE_URL="http://127.0.0.1:8317"')
    print('export ANTHROPIC_AUTH_TOKEN="made-up-key"')
    print("export EVIL$(x)=1")
"""
ACTIVITY_EVENTS = ("PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "SubagentStop", "SessionEnd",
                   "PreToolUse")


def check_new_task() -> None:
    make_plain_task()
    with case("team: the task is made with no session running and no roles"):
        record = read_json(PLAIN_GROUP / "group.json")
        assert (record["front"], record["preset"], record["agents"], list(record["cwd"]), record["sessions"]) == (
            "ai_sloth", "house", {}, ["coordinator"], {})
        assert live() == []
        assert (PLAIN_GROUP / "notes").is_dir()
        assert (PLAIN_GROUP / "reports").is_dir()
    start_three(PLAIN)
    with case("helper new: each typed session starts on its own, named chat1, chat2, chat3, with its type, model and "
              "effort"):
        assert live() == ["tdemo-chat1", "tdemo-chat2", "tdemo-chat3"]
        agents = read_json(PLAIN_GROUP / "group.json")["agents"]
        for name, model, effort, step in (("chat1", "opus", "high", "plan"), ("chat2", "opus", "medium", "implement"),
                                          ("chat3", "sonnet", "medium", "test")):
            args = args_of(f"tdemo-{name}")
            after_id = args.index("--session-id") + 2
            assert "--no-parent" in args
            assert args[after_id:after_id + 4] == ["--model", model, "--effort", effort]
            assert agents[name]["step"] == step
    with case("no session may use the message tool or Claude Code's question tool: they answer in the chat"):
        for name in NAMES:
            assert {"SendMessage", "AskUserQuestion"} <= set(settings_of(f"tdemo-{name}")["permissions"]["deny"])
    with case("every session reports its activity on each tool call, each user message, the end of its turn, its "
              "agents' start and stop and its own end"):
        for name in NAMES:
            ending = f"activity.py hook {system.shell_path(PLAIN_GROUP)} {name}"
            assert [e for e in ACTIVITY_EVENTS
                    if not any(c.endswith(ending) for c in hook_commands(f"tdemo-{name}", e))] == []
    with case("the guard opens code only to a type that may change code: Build is build, Plan and Test view"):
        for name, kind in (("chat1", "view"), ("chat2", "build"), ("chat3", "view")):
            assert any(c.endswith(f"group.sh {kind}") for c in hook_commands(f"tdemo-{name}", "PreToolUse"))


def check_prompts() -> None:
    plan, build = prompt_of(PLAIN_GROUP, "chat1"), prompt_of(PLAIN_GROUP, "chat2")
    with case("a session's prompt is its type and the one card for code: Build gets the plan-card steps, the others "
              "never change code"):
        assert missing(build, "^## Your session", "^## Code changes: one card", "by:chat2") == []
        assert not re.search("^## Code changes", plan, re.MULTILINE)
        assert missing(plan, "You never change the project.s code") == []
        assert not re.search("coordinator|builder|tester", plan, re.IGNORECASE)
    with case("no prompt names Sense, init-task or its folders"):
        for name in NAMES:
            assert not re.search(r"init-task|Development/sense|ports\.env", prompt_of(PLAIN_GROUP, name), re.IGNORECASE)
    with case("every session's prompt carries the one definition of what needs a yes"):
        for name in NAMES:
            assert missing(prompt_of(PLAIN_GROUP, name), "^## What needs the user.s yes") == []
    with case("a session is told the easy-to-read reply rules: status lines, stage strip, capped tables, result "
              "headings, proof beside the claim, sparing bold, what was not checked in view, and a question card with "
              "no text repeating it"):
        assert missing(plan, ".Done: ., .Now: ., .Next: ., .Blocked: .", ".Not checked: ….", "never a progress bar",
                       "at most about 8 rows and 5 columns", "says the result, not the topic",
                       "before → after with both numbers", "next to the claim it proves",
                       "well under a third of the text", "did not check stays in\\s+view",
                       "At most one line of text above it, and nothing the card already says") == []
        assert "bold** the words that carry it" not in plan
    with case("every session gives the basic version first, and corrects a wrong idea before it answers or builds on it"):
        for name in NAMES:
            assert missing(prompt_of(PLAIN_GROUP, name), "Basic first, deeper by question", "`Gap: You think …`",
                           "never answer it or build on it", "^#### Showing a gap", "`post` skill", "`plain-read` skill") == []
    with case("a session is told once what a chat message can hold (checklist, chart, links, sources)"):
        assert len(re.findall("^### What a chat message can hold", plan, re.MULTILINE)) == 1
        assert len(re.findall("^## Writing to the user in the chat", plan, re.MULTILINE)) == 1
        assert missing(plan, r"^\| Checklist \| ", r"^\| Chart \| ", r"^\| Building blocks \| ", r"^\| Link \| ", r"^\| Sources \| ") == []


def check_restarts() -> None:
    drop_ai_sloth_mark()
    for name in NAMES:
        group("restart", PLAIN, name)
    with case("the deny rules stay for every session: no commits or pushes"):
        for name in NAMES:
            denied = " ".join(settings_of(f"tdemo-{name}")["permissions"]["deny"])
            assert "git push" in denied
            assert "git commit" in denied
    session_id = read_json(PLAIN_GROUP / "group.json")["sessions"]["chat2"]
    write(PROJECTS / "p" / f"{session_id}.jsonl", "")
    group("restart", PLAIN, "chat2")
    with case("a resumed session keeps its history and gets no model or effort"):
        args = args_of("tdemo-chat2")
        assert args[args.index("--resume") + 1] == session_id
        assert not {"--model", "--effort", "--session-id"} & set(args)
    group("restart", PLAIN, "chat3", env={"CLAUDE_GROUP_MODEL_CHAT3": "haiku", "CLAUDE_GROUP_EFFORT_CHAT3": "high"})
    with case("CLAUDE_GROUP_MODEL_<SESSION> and CLAUDE_GROUP_EFFORT_<SESSION> change a new session"):
        assert "--model haiku --effort high " in " ".join(args_of("tdemo-chat3"))
    with case("restart: a name the task does not have is refused"):
        assert group("restart", PLAIN, "coordinator").returncode != 0
    group("restart", PLAIN, "chat3", env={"CLAUDECODE": "1", "CLAUDE_CODE_CHILD_SESSION": "1",
                                          "ANTHROPIC_BASE_URL": "http://parent"})
    child = env_of("tdemo-chat3")
    group("restart", PLAIN, "chat3", env={"ANTHROPIC_BASE_URL": "http://mine"})
    with case("started from inside a Claude Code session, a session gets none of its markers nor its API address; the "
              "user's own address stays"):
        assert "PATH" in child
        assert not {"CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "ANTHROPIC_BASE_URL"} & set(child)
        assert env_of("tdemo-chat3")["ANTHROPIC_BASE_URL"] == "http://mine"


def check_session_command() -> None:
    group("restart", PLAIN, "chat2")
    by_default = args_of("tdemo-chat2")
    with case("session command: by default a session starts with claude"):
        started = by_default[by_default.index("--cwd") + 2:]
        program = ["cmd", "/c", str(T / "path/claude.cmd").lower()] if system.WINDOWS else ["claude"]
        assert [word.lower() for word in started[:len(program)]] == program
        assert started[len(program):len(program) + 2] == ["--name", "chat2-tdemo"]
    write_json(CONFIG, {"preset": "house", "session_command": "ccs claude"})
    put_on_path(T / "ccs", "ccs", CCS)
    group("restart", PLAIN, "chat2", env={"PATH": os.pathsep.join([str(T / "ccs"), os.environ["PATH"]])})
    with case("session command: ccs claude chosen, the session starts as plain claude with the very same arguments, "
              "and ccs's proxy address and key reach it only through its environment"):
        environment = env_of("tdemo-chat2")
        assert args_of("tdemo-chat2") == by_default
        assert environment["ANTHROPIC_BASE_URL"] == "http://127.0.0.1:8317"
        assert environment["ANTHROPIC_AUTH_TOKEN"] == "made-up-key"
        assert "made-up-key" not in " ".join(by_default)
        assert not [name for name in environment if name.startswith("EVIL")]
    check_ccs_elsewhere(by_default)
    write_json(CONFIG, {"preset": "house"})
    group("restart", PLAIN, "chat2")
    with case("every session reaches its group folder through its settings, never --add-dir (a trust prompt)"):
        assert "--add-dir" not in args_of("tdemo-chat1")
        assert str(PLAIN_GROUP) in settings_of("tdemo-chat1")["permissions"]["additionalDirectories"]


def check_ccs_elsewhere(by_default: list[str]) -> None:
    without_ccs = path_without("ccs")
    from_nvm = ("session command: ccs not on PATH (the desktop icon), the newest ~/.nvm one gives the proxy values")
    if system.WINDOWS:
        skip(from_nvm, "~/.nvm is not used on Windows")
    else:
        for version, name in (("v9.1.0", "old"), ("v26.5.0", "newest")):
            for program in ("ccs", "node"):
                put_program(T / "nvm/.nvm/versions/node" / version / "bin" / program,
                            f'print("export ANTHROPIC_BASE_URL=http://nvm-{name}")\n')
        with case(from_nvm):
            home = {"HOME": str(T / "nvm"), "PATH": without_ccs}
            assert group("restart", PLAIN, "chat2", env=home).returncode == 0
            assert env_of("tdemo-chat2")["ANTHROPIC_BASE_URL"] == "http://nvm-newest"
            assert args_of("tdemo-chat2") == by_default
    before = env_of("tdemo-chat2")
    with case("session command: ccs claude chosen but ccs found nowhere, nothing starts and one line names the "
              "setting"):
        nowhere = {"HOME": str(T / "empty"), "USERPROFILE": str(T / "empty"), "PATH": without_ccs}
        done = group("restart", PLAIN, "chat2", env=nowhere)
        assert done.returncode != 0
        assert len(done.stderr.splitlines()) == 1
        assert '"Sessions start with" (Settings, Tasks) is ccs claude' in done.stderr
        assert env_of("tdemo-chat2") == before
    write_json(CONFIG, {"preset": "house", "session_command": "rm -rf ~"})
    with case("session command: any other value is refused, in one line naming the setting, and nothing starts"):
        done = group("restart", PLAIN, "chat2")
        assert done.returncode != 0
        assert len(done.stderr.splitlines()) == 1
        assert "(Sessions start with) is claude or ccs claude" in done.stderr
        assert env_of("tdemo-chat2") == before


def check_start() -> None:
    started = app("start", "pla-2154-fix", cwd=SLOTH_WORK)
    with case("ai_sloth start <id>: the task is made for the folder you are in, with no session running"):
        assert (f"started pla-2154-fix in {SLOTH_WORK} (preset house); start its sessions from + in the window"
                in started.stdout), said(started)
        assert not [name for name in live() if name.startswith(SLOTH)]
        record = read_json(SLOTH_GROUP / "group.json")
        assert (record["front"], record["agents"], record["cwd"]["coordinator"]) == ("ai_sloth", {}, str(SLOTH_WORK))
        assert [f.name for f in SLOTH_WORK.iterdir()] == ["api"]
    start_three(SLOTH)
    prompts = {name: prompt_of(SLOTH_GROUP, name) for name in NAMES}
    with case("every ai_sloth session's instructions open with the fixed environment part: its name, its folder, the "
              "notepad tools, loading secrets and that they survive restarts"):
        for name, text in prompts.items():
            assert text.splitlines()[0] == ("## Your environment (set by ai_sloth; settings and presets do not change "
                                            "this part)")
            assert missing(text, rf"You are the session named {name} of an ai_sloth task \({SLOTH}\), one of these "
                                 "sessions: chat1", "mcp__notepad__use_secret", "mcp__notepad__open_terminal",
                           "mcp__notepad__write", "stay saved through every restart",
                           "Nothing outside the task.s folders, the group folder and the temp folder is changed",
                           "--mermaid <file>") == []
        assert "Your environment" not in prompt_of(PLAIN_GROUP, "chat2")
    with case("ai_sloth sessions are told to use the task's secrets with use_secret, never by loading them"):
        assert "mcp__notepad__use_secret" in prompts["chat2"]
        assert f"source {system.shell_path(SLOTH_GROUP)}/secrets.sh" not in prompts["chat2"]
        assert "ai_sloth secrets pla-2154-fix" in prompts["chat3"]
        assert "ai_sloth start [id] [folder]" in prompts["chat1"]
        assert "secrets.sh" not in [f.name for f in SLOTH_GROUP.iterdir()]
    with case("the window guide is in every ai_sloth session's instructions once, with its task, name and folder "
              "filled in"):
        for name, text in prompts.items():
            assert len(re.findall("^## The ai_sloth window", text, re.MULTILINE)) == 1
            assert missing(text, rf"^\| Task \| {SLOTH} \|$", rf"^\| You \| {name} \|$") == []
            assert "{folder}" not in text


def check_open_and_refuse() -> None:
    before = live()
    here, named = app(".", cwd=SLOTH_WORK), app(str(SLOTH_WORK))
    with case("ai_sloth . and ai_sloth <folder> open the folder's start page, not the task there; nothing starts"):
        for done in (here, named):
            assert done.stdout == "window not opened (AI_SLOTH_NO_WINDOW)\n", said(done)
        assert live() == before
        assert [d.name for d in SPACES.glob("sloth-*")] == [SLOTH]
    second = app("start", "pla-9", str(SECOND_WORK))
    for effort, step in (("high", "plan"), ("medium", "implement")):
        group("helper", SECOND_GROUP.name, "new", "opus", effort, step)
    with case("ai_sloth start <id> <folder>: any id names the task"):
        assert f"started pla-9 in {SECOND_WORK}" in second.stdout, said(second)
        assert read_json(T / "hc/live/sloth-pla-9-chat2") == str(SECOND_WORK)
    with case("ai_sloth refuses an id already used for another folder, an id of more than 60 characters, a retired "
              "preset flag and a mistyped command; none starts anything"):
        used = app("start", "pla-9", str(SLOTH_WORK))
        assert used.returncode != 0
        assert f"already a task, for the folder {SECOND_WORK}" in used.stderr
        too_long = "an-id-that-is-far-too-long-to-be-anybodys-idea-of-a-short-name-x"
        assert app("start", too_long, str(SECOND_WORK)).returncode != 0
        assert app("start", "x", str(SECOND_WORK), "--low").returncode != 0
        mistyped = app("staus")
        assert mistyped.returncode != 0
        assert "unknown command" in mistyped.stderr
        assert app("member", "pla-9", "add", "x").returncode != 0
        assert len(list(SPACES.glob("sloth-*"))) == 2
    check_long_id()


def check_long_id() -> None:
    work, chosen = T / "work/long", "a-long-id-for-one-task"
    work.mkdir()
    started = app("start", chosen, str(work))
    with case("a long id works: the task keeps the id you chose, is found by it, and only its inside name is "
              "shortened"):
        [folder] = SPACES.glob("sloth-a-long-id-*")
        assert len(folder.name) <= 20
        assert read_json(folder / "group.json")["name"] == chosen
        assert f"started {chosen} in" in said(started)
        assert missing(app("status", chosen).stdout, f"Task *{chosen}", f"Folder *{re.escape(str(work))}") == []
        assert missing(app("ls").stdout, f"^{chosen} ") == []
    for folder in SPACES.glob("sloth-a-long-id-*"):
        shutil.rmtree(folder)


def check_running_task() -> None:
    with case("ai_sloth ls and status show each session, its name and the folder"):
        label = read_json(SECOND_GROUP / "group.json")["agents"]["chat2"]["label"]
        assert missing(app("ls").stdout, "^pla-2154-fix  *chat1: idle, chat2: idle, chat3: idle  *"
                       + re.escape(str(SLOTH_WORK)), "^pla-9 ") == []
        assert label in read_json(SCRIPTS.parent / "steps/implement.json")["names"]
        assert missing(app("status", cwd=SECOND_WORK).stdout,
                       f"^chat2  *{re.escape(label)}  *opus  *medium  *idle  *{UUID}") == []
    with case("ai_sloth logs and attach need the session's name; one the task does not have is refused"):
        assert app("logs", "pla-9", "chat1").stdout == "screen of sloth-pla-9-chat1\n"
        assert app("logs", "pla-9").returncode != 0
        assert app("attach", "pla-9", "coordinator").returncode != 0
    app("stop", cwd=SLOTH_WORK)
    with case("ai_sloth stop (no id: the task of this folder) stops its sessions and only those, and keeps them for "
              "resume"):
        assert not [name for name in live() if name.startswith(SLOTH)]
        assert "sloth-pla-9-chat2" in live()
        assert sorted(read_json(SLOTH_GROUP / "group.json")["agents"]) == list(NAMES)
        assert missing(app("ls").stdout, "^pla-2154-fix  *chat1: stopped, chat2: stopped, chat3: stopped") == []
    resumed = app("start", "pla-2154-fix", cwd=SLOTH_WORK)
    with case("ai_sloth start on a stopped task resumes its sessions with their own session ids"):
        assert "resumed pla-2154-fix" in resumed.stdout, said(resumed)
        ids = read_json(SLOTH_GROUP / "group.json")["sessions"]
        for name in NAMES:
            assert ids[name] in " ".join(args_of(f"{SLOTH}-{name}"))
    for name in ("chat1", "chat2"):
        run(system.script_command(T / "bin/hc.py", "kill", f"sloth-pla-9-{name}"))
    with case("ai_sloth resume <id> <session> brings back that session alone; a name the task does not have is "
              "refused"):
        assert app("resume", "pla-9", "chat1").returncode == 0
        assert "sloth-pla-9-chat1" in live()
        assert "sloth-pla-9-chat2" not in live()
        assert app("resume", "pla-9", "nobody").returncode != 0
        assert app("resume", "pla-9").returncode == 0
        assert "sloth-pla-9-chat2" in live()


def check_machine_and_settings() -> None:
    with case("a machine without Claude Code is told so in one plain line, and no task is left behind"):
        work = T / "work/no-claude"
        work.mkdir()
        done = app("start", "no-claude", str(work), "--preset", "default", env={"PATH": path_without("claude")})
        assert done.returncode != 0
        assert len(done.stderr.splitlines()) == 1, done.stderr
        assert missing(done.stderr, r"Claude Code \(the claude program\) is not installed here.*"
                                    "https://claude.com/claude-code, log in once") == []
        assert not (SPACES / "sloth-no-claude").exists()
    with case("settings: the module's own checks pass (presets, side bar, a broken file)"):
        done = run(system.script_command(SCRIPTS / "settings.py", "--selftest"))
        assert done.returncode == 0, said(done)
    with case("ai_sloth preset: lists the presets with their connections and the default marked"):
        assert missing(app("preset").stdout, "house", "default") == []


def check_model_switch() -> None:
    session_id = read_json(SLOTH_GROUP / "group.json")["sessions"]["chat3"]
    write(PROJECTS / "x" / f"{session_id}.jsonl", "")
    group("restart", SLOTH, "chat3", env={"CLAUDE_GROUP_MODEL_CHAT3": "haiku"})
    with case("model switch: a restart with a chosen model passes it to a session that has history, and records it"):
        args = args_of(f"{SLOTH}-chat3")
        assert "--resume" in args
        assert args[args.index("--model") + 1] == "haiku"
        assert read_json(SLOTH_GROUP / "group.json")["models"]["chat3"]["model"] == "haiku"
    shutil.rmtree(PROJECTS / "x")


def ask_tools(*requests: tuple[str, dict]) -> list[dict]:
    lines = [json.dumps({"jsonrpc": "2.0", "id": number, "method": method, "params": params})
             for number, (method, params) in enumerate(requests, 1)]
    lines.insert(1, '{"jsonrpc":"2.0","method":"notifications/initialized"}')
    server = system.script_command(SCRIPTS / "notepad_mcp.py", GROUP_SH, SLOTH, "chat2")
    done = run(server, stdin="\n".join(lines) + "\n")
    return [json.loads(line)["result"] for line in done.stdout.splitlines()]


def use_tool(name: str, **arguments: str) -> tuple[str, dict]:
    return "tools/call", {"name": name, "arguments": arguments}


def check_notepad_tools() -> None:
    with case("notepad tools: a session gets them at start, with leave to use them; they write an entry, change it "
              "and read it back; a wrong id is an error in words"):
        args, config = args_of(f"{SLOTH}-chat2"), SLOTH_GROUP / "prompts/mcp-chat2.json"
        place = args.index("--mcp-config")
        assert args[place + 1:place + 3] == [str(config), "--permission-mode"]
        assert "mcp__notepad" in settings_of(f"{SLOTH}-chat2")["permissions"]["allow"]
        assert read_json(config)["mcpServers"]["notepad"]["args"][-3:] == [GROUP_SH, SLOTH, "chat2"]
        hello, tools, written = ask_tools(
            ("initialize", {"protocolVersion": "2025-06-18"}), ("tools/list", {}),
            use_tool("write", title="Build report", text="# Build\nAll six cases pass."))
        assert (hello["protocolVersion"], hello["serverInfo"]["name"]) == ("2025-06-18", "notepad")
        assert {"read", "write", "edit", "send_message", "use_secret"} <= {tool["name"] for tool in tools["tools"]}
        document = re.search("[a-z0-9-]*$", written["content"][0]["text"])[0]
        changed, listed, wrong = ask_tools(
            use_tool("edit", id=document, text="# Build\nSeven cases pass."), use_tool("read"),
            use_tool("edit", id="n999", text="x"))
        assert changed["content"][0]["text"] == f"changed the task document {document}"
        assert "Seven cases pass" in listed["content"][0]["text"]
        assert wrong["isError"] is True
        assert "there is no task document" in wrong["content"][0]["text"]


def agents() -> dict:
    return read_json(SLOTH_GROUP / "group.json")["agents"]


def check_helpers() -> None:
    normal = read_json(SCRIPTS.parent / "steps/normal.json")["names"]
    new = said(group("helper", SLOTH, "new", "haiku", "medium", "normal"))
    with case("helper new: a typed session takes the next free name, one of its type's names, its model and effort, "
              "and a handoff file; an unknown type, model or effort is refused and nothing is saved"):
        assert new == "chat4\n"
        chat4 = agents()["chat4"]
        assert (chat4["step"], chat4["model"], chat4["effort"], chat4["helper"]) == ("normal", "haiku", "medium", True)
        assert chat4["label"] in normal
        assert "--model haiku --effort medium" in " ".join(args_of(f"{SLOTH}-chat4"))
        for wrong in (("haiku", "medium", "nosuchtype"), ("gpt", "medium", "plan"), ("haiku", "fast", "plan"),
                      ("haiku", "medium")):
            assert group("helper", SLOTH, "new", *wrong).returncode != 0
        assert sorted(agents()) == [*NAMES, "chat4"]
    with case("helper label: renames a session; an empty label picks one of its type's names"):
        group("helper", SLOTH, "label", "chat4", "Flaky build")
        assert agents()["chat4"]["label"] == "Flaky build"
        group("helper", SLOTH, "label", "chat4", " ")
        assert agents()["chat4"]["label"] in normal
    with case("helper end --handoff asks it to write its handoff and run the end command itself; it stays until then"):
        group("helper", SLOTH, "end", "chat4", "--handoff")
        assert missing(read(T / "hc/sent"), f"^{SLOTH}-chat4.*handoff_write.*end chat4") == []
        assert f"{SLOTH}-chat4" in live()
        assert agents()["chat4"]["ending"] is True
    with case("helper end stops it for good and keeps it on the board as ended, never restarted; a new session never "
              "takes an old one's name"):
        group("helper", SLOTH, "end", "chat4")
        next_one = said(group("helper", SLOTH, "new", "sonnet", "medium", "normal"))
        assert f"{SLOTH}-chat4" not in live()
        assert agents()["chat4"]["ended"]
        assert "ending" not in agents()["chat4"]
        assert "chat4" not in read_json(SLOTH_GROUP / "group.json")["sessions"]
        assert missing(said(group("restart", SLOTH, "chat4")), "no session named.*chat4") == []
        assert next_one == "chat5\n"


def check_change_folder() -> None:
    before, away = read_json(SLOTH_GROUP / "group.json"), T / "work/another"
    away.mkdir()
    with case("folder: a folder that does not exist, or not named in full, is refused and nothing changes"):
        for wrong in (str(T / "work/none"), "work/another"):
            assert missing(said(group("folder", SLOTH, wrong)), "not the full path of a folder that exists") == []
        assert read_json(SLOTH_GROUP / "group.json") == before
    group("restart", SLOTH, "chat1")
    done = group("folder", SLOTH, str(away))
    after = read_json(SLOTH_GROUP / "group.json")
    with case("folder: every session of the task moves, its running ones stop, and nothing else about it changes"):
        assert done.returncode == 0, said(done)
        assert after == {**before, "cwd": dict.fromkeys(before["cwd"], str(away))}
        assert not [name for name in live() if name.startswith(f"{SLOTH}-chat")]
    session_id = after["sessions"]["chat1"]
    write(PROJECTS / "p" / f"{session_id}.jsonl", "")
    group("restart", SLOTH, "chat1")
    with case("folder: a session comes back in the new folder with its history, and is told where it is"):
        args = args_of(f"{SLOTH}-chat1")
        assert args[args.index("--cwd") + 1] == str(away)
        assert args[args.index("--resume") + 1] == session_id
        assert f"Your folder (the code) is {system.shell_path(away)}." in " ".join(args)
    group("folder", SLOTH, next(iter(before["cwd"].values())))
    group("restart", SLOTH, "chat1")


def check_launchers() -> None:
    for name, launcher, args, direct in (
            ("launcher: group.sh gives what group.py gives", GROUP_SH, ("status", SLOTH), group),
            ("launcher: desktop/ai_sloth gives what cli.py gives", str(DESKTOP / "ai_sloth"), ("ls",), app)):
        if system.WINDOWS:
            skip(name, "it is a bash script")
            continue
        with case(name):
            done = run([launcher, *args])
            assert "chat1" in done.stdout, said(done)
            assert (done.stdout, done.returncode) == (direct(*args).stdout, 0)


if __name__ == "__main__":
    sys.exit(run_cases(check_new_task, check_prompts, check_restarts, check_session_command, check_start,
                       check_open_and_refuse, check_running_task, check_machine_and_settings, check_model_switch,
                       check_notepad_tools, check_helpers, check_change_folder, check_launchers))
