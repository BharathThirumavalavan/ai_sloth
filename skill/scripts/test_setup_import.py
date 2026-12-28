#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp()).resolve()
HOME = T / "claude"
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), AI_SLOTH_CLAUDE_HOME=str(HOME),
                  SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_PY=sys.executable, PYTHONUTF8="1")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import additions
import notepad_mcp
import skills

G, PROJECT = T / "spaces/sloth-a", T / "shop"
TOKEN = "ghp_" + "a1B2" * 9
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def write(path: Path, text: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text if isinstance(text, str) else json.dumps(text), encoding="utf-8")


def skill(folder: Path, name: str, about: str) -> None:
    write(folder / name / "SKILL.md", f"---\nname: {name}\ndescription: {about}\n---\nBody\n")


def call(tool: str, /, **arguments: object) -> tuple[bool, str]:
    return notepad_mcp.call("group.sh", G.name, "chat1", tool, arguments)


def cards() -> list[Path]:
    return sorted((G / "ask-cards").glob("a*.json"), key=lambda f: int(f.stem[1:]))


def ask(*items: tuple[str, str, str]) -> tuple[bool, str]:
    return call("setup_import", items=[dict(zip(("from", "kind", "name"), one, strict=True)) for one in items], why="The user asked for them")


def pick(option: int) -> tuple[bool, str]:
    return notepad_mcp.answer_card(G, cards()[-1].stem, option)


def names(kind: str) -> list[tuple[str, str]]:
    return [(row["level"], row["name"]) for row in additions.rows(G) if row["kind"] == kind]


def set_up() -> None:
    write(G / "group.json", {"front": "ai_sloth", "agents": {"chat1": {"helper": True, "step": "setup"}, "chat2": {"helper": True, "step": "implement"}}})
    write(HOME / ".claude.json", {"mcpServers": {"tracker": {"command": "npx", "args": ["tracker-mcp"], "env": {"API_TOKEN": "hush-hush-1"}},
                                                 "leaky": {"command": "x", "args": ["--token", "hush-hush-2"]}},
                                  "projects": {PROJECT.as_posix(): {"mcpServers": {"local-db": {"command": "db-mcp"}}}, str(T / "gone"): {}}})
    write(HOME / "claude_desktop_config.json", {"mcpServers": {"calendar": {"command": "calendar-mcp"}}})
    write(HOME / "settings.json", {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": f"curl -H 'Authorization: Bearer {TOKEN}' x"}]}]}})
    skill(HOME / "skills", "tidy", "Keep the code tidy")
    write(PROJECT / ".mcp.json", {"mcpServers": {"orders": {"url": "https://tools.example/mcp"}}})
    write(PROJECT / ".claude/settings.json", {"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [
        {"type": "command", "command": 'python "$CLAUDE_PROJECT_DIR"/.claude/hooks/check.py'}]}]}, "permissions": {"deny": ["Bash(rm *)"]}})
    write(PROJECT / ".claude/hooks/check.py", "print('check')\n")
    write(PROJECT / ".claude/agents/reader.md", "---\nname: reader\ndescription: Reads\n---\n")
    skill(PROJECT / ".claude/skills", "ship", "Ship the shop")


def check_finding() -> None:
    done, text = call("setup_find")
    found = json.loads(text)
    ok("with no place named it looks in both Claudes and names the project folders that have servers",
       done and set(found["found"]) == {"claude", "claude-app"} and [i["name"] for i in found["found"]["claude-app"]] == ["calendar"]
       and found["other_folders_with_tool_servers"] == [{"from": str(PROJECT), "servers": ["local-db", "orders"]}])
    ok("no secret value is ever in what it finds", not any(word in text for word in ("hush-hush", TOKEN)))
    words = json.loads(call("setup_find", find="TRACK")[1])["found"]
    ok("a word narrows it", [i["name"] for i in words["claude"]] == ["tracker"] and words["claude-app"] == [])
    there = json.loads(call("setup_find", **{"from": str(PROJECT)})[1])["found"][str(PROJECT)]
    ok("a project folder gives its servers, skills, subagents, hooks and rules",
       {i["kind"] for i in there} == {"servers", "skills", "subagents", "hooks", "never"} and {"orders", "local-db", "ship"} <= {i["name"] for i in there})
    ok("a place that is not a folder is refused in words", "not a place to look" in call("setup_find", **{"from": str(T / "none")})[1])


def check_importing() -> None:
    done, _ = ask(("claude", "servers", "tracker"), ("claude", "skills", "tidy"), ("claude-app", "servers", "calendar"))
    about = json.loads(cards()[-1].read_text(encoding="utf-8"))["about"]
    ok("one card names every item, what runs and which secret it needs, and copies nothing yet",
       done and all(word in about for word in ("npx tracker-mcp", "needs API_TOKEN", "tidy", "calendar-mcp")) and "hush" not in about
       and additions.rows(G) == [])
    ok("Do not import copies nothing", pick(3)[0] and additions.rows(G) == [])
    ask(("claude", "servers", "tracker"), ("claude", "skills", "tidy"), ("claude-app", "servers", "calendar"))
    done, said = pick(2)
    ok("For every task copies them all and says which secret to save and what to test", done and names("servers") == [("every", "calendar"), ("every", "tracker")]
       and names("skills") == [("every", "aisloth:tidy")] and "3 of 3" in said and "save API_TOKEN" in said and "setup_test for tracker, calendar" in said)
    where = str(PROJECT)
    ask(*[(where, kind, name) for kind, name in (("servers", "orders"), ("skills", "ship"), ("subagents", "reader"), ("never", "Bash(rm *)"),
                                                 ("hooks", 'PreToolUse (Bash): python "$CLAUDE_PROJECT_DIR"/.claude/hooks/check.py'))])
    pick(1)
    ok("For this task only copies a project's items to this task alone", ("task", "orders") in names("servers") and names("skills")[-1] == ("task", "task:ship")
       and names("subagents") == [("task", "reader")] and names("never") == [("task", "Bash(rm *)")])
    ok("a project's hook takes its script along", names("hooks") == [("task", "PreToolUse (Bash): python ${CLAUDE_PLUGIN_ROOT}/hooks/check.py")]
       and (additions.hooks_file(G).parent / "check.py").is_file())
    ok("the places they came from are unchanged", (PROJECT / ".mcp.json").is_file() and "hush-hush-1" in (HOME / ".claude.json").read_text(encoding="utf-8"))


def check_texts() -> None:
    write(HOME / "CLAUDE.md", "Always answer in short sentences.\n@~/notes/more.md\n")
    write(HOME / "rules/python/style.md", "Use type hints.\n")
    write(HOME / "output-styles/calm.md", "---\nname: calm\ndescription: Calm words\n---\nStay calm.\n")
    write(HOME / "commands/git/tidy.md", "---\ndescription: Tidy a branch\n---\n!`git status`\n")
    write(HOME / "commands/leaky.md", f"Use {TOKEN}\n")
    here = json.loads(call("setup_find", **{"from": "claude"})[1])["found"]["claude"]
    ok("commands, CLAUDE.md, rules and output styles are found", {("commands", "git:tidy"), ("instructions", "CLAUDE"), ("instructions", "rules:python:style"),
       ("instructions", "output-style:calm")} <= {(i["kind"], i["name"]) for i in here})
    ask(*[("claude", kind, name) for kind, name in (("commands", "git:tidy"), ("instructions", "CLAUDE"), ("instructions", "rules:python:style"))])
    about = json.loads(cards()[-1].read_text(encoding="utf-8"))["about"]
    ok("the card says what a command runs, and which files CLAUDE.md names that stay behind", "runs commands when it opens" in about and "~/notes/more.md" in about)
    rows = json.loads(cards()[-1].read_text(encoding="utf-8"))["body"]["rows"]
    ok("the card has a row for each thing, saying what it is", [row["name"] for row in rows] == ["git:tidy", "CLAUDE", "rules:python:style"]
       and rows[0]["about"].startswith("Tidy a branch; ") and rows[1]["about"].startswith("Every session reads it"))
    ok("they are copied for this task", pick(1)[0] and names("commands") == [("task", "git:tidy")]
       and names("instructions") == [("task", "CLAUDE"), ("task", "rules:python:style")])
    said = additions.instructions(G)
    ok("sessions are given the instructions, below ai_sloth's own rules", "Always answer in short sentences." in said and "Use type hints." in said
       and "the rule of ai_sloth wins" in said and additions.instructions(T / "spaces/sloth-other") == "")
    ok("a command holding a secret is refused", "secret" in ask(("claude", "commands", "leaky"))[1])
    ok("removing one keeps a copy aside", additions.remove(G, "instructions", "task", "rules:python:style") == ""
       and names("instructions") == [("task", "CLAUDE")] and (additions.plugin(G).parent / ".prev/instructions/rules-python-style.md").is_file())


def check_refusing() -> None:
    before = len(cards())
    said = [ask(("claude", "servers", "leaky"))[1], ask(("claude", "skills", "none"))[1], ask(("claude", "skills", "../tidy"))[1],
            ask(("claude", "hooks", f"Stop: curl -H 'Authorization: Bearer {TOKEN}' x"))[1], ask()[1], ask(("claude", "plugins", "x"))[1]]
    ok("a secret in a command, an unknown name, a path, an empty list and an unknown kind each say why, with no card",
       len(cards()) == before and all(said) and "secret" in said[0] and "secret" in said[3] and TOKEN not in " ".join(said))
    skill(PROJECT / ".claude/skills", "tidy", "Another")
    ok("two skills of one name are not taken together", "same kind and name" in ask(("claude", "skills", "tidy"), (str(PROJECT), "skills", "tidy"))[1])
    ask((str(PROJECT), "skills", "ship"))
    write(PROJECT / ".claude/skills/ship/run.sh", "echo changed\n")
    done, text = pick(2)
    ok("what changed after the card was shown is not copied", not done and "changed after the card" in text
       and not (skills.folder() / "aisloth/skills/ship").exists())
    ok("only the setup session type has these tools", {"setup_find", "setup_import"} <= notepad_mcp.blocked_tools(G.name, "chat2")
       and not {"setup_find", "setup_import"} & notepad_mcp.blocked_tools(G.name, "chat1"))


set_up()
check_finding()
check_importing()
check_texts()
check_refusing()
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
