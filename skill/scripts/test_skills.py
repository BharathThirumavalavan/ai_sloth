#!/usr/bin/env python3
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
HOME = T / "claude"
HERE = Path(__file__).resolve().parent
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "cfg/config.json"), AI_SLOTH_CLAUDE_HOME=str(HOME), PYTHONUTF8="1")
passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def put(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def skill(path, name, desc="Does a thing."):
    put(path / "SKILL.md", f"---\nname: {name}\ndescription: {desc}\n---\n# {name}\n")


def run(*args, stdin=None):
    r = subprocess.run([sys.executable, str(HERE / "skills.py"), *args], input=stdin, capture_output=True, text=True)
    return r.returncode, (json.loads(r.stdout) if r.stdout.strip().startswith(("{", "[")) else r.stdout)


def tree(root):
    return {str(f.relative_to(root)): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted(root.rglob("*")) if f.is_file()}


for n in ("coding-discipline", "graphify"):
    skill(HOME / "skills" / n, n)
put(HOME / "skills/coding-discipline/.env", "STAND_IN=1\n")
put(HOME / "skills/coding-discipline/credentials/stand-in.txt", "stand-in\n")
put(HOME / "skills/coding-discipline/scripts/run.sh", "echo run\n")
PS = HOME / "plugins/cache/pstack-claude/pstack/0.9.83"
put(PS / ".claude-plugin/plugin.json", '{"name": "pstack"}')
put(PS / "agents/poteto-agent.md", "agent")
put(PS / "hooks/hooks.json", "{}")
for n in ("how", "thermos", "swarm", "poteto-mode"):
    skill(PS / "skills" / n, n)
PT = HOME / "plugins/cache/ponytail/ponytail/5.2.0"
put(PT / "plugin.json", '{"name": "ponytail"}')
put(PT / "skills/plugin.json", "{}")
skill(PT / "skills/ponytail", "ponytail", ">\n  Lazy senior dev mode:\n  the smallest change.")
skill(PT / "skills/ponytail-gain", "ponytail-gain")
put(T / "cfg/config.json", "{}")
home_before = tree(HOME)
S = T / "cfg/skills"

ok("S0 nothing is copied from ~/.claude until it is asked for", [p["plugin"] for p in run("list")[1]["plugins"]] == ["aisloth"]
   and not list(S.glob("*/skills/*")) and run("import")[0] == 2)
run("import", "coding-discipline", "ponytail:ponytail", "pstack:how", "pstack:poteto-mode", "pstack:thermos")
code, ls = run("list")
got = {p["plugin"]: [s["name"] for s in p["skills"]] for p in ls["plugins"]}
ok("S1 import copies the named skills, one plugin folder each, the user's own first",
   code == 0 and list(got) == ["aisloth", "ponytail", "pstack"] and got == {"aisloth": ["coding-discipline"],"ponytail": ["ponytail"], "pstack": ["how", "poteto-mode", "thermos"]})
ok("S1b a plugin copy keeps its own files (manifest, agents, hooks, files beside its skills); the user's own folder is plugin aisloth",
   (S / "pstack/agents/poteto-agent.md").is_file() and (S / "pstack/hooks/hooks.json").is_file() and (S / "ponytail/skills/plugin.json").is_file()
   and json.loads((S / "aisloth/.claude-plugin/plugin.json").read_text())["name"] == "aisloth" and not (S / "pstack/skills/swarm").exists())
desc = next(s["description"] for p in ls["plugins"] for s in p["skills"] if s["full"] == "ponytail:ponytail")
ok("S1c a folded description is read whole", desc == "Lazy senior dev mode: the smallest change.")
ok("S1d a skill's own files come along; environment files and credential folders never do",
   (S / "aisloth/skills/coding-discipline/scripts/run.sh").is_file() and not (S / "aisloth/skills/coding-discipline/.env").exists() and not (S / "aisloth/skills/coding-discipline/credentials").exists())

code, first = run("import", "graphify", "pstack:swarm", "nothere")
before = tree(S)
code2, again = run("import", "graphify", "pstack:swarm")
ok("S4 import copies the listed skills and names the ones ~/.claude lacks", first["copied"] == ["aisloth:graphify", "pstack:swarm"] and first["missing"] == ["nothere"]
   and (S / "aisloth/skills/graphify/SKILL.md").is_file() and (S / "pstack/skills/swarm/SKILL.md").is_file())
ok("S5 import is idempotent: a second run copies nothing and changes no file", again["copied"] == [] and again["kept"] == ["aisloth:graphify", "pstack:swarm"]
   and tree(S) == before)
put(S / "pstack/skills/swarm/SKILL.md", "---\nname: swarm\ndescription: mine now\n---\n")
run("import", "pstack:swarm")
kept_edit = "mine now" in (S / "pstack/skills/swarm/SKILL.md").read_text()
code, rf = run("import", "--refresh", "pstack:swarm")
ok("S6 an edit survives a plain import; --refresh copies the installed version again and keeps the edited one out of the loaded folders",
   kept_edit and rf["copied"] == ["pstack:swarm"] and "mine now" not in (S / "pstack/skills/swarm/SKILL.md").read_text()
   and "mine now" in (S / ".prev/pstack/swarm/SKILL.md").read_text())
code, cand = run("import", "--list")
c = {x["name"]: x for x in cand}
ok("S7 import --list shows what ~/.claude has and which are here already",
   c["coding-discipline"]["skill"] == "aisloth:coding-discipline" and c["coding-discipline"]["here"]
   and not c["ponytail:ponytail-gain"]["here"] and c["graphify"]["here"])

code, made = run("new", "release-notes")
code, ls = run("list")
own = next(p for p in ls["plugins"] if p["plugin"] == "aisloth")
ok("S8 a new skill from the template appears in the list as aisloth:<name> with valid front matter",
   made["made"] == "aisloth:release-notes" and "release-notes" in [s["name"] for s in own["skills"]]
   and (S / "aisloth/skills/release-notes/SKILL.md").read_text().startswith("---\nname: release-notes\ndescription: "))
ok("S9 a second skill of that name or a bad name is refused", "already" in run("new", "release-notes")[1]["problems"][0] and run("new", "Bad Name")[0] == 1)
text = (S / "aisloth/skills/release-notes/SKILL.md").read_text()
ok("S10 save refuses a missing or wrong name and a missing description; the file stays",
   "front matter" in run("save", "aisloth:release-notes", stdin="# no front matter\n")[1]["problems"][0]
   and "must be release-notes" in run("save", "aisloth:release-notes", stdin="---\nname: other\ndescription: x\n---\n")[1]["problems"][0]
   and "description" in run("save", "aisloth:release-notes", stdin="---\nname: release-notes\n---\n")[1]["problems"][0]
   and (S / "aisloth/skills/release-notes/SKILL.md").read_text() == text)
code, sv = run("save", "aisloth:release-notes", stdin="---\nname: release-notes\ndescription: Write the notes.\n---\n# Notes\n")
ok("S11 a good save writes the text and keeps the old copy as SKILL.md.prev; read returns it", code == 0 and sv["saved"] == "aisloth:release-notes"
   and (S / "aisloth/skills/release-notes/SKILL.md.prev").read_text() == text and run("read", "aisloth:release-notes")[1]["text"].endswith("# Notes\n"))
ok("S12 a name outside the folder is refused", run("read", "aisloth:../../x")[0] == 1 and run("save", "../x", stdin="x")[0] == 1)

code, b = run("builtin")
ok("S15 Claude Code's bundled skills: on only where a session type names one", not {x["name"]: x["on"] for x in b}["dataviz"])
put(T / "g/group.json", json.dumps({"agents": {"chat1": {"helper": True, "step": "review"}, "chat2": {"helper": True}}}))
off = run("overrides", str(T / "g"), "chat1")[1]
ok("S15e a typed session keeps only its type's skills; every other skill is off",
   "ai-sloth:thermos" not in off and "ai-sloth:handoff" not in off and "ai-sloth:tdd" in off and "aisloth:coding-discipline" in off and "dataviz" in off)
off2 = run("overrides", str(T / "g"), "chat2")[1]
ok("S15c a session with no type keeps no skill", "aisloth:coding-discipline" in off2 and "dataviz" in off2 and "ai-sloth:handoff" in off2)
rows = {s["name"]: s for group in run("list")[1]["bundled"] for s in group["skills"]}
every_type = {t["name"] for s in rows.values() for t in s["types"]}
ok("S15f plain-read and post are on in every session, and their pages name every session type", "Normal" in every_type and all(
   f"ai-sloth:{n}" not in off and f"ai-sloth:{n}" not in off2 and {t["name"] for t in rows[n]["types"]} == every_type for n in ("plain-read", "post")))

code, rm = run("remove", "aisloth:coding-discipline")
ok("S16 remove takes a skill out of what sessions load and keeps it in .prev",
   not (S / "aisloth/skills/coding-discipline").exists() and (S / ".prev/aisloth/coding-discipline/SKILL.md").is_file()
   and rm == {"removed": "aisloth:coding-discipline"})
r = subprocess.run([sys.executable, str(HERE / "skills.py"), "dirs"], capture_output=True, text=True)
ok("S17 dirs names each plugin folder once, and never .prev", r.stdout.split() == [str(S / "aisloth"), str(S / "ponytail"), str(S / "pstack")])
ok("S18 ~/.claude is never changed", tree(HOME) == home_before)

print(f"test_skills: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
