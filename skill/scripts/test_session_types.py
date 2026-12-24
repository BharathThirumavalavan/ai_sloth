#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

from stand_in_program import stand_in_program

T = Path(tempfile.mkdtemp()).resolve()
HERE = Path(__file__).resolve().parent
FAKE_TERMINAL = f"""import sys
with open({str(T / 'hc.log')!r}, "a", encoding="utf-8") as log:
    log.write(" ".join(sys.argv[1:]) + "\\n")
"""
(T / "hc.py").write_text(FAKE_TERMINAL)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), HC=str(T / "hc.py"), SHARED_SPACE_ROOT=str(T),
                  PATH=os.pathsep.join([str(T / "bin"), os.environ["PATH"]]))
(T / "bin").mkdir()
stand_in_program(T / "bin" / "claude", "#!/bin/sh\n")
sys.path.insert(0, str(HERE))
import cards
import system

passed, failed, last_said = 0, [], []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}\n     the last group.py command: {''.join(last_said)}")


W, G = T / "w", T / "sloth-st"
(W / "app").mkdir(parents=True)
G.mkdir()
subprocess.run(["git", "-C", str(W / "app"), "init", "-q"], check=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "preset": "low", "roles": ["coordinator"], "agents": {"coordinator": {"role": "solo"}},
                                          "cwd": {"coordinator": str(W), "builder": str(W), "tester": str(W)}, "sessions": {"coordinator": "x"}}))
CODE = W / "app" / "a.py"


def gs(*args: str) -> subprocess.CompletedProcess:
    done = subprocess.run(system.script_command(HERE / "group.py", args[0], G.name, *args[1:]), capture_output=True, encoding="utf-8", check=False)
    last_said[:] = [f"{' '.join(args)}: exit code {done.returncode}\n", done.stdout, done.stderr]
    return done


def start(*args):
    (T / "hc.log").write_text("")
    r = gs("helper", "new", *args)
    return r, (T / "hc.log").read_text(), json.loads((G / "group.json").read_text())["agents"]


NAMES = {t: json.loads((HERE.parent / "steps" / f"{t}.json").read_text())["names"] for t in ("plan", "implement", "normal")}
r, ran, agents = start("opus", "high", "plan")
prompt = (G / "prompts" / "chat1.md").read_text() if r.returncode == 0 else ""
label = agents.get("chat1", {}).get("label")
ok("T1 a Plan session starts as its own chat, named with one of the Plan type's names", r.returncode == 0 and r.stdout.strip() == "chat1"
   and label in NAMES["plan"] and {k: agents["chat1"].get(k) for k in ("step", "helper")} == {"step": "plan", "helper": True})
ok("T2 it runs with the Plan step's prompt and tools, and the guard knows it changes no code",
   "## Your step: Plan" in prompt and "--tools Read,Grep,Glob,Bash,Agent,Skill" in ran and "group.sh view" in ran)
ok("T3 it is told the user talks to it directly, and that it changes no code",
   "talks to you directly" in prompt and "You never change the project's code" in prompt and "When your step ends" not in prompt)
ok("T4 its first message says which session it is", f"You are chat1, the {label} session" in ran)
r, ran, agents = start("opus", "medium", "implement")
prompt = (G / "prompts" / "chat2.md").read_text() if r.returncode == 0 else ""
ok("T5 a Build session may change code after its card, and sends its plan with its own name",
   "group.sh build" in ran and "## Code changes: one card" in prompt and f"group.sh plan {G.name} notes/plan-chat2.md by:chat2" in prompt
   and "(rule " not in prompt.split("## Your session")[-1])
r, ran, agents = start("opus", "medium", "nope")
ok("T6 an unknown type is refused and starts nothing", r.returncode != 0 and "no session type 'nope'" in r.stderr and "chat3" not in agents)

ok("T6b a name the user typed wins over the picked one", gs("helper", "label", "chat1", "Plan").returncode == 0 and gs("helper", "label", "chat2", "Build").returncode == 0
   and [json.loads((G / "group.json").read_text())["agents"][n]["label"] for n in ("chat1", "chat2")] == ["Plan", "Build"])

plan_prompt, (r, ran, agents) = (G / "prompts" / "chat1.md").read_text(), start("sonnet", "low", "test")
ok("G1 a typed session waits for the goal from the Goal card, never asks it, proposes it when started from a file, and parks what is off it",
   "## Your goal first" in plan_prompt and "Never ask these yourself" in plan_prompt
   and f"group.sh goal {G.name} chat1 propose notes/goal-chat1.md" in plan_prompt and f"group.sh park {G.name} chat1" in plan_prompt
   and "Wait for the user's goal from the Goal card" in ran and "goal questions" not in ran)
ok("Q1 a typed session is told to ask together what it would ask together, on one card",
   "Ask together what you would ask together" in plan_prompt and "never one message per question" in plan_prompt)
(G / "notes").mkdir(exist_ok=True)
(G / "notes" / "goal-chat1.md").write_text("# Goal\n**By the end:** the reminder names the right technician\n**Not touching:** the email layout\n")
r = gs("goal", "chat1", "notes/goal-chat1.md")
ok("G2 a goal without checks is refused, saying what it needs, and nothing is saved",
   r.returncode != 0 and "**How we'll know:**" in r.stderr and "- [ ] <check>" in r.stderr and not (G / "docs" / "goals" / "chat1.md").exists())
(G / "notes" / "goal-chat1.md").write_text("# Goal\n**By the end:** the reminder names the right technician\n**How we'll know:**\n"
                                          "- [ ] the reminder test passes\n- [ ] the email shows Dana\n**Not touching:** the email layout\n")
r = gs("goal", "chat1", "propose", "notes/goal-chat1.md")
saved = G / "docs" / "goals" / "chat1.md"
ok("G2b a proposed goal fills the Goal card and is not saved as the goal until the user sends it",
   r.returncode == 0 and "Goal card" in r.stdout and (G / "notes" / "goal-proposed-chat1.md").read_text().startswith("**By the end:**") and not saved.exists())
(G / "docs" / "handoffs").mkdir(parents=True, exist_ok=True)
(G / "docs" / "handoffs" / "goal-chat1.md").write_text("**By the end:** an old copy filed under handoffs\n")
r = gs("goal", "chat1", "notes/goal-chat1.md")
ok("G3 a goal in the right shape is saved under docs/goals without a heading of its own; a copy filed under handoffs moves there",
   r.returncode == 0 and saved.read_text().startswith("**By the end:**") and "# Goal" not in saved.read_text()
   and not (G / "docs" / "handoffs" / "goal-chat1.md").exists())
r = gs("goal", "chat1", "tick", "2")
ok("G4 ticking a check marks only that check, its words unchanged", r.returncode == 0
   and [l for l in saved.read_text().splitlines() if l.startswith("- [")] == ["- [ ] the reminder test passes", "- [x] the email shows Dana"])
ok("G5 a check that is not there cannot be ticked", gs("goal", "chat1", "tick", "3").returncode != 0)
gs("goal", "chat1", "tick", "1", "npm test:\n 12 passed")
r = gs("goal", "chat1", "tick", "1", "npm test, 13 passed")
ok("G4b a tick keeps its proof on one line under the check; ticking again replaces it",
   r.returncode == 0 and saved.read_text().splitlines()[2:5] == ["- [x] the reminder test passes", "  Proof: npm test, 13 passed", "- [x] the email shows Dana"])
r1, r2 = gs("park", "chat1", "the retry  sends twice"), gs("park", "chat2", "lint is slow")
parked = (G / "docs" / "parked.md").read_text()
ok("G6 parking adds one line for the task, named for the session that parked it, in order",
   r1.returncode == 0 and r2.returncode == 0 and parked.startswith("# Parked\n") and parked.count("# Parked") == 1
   and parked.splitlines()[-2:] == [f"- {date.today()} · Plan: the retry sends twice", f"- {date.today()} · Build: lint is slow"])
ok("G7 an empty line or a session that is not there is refused", gs("park", "chat1", "  ").returncode != 0 and gs("park", "coordinator", "x").returncode != 0)
import task_docs
listed = {d["path"]: (d["kind"], d["title"], d["by"]) for d in task_docs.listing(G)}
ok("G8 the goal and the parked list are among the task's documents; the goal is filed as a goal, titled once with the session's name",
   "docs/parked.md" in listed and listed.get("docs/goals/chat1.md") == ("goal", "Goal: Plan", "agent:Plan"))
import parked as PK
items = PK.undecided(G)
ok("P1 each parked line is an undecided item: its line, date, the session type that parked it, and its words",
   [(i["by"], i["text"], i["at"]) for i in items] == [("Plan", "the retry sends twice", str(date.today())), ("Build", "lint is slow", str(date.today()))])
first = items[0]
ok("P2 a decision needs one of drop, session or task, and the item's own words", not PK.decide(G, first["n"], first["text"], "later")[0]
   and not PK.decide(G, first["n"], "other words", "drop")[0] and len(PK.undecided(G)) == 2)
ok("P3 dropping an item marks its line in the parked list, and it is not undecided any more",
   PK.decide(G, first["n"], first["text"], "drop")[0] and [i["text"] for i in PK.undecided(G)] == ["lint is slow"]
   and f"- ~~{date.today()} · Plan: the retry sends twice~~ dropped" in (G / "docs" / "parked.md").read_text())
ok("P4 an item decided once cannot be decided again", not PK.decide(G, first["n"], first["text"], "task")[0])
gs("park", "chat2", "the build cache")
ok("P5 a line parked after a decision is undecided; the decided line stays as it is",
   [i["text"] for i in PK.undecided(G)] == ["lint is slow", "the build cache"] and "~~" in (G / "docs" / "parked.md").read_text())
r, ran, agents = start("sonnet", "low", "plan", "", "", "the  retry\tsends twice")
ok("P6 a session started for a parked item keeps it as its goal text, and its first message gives it",
   r.returncode == 0 and agents[r.stdout.strip()].get("goal") == "the retry sends twice"
   and "The user started this session for: the retry sends twice" in ran)

ok("T7 a session whose type changes no code is refused, and told where the change goes", cards.code_refusal(G, CODE, "view") == cards.VIEW_ONLY)
ok("T8 a Build session's code is closed until its Code change approval is approved", cards.code_refusal(G, CODE, "build") == cards.PLAN_CLOSED)
(G / "plan.md").write_text("version: 1\n---\n**What I understood:** fix it\n| What changes | Why | Side effect |\n|---|---|---|\n| One fix | asked | none |\n")
c = cards.new(G, cards.plan_spec(G), by="chat2")
card = json.loads((G / "cards" / f"{c['id']}.v{c['version']}.json").read_text())
with open(G / "card-answers.jsonl", "a") as f:
    f.write(json.dumps({**{k: card[k] for k in ("id", "version", "hash", "kind")}, "choice": "approve", "text": "", "at": "2026-12-15T00:00:00Z", "by": "window"}) + "\n")
done = cards.do(G, c["id"])
ok("T9 approving it opens the code for that plan version", card.get("by") == "agent:chat2" and done[0]
   and "the code is open" in done[1] and cards.code_refusal(G, CODE, "build") is None and cards.code_refusal(G, CODE, "view") == cards.VIEW_ONLY)

import handoffs
h, _ = handoffs.headings()
first = h["file_sections"][0]["heading"]
a = {"sections": {x["heading"]: "None" for x in h["file_sections"]} | {first: "The plan is in notes/plan-chat1.md"}}
w1, w2 = handoffs.write(G, "chat1", a), handoffs.write(G, "chat1", a)
docs = [d for d in task_docs.listing(G) if d["path"] == "docs/handoffs/chat1.md"]
rows = [json.loads(x) for x in (G / "inbox.jsonl").read_text().splitlines() if json.loads(x).get("kind") == "handoff"]
ok("H1 a session's handoff is a task doc the user can edit, made once and then updated",
   w1[0] and w2[0] and len(docs) == 1 and docs[0]["indexed"] and docs[0]["kind"] == "handoff" and docs[0]["title"] == "Handoff from Plan")
ok("H2 each handoff puts a card in the chat that names the session and the doc", [(x["from"], x["label"], x["doc"]) for x in rows] == [("chat1", "Plan", docs[0]["slug"])] * 2)
HAND = str(G / "docs" / "handoffs" / "chat1.md")
(T / "hc.log").write_text("")
r = gs("helper", "handoff", "chat1")
ok("H3 Hand off asks the session to write its handoff now and keep working",
   r.returncode == 0 and "Hand off now: write your handoff file with handoff_write" in (T / "hc.log").read_text())
(T / "hc.log").write_text("")
r = gs("helper", "give", "chat2", HAND)
ok("H4 a handoff given to a running session asks it to read the file in full", r.returncode == 0 and f"Read this handoff in full: {HAND}" in (T / "hc.log").read_text())
ok("H5 giving a file that is not there is refused", gs("helper", "give", "chat2", str(G / "nope.md")).returncode != 0)
r, ran, agents = start("opus", "medium", "implement", HAND)
name = r.stdout.strip()
ok("H6 a new session starts from the handoff and reads it first", r.returncode == 0 and agents[name].get("after") == HAND and f"Read this file in full first; it is what the user brought into this session: {HAND}" in ran)
count = len(agents)
r, ran, agents = start("opus", "medium", "implement", str(G / "nope.md"))
ok("H7 a start file that is not there starts nothing", r.returncode != 0 and "not there" in r.stderr and len(agents) == count)

(T / "hc.py").write_text(FAKE_TERMINAL + 'sys.exit(sys.argv[1] == "get")\n')
r, ran, agents = start("opus", "medium", "implement")
plan_r, plan_ran, _ = start("opus", "medium", "plan")
ok("S1 a session starts with no Sloth session running", r.returncode == 0 and plan_r.returncode == 0 and "run --bg" in ran and "run --bg" in plan_ran)
ok("S2 no session's turn ends with the old deviation check", "deviation.py" not in ran and "deviation.py" not in plan_ran)

r, ran, agents = start("sonnet", "medium", "test", "", "on")
name = r.stdout.strip()
prompt = (G / "prompts" / f"{name}.md").read_text() if r.returncode == 0 else ""
ok("C1 May change code on a Test session: the task keeps it, and its guard, tools and prompt let it change code after the card",
   r.returncode == 0 and agents[name].get("code") is True and "group.sh build" in ran and "--tools Read,Grep,Glob,Bash,Skill,Edit,Write" in ran
   and "## Code changes: one card" in prompt)
r, ran, agents = start("opus", "medium", "implement", "", "off")
name = r.stdout.strip()
ok("C2 May change code off on a Build session: it changes no code",
   r.returncode == 0 and agents[name].get("code") is False and "group.sh view" in ran)
count = len(agents)
r, ran, agents = start("opus", "medium", "test", "", "maybe")
ok("C3 a switch that is not on or off starts nothing", r.returncode != 0 and "on or off" in r.stderr and len(agents) == count)
r, ran, agents = start("sonnet", "medium", "normal")
name = r.stdout.strip()
ok("C4 a Normal session has no fixed job, reads with every tool and changes no code unless switched on",
   r.returncode == 0 and agents[name].get("label") in NAMES["normal"] and "group.sh view" in ran and "WebSearch" in ran and "Edit" not in ran.split("--tools ")[-1].split()[0])
said = {}
for kind in ("normal", "plan", "implement", "review", "test", "identify"):
    for switch in ("on", "off"):
        r, ran, agents = start("sonnet", "medium", kind, "", switch)
        prompt = (G / "prompts" / f"{r.stdout.strip()}.md").read_text() if r.returncode == 0 else ""
        on = switch == "on"
        said[kind, switch] = (r.returncode == 0 and ("group.sh build" in ran) == on and ("group.sh view" in ran) == (not on)
                              and ("## Code changes: one card" in prompt) == on and ("You never change the project's code" in prompt) == (not on)
                              and "Do not change code" not in prompt and "may_change_code" not in prompt)
ok("C5 for every type, May change code alone decides what the first prompt says and what the guard allows",
   [k for k, good in said.items() if not good] == [])

builds = []
while len(builds) < 12 and not (builds and builds[-1].startswith("Build #2")):
    r, _, agents = start("opus", "medium", "implement")
    builds.append(agents[r.stdout.strip()]["label"])
labels = [a["label"] for a in agents.values() if a.get("helper")]
ok("N1 every session of the task has its own name: Build names come from its list until all are used, then Build #1, Build #2",
   len(labels) == len(set(labels)) and set(NAMES["implement"]) <= set(labels) and builds[-2:] == ["Build #1", "Build #2"])
named = gs("helper", "name", "brainstorm")
ok("N1b the name an unnamed session would get is asked of the same place; an unknown type is refused",
   named.returncode == 0 and named.stdout.strip() in json.loads((HERE.parent / "steps" / "brainstorm.json").read_text())["names"]
   and gs("helper", "name", "nope").returncode != 0)
r, _, agents = start("opus", "medium", "plan")
mine = r.stdout.strip()
r = gs("helper", "label", mine, "Build")
named = json.loads((G / "group.json").read_text())["agents"][mine]["label"]
ok("N2 a typed name that is taken gets the next number too", r.returncode == 0 and named.startswith("Build ") and named not in labels)
ok("N3 renaming a session to its own name keeps it", gs("helper", "label", mine, named).returncode == 0
   and json.loads((G / "group.json").read_text())["agents"][mine]["label"] == named)
gs("park", mine, "the retry for the second build")
gs("helper", "end", mine)
r, _, agents = start("opus", "medium", "implement")
ok("N4 a name whose session ended stays taken while its parked items are kept, so they never join a new session",
   agents[r.stdout.strip()]["label"] not in (named, *labels)
   and [i["by"] for i in PK.undecided(G) if i["text"] == "the retry for the second build"] == [named])

r, ran, agents = start("sonnet", "medium", "setup")
name = r.stdout.strip()
prompt = (G / "prompts" / f"{name}.md").read_text() if r.returncode == 0 else ""
ok("T5b a setup session opens by itself with what it can do, what the user does and where, and waits for no Goal card",
   "Before the user writes anything, run `setup_list`" in ran and "[Secrets](settings:secrets)" in ran and "not possible" in ran
   and "Wait for the user's goal" not in ran and "## Your goal first" not in prompt and "opens_with" not in prompt and "This type has no Goal card" in prompt)
(T / "hc.py").write_text(FAKE_TERMINAL + "if 'run' in sys.argv: sys.exit('no terminal today')\n")
kept = json.loads((G / "group.json").read_text())
before, was = set(kept["agents"]), {part: set(kept.get(part, {})) for part in ("cwd", "sessions", "models")}
r, ran, agents = start("opus", "high", "plan")
kept = json.loads((G / "group.json").read_text())
ok("T5b a session whose terminal does not start says why and leaves no stopped session behind", r.returncode != 0
   and "no terminal today" in r.stderr and set(agents) == before and not any(set(kept.get(part, {})) - was[part] for part in was))
(T / "hc.py").write_text(FAKE_TERMINAL)
print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
