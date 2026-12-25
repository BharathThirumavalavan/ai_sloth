#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config" / "config.json"), PYTHONUTF8="1")
import steps

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def put(rel, data):
    p = T / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(data if isinstance(data, str) else json.dumps(data))
    return p


def run(*args):
    r = subprocess.run([sys.executable, str(HERE / "steps.py"), *args], capture_output=True, text=True, env={**os.environ, "AI_SLOTH_STEPS_ROOT": str(T)})
    return r.returncode, r.stdout, r.stderr


SCHEMA = {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": "A step", "type": "object",
          "required": ["id", "instruction", "may_change_code"],
          "properties": {"id": {"type": "string"}, "instruction": {"type": ["string", "array"]}, "model": {"type": "string", "enum": ["opus", "sonnet", "haiku"]},
                         "may_change_code": {"type": "boolean"}, "skills": {"type": "array", "items": {"type": "string"}}}}
v = steps.validate
ok("validate: a good step passes", v(SCHEMA, {"id": "plan", "instruction": "Plan it.", "may_change_code": False, "skills": ["a"]}) == [])
ok("validate: a missing required field is named", v(SCHEMA, {"id": "plan", "instruction": "x"}) == ["the file needs may_change_code"])
ok("validate: a wrong type is named with its field", v(SCHEMA, {"id": 3, "instruction": "x", "may_change_code": False}) == ["id should be string"])
ok("validate: a value outside enum is named", v(SCHEMA, {"id": "p", "instruction": "x", "may_change_code": True, "model": "gpt"}) == ['model should be one of "opus", "sonnet", "haiku"'])
ok("validate: items.type is checked per item", v(SCHEMA, {"id": "p", "instruction": "x", "may_change_code": True, "skills": ["a", 2]}) == ["skills[1] should be string"])
ok("validate: true is not an integer", v({"type": "integer"}, True) == ["the file should be integer"])
ok("validate: a keyword it does not know is refused, never skipped", any("minLength" in p for p in v({"type": "string", "minLength": 2}, "a")))
MAP = {"type": "object", "additionalProperties": {"type": "array", "items": {"type": "string"}, "minItems": 1}}
ok("validate: additionalProperties checks each value not named in properties; minItems counts",
   v(MAP, {"Review guidelines": ["review"], "Odd": [], "Bad": "review"}) == ["Odd needs at least 1 item", "Bad should be array"])
ok("validate: additionalProperties false names the extra key", v({"type": "object", "additionalProperties": False}, {"x": 1}) == ["the file should not have x"])

put("schema/step.schema.json", SCHEMA)
put("steps/plan.json", {"id": "plan", "name": "Plan", "kind": "builder", "instruction": ["Write the plan.", "Name a test per case."], "model": "opus",
                        "effort": "high", "may_change_code": False, "skills": ["pstack:architect", "brainstorming"], "done_when": "the user approves"})
put("steps/test.json", {"id": "test", "instruction": "Run the cases.", "model": "haiku", "may_change_code": False})
code, out, _ = run("list")
ok("list: every step file with its id, name, kind, model and effort", code == 0 and json.loads(out) == [
    {"name": "Plan", "kind": "builder", "model": "opus", "effort": "high", "id": "plan"}, {"name": None, "kind": None, "model": "haiku", "effort": None, "id": "test"}])
code, out, _ = run("prompt", "plan")
ok("prompt: the instruction lines, then the other fields; id, kind, model and effort stay with the engine",
   code == 0 and out.startswith("## Your step: Plan\n\nWrite the plan.\n\nName a test per case.\n") and "- skills: pstack:architect, brainstorming" in out
   and "- done_when: the user approves" in out and "opus" not in out and "- id:" not in out and "- kind:" not in out)
put("app/instructions.md", "# App rules\nAsk, never guess.\n")
ok("prompt: the app's instructions come first, then the step", run("prompt", "plan")[1].startswith("# App rules\nAsk, never guess.\n\n## Your step: Plan\n"))
(T / "app" / "instructions.md").unlink()
ok("field: one field as text, empty when missing", run("field", "plan", "model")[1] == "opus\n" and run("field", "test", "effort")[1] == "\n")
code, _, err = run("field", "nope", "model")
ok("field: an unknown step names the ones there are", code == 1 and "plan, test" in err)
put("steps/bad.json", {"id": "bad", "instruction": "x"})
code, _, err = run("list")
ok("list: a step file that breaks the schema stops it, naming the file and the field", code == 1 and "bad.json: the file needs may_change_code" in err)
(T / "steps" / "bad.json").unlink()
put("steps/twin.json", {"id": "plan", "instruction": "x", "may_change_code": True})
ok("list: two files with one id are refused", "the id plan is used by another step file too" in run("list")[2])
(T / "steps" / "twin.json").unlink()

REAL = HERE.parent
real_review = json.loads((REAL / "steps" / "review.json").read_text())
ok("review.json: lint is not one of Review's checks", "lint" not in real_review["checks"])

MINE = T / "config" / "steps"
steps.ROOT = T
ok("handoff: no handoff.json is said in words", steps.handoff()[0] is None and steps.handoff()[1])
SECTIONS = [{"heading": x, "holds": "..."} for x in ("Header", "Decisions", "Not verified", "Next")]
put("schema/handoff.json", {"file_sections": [{"holds": "..."}]})
ok("handoff: a section with no heading is refused", steps.handoff()[1] == ["handoff.json: file_sections[0] needs heading"])
put("schema/handoff.json", {"file_sections": SECTIONS})
ok("handoff: its sections in order", [x["heading"] for x in steps.handoff()[0]["file_sections"]] == ["Header", "Decisions", "Not verified", "Next"])
ok("sections: each heading's bullets, a ticked box dropped",
   steps.sections("## Header\ntask t1\n## Decisions\n- [x] Two ways shown\n- One way picked\n## Next\n- Build slice 1\n")
   == {"Header": [], "Decisions": ["Two ways shown", "One way picked"], "Next": ["Build slice 1"]})
real_handoff = json.loads((REAL / "schema" / "handoff.json").read_text())
ok("the app's own handoff.json passes and has no glance", steps.validate(steps.HANDOFF_SHAPE, real_handoff) == [] and "glance_fields" not in real_handoff)
put("plugin/skills/handoff/SKILL.md", "---\nname: handoff\n---\n")
put("app/tools.json", {"tools": [{"name": "progress"}]})
TRIAGE = {"id": "triage", "name": "Triage", "instruction": "Sort it.", "may_change_code": False, "skills": ["handoff"], "app_tools": ["progress"]}
ok("save: a new user step is written to the user's steps folder, made_by user", run("save", json.dumps(TRIAGE), "--new")[0] == 0
   and json.loads((MINE / "triage.json").read_text()) == {**TRIAGE, "made_by": "user"})
ok("save: a user step loads beside the shipped ones", [s["id"] for s in json.loads(run("list")[1])] == ["plan", "test", "triage"])
ok("tools: every session gets a shell, even a user step that lists none; one already listed is not repeated",
   run("tools", "triage")[1] == "Bash,Skill\n" and steps.harness_tools({"tools": ["Read", "Bash"]}) == ["Read", "Bash"])
ok("save --new: an id in use is refused", "There is a step with the id plan already." in run("save", json.dumps({**TRIAGE, "id": "plan"}), "--new")[2])
ok("save: a bad id, an unknown skill and an unknown ai_sloth tool are refused, named", "lowercase letters and dashes" in run("save", json.dumps({**TRIAGE, "id": "Tri/age"}))[2]
   and run("save", json.dumps({**TRIAGE, "skills": ["nope"], "app_tools": ["nada"]}))[2] == "There is no installed skill called nope.\nThere is no ai_sloth tool called nada.\n")
shipped_plan = steps.files(T / "steps")[0]["plan"]
saved = run("save", json.dumps({**shipped_plan, "skills": ["handoff"], "instruction": "My plan.", "custom_instruction": "Keep it short."}))
p = run("prompt", "plan")[1]
ok("save: a user file with a shipped id replaces it; custom_instruction comes after the fields, under its own heading; the new fields stay out",
   saved[0] == 0 and p.startswith("## Your step: Plan\n\nMy plan.\n") and p.endswith("\n## Your own instructions for this step\n\nKeep it short.\n")
   and not any(f"- {k}:" in p for k in ("custom_instruction", "made_by", "based_on", "removed")))
row = next(r for r in steps.catalog()["steps"] if r["step"]["id"] == "plan")
ok("catalog: an edited shipped step is made_by user, edited, based on the shipped version, not newer", (row["made_by"], row["edited"], row["newer"], row["step"]["based_on"])
   == ("user", True, False, steps.version(shipped_plan)))
put("steps/plan.json", {**shipped_plan, "instruction": ["Write the plan.", "Name a test per case.", "And one more."]})
ok("catalog: a shipped step changed after the user's edit says newer", next(r for r in steps.catalog()["steps"] if r["step"]["id"] == "plan")["newer"])
ok("remove: removed is hidden from offered(), but load() keeps it for tasks", run("remove", "test")[0] == 0 and "test" in steps.load()[0]
   and "test" not in steps.offered() and run("prompt", "test")[0] == 0)
ok("remove a step of the user's own deletes it: gone from the catalog and offered(), its running sessions still get their prompt, and --new may reuse its id",
   run("remove", "triage")[0] == 0 and "triage" not in [r["step"]["id"] for r in steps.catalog()["steps"]] and "triage" not in steps.offered()
   and run("prompt", "triage")[1].startswith("## Your step: Triage") and run("save", json.dumps(TRIAGE), "--new")[0] == 0
   and next(r for r in steps.catalog()["steps"] if r["step"]["id"] == "triage")["removed"] is False)
ok("guidelines-for: with no step list every guideline goes to the step", all(g["every_step"] for g in json.loads(run("guidelines-for", "plan")[1]))
   and run("guidelines-for", "nope")[0] == 1)
put("config/steps/test.json", {"id": "test", "instruction": "x"})
cat = steps.catalog()
ok("a broken user file is named under problems and the shipped one is used", run("list")[0] == 0 and run("prompt", "test")[1].startswith("## Your step: test\n\nRun the cases.")
   and cat["problems"] == ["Your steps folder, test.json: the file needs may_change_code (not used)"])
ok("reset: the user's copy goes and the shipped step is back; a step of the user's own has no shipped one", run("reset", "plan")[0] == 0
   and "My plan." not in run("prompt", "plan")[1] and "no shipped one" in run("reset", "triage")[2])
(MINE / "test.json").unlink()
ok("catalog: the steps, problems, skills and ai_sloth tools; no flows", set(steps.catalog()) == {"steps", "problems", "skills", "app_tools"})
put("steps/plan.json", {**json.loads((T / "steps" / "plan.json").read_text()), "icon": "checklist"})
put("config/steps/plan.json", {"id": "plan", "instruction": "Mine.", "may_change_code": False})
shown = steps.icons()
ok("icons: an edited copy without one keeps the shipped icon; a step without one, or no step, shows chat_bubble",
   [shown["plan"], shown["test"], shown[None]] == ["checklist", "chat_bubble", "chat_bubble"])
(MINE / "plan.json").unlink()
real = [json.loads(f.read_text()) for f in (REAL / "steps").glob("*.json")]
ok("icons: each shipped session type has its own", {s["id"]: s.get("icon") for s in real} == {"normal": "chat", "setup": "extension", "brainstorm": "lightbulb", "research": "travel_explore",
   "identify": "troubleshoot", "plan": "checklist", "implement": "build", "test": "science", "review": "rate_review", "write-up": "article"})
ok("icons: the icon stays out of the session's prompt", "checklist" not in steps.prompt({"id": "plan", "name": "Plan", "icon": "checklist", "instruction": "x"}))

put("steps/plan.json", {**json.loads((T / "steps" / "plan.json").read_text()), "names": ["Blueprint", "Compass"]})
ok("names: a new session gets a name from its type's list that the task has not used", steps.session_name("plan", {"Blueprint"}) == "Compass")
ok("names: with every name used, the type's name and the first free number", steps.session_name("plan", {"Blueprint", "Compass", "Plan #1"}) == "Plan #2")
ok("names: a type of the user's own without names starts at #1", steps.session_name("triage", set()) == "Triage #1")
put("config/steps/plan.json", {"id": "plan", "instruction": "Mine.", "may_change_code": False})
ok("names: an edited copy without names keeps the shipped names", steps.session_name("plan", set()) in {"Blueprint", "Compass"})
(MINE / "plan.json").unlink()
ok("names: the names stay out of the session's prompt", "Megamind" not in steps.prompt({"id": "plan", "name": "Plan", "names": ["Megamind"], "instruction": "x"}))
put("config/steps/plan.json", {"id": "plan", "instruction": "Mine.", "may_change_code": False, "icon": "map"})
edited = steps.icons()["plan"]
(MINE / "plan.json").unlink()
ok("icons: an edited copy's icon shows at once, and goes with the copy",
   (edited, steps.icons()["plan"] != "map") == ("map", True))
ok("icons: an unknown type has the chat icon", steps.icons()["no-such-type"] == "chat_bubble")
real_schema = json.loads((REAL / "schema" / "step.schema.json").read_text())
ok("names: each shipped type has at least 10 different names, none a type's own name; Brainstorm has Megamind",
   all(len(set(s["names"])) == len(s["names"]) >= 10 and not {x["name"] for x in real} & set(s["names"]) for s in real)
   and "Megamind" in next(s for s in real if s["id"] == "brainstorm")["names"])
ok("names: a names field that is not a list of words is refused", steps.validate(real_schema, {**real[0], "names": [3]}) == ["names[0] should be string"])

print(f"test_steps: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
