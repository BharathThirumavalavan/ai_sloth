#!/usr/bin/env python3
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

T = Path(tempfile.mkdtemp()).resolve()
STUB = T / "stub"
STUB.write_text("#!/bin/sh\ncat >/dev/null\ncat \"$STUB_OUT\" 2>/dev/null || echo '{\"verdict\": \"match\", \"items\": []}'\n")
STUB.chmod(0o755)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), CLAUDE_GROUP_CHECK_CMD=str(STUB), STUB_OUT=str(T / "stub.out"), CLAUDE_GROUP_DEVIATION_TIMEOUT="5")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cards
import notepad_mcp
import rules
import settings as SET
import system
from stand_in_program import stand_in_program

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


W, G, ISSUE = T / "w", T / "sloth-t", "sloth-t"
REPO = W / "app"
(REPO / "api").mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W), "builder": str(W)}}))
(G / "plan.md").write_text("version: 1\n---\n| What changes | Why | Side effect |\n|---|---|---|\n| Change a | asked | none |\n")
LONG = "def long():\n" + "".join(f"    x{i} = {i}\n" for i in range(90)) + "    return x0\n"
(REPO / "api" / "a.py").write_text("import os\n\n# one note\n# two note\n# three note\nOTHER = 0\nVALUE = 1\n")
(REPO / "api" / "long.py").write_text(LONG)
(REPO / "api" / "big.py").write_text("".join(f"v{i} = {i}\n" for i in range(2000)))
git(REPO, "init", "-q")
git(REPO, "add", "-A")
git(REPO, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init")


def call(tool, path, **ti):
    return cards.refuse(G, ISSUE, "group.sh", tool, {"file_path": str(path), **ti}, str(W))


def edit(path, old, new, **kw):
    return call("Edit", path, old_string=old, new_string=new, **kw)


def found(path, new, old="", rule=None):
    return [f for f in rules.code_findings(path, old, new, rules.load()[0]) if rule is None or f["rule"] == rule]


ok("N1 the first run copies the five shipped notepads in, A to Z; Lint guidelines is no longer one", [p["name"] for p in rules.notepads()] == ["Code guidelines", "Planning guidelines", "Prettier guidelines", "Review guidelines", "Session rules"]
   and SET.notepads_dir() == T / "notepads")
ok("N1b the shipped steps.json sends Review guidelines to the review and build steps only, the rest to every step",
   rules.step_map() == ({"Review guidelines": ["review", "implement"]}, []) and "Review guidelines" not in [p["name"] for p in rules.for_step("plan")]
   and "Review guidelines" in [p["name"] for p in rules.for_step("implement")])
R, P = rules.load()
ok("N2 the shipped notepads hold six machine rules and no problems; C1 is the user's comment rule", len(R) == 6 and P == []
   and (R[0]["id"], R[0]["check"], R[0]["args"]) == ("C1", "comment-lines", [1]) and [r["id"] for r in R if r["target"] == "plan"] == ["P3"])
ok("N3 the notepad's own words stay with the rule", R[0]["words"].startswith("Names carry the meaning; a comment is a last resort. ") and R[0]["notepad"] == "Code guidelines")
ok("N3b what a linter has no rule for stays a checked line, in the files no linter reads",
   [(r["id"], r["langs"]) for r in R if r["id"] in ("C3", "C5", "C6")] == [("C3", ["py"]), ("C5", ["py"]), ("C6", ["py"])])
_, bad = rules.parse([("x", "md", "- No sleep `check: pattern \"sleep\"`\n- C9 a `check: magic`\n- C8 b `check: pattern \"(\"`\n"
                                  "- C7 c `check: todo`\n- C7 d `check: todo`\n```\n- C6 e `check: magic`\n```\n")])
ok("N4 broken lines are named and skipped: no id, unknown checker, bad pattern, a used id; fenced lines are not rules",
   len(bad) == 4 and "has no id" in bad[0] and "the checkers are comment-lines" in bad[1] and "bad pattern" in bad[2] and "already used" in bad[3])
hr, hp = rules.parse([("h", "html", "<ul><li>C30 No sleep in tests. <code>check: pattern \"time\\.sleep\\(\" py</code></li></ul>\n")])
ok("N5 an HTML notepad's tagged line is a rule too", hp == [] and hr[0]["id"] == "C30" and hr[0]["langs"] == ["py"] and hr[0]["args"] == ["time\\.sleep\\("])
s = rules.save("Team", "# Team\n\n- No any in TypeScript. `check: pattern \":\\s*any\\b\" ts,tsx`\n- P20 No step is left to decide. `check: plan-pattern \"\\bTBD\\b\"`\n")
team = (T / "notepads" / "Team.md").read_text()
ok("N6 saving a new notepad adds the next free id to a new rule line", s.get("added") == ["C31"] and "- C31 No any in TypeScript." in team)
before = team
s = rules.save("Team", "- C11 x `check: magic`\n")
ok("N7 a notepad with a broken rule is not saved and the file is unchanged", "is not a checker" in s["problems"][0] and (T / "notepads" / "Team.md").read_text() == before)
rules.save("Team", before + "\nA plain line.\n")
ok("N8 a save keeps the old copy as .prev and the list stays A to Z", (T / "notepads" / "Team.md.prev").read_text() == before
   and [p["name"] for p in rules.notepads()] == ["Code guidelines", "Planning guidelines", "Prettier guidelines", "Review guidelines", "Session rules", "Team"])
for f in ("Session rules.md", ".shipped", "Code guidelines.md"):
    (T / "notepads" / f).rename(T / f)
older = [p["name"] for p in rules.notepads()]
(T / "notepads" / "Session rules.md").unlink()
again = [p["name"] for p in rules.notepads()]
ok("N8b a folder made before Session rules shipped gets it once; a shipped notepad the user deleted stays deleted",
   "Session rules" in older and "Code guidelines" not in older and "Session rules" not in again)
for f in ("Session rules.md", ".shipped", "Code guidelines.md"):
    (T / f).replace(T / "notepads" / f)
ok("N9 a bad name or another format is refused", "problems" in rules.save("../x", "y") and "stays one" in rules.save("Team", "y", "html")["problems"][0])
pv = subprocess.run([sys.executable, str(HERE / "rules.py"), "check", "Team"], input="- C1 dup `check: todo`\n", capture_output=True, text=True)
ok("N10 the preview names a duplicate id across notepads and writes nothing", "already used" in json.loads(pv.stdout)["problems"][0]
   and (T / "notepads" / "Team.md").read_text().startswith("# Team"))
show = json.loads(subprocess.run([sys.executable, str(HERE / "rules.py"), "show"], capture_output=True, text=True).stdout)
ok("N11 show lists every rule with when it is checked", [r["id"] for r in show["rules"]] == ["C1", "C3", "C4", "C5", "C6", "P3", "C31", "P20"]
   and show["rules"][0]["when"] == ["before each edit"])

(T / "notepads" / "Code guidelines.md").write_text("# Code guidelines\n\n" + "".join(f"- {line}\n" for line in (
    "C1 A comment is one line at most, a /** */ doc block or a Python docstring too. `check: block comment-lines 1`",
    "C2 No TODO, FIXME, XXX or HACK left in code. `check: block todo`", "C3 No debugging output left in. `check: block debug-print`",
    "C4 No commented-out code. `check: block commented-code`", "C5 A function is 60 lines at most. `check: block function-lines 60`",
    "C6 A file is 1000 lines at most. `check: block file-lines 1000`", "C7 Search for an existing function before writing a new one.")))
def comment(ext, *lines):
    mark = rules.LANGS[ext]["line"]
    return "".join(f"{mark} {l}\n" if mark else f"/* {l} */\n" for l in lines)


for ext in sorted(rules.LANGS):
    f = f"src/x.{ext}"
    ok(f"C1 {ext}: a two-line comment breaks, a one-line one passes", found(f, "code\n" + comment(ext, "one", "two"), rule="C1")
       and not found(f, "code\n" + comment(ext, "one"), rule="C1"))
    ok(f"C2 {ext}: TODO breaks, a shortcut line passes", found(f, comment(ext, "TODO fix later"), rule="C2")
       and not found(f, comment(ext, "shortcut: cap is 5, raise when runs need more"), rule="C2"))
    ok(f"C4 {ext}: commented-out code breaks, a plain note passes", found(f, comment(ext, "x = compute(a)"), rule="C4")
       and not found(f, comment(ext, "the API caps pages at 50"), rule="C4"))
FN = "function f() {\n  return 1;\n}\n"
ok("C1 js: a 4-line /** */ block added inside a function breaks (the tester's repro)",
   [f["lines"] for f in found("a.js", "function f() {\n  /**\n   * a\n   * b\n   */\n  return 1;\n}\n", FN, rule="C1")] == [[2, 5]])
ok("C1 ts: a 2-line /* */ block breaks, a one-line /** */ passes", found("a.ts", "/* a\n   b */\nx();\n", rule="C1")
   and not found("a.ts", "/** Return one. */\nx();\n", rule="C1"))
DEF = "def f():\n    return 1\n"
ok("C1 py: a 3-line docstring added to a function breaks", [f["lines"] for f in found("api/f.py", 'def f():\n    """One.\n    Two.\n    """\n    return 1\n', DEF, rule="C1")] == [[2, 4]])
ok("C1 py: a one-line docstring passes, and a string that is a value is no comment", not found("api/f.py", 'def f():\n    """Return one."""\n    return 1\n', DEF, rule="C1")
   and not found("api/f.py", 'X = """a\nb\nc"""\n', rule="C1"))
ok("C1 py: an old 3-line docstring with one word changed passes", not found("api/f.py", '"""One.\nTwo.\nThree!"""\n', '"""One.\nTwo.\nThree."""\n', rule="C1"))
ok("C4 js: a /** */ block's @returns {T} tag is no commented-out code", not found("a.js", "/** @returns {Promise<void>} */\nx();\n", rule="C4"))
for ext in sorted(rules.JS):
    ok(f"C3 {ext}: console.log breaks, a logger call passes", found(f"src/x.{ext}", "console.log(x);\n", rule="C3")
       and not found(f"src/x.{ext}", "logger.info(x);\n", rule="C3"))
ok("C3 py: print breaks in code, passes in a test file", found("api/jobs.py", "print(job)\n", rule="C3") and not found("api/test_jobs.py", "print(job)\n", rule="C3")
   and found("api/jobs.py", "breakpoint()\n", rule="C3"))
BODY = "".join(f"    x{i} = {i};\n" for i in range(70))
for ext, head, tail in [("py", "def f():\n", "    return 1\n")] + [(e, "function f() {\n", "}\n") for e in sorted(rules.JS)]:
    old = head + BODY.replace(";", "" if ext == "py" else ";") + tail
    grown = old.replace("    x3 = 3", "    x3 = 3\n    y1 = 1\n    y2 = 2\n    y3 = 3\n    y4 = 4\n    y5 = 5", 1)
    fixed = old.replace("    x3 = 3", "    x3 = 33", 1)
    ok(f"C5 {ext}: five lines added to a 72-line function break; a one-line fix inside it passes", found(f"a.{ext}", grown, old, "C5")
       and not found(f"a.{ext}", fixed, old, "C5"))
for ext in ("py", "md", "txt"):
    ok(f"C6 {ext}: a new 1200-line file breaks, a 900-line one passes", found(f"a.{ext}", "x\n" * 1200, rule="C6") and not found(f"a.{ext}", "x\n" * 900, rule="C6"))
for ext in ("ts", "tsx"):
    ok(f"C31 pattern {ext}: ': any' breaks, a typed line passes", found(f"a.{ext}", "let x: any = 1\n", rule="C31") and not found(f"a.{ext}", "let x: number = 1\n", rule="C31"))
ok("C31 pattern: a file type the rule does not list is not read", not found("a.py", "x: any = 1\n", rule="C31"))

A = REPO / "api" / "a.py"
why = edit(A, "VALUE = 1", "# first line\n# second line\nVALUE = 1")
ok("G1 an edit adding a two-line comment is refused with rule, file and lines", why and "C1" in why and "api/a.py lines 7-8" in why and "no way around it" in why)
ok("G1 an edit adding a one-line comment is allowed", edit(A, "VALUE = 1", "# only line\nVALUE = 1") is None)
ok("G2 a line added to an old comment makes it longer: refused", "lines 3-6, a 4-line comment" in (edit(A, "# three note", "# three note\n# four note") or ""))
ok("G3 one word changed inside an old three-line comment is allowed", edit(A, "# two note", "# two notes") is None)
ok("G4 a new TypeScript file with console.log is refused (C3, line 1)", "C3" in (call("Write", REPO / "web" / "a.ts", content="console.log(x);\n") or ""))
ok("G5 a two-line text in README.md is allowed", call("Write", REPO / "README.md", content="first line\nsecond line\n") is None)
L = REPO / "api" / "long.py"
ok("G7 a small fix inside an old 92-line function is allowed", edit(L, "    x5 = 5\n", "    x5 = 55\n") is None)
ok("G7 five lines added to it are refused (C5)", "C5" in (edit(L, "    x5 = 5\n", "    x5 = 5\n" + "    y = 1\n" * 5) or ""))
ok("G8 a new 1200-line file is refused (C6)", "C6" in (call("Write", REPO / "api" / "new.py", content="v = 1\n" * 1200) or ""))
ok("G10 print is refused in code, allowed in a test file", "C3" in (call("Write", REPO / "api" / "jobs.py", content="print(job)\n") or "")
   and call("Write", REPO / "api" / "test_jobs.py", content="print(job)\n") is None)
ok("G15 a file in the group folder is never rule-checked", call("Write", G / "notes" / "builder.md", content="# a\n# b\n") is None)
t0 = time.time()
edit(REPO / "api" / "big.py", "v5 = 5\n", "v5 = 55\n")
ok("G14 the gate judges an edit in a 2000-line file in under a second", time.time() - t0 < 1)
gate = subprocess.run([sys.executable, str(HERE / "cards.py"), "gate", str(G), ISSUE, "group.sh"], capture_output=True, text=True,
                      input=json.dumps({"tool_name": "Edit", "cwd": str(W), "tool_input": {"file_path": str(A), "old_string": "VALUE = 1", "new_string": "// x\n# a\n# b\nVALUE = 1"}}))
ok("G1 the real hook (cards.py gate) denies it", json.loads(gate.stdout)["hookSpecificOutput"]["permissionDecision"] == "deny")
pad = T / "notepads" / "Code guidelines.md"
ok("G13 no session writes a global notepad, by a file tool or the shell", "a session never writes them" in (call("Write", pad, content="") or "")
   and "a session never writes them" in (cards.refuse(G, ISSUE, "group.sh", "Bash", {"command": f"echo x >> '{pad}'"}, str(W)) or ""))

spec = {"type": "approval", "kind": "waiver", "title": "Let one two-line comment through", "why": "The license header must be two lines",
        "scope": "main issue", "what_will_happen": ["These two lines pass rule C1"], "what_else_changes": [], "after_approve_you_will_be_asked": [],
        "exact": {"rule": "C1", "repo": "app", "reason": "no way around it", "findings": [{"path": "api/a.py", "text": "# first line\n# second line"}],
                  "why": "a license header"}}
made = cards.new(G, spec)
card = json.loads((G / "cards" / f"{made['id']}.v1.json").read_text())
ok("W1 the waiver card waits for the user; nothing passes before", "C1" in (edit(A, "VALUE = 1", "# first line\n# second line\nVALUE = 1") or ""))
(G / "card-answers.jsonl").write_text(json.dumps({"id": card["id"], "version": 1, "hash": card["hash"], "choice": "approve", "at": "now"}) + "\n")
done = cards.do(G, card["id"])
ok("W2 on the user's Approve, do() records the waiver", done[0] and "waived rule C1" in done[1])
ok("W3 the exact text now passes", edit(A, "VALUE = 1", "# first  line\n# second line\nVALUE = 1") is None)
ok("W4 any other text is still refused", "C1" in (edit(A, "VALUE = 1", "# other line\n# second line\nVALUE = 1") or ""))
ok("W6 a waiver for a rule that is not in the notepads is refused", "no code rule C99" in " ".join(cards.new(G, {**spec, "exact": {**spec["exact"], "rule": "C99"}})["problems"]))
ok("W7 Approve always never answers a waiver card", "waiver" in cards.NEVER_ALWAYS)
ok("W8 the no-way-around-it reason is kept with the waiver; a waiver with another reason is not issued",
   json.loads((G / "approach" / "extra.json").read_text())[0]["reason"] == "no way around it"
   and any("reason" in p for p in cards.new(G, {**spec, "exact": {**spec["exact"], "reason": "because"}})["problems"]))

FIVE = "".join(f"# note {i} one\n# note {i} two\nV{i} = {i}\n" for i in range(5))
why = edit(A, "VALUE = 1", FIVE + "VALUE = 1")
ok("WG1 five breaks of one Blocks rule are told as one row: the rule, its words, the count, three places and the rest folded",
   why.count("\n- ") == 1 and 'C1 "A comment is one line at most' in why and "5 breaks, at api/a.py lines 7-8" in why and "and 2 more" in why)
group = {**spec, "title": "Let five two-line notes through", "exact": {**spec["exact"], "reason": "false alarm", "findings": [
    {"path": "api/a.py", "text": f"# note {i} one\n# note {i} two"} for i in range(5)]}}
made = cards.new(G, group)
card = json.loads((G / "cards" / f"{made['id']}.v1.json").read_text())
with (G / "card-answers.jsonl").open("a") as answers:
    answers.write(json.dumps({"id": card["id"], "version": 1, "hash": card["hash"], "choice": "approve", "at": "now"}) + "\n")
done = cards.do(G, card["id"])
ok("WG2 one grouped waiver card per rule lets every break of its group through", done[0] and "5 breaks" in done[1] and edit(A, "VALUE = 1", FIVE + "VALUE = 1") is None)
ok("WG3 and nothing else: another text of the same rule is still held", "C1" in (edit(A, "VALUE = 1", "# new one\n# new two\nVALUE = 1") or ""))

ok("LV1 every shipped rule Warns until the user sets it", all(r["level"] == "warn" for r in R) and all(r["level"] == "warn" for r in rules.lint_rules()[0]))
said = rules.set_level("C5", "warn")
pad_text = (T / "notepads" / "Code guidelines.md").read_text()
warned = edit(L, "    x5 = 5\n", "    x5 = 5\n" + "    y = 1\n" * 5)
ok("LV2 a rule set to Warns lets the edit through and says what it asks, where, and the fix",
   said == {"saved": "C5", "level": "warn"} and "`check: function-lines 60`" in pad_text and isinstance(warned, dict)
   and "C5" in warned["additionalContext"] and "api/long.py line 1" in warned["additionalContext"] and "Warns" in warned["additionalContext"])
hook = subprocess.run([sys.executable, str(HERE / "cards.py"), "gate", str(G), ISSUE, "group.sh"], capture_output=True, text=True,
                      input=json.dumps({"tool_name": "Edit", "cwd": str(W), "tool_input": {"file_path": str(L), "old_string": "    x5 = 5\n", "new_string": "    x5 = 5\n" + "    y = 1\n" * 5}}))
out = json.loads(hook.stdout)["hookSpecificOutput"]
ok("LV3 the real hook lets a Warns edit run and hands the note to the session", "permissionDecision" not in out and "C5" in out["additionalContext"])
rules.set_level("C5", "block")
ok("LV4 set back to Blocks, the tag says block and the edit is held again", "`check: block function-lines 60`" in (T / "notepads" / "Code guidelines.md").read_text()
   and "C5" in (edit(L, "    x5 = 5\n", "    x5 = 5\n" + "    y = 1\n" * 5) or ""))
ok("LV5 an unknown rule or level is named back", "problems" in rules.set_level("C99", "warn") and "problems" in rules.set_level("C5", "loud"))

P20 = 'P20 "No step is left to decide." (Team): "exact.areas[1].change" has "TBD".'
TBD = {"kind": "implement", "exact": {"plan_version": 1, "areas": [{"change": "Reminders move to TBD", "why": "asked"}]}}
ok("P20 a plan rule that Warns names the field as a warning and holds nothing", rules.plan_findings(TBD) == ([], [P20]))


def plan_card(change, *extra):
    (G / "plan.md").write_text(f"version: 1\n---\n| What changes | Why | Side effect |\n|---|---|---|\n| {change} | asked | none |\n")
    (G / "plan.json").write_text(subprocess.run([sys.executable, str(HERE / "cards.py"), "plan-spec", str(G)], capture_output=True, text=True).stdout)
    return subprocess.run([sys.executable, str(HERE / "cards.py"), "new", str(G), str(G / "plan.json"), *extra], capture_output=True, text=True)


rules.set_level("P20", "block")
made = plan_card("Reminders move to TBD")
ok("P20 set to Blocks, group.sh's own path (cards.py new) holds that plan's card and names the way through",
   made.returncode == 1 and "P20" in made.stdout and "Warns on the Rules page" in made.stdout)
made = json.loads(plan_card("Reminders move to 9am").stdout)
ok("a plan card that keeps the plan rules is issued with no model reading it", "id" in made and "warnings" not in made and not list((G / "cards").glob("*.rules.json")))
rules.set_level("P20", "warn")
warned = json.loads(plan_card("Reminders move to TBD", "--replaces", made["id"]).stdout)
ok("P20 set to Warns, the card is issued and carries the warning for the window",
   warned.get("warnings") == [P20] and json.loads((G / "cards" / f"{warned['id']}.v{warned['version']}.json").read_text())["warnings"] == [P20])

names = notepad_mcp.call("g", ISSUE, "builder", "guidelines", {})
text = notepad_mcp.call("g", ISSUE, "builder", "guidelines", {"name": "Code guidelines"})
ok("M1 the notepad tool lists the global notepads and reads one in full", names[0] and "- Planning guidelines" in names[1] and text[0] and "C1 A comment is one line" in text[1])
ok("M2 the tool has no way to write a global notepad", [t["name"] for t in notepad_mcp.TOOLS][:4] == ["read", "write", "edit", "guidelines"]
   and notepad_mcp.TOOLS[3]["inputSchema"]["properties"].keys() == {"name"})
(T / "notepads" / "steps.json").unlink(missing_ok=True)
EVERY = [p["name"] for p in rules.notepads()]
ok("SM1 a guideline steps.json does not list goes to every step", [p["name"] for p in rules.for_step("plan")] == EVERY and rules.step_map() == ({}, []))
rules.map_steps("Planning guidelines", ["review"])
plan_list, plan_read = notepad_mcp.guidelines("", "plan"), notepad_mcp.guidelines("Planning guidelines", "plan")
ok("SM2 ['review'] goes only to review: the session's list, its read, the change review's text; no step means all",
   "### Planning guidelines" in rules.guidelines(step="review") and "### Planning guidelines" not in rules.guidelines(step="plan")
   and "Planning guidelines" not in plan_list[1] and not plan_read[0] and notepad_mcp.guidelines("Planning guidelines", "review")[0]
   and [p["name"] for p in rules.for_step()] == EVERY)
rules.map_rename("Planning guidelines", "Plans")
ok("SM3 a rename moves the key", rules.step_map()[0] == {"Plans": ["review"]})
rules.map_steps("Plans", [])
ok("SM4 a delete (no steps) drops the key", rules.step_map()[0] == {} and json.loads((T / "notepads" / "steps.json").read_text()) == {"version": 1, "guidelines": {}})
rules.map_steps("Code guidelines", ["plan", "review"])
rules.map_steps("Prettier guidelines", ["review"])
rules.map_drop_step("review")
ok("SM5 removing a step drops its id; a list left empty drops the key, so that guideline goes to every step again", rules.step_map()[0] == {"Code guidelines": ["plan"]})
(T / "notepads" / "steps.json").write_text('{"version": 1, "guidelines": {"Code guidelines": []}}')
ok("SM6 a broken steps.json is named, every guideline goes everywhere, and no change overwrites it",
   rules.step_map() == ({}, ["steps.json in the guidelines folder: guidelines.Code guidelines needs at least 1 item"])
   and [p["name"] for p in rules.for_step("plan")] == EVERY and rules.map_drop_step("plan") == rules.step_map()[1])
(T / "notepads" / "steps.json").unlink()

NOBIN, FAKE = T / "nobin", T / "fakebin"
NOBIN.mkdir()
FAKE.mkdir()
fake = "#!/bin/sh\nprintf '%s\\n' \"$@\" >\"$0.args\"\n/bin/cat >/dev/null\n/bin/cat \"$0.out\"\n"
real_path = os.environ["PATH"]
FAKE_FIRST = f"{FAKE}{os.pathsep}{real_path}"
NODE_DIR = [str(Path(shutil.which("node")).parent)] if system.WINDOWS else []


def npm_program(path: Path, script: str) -> None:
    package = (path.parent.parent if path.parent.name == ".bin" else path.parent / "node_modules") / path.name
    (package / "lib").mkdir(parents=True)
    (package / "package.json").write_text(json.dumps({"bin": {path.name: "./lib/start.js"}}))
    (package / "lib" / "start.js").write_text(script)
    Path(f"{path}.cmd").write_text("@exit /b 99\n")
    Path(f"{path}.cmd").chmod(0o755)


def recording(path: Path) -> str:
    return (f"const fs = require('fs'), me = {json.dumps(str(path))};\nfs.writeFileSync(me + '.args', process.argv.slice(2).join('\\n') + '\\n');\n"
            "process.stdout.write(fs.readFileSync(me + '.out'));\n")


def fake_linter(path: Path, script: str, javascript: str) -> None:
    if system.WINDOWS:
        npm_program(path, javascript)
    else:
        stand_in_program(path, script)


fake_linter(FAKE / "ruff", fake, recording(FAKE / "ruff"))


def lint(path, new, old="", bin_dir=NOBIN):
    os.environ["PATH"] = os.pathsep.join([str(bin_dir), *NODE_DIR])
    try:
        return rules.lint_findings(str(REPO), path, old, new)
    finally:
        os.environ["PATH"] = real_path


LR, LP = rules.lint_rules()
ok("K1 the shipped Lint rules.json is copied in whole, the two examples and what Lint guidelines held, and is not listed as a notepad",
   [(r["id"], r["scope"]) for r in LR] == [("L1", "global"), ("L2", "react")] + [(f"L{n}", "global") for n in range(3, 16)] and LP == []
   and (T / "notepads" / "Lint rules.json").exists() and not any(p["name"].startswith("Lint rules") for p in rules.notepads()))
SHIPPED = json.loads((T / "notepads" / "Lint rules.json").read_text())
(T / "notepads" / "Lint rules.json").write_text(json.dumps({**SHIPPED, "rules": [{**r, "level": "block"} for r in SHIPPED["rules"][:2]]}))
(REPO / "package.json").write_text(json.dumps({"dependencies": {"react": "^18.3.1"}}))
ok("LV6 a lint rule's level is saved in Lint rules.json; a level that is not block or warn is named",
   rules.set_level("L2", "warn") == {"saved": "L2", "level": "warn"} and rules.lint_rules()[0][1]["level"] == "warn"
   and "level" in rules.lint_problem({**SHIPPED["rules"][0], "level": "loud"}))
LR = rules.lint_rules()[0]
ok("K2 a broken rule is named: no words, an unknown language, the wrong linter, no rule",
   all(rules.lint_problem(r) for r in ({"enforce": {"python": {"linter": "ruff", "rule": "N806"}}}, {"words": "x", "enforce": {"go": {}}},
                                        {"words": "x", "enforce": {"python": {"linter": "eslint", "rule": "N806"}}}, {"words": "x", "enforce": {"python": {"linter": "ruff"}}}))
   and rules.lint_problem(LR[0]) is None)
f, m = lint("api/b.py", "userName = 1\n")
ok("K3 Ruff missing: nothing found, and the warning says in plain words that the repository wasn't checked, with no install command",
   f == [] and m == [f"Ruff isn't installed, so {REPO.name} wasn't checked. Install it to check this repository."])
(FAKE / "ruff.out").write_text(json.dumps([
    {"code": "N816", "message": "Variable `userName` in global scope should not be mixedCase", "location": {"row": 2, "column": 1}, "end_location": {"row": 2, "column": 9}},
    {"code": "N816", "message": "Variable `oldName` in global scope should not be mixedCase", "location": {"row": 1, "column": 1}, "end_location": {"row": 1, "column": 8}}]))
f, m = lint("api/b.py", "oldName = 1\nuserName = 2\n", old="oldName = 1\n", bin_dir=FAKE)
args = (FAKE / "ruff.args").read_text().split("\n")
ok("K4 Ruff runs isolated, with only the rules' codes, on the text as api/b.py", args[:2] == ["check", "--isolated"]
   and args[args.index("--select") + 1] == "N806,N815,N816" and args[args.index("--stdin-filename") + 1] == "api/b.py" and m == [])
ok("K5 only the added line is a finding, in today's form", [(x["rule"], x["lines"], x["text"], x["notepad"]) for x in f] == [("L1", [2, 2], "userName = 2", "Lint rules.json")]
   and "N816" in f[0]["what"])
(FAKE / "ruff.out").write_text(json.dumps([{"code": "N816", "message": "Variable `userName` in global scope should not be mixedCase", "location": {"row": 8, "column": 1}}]))
os.environ["PATH"] = FAKE_FIRST
why = edit(A, "VALUE = 1", "VALUE = 1\nuserName = 2")
os.environ["PATH"] = real_path
ok("K6 the edit gate refuses an edit that breaks a lint rule, naming it like a notepad rule", why and 'L1 "I don\'t want variables to be in camelCase" (Lint rules.json): api/a.py line 8' in why)
f, m = lint("web/a.tsx", "useEffect(() => go());\n")
ok("K7 ESLint and its packages missing: the warning lists each package", f == [] and m == [
   f"eslint, @typescript-eslint/eslint-plugin, eslint-plugin-react-hooks and @typescript-eslint/parser aren't installed, so {REPO.name} wasn't checked. "
   "Install them to check this repository."])
for pkg in ("@typescript-eslint/eslint-plugin", "eslint-plugin-react-hooks", "@typescript-eslint/parser"):
    (REPO / "node_modules" / pkg).mkdir(parents=True)
    (REPO / "node_modules" / pkg / "package.json").write_text("{}")
(REPO / "node_modules" / ".bin").mkdir()
ES = REPO / "node_modules" / ".bin" / "eslint"
fake_linter(ES, fake, recording(ES))
Path(f"{ES}.out").write_text(json.dumps([{"filePath": "web/a.tsx", "messages": [
    {"ruleId": "react-hooks/exhaustive-deps", "severity": 2, "message": "React Hook useEffect has a missing dependency: 'go'", "line": 3, "column": 1, "endLine": 3},
    {"ruleId": None, "severity": 2, "message": "Parsing error", "line": 1, "column": 1}]}]))
f, m = lint("web/a.tsx", "import { useEffect } from 'react';\nconst go = () => 1;\nuseEffect(() => go(), []);\n")
args = Path(f"{ES}.args").read_text().split("\n")
cfg = Path(args[args.index("--config") + 1])
ok("K8 the repository's own ESLint runs on stdin with a config kept in the settings folder, never in the repository",
   cfg.parent == T / "lint" and args[args.index("--stdin-filename") + 1] == "web/a.tsx" and "--stdin" in args
   and not any(p.name.startswith("eslint.config") for p in REPO.iterdir()) and m == [])
body = cfg.read_text()
ok("K9 the config loads the plugins from the repository and turns on only the rules, as errors with their options",
   f'createRequire({json.dumps(str(REPO.resolve() / "package.json"))})' in body and '"react-hooks": load("eslint-plugin-react-hooks")' in body
   and '"@typescript-eslint": load("@typescript-eslint/eslint-plugin")' in body and '"react-hooks/exhaustive-deps": ["error"]' in body
   and '"@typescript-eslint/naming-convention": ["error", {"selector": "variable", "format": ["snake_case", "UPPER_CASE"]}]' in body)
ok("K10 an ESLint finding of a rule becomes a finding; a parse error with no rule does not", [(x["rule"], x["lines"]) for x in f] == [("L2", [3, 3])])
cli = subprocess.run([sys.executable, str(HERE / "rules.py"), "lint", str(REPO), "api/c.py"], input="x = 1\n", capture_output=True, text=True,
                     env={**os.environ, "PATH": str(NOBIN)})
ok("K11 rules.py lint answers in JSON: findings, and what could not be checked", json.loads(cli.stdout)["missing"][0].startswith("Ruff isn't installed"))
shown = json.loads(subprocess.run([sys.executable, str(HERE / "rules.py"), "show"], capture_output=True, text=True).stdout)["lint"]
ok("K12 rules.py show lists the lint rules for the window", [r["id"] for r in shown["rules"]] == ["L1", "L2"] and shown["problems"] == [])
lspec = {"type": "approval", "kind": "lint-rule", "title": "Add the user's rule: no print calls", "why": "The user asked for it in chat",
         "scope": "main issue", "what_will_happen": ["Edits that add a print call are refused"], "what_else_changes": [], "after_approve_you_will_be_asked": [],
         "exact": {"words": "no print calls", "scope": "global", "enforce": {"python": {"linter": "ruff", "rule": "T201"}}}}
bad_card = cards.new(G, {**lspec, "exact": {"words": "no print calls", "scope": "global", "enforce": {"python": {"linter": "eslint", "rule": "T201"}}}})
ok("K13 a lint-rule card with a broken entry is refused, saying what is wrong", any("lint rule" in p for p in bad_card.get("problems", [])))
made = cards.new(G, lspec)
card = json.loads((G / "cards" / f"{made['id']}.v1.json").read_text())
ok("K14 nothing is saved before the user approves", [r["id"] for r in rules.lint_rules()[0]] == ["L1", "L2"])
with open(G / "card-answers.jsonl", "a") as fh:
    fh.write(json.dumps({"id": card["id"], "version": 1, "hash": card["hash"], "choice": "approve", "at": "now"}) + "\n")
done = cards.do(G, card["id"])
saved = rules.lint_rules()[0]
ok("K15 on Approve the rule is saved as L3 with the user's words, and the card says so", done[0] and "lint rule L3" in done[1]
   and (saved[-1]["id"], saved[-1]["words"], saved[-1]["enforce"]) == ("L3", "no print calls", lspec["exact"]["enforce"]))
ok("K16 Approve always never answers a lint-rule card", "lint-rule" in cards.NEVER_ALWAYS)
said = "react: useEffect shouldn't be used without dependencies"
react_card = {**lspec, "title": "Add the user's rule: useEffect needs dependencies", "exact": {"words": said, "scope": "react", "enforce": {
    "javascript": {"linter": "eslint", "plugin": "eslint-plugin-react-hooks", "rule": "react-hooks/exhaustive-deps", "options": [{"additionalHooks": "useMyEffect"}]}}}}
no_scope = cards.new(G, {**react_card, "exact": {k: v for k, v in react_card["exact"].items() if k != "scope"}})
ok("K17 a lint-rule card names its scope; one without is refused", any("scope" in p for p in no_scope.get("problems", [])))
wrong = cards.new(G, {**react_card, "exact": {**react_card["exact"], "enforce": {"python": {"linter": "ruff", "rule": "T201"}}}})
ok("K18 a react rule enforced for Python is refused, with an example of a react rule", any("javascript only" in p and "eslint-plugin-react-hooks" in p for p in wrong.get("problems", [])))
made = cards.new(G, react_card)
card = json.loads((G / "cards" / f"{made['id']}.v1.json").read_text())
with open(G / "card-answers.jsonl", "a") as fh:
    fh.write(json.dumps({"id": card["id"], "version": 1, "hash": card["hash"], "choice": "approve", "at": "now"}) + "\n")
done = cards.do(G, card["id"])
saved = rules.lint_rules()[0][-1]
ok("K19 said in chat, approved on the card: the react rule lands in Lint rules.json with its scope, plugin and options",
   done[0] and "every repository that uses react" in done[1] and (saved["id"], saved["words"], saved["scope"]) == ("L4", said, "react")
   and saved["enforce"] == react_card["exact"]["enforce"])
prompt_row = (HERE.parent / "roles" / "secrets.md").read_text(encoding="utf-8")
ok("K20 a session is told how to turn a rule said in chat into a lint-rule card", "| lint-rule |" in prompt_row)

ES_RULE = {"linter": "eslint", "rule": "react-hooks/exhaustive-deps", "plugin": "eslint-plugin-react-hooks"}
ok("S1 a scope is global or a known framework, and a framework rule is for its own language only",
   rules.lint_problem({"words": "x", "scope": "angular", "enforce": {"javascript": ES_RULE}}).endswith("react, vue, next, django, fastapi")
   and "javascript only" in rules.lint_problem({"words": "x", "scope": "react", "enforce": {"python": {"linter": "ruff", "rule": "T201"}}})
   and rules.lint_problem({"words": "x", "scope": "react", "enforce": {"javascript": ES_RULE}}) is None
   and rules.lint_problem({"words": "x", "enforce": {"javascript": ES_RULE}}) is None)
(T / "notepads" / "Lint rules.json").write_text(json.dumps({"version": 1, "rules": [{k: v for k, v in r.items() if k != "scope"} for r in SHIPPED["rules"][:1]]}))
ok("S2 an old rule with no scope counts as global", [(r["id"], r["scope"]) for r in rules.lint_rules()[0]] == [("L1", "global")])
FW = T / "fw"
WEB = FW / "web"
for name, files in {"web": {"package.json": json.dumps({"dependencies": {"react": "18"}, "devDependencies": {"next": "15"}}), "tsconfig.json": "{}"},
                    "vue": {"package.json": json.dumps({"peerDependencies": {"vue": "3"}})},
                    "dj": {"pyproject.toml": '[project]\ndependencies = [\n  "Django>=5",\n]\n'},
                    "poetry": {"pyproject.toml": '[tool.poetry.dependencies]\nfastapi = "^0.115"\n'},
                    "req": {"requirements-dev.txt": "fastapi[all]==0.115\n"},
                    "near": {"requirements.txt": "django-environ==0.11\n# django\n", "package.json": json.dumps({"dependencies": {"react-dom": "18"}})},
                    "bare": {"package.json": "not json"}}.items():
    (FW / name).mkdir(parents=True)
    for f, body in files.items():
        (FW / name / f).write_text(body)
ok("S3 frameworks come from package.json dependencies, pyproject.toml and requirements files; a near name is not one",
   [rules.frameworks(FW / n) for n in ("web", "vue", "dj", "poetry", "req", "near", "bare")]
   == [{"react", "next"}, {"vue"}, {"django"}, {"fastapi"}, {"fastapi"}, set(), set()])
(T / "notepads" / "Lint rules.json").write_text(json.dumps(SHIPPED))
ok("S4 a repository gets the global rules of its language and the rules of its frameworks only",
   [r["id"] for r in rules.rules_for(FW / "web", "javascript")] == ["L1", "L2", "L3", "L4"] + [f"L{n}" for n in range(6, 16)]
   and [r["id"] for r in rules.rules_for(FW / "vue", "javascript")] == ["L1", "L3", "L4"] + [f"L{n}" for n in range(6, 16)]
   and [r["id"] for r in rules.rules_for(FW / "dj", "python")] == ["L1", "L3", "L5", "L9", "L10", "L12", "L13"])
os.environ["PATH"] = str(NOBIN)
missing_vue, missing_web = rules.lint_findings(str(FW / "vue"), "a.jsx", "", "x()\n")[1], rules.lint_findings(str(FW / "web"), "a.jsx", "", "x()\n")[1]
os.environ["PATH"] = real_path
ok("S5 only a repository that uses react is asked to install the react rule's plugin",
   "eslint-plugin-react-hooks" not in missing_vue[0] and missing_web[0].startswith("eslint, @typescript-eslint/eslint-plugin and eslint-plugin-react-hooks aren't installed"))
ok("S5b a plain JavaScript repository is never asked for a TypeScript package",
   missing_vue[0].startswith("eslint isn't installed, so vue wasn't checked.")
   and "@typescript-eslint/parser" in rules.lint_findings(str(FW / "vue"), "a.ts", "", "x()\n")[1][0])

OLD = T / "old"
(OLD / "notepads").mkdir(parents=True)
LINT_GUIDELINES = """# Lint guidelines

The lint rules every session's code must pass, in every task and repository. Each line ends in a `check:` tag, so it is
checked by machine before each edit and again after each build step. An edit that breaks one is refused.

- C1 A comment is one line at most, a /** */ doc block or a Python docstring too. `check: comment-lines 1`
- C2 No TODO, FIXME, XXX or HACK left in code. A `shortcut: <limit>, <when to upgrade>` line is allowed. `check: todo`
- C3 No debugging output left in: console.log, console.debug, debugger, breakpoint(), pdb, print used for debugging. `check: debug-print`
- C4 No commented-out code. `check: commented-code`
- C5 A function is 80 lines at most. `check: function-lines 80`
- C6 A file is 1000 lines at most. `check: file-lines 1000`
- C30 No sleep in tests. `check: pattern "time\\.sleep\\(" py`

Our team also bans var.
"""
(OLD / "notepads" / "Lint guidelines.md").write_text(LINT_GUIDELINES)
(OLD / "notepads" / "Code guidelines.md").write_text("# Code guidelines\n\nHow code is written in every task and repository, by every session. Two models read each build step's change against\n"
                                                     "these lines. The machine-checked rules are in Lint guidelines.\n\n- C7 Search for an existing function before writing a new one.\n")
(OLD / "notepads" / "Lint rules.json").write_text(json.dumps({"version": 1, "rules": [{k: v for k, v in r.items() if k != "scope"} for r in SHIPPED["rules"][:2]]}))
(OLD / "notepads" / ".shipped").write_text("".join(f"{n}\n" for n in sorted(p.name for p in rules.TEMPLATES.iterdir())))
old_show = lambda: json.loads(subprocess.run([sys.executable, str(HERE / "rules.py"), "show"], capture_output=True, text=True,
                                             env={**os.environ, "CLAUDE_GROUP_CONFIG": str(OLD / "config.json")}).stdout)
shown = old_show()
moved = {r["words"].split(":")[0].split(".")[0]: (r["scope"], r["enforce"]) for r in shown["lint"]["rules"][2:]}
code = (OLD / "notepads" / "Code guidelines.md").read_text()
ok("F1 Lint guidelines is folded in: no longer a notepad, the old file kept beside, nothing broken",
   not (OLD / "notepads" / "Lint guidelines.md").exists() and (OLD / "notepads" / "Lint guidelines.md.moved").read_text() == LINT_GUIDELINES
   and shown["problems"] == [] and shown["lint"]["problems"] == [])
ok("F2 each rule a linter has becomes a global lint rule in the user's words, with the user's own numbers",
   list(moved) == ["No TODO, FIXME, XXX or HACK left in code", "No debugging output left in", "No commented-out code",
                   "A function is 80 lines at most", "A file is 1000 lines at most"]
   and moved["No TODO, FIXME, XXX or HACK left in code"][1]["python"]["rule"] == ["FIX001", "FIX002", "FIX003", "FIX004"]
   and moved["A function is 80 lines at most"] == ("global", {"javascript": {"linter": "eslint", "rule": "max-lines-per-function", "options": [{"max": 80}]}})
   and all(sc == "global" for sc, _ in moved.values()) and shown["lint"]["rules"][2]["approved"].startswith("moved from Lint guidelines C2 on "))
ok("F3 what no linter covers stays a checked line in Code guidelines, the user's own lines too; the old intro does not",
   "## Moved from Lint guidelines" in code and "- C1 A comment is one line at most" in code and "`check: debug-print py`" in code
   and "`check: commented-code cjs,js,jsx,mjs,ts,tsx`" in code and "`check: function-lines 80 py`" in code and "`check: file-lines 1000 py`" in code
   and '- C30 No sleep in tests. `check: pattern "time\\.sleep\\(" py`' in code and "Our team also bans var." in code
   and "C2" not in code and "Each line ends in a `check:` tag" not in code and "are in Lint rules (the Rules page)" in code)
ok("F4 the moved lines keep their ids and still check", [r["id"] for r in shown["rules"]] == ["C1", "C3", "C4", "C5", "C6", "C30"])
ok("F5 a sample shipped before scopes gets the scope it ships with", [r["scope"] for r in shown["lint"]["rules"][:2]] == ["global", "react"])
again = old_show()
ok("F6 folding runs once: a second read changes nothing", again == shown and (OLD / "notepads" / "Code guidelines.md").read_text() == code)

BROKEN = T / "broken"
(BROKEN / "notepads").mkdir(parents=True)
(BROKEN / "notepads" / "Lint guidelines.md").write_text(LINT_GUIDELINES)
(BROKEN / "notepads" / "Lint rules.json").write_text("{ not json")
(BROKEN / "notepads" / ".shipped").write_text((OLD / "notepads" / ".shipped").read_text())
subprocess.run([sys.executable, str(HERE / "rules.py"), "show"], capture_output=True, env={**os.environ, "CLAUDE_GROUP_CONFIG": str(BROKEN / "config.json")})
ok("F7 a broken Lint rules.json stops the fold: Lint guidelines stays a notepad, nothing is lost",
   (BROKEN / "notepads" / "Lint guidelines.md").read_text() == LINT_GUIDELINES and (BROKEN / "notepads" / "Lint rules.json").read_text() == "{ not json")

(T / "notepads" / "Lint rules.json").write_text(json.dumps(SHIPPED))
(REPO / ".gitignore").write_text("node_modules\ndist\n")
(REPO / "web").mkdir(exist_ok=True)
(REPO / "web" / "w.jsx").write_text("console.log(1);\nuseEffect(() => go(), []);\n")
(REPO / "dist").mkdir()
(REPO / "dist" / "bundle.js").write_text("console.log(1);\n")
Path(f"{ES}.out").write_text(json.dumps([{"filePath": str(REPO / "web" / "w.jsx"), "messages": [
    {"ruleId": "no-restricted-syntax", "message": "No debugging output left in.", "line": 1, "endLine": 1},
    {"ruleId": "react-hooks/exhaustive-deps", "message": "React Hook useEffect has a missing dependency: 'go'", "line": 2, "endLine": 2}]}]))
(FAKE / "ruff.out").write_text(json.dumps([{"filename": str(REPO / "api" / "a.py"), "code": "ERA001", "message": "Found commented-out code", "location": {"row": 3}}]))
os.environ["PATH"] = FAKE_FIRST
whole = rules.lint_repo(REPO)
os.environ["PATH"] = real_path
es_args = Path(f"{ES}.args").read_text().split("\n")
ok("R1 every finding in the repository counts, not only changed lines, with its file, line and text",
   [(f["rule"], f["path"], f["lines"], f["text"]) for f in whole["findings"]] == [
       ("L4", "web/w.jsx", [1, 1], "console.log(1);"), ("L2", "web/w.jsx", [2, 2], "useEffect(() => go(), []);"), ("L5", "api/a.py", [3, 3], "# one note")]
   and whole["missing"] == [] and whole["rules"] == [f"L{n}" for n in range(1, 16)])
ok("R2 the linter gets the repository's own files and none it ignores", "web/w.jsx" in es_args and "dist/bundle.js" not in es_args
   and not any(a.startswith("node_modules") for a in es_args) and "--stdin" not in es_args)
if system.WINDOWS:
    # git.exe finds its own files from where it stands, so its folder is used, not a link to it.
    only_git = Path(shutil.which("git")).parent
else:
    only_git = NOBIN
    (NOBIN / "git").symlink_to(shutil.which("git"))
os.environ["PATH"] = os.pathsep.join([str(only_git), *NODE_DIR])
lacking = rules.lint_repo(REPO)
os.environ["PATH"] = real_path
ok("R3 a linter that is not installed is named in plain words; the other language still runs",
   any(m.startswith("Ruff isn't installed") for m in lacking["missing"]) and [f["rule"] for f in lacking["findings"]] == ["L4", "L2"])
os.environ["PATH"] = FAKE_FIRST
os.environ["SHARED_SPACE_ROOT"] = str(T)
ok_tool, said = notepad_mcp.call("group.sh", ISSUE, "builder", "lint_repo", {"repo": "app"})
none_tool = notepad_mcp.call("group.sh", ISSUE, "builder", "lint_repo", {"repo": "nope"})
os.environ["PATH"] = real_path
kept = json.loads((G / "lint-repo.json").read_text())
ok("R4 the agent's tool answers the findings per repository, and the Rules page reads the same, kept in the group folder",
   ok_tool and json.loads(said)["repos"][0]["total"] == 3 and [r["repo"] for r in kept["repos"]] == [system.shell_path(REPO.resolve())]
   and len(kept["repos"][0]["findings"]) == 3 and none_tool == (False, "No task repository is called nope."))
cli = subprocess.run([sys.executable, str(HERE / "rules.py"), "lint-repo", str(G)], capture_output=True, text=True, env={**os.environ, "PATH": FAKE_FIRST})
ok("R5 rules.py lint-repo answers the same in JSON", [len(r["findings"]) for r in json.loads(cli.stdout)["repos"]] == [3])
ok("R8 the agent's tool keeps the check but writes no report notepad", not list(rules.SET.notepads_dir().glob("lint-check-repo-*")))
kept["repos"][0]["missing"] = [rules.not_installed(["eslint"], WEB)]
(G / "lint-repo.json").write_text(json.dumps(kept))
rep = json.loads(subprocess.run([sys.executable, str(HERE / "rules.py"), "lint-report", str(G)], capture_output=True, text=True).stdout)
text = rep["text"]
ok("R9 the report: named lint-check-repo-<date-time>; what was checked (branch, last commit), then Missing with each linter that "
   "isn't installed, then the findings as file:line",
   re.fullmatch(r"lint-check-repo-\d{4}-\d{2}-\d{2}-\d{4}", rep["name"]) is not None
   and text.index("## Checked") < text.index("## Missing") < text.index("## Findings")
   and f"**{REPO.name}** in `" in text and "branch `" in text and "last commit " in text
   and f"eslint isn't installed, so {WEB.name} wasn't checked. Install it to check this repository.\n" in text
   and "- `web/w.jsx:1` L4 " in text)
CRASH = T / "crashbin"
CRASH.mkdir()
fake_linter(CRASH / "ruff", "#!/bin/sh\necho 'ruff failed: unknown rule selector' >&2\nexit 2\n",
            "console.error('ruff failed: unknown rule selector');\nprocess.exitCode = 2;\n")
os.environ["PATH"] = f"{CRASH}{os.pathsep}{real_path}"
crashed = rules.lint_findings(str(REPO), "api/z.py", "", "x = 1\n")
os.environ["PATH"] = real_path
ok("R7 a linter that fails is not a pass: what it said is the reason nothing was checked",
   crashed[0] == [] and crashed[1] == ["lint rules were not checked for api/z.py: ruff failed: ruff failed: unknown rule selector"])
AMP = T / "amp"
AMP_ES = AMP / "node_modules" / ".bin" / "eslint"
AMP_ES.parent.mkdir(parents=True)
npm_program(AMP_ES, recording(AMP_ES))
Path(f"{AMP_ES}.out").write_text("[]")
(AMP / ".gitignore").write_text("node_modules\n")
(AMP / "a&b.js").write_text("x();\n")
git(AMP, "init", "-q")
(AMP / "node_modules" / "@typescript-eslint" / "eslint-plugin").mkdir(parents=True)
amp_path, was = real_path, (system.WINDOWS, rules.REPO_ESLINT)
if not system.WINDOWS:
    (T / "nodebin").mkdir()
    stand_in_program(T / "nodebin" / "node.exe", f'#!/bin/sh\nexec "{shutil.which("node")}" "$@"\n')
    amp_path = f"{T / 'nodebin'}{os.pathsep}{real_path}"
os.environ["PATH"], system.WINDOWS, rules.REPO_ESLINT = amp_path, True, ".bin/eslint.cmd"
amp_repo = rules.lint_repo(AMP)
amp_repo_args = Path(f"{AMP_ES}.args").read_text().split("\n")
amp_edit = rules.lint_findings(str(AMP), "a&b.js", "", "x();\n")
amp_edit_args = Path(f"{AMP_ES}.args").read_text().split("\n")
(AMP / "node_modules" / "eslint" / "package.json").unlink()
Path(f"{AMP_ES}.args").unlink()
amp_refused = rules.lint_findings(str(AMP), "a&b.js", "", "x();\n")
os.environ["PATH"], (system.WINDOWS, rules.REPO_ESLINT) = real_path, was
ok("A1 on Windows a file called a&b.js goes to node as one argument, with the package's own entry, never to eslint.cmd",
   amp_repo["missing"] == [] and "a&b.js" in amp_repo_args and amp_edit == ([], [])
   and amp_edit_args[amp_edit_args.index("--stdin-filename") + 1] == "a&b.js")
ok("A2 an eslint.cmd with no JavaScript entry is not started, and the warning says why",
   amp_refused[0] == [] and amp_refused[1][0].startswith("eslint is here only as eslint.cmd, which can't be given file names safely, so amp wasn't checked.")
   and not Path(f"{AMP_ES}.args").exists())
REAL = T / "real"
(REAL / "src").mkdir(parents=True)
(REAL / "package.json").write_text(json.dumps({"name": "real", "private": True, "dependencies": {"react": "18.3.1"}}))
npm = shutil.which("npm") and subprocess.run([shutil.which("npm"), "install", "--offline", "--no-audit", "--no-fund", "--save-dev", "eslint@9", "eslint-plugin-react-hooks@5"],
                                            cwd=REAL, capture_output=True, text=True, timeout=180)
if not npm or npm.returncode:
    print(f"skip R6 a real ESLint and eslint-plugin-react-hooks: npm could not install them offline ({'no npm' if not npm else next((x for x in npm.stderr.splitlines() if "error" in x.lower()), npm.stderr.strip()[:120] or "?")})")
else:
    (REAL / "src" / "a.jsx").write_text('import { useEffect } from "react";\nexport function A({ go }) {\n  useEffect(() => { go(); }, []);\n  return null;\n}\n')
    (REAL / ".gitignore").write_text("node_modules\n")
    git(REAL, "init", "-q")
    (T / "notepads" / "Lint rules.json").write_text(json.dumps({**SHIPPED, "rules": SHIPPED["rules"][1:2]}))
    real = rules.lint_repo(REAL)
    ok("R6 a real ESLint with eslint-plugin-react-hooks finds the useEffect without its dependency",
       [(f["rule"], f["path"], f["lines"]) for f in real["findings"]] == [("L2", "src/a.jsx", [3, 3])] and real["missing"] == [])

BREPO = T / "bw" / "web"
BREPO.mkdir(parents=True)
(BREPO / "package.json").write_text(json.dumps({"dependencies": {"react": "18"}, "scripts": {"lint": "eslint .", "build": "vite build"}}))
ok("B1 a React repository with a lint script gets its lint command; one without a lint script gets none",
   rules.repo_lint_command(BREPO) == "npm run lint" and rules.repo_lint_command(REAL) is None)

print(f"test_rules: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
