#!/usr/bin/env python3
HELP = """Step files: the session types, and the handoff file a session leaves. This only reads and checks them.
  steps.py list                   every step file: id, name, model, effort (JSON); a file that breaks the schema stops it
  steps.py prompt <id>            the step's part of its session's prompt: its instruction, then its other fields
  steps.py field <id> <name>      one field as plain text (empty when the step file has none)
  steps.py name <id>              a name for a new session of this type; the names the task has used come on stdin, one a line
  steps.py tools <id>             the harness tools its session may use, comma-separated (Skill added when it names skills)
  steps.py save <json> [--new]    one step file, checked, then written to the user's steps folder; --new refuses an id in use
  steps.py remove <id>            hides the step from the session type menu (a user's own step leaves Settings too: deleted);
                                  sessions that have it keep it
  steps.py reset <id>             drops the user's copy of a shipped step, so the shipped one is used again
  steps.py guidelines-for <id>    the guidelines that go to this step, each with every_step (JSON)
Files: <root>/steps/*.json against <root>/schema/step.schema.json, and <root>/schema/handoff.json; root is the skill
folder (the one folder the app build ships), or AI_SLOTH_STEPS_ROOT. The user's steps folder (settings.steps_dir) holds their own
step files and their edits of shipped ones (same id); each replaces the shipped one, and a broken one is skipped."""
import hashlib
import itertools
import json
import os
import random
import re
import sys
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import disk
import system

ROOT = Path(os.environ.get("AI_SLOTH_STEPS_ROOT") or Path(__file__).resolve().parent.parent)
NOTES = {"$schema", "$id", "$comment", "title", "description", "examples", "default"}
KNOWN = NOTES | {"type", "required", "enum", "properties", "items", "additionalProperties", "minItems"}
ID = re.compile(r"[a-z]+(?:-[a-z]+)*")
TYPES = {"object": dict, "array": list, "string": str, "integer": int, "number": (int, float), "boolean": bool, "null": type(None)}
HANDOFF_SHAPE = {"type": "object", "required": ["file_sections"], "properties": {
    "file_sections": {"type": "array", "items": {"type": "object", "required": ["heading"], "properties": {"heading": {"type": "string"}}}}}}
OWN = ("id", "name", "kind", "model", "effort", "instruction", "custom_instruction", "opens_with", "removed", "made_by", "based_on", "may_change_code", "icon", "names")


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
        extra = schema.get("additionalProperties", True)
        for k in (k for k in data if k not in schema.get("properties", {}) and extra is not True):
            bad += [f"{where} should not have {k}"] if extra is False else validate(extra, data[k], f"{at}.{k}" if at else k)
    if isinstance(data, list) and len(data) < schema.get("minItems", 0):
        bad.append(f"{where} needs at least {schema['minItems']} item{'s' if schema['minItems'] > 1 else ''}")
    if isinstance(data, list) and "items" in schema:
        for i, x in enumerate(data):
            bad += validate(schema["items"], x, f"{where}[{i}]")
    return bad


def read(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8")), None
    except (OSError, ValueError) as e:
        return None, f"{Path(path).name} cannot be read: {e}"


def settings_module():
    import settings
    return settings


def user_dir():
    return settings_module().steps_dir()


def files(d, own=False):
    schema, why = read(ROOT / "schema" / "step.schema.json")
    if why:
        return {}, [why]
    steps, bad = {}, []
    for f in sorted(d.glob("*.json")):
        s, why = read(f)
        p = [why] if why else validate(schema, s)
        sid = str(s.get("id") or f.stem) if isinstance(s, dict) else f.stem
        if not p and own and sid != f.stem:
            p = [f"its id should be {f.stem}, as the file is named"]
        if not p and sid in steps:
            p = [f"the id {sid} is used by another step file too"]
        if p:
            bad += [f"{f.name}: {x}" for x in p]
        else:
            steps[sid] = s
    return steps, bad


def mine():
    steps, bad = files(user_dir(), own=True)
    return steps, [f"Your steps folder, {x} (not used)" for x in bad]


def load():
    steps, bad = files(ROOT / "steps")
    return steps | mine()[0], bad


def loaded() -> dict:
    steps, bad = load()
    if bad:
        raise ValueError("The step files have problems:\n" + "\n".join(f"- {x}" for x in bad))
    return steps


def find(sid: str | None) -> dict:
    steps = loaded()
    if sid not in steps:
        raise ValueError(f"There is no step file with the id {sid or '(none given)'}; the steps are {', '.join(steps) or 'none'}.")
    return steps[sid]


def offered():
    return {i: s for i, s in load()[0].items() if not s.get("removed")}


def stamps(folder: Path) -> tuple:
    return tuple(sorted((f.name, *system.stamp_of(f)) for f in folder.glob("*.json")))


def icons() -> defaultdict[str, str]:
    own = user_dir()
    return defaultdict(lambda: "chat_bubble", icons_at((str(ROOT), str(own), stamps(ROOT / "steps"), stamps(own))))


@lru_cache(maxsize=1)
def icons_at(_stamps: tuple) -> dict:
    shipped = files(ROOT / "steps")[0]
    found = {i: s.get("icon") or shipped.get(i, {}).get("icon") for i, s in load()[0].items()}
    return {i: x for i, x in found.items() if x}


def session_name(sid, used):
    step, shipped = load()[0].get(sid) or {}, files(ROOT / "steps")[0].get(sid) or {}
    free = [n for n in step.get("names") or shipped.get("names") or [] if n not in used]
    if free:
        return random.choice(free)
    base = step.get("name") or sid
    return next(f"{base} #{n}" for n in itertools.count(1) if f"{base} #{n}" not in used)


def version(step):
    return hashlib.sha256(json.dumps(step, sort_keys=True).encode()).hexdigest()[:12]


def skill_names():
    return {f.parent.name for f in (ROOT / "plugin" / "skills").glob("*/SKILL.md")} | set(settings_module().installed()["skills"])


def app_tool_names():
    return {t.get("name") for t in ((read(ROOT / "app" / "tools.json")[0] or {}).get("tools") or [])}


def write(step):
    shipped = files(ROOT / "steps")[0].get(step["id"])
    base = ((mine()[0].get(step["id"]) or {}).get("based_on") or version(shipped)) if shipped else None
    step = {k: v for k, v in step.items() if k != "based_on"} | {"made_by": "user"} | ({"based_on": base} if base else {})
    user_dir().mkdir(parents=True, exist_ok=True)
    disk.save(user_dir() / f"{step['id']}.json", json.dumps(step, indent=2, ensure_ascii=False) + "\n")


def problems(step: dict, new: bool = False) -> list:
    if not isinstance(step, dict) or not ID.fullmatch(str(step.get("id"))):
        return ["A step's id is lowercase letters and dashes, as write-up."]
    schema, why = read(ROOT / "schema" / "step.schema.json")
    bad = [why] if why else validate(schema, step)
    if bad:
        return bad
    if new and (step["id"] in files(ROOT / "steps")[0] or step["id"] in offered()):
        bad.append(f"There is a step with the id {step['id']} already.")
    if step.get("kind") == "app" and (files(ROOT / "steps")[0].get(step["id"]) or {}).get("kind") != "app":
        bad.append("A step you make is a builder or a tester; app is for ai_sloth's own steps.")
    skills, tools = skill_names(), app_tool_names()
    bad += [f"There is no installed skill called {x}." for x in step.get("skills") or [] if x not in skills]
    bad += [f"There is no ai_sloth tool called {x}." for x in step.get("app_tools") or [] if x not in tools]
    return bad


def save(step, new=False):
    bad = problems(step, new)
    if not bad:
        write(step)
    return bad


def remove(sid):
    step = load()[0].get(sid)
    if step is None:
        return [f"There is no step {sid}."]
    write({**step, "removed": True})
    import rules
    return [f"The step is removed, but the guidelines' step list was not changed: {x}" for x in rules.map_drop_step(sid)]


def reset(sid):
    if sid not in files(ROOT / "steps")[0]:
        return [f"{sid} is not one of ai_sloth's own steps, so there is no shipped one to go back to."]
    (user_dir() / f"{sid}.json").unlink(missing_ok=True)
    return []


def catalog():
    shipped, (own, bad) = files(ROOT / "steps")[0], mine()
    shown = icons()
    rows = [{"step": s, "icon": shown[i], "made_by": "user" if i in own else "app", "edited": i in shipped and i in own, "removed": bool(s.get("removed")),
             "newer": i in shipped and i in own and s.get("based_on") != version(shipped[i])} for i, s in (shipped | own).items()
            if i in shipped or not s.get("removed")]
    return {"steps": rows, "problems": bad, "skills": sorted(skill_names()), "app_tools": sorted(app_tool_names())}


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


def prompt(s):
    app = ROOT / "app" / "instructions.md"
    say = s.get("instruction") or ""
    lines = ([app.read_text(encoding="utf-8").rstrip(), ""] if app.is_file() else []) + [
        f"## Your step: {s.get('name') or s.get('id')}", "", "\n\n".join(say) if isinstance(say, list) else str(say).strip(), ""]
    for k, v in s.items():
        if k not in OWN:
            lines.append(f"- {k}: {', '.join(map(str, v)) if isinstance(v, list) else v}")
    own = str(s.get("custom_instruction") or "").strip()
    lines += ["", "## Your own instructions for this step", "", own] if own else []
    return "\n".join(lines).rstrip() + "\n"


def harness_tools(step: dict) -> list:
    tools = list(step.get("tools") or [])
    # Every session proposes and saves its goal with group.sh.
    tools += [] if "Bash" in tools else ["Bash"]
    return tools + (["Skill"] if (step.get("skills") or step.get("user_skills")) and "Skill" not in tools else [])


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd in ("save", "remove", "reset") and len(argv) > 2 and argv[3:] in ([], ["--new"] if cmd == "save" else []):
        try:
            bad = save(json.loads(argv[2]), argv[3:] == ["--new"]) if cmd == "save" else (remove if cmd == "remove" else reset)(argv[2])
        except ValueError as e:
            bad = [f"The step is not JSON: {e}"]
        print("\n".join(bad), file=sys.stderr)
        return 1 if bad else 0
    if cmd == "guidelines-for" and len(argv) == 3:
        if argv[2] not in load()[0]:
            print(f"There is no step {argv[2]}.", file=sys.stderr)
            return 1
        import rules
        m = rules.step_map()[0]
        print(json.dumps([{"name": p["name"], "every_step": p["name"] not in m} for p in rules.for_step(argv[2])]))
        return 0
    if cmd in ("list", "prompt", "field", "tools", "name"):
        try:
            s = loaded() if cmd == "list" else find("".join(argv[2:3]))
        except ValueError as e:
            print(e, file=sys.stderr)
            return 1
        if cmd == "list":
            print(json.dumps([{k: x.get(k) for k in ("name", "kind", "model", "effort")} | {"id": i} for i, x in s.items()]))
        elif cmd == "prompt":
            print(prompt(s), end="")
        elif cmd == "name":
            print(session_name(argv[2], set(sys.stdin.read().splitlines())))
        elif cmd == "tools":
            print(",".join(harness_tools(s)))
        else:
            v = s.get(argv[3]) if len(argv) > 3 else None
            print("" if v is None else v if isinstance(v, str) else json.dumps(v))
        return 0
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
