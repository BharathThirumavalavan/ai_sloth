#!/usr/bin/env python3
import json
import os
import subprocess
import sys
from pathlib import Path

import notepad_mcp
import steps
import system

USAGE = """user_skills.py check <group folder> <step session> <step id>

The user skill check at step start: each of the step file's user_skills is looked up in the user's own Claude Code
(~/.claude/skills and installed plugins). A skill that is there is linked, not copied, into the step session's own
plugin folder, which is printed; one that is missing puts up a card: Retry, or Continue without it."""
PLUGIN_NAME = "user"
OPTIONS = ["Retry", "Continue without it"]
RESTART = ["Restart", "Not now"]
GROUP_COMMAND = Path(__file__).resolve().parent / "group.py"


def claude_home() -> Path:
    return Path(os.environ.get("AI_SLOTH_CLAUDE_HOME", "~/.claude")).expanduser()


def plugin_folders() -> list:
    try:
        found = json.loads((claude_home() / "plugins" / "installed_plugins.json").read_text(encoding="utf-8")).get("plugins") or {}
    except FileNotFoundError:
        return []
    return [(key.split("@")[0], Path(entry["installPath"])) for key, entries in found.items() for entry in entries]


def find(name: str) -> Path | None:
    plugin, _, skill = name.rpartition(":")
    own = claude_home() / "skills" / skill
    places = ([] if plugin else [own]) + [p / "skills" / skill for n, p in plugin_folders() if plugin in ("", n)]
    return next((p for p in places if (p / "SKILL.md").is_file()), None)


def pointer_folder(g: Path, role: str) -> Path:
    folder = Path(g) / "prompts" / f"user-skills-{role}"
    (folder / ".claude-plugin").mkdir(parents=True, exist_ok=True)
    (folder / "skills").mkdir(exist_ok=True)
    manifest = folder / ".claude-plugin" / "plugin.json"
    if not manifest.is_file():
        about = {"name": PLUGIN_NAME, "description": "The user's own skills this step uses, linked from Claude Code"}
        manifest.write_text(json.dumps(about, indent=2) + "\n", encoding="utf-8", newline="\n")
    return folder


def link(g: Path, role: str, name: str, found: Path) -> None:
    pointer = pointer_folder(g, role) / "skills" / name.rpartition(":")[2]
    if not system.is_folder_link(pointer):
        system.link_folder(found, pointer)


def ask_to_install(g: Path, role: str, step_id: str, name: str) -> str:
    body = {"skill": name, "step_id": step_id, "session": role}
    title = f"The {step_id} step uses your skill {name}, which is not installed in your Claude Code"
    context = {"about": f"Your skill {name}, looked for in ~/.claude/skills and your installed plugins",
               "why": f"The {step_id} step's file lists it, and the step loads it only from your Claude Code",
               "changes": ["ai_sloth looks again and links the skill for this step if it is there now", f"The {step_id} step goes on without it"]}
    return notepad_mcp.put_card(Path(g), role, "user_skill", title, body, OPTIONS, OPTIONS[0], context=context)[1]


def check(g: Path, role: str, step_id: str) -> list:
    pointer_folder(g, role)
    said = []
    for name in (steps.load()[0].get(step_id) or {}).get("user_skills") or []:
        found = find(name)
        if found:
            link(g, role, name, found)
            said.append(f"{name}: loaded for this step from {found}")
        else:
            said.append(f"{name}: missing. {ask_to_install(g, role, step_id, name)}")
    return said


def answer(g: Path, body: dict, option: int) -> tuple:
    if option != 1:
        return True, f"The {body['step_id']} step goes on without {body['skill']}."
    found = find(body["skill"])
    if not found:
        return False, f"{body['skill']} is still not in ~/.claude/skills or a plugin: install it, then Retry."
    link(g, body["session"], body["skill"], found)
    return True, f"{body['skill']} is linked for the {body['step_id']} step. Restart this step to use the skill."


def ask_restart(g: Path, body: dict) -> str:
    title = f"Restart this step to use the skill {body['skill']}"
    context = {"about": f"The {body['step_id']} step's session, which has {body['skill']} linked now",
               "why": "A session loads its skills only when it starts",
               "changes": [f"The {body['step_id']} step's session starts again, with the skill", "The step goes on without the skill until it restarts"]}
    return notepad_mcp.put_card(Path(g), body["session"], "user_skill_restart", title, body, RESTART, RESTART[0], context=context)[1]


def answer_restart(g: Path, body: dict, option: int) -> tuple:
    if option != 1:
        return True, f"The {body['step_id']} step goes on without {body['skill']} until it restarts."
    done = subprocess.run(system.script_command(GROUP_COMMAND, "restart", Path(g).name, body["session"]),
                          capture_output=True, encoding="utf-8", errors="replace", check=False,
                          env={**os.environ, "SHARED_SPACE_ROOT": str(Path(g).parent)})
    said = (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()
    return done.returncode == 0, said or f"The {body['step_id']} step could not be restarted."


def main(argv: list) -> int:
    if len(argv) != 4 or argv[0] != "check":
        print(USAGE, file=sys.stderr)
        return 2
    for line in check(Path(argv[1]), argv[2], argv[3]):
        print(line, file=sys.stderr)
    print(pointer_folder(Path(argv[1]), argv[2]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
