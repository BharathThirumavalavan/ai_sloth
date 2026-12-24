#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"),
                  SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_PY=sys.executable, PYTHONUTF8="1")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import additions
import cards
import claude_program
import notepad_mcp
import server_check
import skills
import system

G = T / "spaces/sloth-a"
G.mkdir(parents=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {
    "chat1": {"helper": True, "step": "setup"}, "chat2": {"helper": True, "step": "implement"}}}))
CLAUDE = T / "claude.py"
CLAUDE.write_text(f"""import json, os, sys, time
with open({str(T / 'asked.jsonl')!r}, "a", encoding="utf-8") as out:
    out.write(json.dumps([sys.argv[1:], os.environ.get("CLAUDE_CONFIG_DIR")]) + "\\n")
if "--mcp-config" in sys.argv:
    servers = json.load(open(sys.argv[sys.argv.index("--mcp-config") + 1], encoding="utf-8"))["mcpServers"]
    status = open({str(T / 'status')!r}).read()
    if status == "silent":
        time.sleep(30)
    print(json.dumps({{"type": "system", "subtype": "init", "mcp_servers": [{{"name": n, "status": status}} for n in servers]}}), flush=True)
    time.sleep(30)
""")
WEB = {"url": "https://tools.example/mcp"}
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def call(tool: str, /, **arguments: object) -> tuple[bool, str]:
    return notepad_mcp.call("group.sh", G.name, "chat1", tool, arguments)


def last_card() -> dict:
    newest = max((G / "ask-cards").glob("a*.json"), key=lambda f: int(f.stem[1:]))
    return json.loads(newest.read_text(encoding="utf-8"))


def pick(option: int) -> tuple[bool, str]:
    return notepad_mcp.answer_card(G, last_card()["id"], option)


def names(kind: str) -> list[tuple[str, str]]:
    return [(row["level"], row["name"]) for row in additions.rows(G) if row["kind"] == kind]


def check_servers() -> None:
    done, _ = call("setup_add", kind="server", name="linear", server=WEB, why="Read issues")
    card = last_card()
    ok("a proposal shows the exact address and adds nothing before the answer", done and "https://tools.example/mcp" in card["about"]
       and "recommended" not in card and names("servers") == [])
    ok("For every task adds it for every task", pick(2)[0] and names("servers") == [("every", "linear")])
    call("setup_add", kind="server", name="smith", server={"command": "smith-mcp", "env": {"SMITH_TOKEN": "${SMITH_TOKEN}"}}, types=["review"], why="Ask it")
    card = last_card()
    ok("a card names each secret, saved or not, and the session types", "SMITH_TOKEN (not saved yet)" in card["about"] and "review" in card["about"])
    said = pick(1)[1]
    ok("For this task only adds it to this task, and says which secret to save", ("task", "smith") in names("servers") and "SMITH_TOKEN" in said
       and list(additions.servers(G, "implement")) == ["linear"] and list(additions.servers(G, "review")) == ["linear", "smith"])
    call("setup_add", kind="server", name="other", server=WEB, why="x")
    ok("Do not add it adds nothing", pick(3)[0] and ("task", "other") not in names("servers") and ("every", "other") not in names("servers"))


def check_refusals() -> None:
    before = len(list((G / "ask-cards").glob("a*.json")))
    bad = [{"url": "http://tools.example/mcp"}, {"url": "https://tools.example/mcp?token=abc123"}, {"url": "https://u:pw@tools.example/mcp"},
           {**WEB, "headers": {"Authorization": "Bearer abcdef"}}, {"command": "x", "env": {"API_KEY": "abc"}},
           {"command": "x", "args": ["--auth", "ghp_abcdefghijklmnopqrstu"]}, {"command": "x", **WEB}, {}, {**WEB, "headersHelper": "run me"}]
    said = [call("setup_add", kind="server", name="bad", server=server, why="x") for server in bad]
    ok("a plain web address, a pasted secret, an unclear entry and a hidden command are refused without a card",
       not any(done for done, _ in said) and len(list((G / "ask-cards").glob("a*.json"))) == before)
    ok("a refusal never repeats the secret", not any("ghp_abc" in words or "abcdef" in words for _, words in said))
    ok("ai_sloth's own server name and an unknown session type are refused", not call("setup_add", kind="server", name="notepad", server=WEB, why="x")[0]
       and not call("setup_add", kind="server", name="a", server=WEB, types=["nope"], why="x")[0])


def check_skill_and_hook() -> None:
    source = T / "mine/tidy"
    (source / "scripts").mkdir(parents=True)
    (source / "SKILL.md").write_text("---\nname: tidy\ndescription: Keeps it tidy.\n---\n")
    (source / "scripts/run.sh").write_text("echo run\n")
    call("setup_add", kind="skill", skill=str(source), why="Tidy code")
    first = last_card()
    ok("a skill's card says what it is and names each file a session could run", "Keeps it tidy." in first["about"] and "Files a session could run: scripts/run.sh" in first["about"])
    (source / "scripts/run.sh").write_text("echo changed\n")
    call("setup_add", kind="skill", skill=str(source), why="Tidy code")
    notepad_mcp.answer_card(G, first["id"], 2)
    kept = additions.plugin(None) / "skills/tidy/scripts/run.sh"
    ok("the files added are the ones that card showed", kept.read_text() == "echo run\n" and "aisloth:tidy" in additions.skills_on(G, "implement"))
    ok("declining the second leaves nothing behind", pick(3)[0] and not list((G / "setup/incoming").iterdir()) and ("task", "task:tidy") not in names("skills"))
    call("setup_add", kind="hook", hook={"event": "Stop", "command": "echo done"}, why="Tell me")
    ok("a hook's card shows its command", "echo done" in last_card()["about"] and pick(1)[0] and names("hooks") == [("task", "Stop: echo done")])


def check_testing() -> None:
    (T / "status").write_text("connected")
    said = {}
    with mock.patch.object(claude_program, "claude_words", return_value=[sys.executable, str(CLAUDE)]), \
            mock.patch.object(server_check, "LONGEST_CHECK", 3):
        for status in ("connected", "needs-auth", "failed", "silent"):
            (T / "status").write_text(status)
            said[status] = call("setup_test", name="linear")[1]
        asked = json.loads((T / "asked.jsonl").read_text().splitlines()[0])
        said["secret"], said["unknown"] = call("setup_test", name="smith")[1], call("setup_test", name="nope")
        gone = server_check.check(G, "gone", {"command": "no-such-program"})
        problem = server_check.ready_to_sign_in("linear", WEB)
    ok("a test says works, needs a sign-in, or failed", "linear works" in said["connected"] and "press Sign in" in said["needs-auth"] and "did not start" in said["failed"])
    ok("a server that never answers ends the test in words", "did not answer" in said["silent"])
    ok("a missing secret, a missing program and an unknown server are named without starting anything", "SMITH_TOKEN" in said["secret"]
       and gone["state"] == "program" and not said["unknown"][0])
    ok("the test runs in ai_sloth's own Claude folder, with that server only", asked[1] == str(T / "config/claude") and "--strict-mcp-config" in asked[0])
    last = [json.loads(line) for line in (T / "asked.jsonl").read_text().splitlines()][-1]
    ok("a sign-in registers the server in ai_sloth's own folder first", problem == "" and last[0][:5] == ["mcp", "add-json", "--scope", "user", "linear"]
       and last[1] == str(T / "config/claude"))


def check_removing() -> None:
    call("setup_remove", kind="servers", level="every", name="linear", why="Not used")
    ok("Keep it keeps it", pick(2)[0] and ("every", "linear") in names("servers"))
    for kind, level, name in (("servers", "every", "linear"), ("skills", "every", "aisloth:tidy"), ("hooks", "task", "Stop: echo done")):
        call("setup_remove", kind=kind, level=level, name=name, why="Not used")
        pick(1)
    ok("Remove it removes a server, a skill and a hook; the skill is kept aside", names("skills") == names("hooks") == [] and names("servers") == [("task", "smith")]
       and (skills.folder() / ".prev/aisloth/tidy/SKILL.md").is_file())


def check_who_may() -> None:
    ok("only the setup session type has these tools", {"setup_add", "setup_test"} <= notepad_mcp.blocked_tools(G.name, "chat2")
       and not {"setup_add", "setup_test"} & notepad_mcp.blocked_tools(G.name, "chat1"))
    places = [T / "config/mcp.json", T / "config/setup.json", T / "config/skills/aisloth/hooks/hooks.json", T / "config/claude/.claude.json",
              G / "setup/mcp.json", G / "setup/setup.json", G / "setup/skills/task/hooks/hooks.json"]
    refused = [cards.refuse(G, G.name, "group.sh", tool, given, str(T)) == cards.SETUP_WHY for path in places for tool, given in (
        ("Write", {"file_path": str(path), "content": "x"}), ("Bash", {"command": f"echo x > {system.shell_path(path)}"}))]
    ok("no session writes the setup files itself, by a tool or the shell", all(refused))


check_servers()
check_refusals()
check_skill_and_hook()
check_testing()
check_removing()
check_who_may()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
