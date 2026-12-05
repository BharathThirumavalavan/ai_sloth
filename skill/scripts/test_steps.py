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

ok("flow: no flows.json is said in words", run("flow", "feature", "journey")[0] == 1)
put("flows.json", {"sizes": [{"id": "breeze"}], "flows": [{"id": "feature", "name": "Feature", "steps": {"breeze": ["plan"], "journey": ["plan", "test"], "odyssey": ["plan", "gone"]}}]})
ok("flow: the step ids of a flow and size, in order", run("flow", "feature", "journey")[1] == '["plan", "test"]\n')
ok("flow: an unknown flow or size names the ones there are", "the flows are feature" in run("flow", "bug", "journey")[2]
   and "its sizes are breeze, journey, odyssey" in run("flow", "feature", "huge")[2])
ok("flow: a step with no step file is refused, named", "gone" in run("flow", "feature", "odyssey")[2])
ok("flows: flows.json as it is, for the window", json.loads(run("flows")[1])["sizes"] == [{"id": "breeze"}])
REAL = HERE.parent
for f in ("feature", "bug", "research"):
    for z in ("breeze", "journey", "odyssey"):
        got = subprocess.run([sys.executable, str(HERE / "steps.py"), "flow", f, z], capture_output=True, text=True, env={**os.environ, "AI_SLOTH_STEPS_ROOT": str(REAL)})
        ok(f"flow: the app's own {f} {z} has step files for every step; Brainstorm and Plan stay separate steps",
           got.returncode == 0 and len(set(json.loads(got.stdout))) == len(json.loads(got.stdout)))
real_review = json.loads((REAL / "steps" / "review.json").read_text())
ok("review.json: lint is not one of Review's checks (it is Implement's build check)", "lint" not in real_review["checks"])

ok("handoff: no handoff.json is said in words", run("headings")[0] == 1)
SECTIONS = [{"heading": x, "holds": "..."} for x in ("Header", "Decisions", "Not verified", "Next")]
put("schema/handoff.json", {"file_sections": SECTIONS})
ok("handoff: a handoff.json without glance fields is refused", "handoff.json: the file needs glance_fields" in run("headings")[2])
put("schema/handoff.json", {"file_sections": SECTIONS, "glance_fields": [
    {"field": "Agreed", "from": "Decisions", "holds": "What was agreed"}, {"field": "Not verified yet", "holds": "Copied from the file's Not verified section"},
    {"field": "Next", "holds": "Copied from the file's Next section"}, {"field": "Mood", "holds": "nothing says where"}]})
ok("headings: one per line, in the order of file_sections", run("headings")[1] == "Header\nDecisions\nNot verified\nNext\n")
h = put("docs/handoffs/step1.md", "## Header\ntask t1\n## Decisions\n- [x] Two ways shown\n- One way picked\n## Next\n- Build slice 1\n")
code, _, err = run("check-handoff", str(h))
ok("check-handoff: a missing heading is named", code == 1 and "Not verified" in err and "Decisions" not in err)
h.write_text(h.read_text() + "## Not verified\n- The cache size\n")
ok("check-handoff: every heading there passes", run("check-handoff", str(h))[0] == 0)
ok("check-handoff: a file that is not there is said in words", "is not there" in run("check-handoff", str(T / "none.md"))[2])
g = json.loads(run("glance", str(h))[1])
ok("glance: each field from its section's bullets (from, else 'Copied from the file's X section'); a field with no section is empty",
   [g["Agreed"], g["Not verified yet"], g["Next"], g["Mood"]] == [["Two ways shown", "One way picked"], ["The cache size"], ["Build slice 1"], []])

SPEC = Path(os.environ.get("AI_SLOTH_STEP_SPEC") or Path.home() / "Development/tools/ai_sloth/docs/step-spec")
if (SPEC / "skill" / "schema" / "step.schema.json").is_file():
    def spec(*args):
        return subprocess.run([sys.executable, str(HERE / "steps.py"), *args], capture_output=True, text=True, env={**os.environ, "AI_SLOTH_STEPS_ROOT": str(SPEC / "skill")})
    r, hs = spec("list"), spec("headings")
    ok("the research agent's skill folder passes as it is: 10 step files, the handoff headings from Header to Next",
       r.returncode == 0 and len(json.loads(r.stdout)) == 10 and hs.stdout.startswith("Header\nAgreed\n") and hs.stdout.endswith("Next\n"))
    p = spec("prompt", "implement").stdout
    ok("the research agent's implement step: its app instructions first, then the step", p.find("## Your step: Implement") > 0 and p.startswith(
        (SPEC / "skill" / "app" / "instructions.md").read_text().rstrip()))
    hf = put("spec-handoff.md", "".join(f"## {x}\n- {x} item\n" for x in hs.stdout.strip().split("\n")))
    g = json.loads(spec("glance", str(hf)).stdout)
    ok("the research agent's glance: Agreed, Not verified yet and Next each from its own section",
       spec("check-handoff", str(hf)).returncode == 0 and [g["Agreed"], g["Not verified yet"], g["Next"]] == [["Agreed item"], ["Not verified item"], ["Next item"]])
else:
    print(f"skip the research agent's files: none at {SPEC}")

print(f"test_steps: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
