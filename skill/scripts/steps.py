#!/usr/bin/env python3
HELP = """Step files and the handoff file a step ends with. The research agent writes the files; this only reads and checks them.
  steps.py list                   every step file: id, name, model, effort (JSON); a file that breaks the schema stops it
  steps.py prompt <id>            the step's part of its session's prompt: its instruction, then its other fields
  steps.py field <id> <name>      one field as plain text (empty when the step file has none)
  steps.py tools <id>             the harness tools its session may use, comma-separated (Skill added when it names skills)
  steps.py headings               the headings every handoff file has, one per line
  steps.py check-handoff <file>   the handoff file has every heading; what is missing otherwise
  steps.py glance <file>          what the user glances at between steps, one list per glance field of handoff.json (JSON)
  steps.py flows                  flows.json as it is: the sizes and flows the window offers (JSON)
  steps.py flow <flow> <size>     the step ids a task of that flow and size runs, in order (JSON)
Files: <root>/steps/*.json against <root>/schema/step.schema.json, <root>/flows.json and <root>/schema/handoff.json; root is the skill
folder (the one folder the app build ships), or AI_SLOTH_STEPS_ROOT."""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(os.environ.get("AI_SLOTH_STEPS_ROOT") or Path(__file__).resolve().parent.parent)
NOTES = {"$schema", "$id", "$comment", "title", "description", "examples", "default"}
KNOWN = NOTES | {"type", "required", "enum", "properties", "items"}
TYPES = {"object": dict, "array": list, "string": str, "integer": int, "number": (int, float), "boolean": bool, "null": type(None)}
HANDOFF_SHAPE = {"type": "object", "required": ["file_sections", "glance_fields"], "properties": {
    "file_sections": {"type": "array", "items": {"type": "object", "required": ["heading"], "properties": {"heading": {"type": "string"}}}},
    "glance_fields": {"type": "array", "items": {"type": "object", "required": ["field"],
                                                 "properties": {"field": {"type": "string"}, "from": {"type": "string"}, "holds": {"type": "string"}}}}}}
COPIED = re.compile(r"[Cc]opied from the file's (.+?) section")
OWN = ("id", "name", "kind", "model", "effort", "instruction")


def validate(schema, data, at=""):
    where = at or "the file"
    bad = [f"the schema uses {k}, which this check does not know (it knows {', '.join(sorted(KNOWN - NOTES))})" for k in schema if k not in KNOWN]
    if "type" in schema:
        want = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if any(t not in TYPES for t in want):
            return bad + [f"the schema names a type this check does not know: {schema['type']}"]
        if not any(isinstance(data, TYPES[t]) and not (t in ("integer", "number") and isinstance(data, bool)) for t in want):
            return bad + [f"{where} should be {' or '.join(want)}"]
    if "enum" in schema and data not in schema["enum"]:
        bad.append(f"{where} should be one of {', '.join(map(json.dumps, schema['enum']))}")
    if isinstance(data, dict):
        bad += [f"{where} needs {k}" for k in schema.get("required", []) if k not in data]
        for k, sub in schema.get("properties", {}).items():
            if k in data:
                bad += validate(sub, data[k], f"{at}.{k}" if at else k)
    if isinstance(data, list) and "items" in schema:
        for i, x in enumerate(data):
            bad += validate(schema["items"], x, f"{where}[{i}]")
    return bad


def read(path):
    try:
        return json.loads(Path(path).read_text()), None
    except (OSError, ValueError) as e:
        return None, f"{Path(path).name} cannot be read: {e}"


def load():
    schema, why = read(ROOT / "schema" / "step.schema.json")
    if why:
        return {}, [why]
    steps, bad = {}, []
    for f in sorted((ROOT / "steps").glob("*.json")):
        s, why = read(f)
        p = [why] if why else validate(schema, s)
        sid = str(s.get("id") or f.stem) if isinstance(s, dict) else f.stem
        if not p and sid in steps:
            p = [f"the id {sid} is used by another step file too"]
        if p:
            bad += [f"{f.name}: {x}" for x in p]
        else:
            steps[sid] = s
    return steps, bad


def flow_steps(flow, size):
    f, why = read(ROOT / "flows.json")
    if why:
        return None, why
    flows = f.get("flows") if isinstance(f, dict) and isinstance(f.get("flows"), list) else []
    fl = next((x for x in flows if isinstance(x, dict) and x.get("id") == flow), None)
    if fl is None:
        return None, f"There is no flow {flow}; the flows are {', '.join(str(x.get('id')) for x in flows if isinstance(x, dict)) or 'none'}."
    got = (fl.get("steps") or {}).get(size)
    if not isinstance(got, list) or not got:
        return None, f"The {fl.get('name') or flow} flow has no size {size}; its sizes are {', '.join(fl.get('steps') or {}) or 'none'}."
    have, _ = load()
    missing = [i for i in got if i not in have]
    if missing:
        return None, f"flows.json names steps with no step file that can be read: {', '.join(map(str, missing))}."
    return list(got), None


def handoff():
    h, why = read(ROOT / "schema" / "handoff.json")
    if why:
        return None, [why]
    bad = validate(HANDOFF_SHAPE, h)
    return (None, [f"handoff.json: {x}" for x in bad]) if bad else (h, [])


def sections(text):
    out, cur = {}, None
    for line in text.splitlines():
        m = re.match(r"#+\s+(.*?)\s*$", line)
        if m:
            cur = out.setdefault(m.group(1), [])
        elif cur is not None and re.match(r"\s*[-*]\s+", line):
            cur.append(re.sub(r"^\s*[-*]\s+(\[[ xX]\]\s+)?", "", line).strip())
    return out


def missing_headings(h: dict, sec: dict) -> list:
    return [x["heading"] for x in h["file_sections"] if x["heading"] not in sec]


def glance_from(f):
    m = COPIED.search(f.get("holds") or "")
    return f.get("from") or (m.group(1) if m else None)


def glance(h: dict, text: str) -> dict:
    sec = sections(text)
    return {x["field"]: sec.get(glance_from(x), []) for x in h["glance_fields"]}


def prompt(s):
    app = ROOT / "app" / "instructions.md"
    say = s.get("instruction") or ""
    lines = ([app.read_text().rstrip(), ""] if app.is_file() else []) + [
        f"## Your step: {s.get('name') or s.get('id')}", "", "\n\n".join(say) if isinstance(say, list) else str(say).strip(), ""]
    for k, v in s.items():
        if k not in OWN:
            lines.append(f"- {k}: {', '.join(map(str, v)) if isinstance(v, list) else v}")
    return "\n".join(lines).rstrip() + "\n"


def harness_tools(step: dict) -> list:
    tools = list(step.get("tools") or [])
    return tools + (["Skill"] if (step.get("skills") or step.get("user_skills")) and "Skill" not in tools else [])


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "flows":
        f, why = read(ROOT / "flows.json")
        print(why or json.dumps(f), file=sys.stderr if why else sys.stdout)
        return 1 if why else 0
    if cmd == "flow":
        got, why = flow_steps(*(argv[2:4] + ["", ""])[:2])
        print(why or json.dumps(got), file=sys.stderr if why else sys.stdout)
        return 1 if why else 0
    if cmd in ("list", "prompt", "field", "tools"):
        steps, bad = load()
        if bad:
            print("The step files have problems:\n" + "\n".join(f"- {x}" for x in bad), file=sys.stderr)
            return 1
        if cmd == "list":
            print(json.dumps([{k: s.get(k) for k in ("name", "kind", "model", "effort")} | {"id": i} for i, s in steps.items()]))
            return 0
        if len(argv) < 3 or argv[2] not in steps:
            print(f"There is no step file with the id {argv[2] if len(argv) > 2 else '(none given)'}; the steps are {', '.join(steps) or 'none'}.", file=sys.stderr)
            return 1
        s = steps[argv[2]]
        if cmd == "prompt":
            print(prompt(s), end="")
        elif cmd == "tools":
            print(",".join(harness_tools(s)))
        else:
            v = s.get(argv[3]) if len(argv) > 3 else None
            print("" if v is None else v if isinstance(v, str) else json.dumps(v))
        return 0
    if cmd in ("headings", "check-handoff", "glance"):
        h, bad = handoff()
        if bad:
            print("\n".join(bad), file=sys.stderr)
            return 1
        heads = [x["heading"] for x in h["file_sections"]]
        if cmd == "headings":
            print("\n".join(heads))
            return 0
        f = Path(argv[2]) if len(argv) > 2 else None
        if not f or not f.is_file():
            print(f"The handoff file {f or '(none given)'} is not there; the step writes it before it ends.", file=sys.stderr)
            return 1
        sec = sections(f.read_text())
        if cmd == "check-handoff":
            missing = missing_headings(h, sec)
            if missing:
                print(f"{f.name} needs these headings: {', '.join(missing)}.", file=sys.stderr)
                return 1
            return 0
        print(json.dumps(glance(h, f.read_text()) | {"file": str(f)}))
        return 0
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
