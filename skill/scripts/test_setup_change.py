#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"), AI_SLOTH_LINT_HOME=str(T / "lint"),
                  SHARED_SPACE_ROOT=str(T / "spaces"), AI_SLOTH_PY=sys.executable, PYTHONUTF8="1")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import lint_adapter
import notepad_mcp
import rules
import settings
import setup_change
import steps
import work_mode

G = T / "spaces/sloth-a"
G.mkdir(parents=True)
SHOP = T / "shop"
subprocess.run(["git", "init", "-q", str(SHOP)], check=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(SHOP)}, "agents": {
    "chat1": {"helper": True, "step": "setup"}, "chat2": {"helper": True, "step": "implement"}}}))
PADS = rules.folder()
PADS.mkdir(parents=True, exist_ok=True)
RULES = PADS / "Session rules.md"
RULES.write_text("# Session rules\n\n## Posting\n\n- Ask before posting to Slack or Linear.\n- Never add a sign-off.\n\n## Writing\n\n- Use plain words.\n", encoding="utf-8")
NEVER = "Never post a comment on a Linear PROD or CX issue."
ESLINT = {"javascript": {"linter": "eslint", "rule": "no-console"}}
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def ask(tool: str, /, chat: str = "chat1", **arguments: object) -> tuple[bool, str]:
    return notepad_mcp.call("group.sh", G.name, chat, tool, arguments)


def cards() -> list[Path]:
    return sorted((G / "ask-cards").glob("a*.json"), key=lambda f: int(f.stem[1:]))


def last_card() -> dict:
    return json.loads(cards()[-1].read_text(encoding="utf-8"))


def pick(option: int) -> tuple[bool, str]:
    return notepad_mcp.answer_card(G, last_card()["id"], option)


def change(what: str, name: str = "", **arguments: object) -> dict:
    done, said = ask("setup_change", what=what, name=name, why="The user asked for it", **arguments)
    if not done:
        raise AssertionError(said)
    return last_card()


def refused(what: str, name: str = "", **arguments: object) -> str:
    before = len(cards())
    done, said = ask("setup_change", what=what, name=name, why="x", **arguments)
    return said if not done and len(cards()) == before else ""


def marks(card: dict) -> list[tuple[str, str]]:
    return [(line["mark"], line["text"]) for line in card["body"]["lines"]]


def check_guideline() -> None:
    before = RULES.read_text(encoding="utf-8")
    add = {"old": "- Never add a sign-off.", "new": f"- Never add a sign-off.\n- {NEVER}"}
    card = change("guideline", "session rules", **add)
    ok("a new line's card names the place and shows the line above it and the new one", card["title"] == "Add a rule to Session rules"
       and marks(card) == [(" ", "Never add a sign-off."), ("+", NEVER)] and card["options"] == ["Add", "No"] and card["body"]["where"] == "Every task"
       and card["body"]["wider"] == "")
    ok("nothing is written before the answer, and No leaves the file as it was", RULES.read_text(encoding="utf-8") == before and pick(2)[0]
       and RULES.read_text(encoding="utf-8") == before)
    change("guideline", "Session rules", **add)
    done, said = pick(1)
    text = RULES.read_text(encoding="utf-8")
    ok("Add saves the line in its place and keeps the text before it as a copy", done and "Session rules is saved" in said
       and text.index("sign-off") < text.index(NEVER) < text.index("## Writing") and (PADS / "Session rules.md.prev").read_text(encoding="utf-8") == before)
    card = change("guideline", "Session rules", old=f"- {NEVER}", new="")
    ok("a removed line of Session rules says that sessions may do more", card["title"] == "Remove from Session rules" and card["options"][0] == "Remove"
       and ("-", NEVER) in marks(card) and "without asking you" in card["body"]["wider"])
    RULES.write_text(text + "- A line of the user's own.\n", encoding="utf-8")
    done, said = pick(1)
    ok("a file changed after the card was shown is not overwritten, and the session is told", done and "Nothing was changed" in said
       and RULES.read_text(encoding="utf-8") == text + "- A line of the user's own.\n")


def check_guideline_types() -> None:
    card = change("guideline", "Reviews", new="# Reviews\n\n- Read the whole change first.", types=["review"])
    ok("a new guideline is written on a yes, for the session types named", card["title"] == "Add the guideline Reviews" and pick(1)[0]
       and "Read the whole change first." in (PADS / "Reviews.md").read_text(encoding="utf-8") and rules.step_map()[0]["Reviews"] == ["review"])
    card = change("guideline", "Reviews", types=[])
    ok("which session types get a guideline can change alone", ("+", "Session types: every type") in marks(card) and pick(1)[0]
       and rules.step_map()[0].get("Reviews", []) == [])
    change("guideline", "Short code", new="- Q1 Short comments. `check: comment-lines 1`")
    pick(1)
    rules.set_level("Q1", "block")
    ok("losing a rule that blocks says so, for some session types or for all", "other types are no longer stopped when they break Q1"
       in change("guideline", "Short code", types=["review"])["body"]["wider"] and "no longer stopped when they break Q1"
       in change("guideline", "Short code", old=rules.text_of(setup_change.pad_named("Short code")).strip(), new="- Q2 Any comments.")["body"]["wider"])
    pick(2)
    done, said = ask("setup_read", what="guideline", name="reviews")
    ok("setup_read gives a guideline's text", done and "Read the whole change first." in json.loads(said)["text"])


def check_lint_rule() -> None:
    shipped = rules.lint_rules()[0]
    card = change("lint_rule", value={"words": "No console.log", "enforce": ESLINT})
    ok("a lint rule is added on a yes", card["title"] == "Add a lint rule" and pick(1)[0] and rules.lint_rules()[0][:-1] == shipped
       and rules.lint_rules()[0][-1]["words"] == "No console.log")
    new = rules.lint_rules()[0][-1]["id"]
    change("lint_rule", new, value={"level": "block"})
    pick(1)
    card = change("lint_rule", new, value={"level": "off"})
    ok("switching off a rule that blocks says so in one sentence", marks(card) == [("-", "Level: block"), ("+", "Level: off")]
       and card["body"]["wider"] == "Sessions are no longer stopped when they break this rule.")
    pick(1)
    ok("a rule that is off is kept and not checked", rules.lint_rules()[0][-1]["level"] == "off" and new not in [r["id"] for r in rules.rules_for(str(T), "javascript")])
    ok("a wrong rule is refused with the reason", "scope" in refused("lint_rule", value={"words": "x", "enforce": ESLINT, "scope": "cobol"}))
    change("lint_rule", new, action="remove")
    ok("Remove takes the rule away and leaves the others", pick(1)[0] and rules.lint_rules()[0] == shipped)


def check_session_type() -> None:
    card = change("session_type", "review", value={"custom_instruction": "Start with the tests."})
    ok("a session type's field changes and the rest stays", ("+", "Custom instruction: Start with the tests.") in marks(card) and pick(1)[0]
       and steps.offered()["review"]["custom_instruction"] == "Start with the tests." and bool(steps.offered()["review"]["goal"]))
    card = change("session_type", "review", value={"may_change_code": True})
    ok("a type that may now change code says so", card["body"]["wider"] == "Sessions of this type may now change code.")
    pick(2)
    change("session_type", "review", action="reset")
    ok("reset puts the shipped type back", pick(1)[0] and not steps.offered()["review"].get("custom_instruction"))
    ok("an unknown tool in a type is refused with its name", "no_such_tool" in refused("session_type", "review", value={"app_tools": ["no_such_tool"]}))


def check_settings() -> None:
    card = change("setting", "permissions", value={"push": "deny"})
    ok("a permission changes for every task", marks(card) == [("-", "A push: Asks you first"), ("+", "A push: Never allowed")] and pick(1)[0]
       and settings.overview()["permissions"]["push"] == "deny" and settings.overview()["permissions"]["commit"] == "ask")
    ok("asking again for what was never allowed says so", "a push" in change("setting", "permissions", value={"push": "ask"})["body"]["wider"])
    pick(2)
    change("setting", "profile", value={"about": "Writes tools"})
    ok("the profile keeps the fields that were not named", pick(1)[0] and settings.overview()["user"]["about"] == "Writes tools")
    card = change("setting", "connections", value={"docs": ["paper"]})
    ok("a new preset is saved with its tool servers", "paper" in card["body"]["wider"] and pick(1)[0] and settings.preset("docs")["connections"]["tools"] == ["paper"])
    card = change("setting", "working-mode", value="free")
    ok("a freer working mode names the project and says so, and is saved on a yes", card["body"]["where"] == "Every task in shop"
       and "without asking you" in card["body"]["wider"] and pick(1)[0] and work_mode.mode_of(G) == "free")
    card = change("setting", "built-in-lint", value={"shop": False})
    ok("ai_sloth's own lint rules can stop checking one repository", "no longer check shop" in card["body"]["wider"] and pick(1)[0]
       and lint_adapter.builtin_saved() == {lint_adapter.repo_key(SHOP): False})
    ok("a wrong value is refused with the reason", "colour is one of" in refused("setting", "colours", value={"primary": "blue"})
       and "No preset named" in refused("setting", "new-tasks-start-with", value="nope"))
    ok("an unknown setting is refused with the names there are", "working-mode" in refused("setting", "shortcuts", value="x"))
    done, said = ask("setup_read", what="setting")
    ok("setup_read gives every setting's value", done and set(json.loads(said)) == set(setup_change.SETTINGS))


def check_refusals() -> None:
    secret = "ghp_" + "abcdefghijklmnopqrstu"
    said = refused("guideline", "Session rules", new=f"- Use {secret}")
    ok("text that holds a secret is refused, without repeating it", "secret" in said and secret not in said)
    ok("text that is not there, no change and a missing guideline are refused", "is not in Session rules" in refused("guideline", "Session rules", old="nope", new="x")
       and "already so" in refused("guideline", "Session rules", old="- Use plain words.", new="- Use plain words.")
       and "no guideline called Nope" in refused("guideline", "Nope", old="a", new="b"))
    both = {"setup_read", "setup_change"}
    ok("only the setup session type has these tools", both <= notepad_mcp.blocked_tools(G.name, "chat2") and not both & notepad_mcp.blocked_tools(G.name, "chat1"))


if __name__ == "__main__":
    check_guideline()
    check_guideline_types()
    check_lint_rule()
    check_session_type()
    check_settings()
    check_refusals()
    print(f"\n{len(passed)} passed, {len(failed)} failed")
    sys.exit(bool(failed))
