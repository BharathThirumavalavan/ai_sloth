#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import notepad_mcp
import skill_install
import steps
import system
import user_skills

T = Path(tempfile.mkdtemp())
HOME = T / "claude"
os.environ.update(AI_SLOTH_CLAUDE_HOME=str(HOME), PYTHONUTF8="1")
HERE = Path(__file__).resolve().parent
for part in ("steps", "schema"):
    shutil.copytree(HERE.parent / part, T / "root" / part)
steps.ROOT = T / "root"
RESEARCH = T / "root" / "steps" / "research.json"
RESEARCH.write_text(json.dumps({**json.loads(RESEARCH.read_text()), "user_skills": ["deep-research"]}))
G = T / "group"
G.mkdir()
failed = []
passed = []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def make_skill(folder: Path) -> Path:
    folder.mkdir(parents=True)
    (folder / "SKILL.md").write_text("---\nname: x\n---\n")
    return folder


def cards() -> list:
    return [json.loads(f.read_text()) for f in sorted((G / "ask-cards").glob("a*.json"))]


POINTER = G / "prompts" / "user-skills-step2" / "skills"

said = user_skills.check(G, "step2", "research")
ok("U1 a missing user skill puts up one card with Retry and Continue without it",
   len(cards()) == 1 and cards()[0]["kind"] == "user_skill" and cards()[0]["options"] == user_skills.OPTIONS
   and "deep-research: missing" in said[0])
ok("U2 the step's own plugin folder is made even then, empty", POINTER.is_dir() and not any(POINTER.iterdir()))
ok("U3 Retry while it is still missing keeps the card open",
   not notepad_mcp.answer_card(G, "a1", 1)[0] and cards()[0]["answer"] is None)
own = make_skill(HOME / "skills" / "deep-research")
done, said = notepad_mcp.answer_card(G, "a1", 1)
ok("U4 Retry after the user installed it links it for that step, not copied",
   done and system.is_folder_link(POINTER / "deep-research") and (POINTER / "deep-research").resolve() == own.resolve()
   and cards()[0]["answer"]["option"] == 1)
ok("U4b the running session needs a restart: a card says so, with Restart",
   said.endswith("Restart this step to use the skill.") and cards()[1]["kind"] == "user_skill_restart"
   and cards()[1]["options"] == user_skills.RESTART and cards()[1]["title"].startswith("Restart this step"))
FAKE_GROUP = T / "group.py"
FAKE_GROUP.write_text('import os, sys\nfrom pathlib import Path\n'
                      'Path(os.environ["SHARED_SPACE_ROOT"], "restarted").write_text(" ".join(sys.argv[1:]))\n'
                      'print("started step3 for step research")\n')
user_skills.GROUP_COMMAND = FAKE_GROUP
done, said = notepad_mcp.answer_card(G, "a2", 1)
ok("U4c Restart restarts that session through the engine's restart command",
   done and (T / "restarted").read_text().split() == ["restart", "group", "step2"] and said.startswith("started"))
user_skills.check(G, "step3", "research")
ok("U5 a skill that is there is linked at step start with no card",
   len(cards()) == 2 and system.is_folder_link(G / "prompts/user-skills-step3/skills/deep-research"))
ok("U6 a step with no user skills links nothing and asks nothing",
   user_skills.check(G, "step4", "plan") == [] and len(cards()) == 2)
shutil.rmtree(own)
plugin = make_skill(T / "cache" / "deep" / "1.0" / "skills" / "deep-research").parents[1]
(HOME / "plugins").mkdir(parents=True)
INSTALLED = {"plugins": {"deep@market": [{"installPath": str(plugin)}]}}
(HOME / "plugins" / "installed_plugins.json").write_text(json.dumps(INSTALLED))
ok("U7 a skill from an installed plugin is found, by its name or plugin:name",
   user_skills.find("deep-research") == plugin / "skills" / "deep-research"
   and user_skills.find("deep:deep-research") == plugin / "skills" / "deep-research"
   and user_skills.find("other:deep-research") is None)
(HOME / "plugins" / "installed_plugins.json").unlink()
user_skills.check(G, "step5", "research")
done, said = notepad_mcp.answer_card(G, "a3", 2)
ok("U8 Continue without it answers the card and links nothing",
   done and said.endswith("without deep-research.")
   and not (G / "prompts/user-skills-step5/skills/deep-research").exists())
out = subprocess.run([sys.executable, str(HERE / "user_skills.py"), "check", str(G), "step6", "research"],
                     capture_output=True, text=True, check=False,
                     env={**os.environ, "AI_SLOTH_STEPS_ROOT": str(T / "root")})
ok("U9 the command prints the plugin folder group.sh passes to the session",
   out.returncode == 0 and out.stdout.strip() == str(G / "prompts" / "user-skills-step6"))

done, said = skill_install.add_to_step("plan", "good-skill")
plan = json.loads((T / "root/steps/plan.json").read_text())
ok("A1 add-to-step puts an installed skill on the step file's skills list", done and plan["skills"][-1] == "good-skill")
ok("A2 adding it again changes nothing", skill_install.add_to_step("plan", "good-skill")[0]
   and json.loads((T / "root/steps/plan.json").read_text())["skills"].count("good-skill") == 1)
ok("A3 an unknown or unsafe step id is refused",
   not skill_install.add_to_step("../plan", "x")[0] and not skill_install.add_to_step("nope", "x")[0])
ok("A4 the name of a skill from a link or a folder",
   skill_install.name_of("https://github.com/o/r/tree/main/skills/Web-Skill") == "web-skill"
   and skill_install.name_of("/tmp/a/good-skill/") == "good-skill")

print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
