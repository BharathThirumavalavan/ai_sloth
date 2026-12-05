#!/usr/bin/env python3
import importlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cards
import stages

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


W, G = T / "w", T / "sloth-s"
(W / "app").mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W), "builder": str(W)}}))
(G / "plan.md").write_text("version: 1\n---\n| What changes | Why | Side effect |\n|---|---|---|\n| Change a | asked | none |\n")
subprocess.run(["git", "-C", str(W / "app"), "init", "-q"], check=True)
CODE = W / "app" / "a.py"


def card(to, why="the agent's check passed", not_needed=None, frm=None, approve=True):
    exact = {"from": stages.load(G)["stage"] if frm is None else frm, "to": to, "why": why, **({"not_needed": not_needed} if not_needed is not None else {})}
    made = cards.new(G, {"type": "approval", "kind": "stage", "title": f"Move the task to stage {to}", "why": "The stage is finished",
                         "scope": "main issue", "what_will_happen": [f"The task moves to stage {to}"], "what_else_changes": [],
                         "after_approve_you_will_be_asked": [], "exact": exact})
    if made.get("problems"):
        return made, (False, " ".join(made["problems"]))
    c = json.loads((G / "cards" / f"{made['id']}.v1.json").read_text())
    if not approve:
        return made, c
    with open(G / "card-answers.jsonl", "a") as fh:
        fh.write(json.dumps({"id": c["id"], "version": 1, "hash": c["hash"], "choice": "approve", "at": "now"}) + "\n")
    return made, cards.do(G, c["id"])


ok("S1 a task without stage.json (a plain chat) has no step gate", stages.load(G) is None and stages.edit_refusal(G) is None)
s, _ = stages.start(G, "feature", "journey")
ok("S2 start: stage 1, nobody signed, nothing skipped", (s["stage"], s["signed"], s["skipped"], s["history"]) == (1, {"agent": None, "user": None}, [], []))
ok("S3 the status line names the stage and its sign-off", stages.line(s) == "Step 1 of 6: Brainstorm; agent sign-off: not yet")
r = cards.code_refusal(G, CODE, "builder") or ""
ok("S4 the builder may not edit code at stage 1; it hears the step's goal and that the user decides, never a bare no",
   "stage 1 (Brainstorm), whose goal is" in r and "the user decides" in r)
made, done = card(2)
ok("S5 moving on before the agent signs off is refused, and the stage stays", "has not signed off stage 1" in done[1] and stages.load(G)["stage"] == 1)
ok("S6 the agent's sign-off needs what it checked", not stages.sign(G, " ")[0] and stages.sign(G, "gaps listed, two questions answered")[0])
made, done = card(2, "gaps closed")
st = stages.load(G)
ok("S7 with both sign-offs the task moves on; the history keeps why, the card and the agent's words, and sign-offs clear",
   done[0] and st["stage"] == 2 and st["history"][-1]["why"] == "gaps closed" and st["history"][-1]["card"] == made["id"]
   and st["history"][-1]["agent"]["what"] == "gaps listed, two questions answered" and st["signed"]["agent"] is None)
stages.sign(G, "plan written")
made, done = card(4)
ok("S8 passing over a stage without the user's not needed is refused", "Stage 3 (Implement) is passed over" in done[1] and stages.load(G)["stage"] == 2)
made, done = card(3, "plan approved")
ok("S9 at stage 3 the builder's edit is judged by the approach cards again, not the stage", "stage" not in (cards.code_refusal(G, CODE, "builder") or "").split(":")[0]
   and "approach card" in (cards.code_refusal(G, CODE, "builder") or ""))
stages.sign(G, "step 1 built")
card(4, "built")
ok("S10 at stage 4 (Test) code edits are refused again", "stage 4 (Test)" in (cards.code_refusal(G, CODE, "builder") or ""))
made, done = card(3, "case 2 failed: the reminder names the owner")
st = stages.load(G)
ok("S11 a move back needs no sign-off; its reason is listed as work to pick up", done[0] and st["stage"] == 3
   and st["reopened"] == [{"stage": 3, "from": 4, "why": "case 2 failed: the reminder names the owner", "at": st["reopened"][0]["at"], "card": made["id"], "done": False}]
   and "1 reason to pick up" in stages.line(st))
stages.sign(G, "fixed and rebuilt")
card(4, "fixed")
ok("S12 moving on past that stage marks its reason done", stages.load(G)["reopened"][0]["done"] is True)
made, done = card(4, "again")
ok("S13 a move to the stage the task is at is refused", made.get("problems") and "already at stage 4" in done[1])
made, done = card(12, "too far")
ok("S14 a stage past the last is refused", "from 1 to 6" in done[1])
made, done = card(5, "   ")
ok("S15 a move with no reason is refused", not done[0])
made, done = card(6, "hotfix", not_needed=[2])
ok("S17 not needed may name only stages this move passes over", "names only the stages this move passes over" in done[1])
stages.sign(G, "tests pass")
made, done = card(6, "small change, reviewed in the pull request", not_needed=[5])
st = stages.load(G)
ok("S16 the user may mark the stages passed over not needed; each is kept with the card and why", done[0] and st["stage"] == 6
   and [(x["stage"], x["card"]) for x in st["skipped"]] == [(5, made["id"])])
G2 = T / "sloth-doc"
G2.mkdir()
s2, _ = stages.start(G2, "research", "journey")
ok("S19 a research task runs its own three steps", stages.line(s2).startswith("Step 1 of 3: Brainstorm") and stages.problems(s2, 1, 4, "x", []) == ["\"to\" is a stage from 1 to 3."])
ok("S20 a session may not write stage.json or its lock and temporary copies; a stage.json in the code is free", cards.kept(G / "stage.json", G)
   and cards.kept(G / ".stage.lock", G) and cards.kept(G / ".stage.abc123", G) and not cards.kept(W / "app" / "stage.json", G)
   and cards.shell_refusal(f"ln /tmp/x {G}/.stage.lock", "Bash", str(W), G, "builder"))
ok("S21 Approve always never answers a stage card", "stage" in cards.NEVER_ALWAYS)
cli = subprocess.run([sys.executable, str(HERE / "stages.py"), "show", str(G)], capture_output=True, text=True)
ok("S22 stages.py show prints the record, its step and its line", json.loads(cli.stdout)["line"].startswith("Step 6 of 6: Publish") and json.loads(cli.stdout)["step"] == "publish")

made, stale = card(5, "ship it", approve=False)
with open(G / "card-answers.jsonl", "a") as fh:
    fh.write(json.dumps({"id": stale["id"], "version": 1, "hash": stale["hash"], "choice": "approve", "at": "now"}) + "\n")
made2, done = card(4, "a check failed")
ok("S23 an approved card not acted on is refused once the task has moved: it names the stage it moves from", done[0]
   and "moves from stage 6, but the task is at stage 4" in cards.do(G, stale["id"])[1] and stages.load(G)["stage"] == 4)
made, done = card(5, "tests not needed for a text change", not_needed=[4])
ok("S18 the current stage itself may be marked not needed instead of the agent's sign-off", done[0] and stages.load(G)["stage"] == 5)
ok("S24 a not_needed that is not a list is refused in words, not a crash", any("stage card" in p for p in cards.problems(
    {"type": "approval", "kind": "stage", "exact": {"from": 5, "to": 6, "why": "x", "not_needed": 5}})))
(G / "stage.json").write_text("{not json")
ok("S25 a stage.json that cannot be read shuts the code gate rather than opening it", "cannot be read" in (cards.code_refusal(G, CODE, "builder") or "")
   and not stages.sign(G, "x")[0])
(G / ".stage.lock").unlink()
(G / ".stage.lock").symlink_to(CODE)
CODE.write_text("keep me\n")
try:
    with stages.locked(G):
        followed = True
except OSError:
    followed = False
ok("S26 the lock never follows a link: the linked file is left as it was", not followed and CODE.read_text() == "keep me\n")

import comments
G3 = T / "sloth-review"
G3.mkdir()
(G3 / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W), "builder": str(W)}}))
s3, _ = stages.start(G3, "feature", "journey")
stages.save(G3, {**s3, "stage": 5})
stages.sign(G3, "review done")
CODE.write_text("x = 1\n")
k, _ = comments.add(G3, "reviewer:thermos", "app/a.py", 1, "x is a poor name", severity="major")
ok("S27 Review does not move on while a blocking review comment is open, and says which", "k1" in " ".join(stages.problems(stages.load(G3), 5, 6, "reviewed", [], G3))
   and not stages.move(G3, 5, 6, "reviewed", "c1")[0])
comments.set_status(G3, "k1", "user", "resolved")
ok("S28 once the user ends it, Review moves on", stages.move(G3, 5, 6, "reviewed", "c1")[0] and stages.load(G3)["stage"] == 6)

G5 = T / "sloth-back"
G5.mkdir()
(G5 / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W), "builder": str(W)}}))
ok("S31 start records the flow and size; the same pair again changes nothing; another pair is refused in words",
   stages.start(G5, "bug", "journey")[0]["steps"][0] == "identify" and stages.start(G5, "bug", "journey")[1] is None
   and "already runs bug at size journey" in stages.start(G5, "feature", "breeze")[1] and stages.start(T / "x", "bug", "huge")[1].startswith("The Bug flow has no size huge"))
ok("S32 Back to Implement is offered only after a test or review", "after a failed test or review" in stages.back(G5, "implement", "x")[1])
stages.save(G5, {**stages.load(G5), "stage": 4})
ok("S33 back goes only to Implement or Plan behind the task, and says what failed", "implement, plan" in stages.back(G5, "identify", "x")[1]
   and not stages.back(G5, "implement", " ")[0])
ok("S34 the user's Back to Implement moves the task back, marked as the click, its reason kept as work to pick up",
   stages.back(G5, "implement", "case 2 failed")[0] and stages.load(G5)["stage"] == 3 and stages.load(G5)["history"][-1]["card"] == "back"
   and stages.load(G5)["reopened"][-1]["why"] == "case 2 failed" and stages.edit_refusal(G5) is None)
ok("S35 reached_at: the first step from the start, a later one from the history, one not reached is None",
   isinstance(stages.reached_at(G5, "identify"), str) and stages.reached_at(G5, "implement") == stages.load(G5)["history"][-1]["at"]
   and stages.reached_at(G5, "publish") is None)
R = importlib.import_module("group_read")
line = [{"name": "Identify", "when": "step:identify"}, {"name": "Implement", "when": "step:implement"}, {"name": "Publish", "when": "step:publish"}]
ok("S37 a step:<id> sign is the time the task reached that step, so the task bar moves past the first step",
   R.sign_time(G5, "step:implement") == stages.reached_at(G5, "implement") and R.sign_time(G5, "step:publish") is None
   and R.stage_of(G5, False, line) == 1)
ok("S38 the step's own name and may_change_code, for the step the task is at",
   stages.name(stages.load(G5)) == "Implement" and stages.may_change_code(stages.load(G5))
   and not stages.may_change_code({**stages.load(G5), "stage": 1}))
ok("S36 a session cannot pick the flow or click Back itself: it is told to recommend it to the user",
   "clicks in the window" in (cards.shell_refusal(f"{HERE}/group.sh back sloth-back implement x", "Bash", str(W), G5, "builder") or "")
   and "clicks in the window" in (cards.shell_refusal(f"{HERE}/group.sh flow sloth-back bug breeze", "Bash", str(W), G5, "coordinator") or ""))

P = T / "quoted"
(P / "credentials").mkdir(parents=True)
(P / ".env").write_text("made-up\n")
(P / "a.ts").write_text("x\n")
judge = lambda c: cards.shell_refusal(c, "Bash", str(P), G, "builder")
text_patterns = ["grep -o '[a-z_]*' a.ts", "grep -c 'c*' a.ts", "grep -o \"kind: '[a-z_]*'\" a.ts", "echo x | sed -E 's/.*\\] (a)/\\1/'", "grep -n foo\\* a.ts"]
file_wildcards = ["cat c*", "echo [a-z]*", "cat .e*", "git diff -- '.e*'", "tar czf /tmp/x.tgz 'c*'", "cat \"$(ls .e*)\""]
ok("S30 a wildcard in quotes is a search pattern, not a file name; unquoted, or for git, find and tar, it still reaches an environment file",
   [c for c in text_patterns if judge(c)] == [] and [c for c in file_wildcards if not judge(c)] == [])

BIN = T / "bin"
BIN.mkdir()
for tool in ("ai_sloth", "hc", "pnpm"):
    (BIN / tool).write_text("#!/bin/sh\n")
    (BIN / tool).chmod(0o755)
os.environ.pop("AI_SLOTH_BIN", None)
real_path, os.environ["PATH"] = os.environ["PATH"], f"{BIN}:{os.environ['PATH']}"
cards.engine.cache_clear()
ok("S29 a tool beside the ai_sloth command runs; ai_sloth's own commands that change something stay refused",
   cards.shell_refusal("pnpm install", "Bash", str(W), G, "builder") is None
   and cards.shell_refusal("ai_sloth stop 2115", "Bash", str(W), G, "builder")
   and cards.shell_refusal("ai_sloth ls", "Bash", str(W), G, "builder") is None
   and cards.shell_refusal("hc kill t1", "Bash", str(W), G, "builder") and cards.shell_refusal("hc read t1", "Bash", str(W), G, "builder") is None)
os.environ["PATH"] = real_path
cards.engine.cache_clear()

print(f"test_stages: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
