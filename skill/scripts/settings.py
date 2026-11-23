#!/usr/bin/env python3
"""settings.py: what the user may set for ai_sloth tasks, and what holds when they set nothing.

Two files, both plain JSON the user edits by hand:
  ~/.config/claude-group/config.json   the rules for every task (never written by the tools, except `save` and `rm`
                                       below, which the user runs)
  <task folder>/<task id>.json         one task's record; its "overrides" change a rule for that task only

A PRESET is one named set of three things:
  agents    the sessions a task starts with: for each its name, its role card (coordinator, builder, tester or solo),
            extra instructions, model and effort
  steps     the steps the window lists, each with the sign that says the task reached it
  side_bar  which groups the window's side bar shows, in which order
Three presets are built in, and the window calls them by size: low (Small: one session that plans and builds), medium
(Medium: coordinator, builder and tester) and high (Large: the three sessions on the strongest model). "custom" and any other name are the user's own, kept
under "presets" in config.json. A preset that leaves a part out takes that part from medium.

    settings.py launch [preset]            the sessions to start, as JSON (checked; refused in words when wrong)
    settings.py show [preset]              one preset in full, as JSON
    settings.py list                       every preset: its name, where it comes from, its sessions
    settings.py save <name> [group folder] keep a preset under that name: a running task's own, or a copy of the default
    settings.py rm <name>                  delete a saved preset
    settings.py path                       where config.json is
    settings.py --selftest
"""
import json
import os
import re
import sys
from pathlib import Path

CONFIG = Path(os.environ.get("CLAUDE_GROUP_CONFIG", "~/.config/claude-group/config.json")).expanduser()

ROLES = ("coordinator", "builder", "tester", "solo")  # the role cards in roles/: what a session is told and allowed
EFFORTS = ("low", "medium", "high", "xhigh", "max")
# A session's name is part of its terminal's name (sloth-<task id>-<name>, 32 characters at most, so 11 here, the
# length of "coordinator") and of a shell variable, so it is small letters and digits only.
NAME = re.compile(r"[a-z][a-z0-9]{0,10}")

# Each step's sign is one of these names, or {"file": "<pattern in the task's notes folder>", "text": "<optional>"}.
SIGNS = {
    "start": "always: the first step",
    "plan_agreed": "the user approved the plan",
    "building": "a piece of work was approved for edits on this machine",
    "built": "a build report is in (reports/point-*-build.md)",
    "tested": "a test or check report is in (reports/*-test.md, reports/*-check.md)",
    "done": "the full run's report is in, or a pull request of the task is merged",
    "pull_request_open": "the task has a pull request",
    "pull_request_merged": "a pull request of the task is merged",
}
STEPS = [{"name": "Pre-plan", "when": "start"}, {"name": "Plan", "when": "plan_agreed"}, {"name": "Build", "when": "building"},
         {"name": "Test", "when": "built"}, {"name": "Review", "when": "tested"}, {"name": "Done", "when": "done"}]
SIDE_BAR = ["steps", "changes", "team", "secrets", "pad", "files", "tasks"]  # the groups the window has (index.html data-group)

# What a task may be asked to approve (the kinds of approval card), and what the user allows for each:
#   ask            the user is asked; in vibe mode the card also offers "Approve always" (the default)
#   ask-each-time  the user is asked every time: "Approve always" is never offered for this kind
#   deny           a card of this kind cannot be made at all in this task
# This only narrows what the window offers. It never approves anything: that is always the user's click in the window.
KINDS = ("implement", "commit", "push", "linear-comment", "slack-message")
PERMISSIONS = ("ask", "ask-each-time", "deny")

BUILTIN = {
    "low": {"words": "Small", "about": "I'm printing hello world.",
            "agents": [{"name": "coordinator", "role": "solo", "model": "sonnet", "effort": "medium"}]},
    "medium": {"words": "Medium", "about": "I'm shipping a feature people will use.",
               "agents": [{"name": "coordinator", "role": "coordinator", "model": "opus", "effort": "high"},
                          {"name": "builder", "role": "builder", "model": "opus", "effort": "medium"},
                          {"name": "tester", "role": "tester", "model": "sonnet", "effort": "medium"}]},
    "high": {"words": "Large", "about": "I'm building systems for national defence contracts.",
             "agents": [{"name": "coordinator", "role": "coordinator", "model": "opus", "effort": "high"},
                        {"name": "builder", "role": "builder", "model": "opus", "effort": "high"},
                        {"name": "tester", "role": "tester", "model": "opus", "effort": "medium"}]},
}
DEFAULTS = {"preset": "medium", "presets": {},
            "pull_requests": {"match_task_id": True, "match_in": ["title", "description", "branch"], "made_in_task": "mine",
                              "ignore_branches": ["main", "master", "dev-main"]},
            "artifacts": {"record": True},
            "permissions": {k: "ask" for k in KINDS}}


class Wrong(Exception):
    """A setting the user wrote cannot be used; the message says which, and what is allowed."""


def mistake_at(e):
    """Where a file stops being JSON, in a reader's words. The parser's own sentence is written for programmers."""
    return f"the mistake is at line {e.lineno}, character {e.colno}" if isinstance(e, json.JSONDecodeError) else "it cannot be read"


def tilde(path):
    """A path as a person writes it: the home folder as ~, so a long one fits a line."""
    home = str(Path.home())
    return "~" + str(path)[len(home):] if str(path).startswith(home + os.sep) else str(path)


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def merged(base, over):
    """base with over laid on it, key by key; a list or a value in over replaces the one in base."""
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = merged(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def config():
    """config.json over the defaults. A file that is not JSON is refused in words, never silently ignored."""
    try:
        text = CONFIG.read_text()
    except OSError:
        return merged(DEFAULTS, {})
    try:
        own = json.loads(text)
    except ValueError as e:
        raise Wrong(f"{tilde(CONFIG)} is not valid JSON: {mistake_at(e)}. Fix it, or move it away to start from the defaults.") from e
    if not isinstance(own, dict):
        raise Wrong(f"{CONFIG} must hold one JSON object")
    return merged(DEFAULTS, own)


def task_id(folder_name):
    """The id the user started the task with: the folder's name without the front's prefix."""
    return re.sub(r"^(sloth|ai-plier)-", "", folder_name)


def record_of(g):
    """A task's own record. None yet: empty. One that cannot be read is said, never passed over: its overrides may
    be what keeps a kind of approval asked every time."""
    path = Path(g) / f"{task_id(Path(g).name)}.json"
    try:
        text = path.read_text()
    except OSError:
        return {}
    try:
        r = json.loads(text)
    except ValueError as e:
        raise Wrong(f"{path.name} in the task's notes folder is not valid JSON: {mistake_at(e)}") from e
    if not isinstance(r, dict):
        raise Wrong(f"{path.name} in the task's notes folder must hold one JSON object")
    return r


def preset(name=None, cfg=None):
    """One preset in full: {name, about, agents, steps, side_bar}, each part checked. The user's preset of a built-in's
    name is laid over the built-in; a part a preset leaves out is medium's."""
    cfg = config() if cfg is None else cfg
    name = name or cfg.get("preset") or "medium"
    own = (cfg.get("presets") or {}).get(name)
    if name not in BUILTIN and own is None:
        hint = " `ai_sloth preset save custom` makes one for you to edit." if name == "custom" else ""
        raise Wrong(f"no preset named {name}. There are: {', '.join(names(cfg))}.{hint}")
    if own is not None and not isinstance(own, dict):
        raise Wrong(f"preset {name} must be an object with any of: agents, steps, side_bar")
    every = side_bar(cfg["side_bar"], "config.json") if "side_bar" in cfg else SIDE_BAR  # the side bar set for every task
    p = merged(merged({"agents": BUILTIN["medium"]["agents"], "steps": STEPS, "side_bar": every}, BUILTIN.get(name)), own)
    # "words" is what the window calls a built-in preset (its size). It names the preset, not its team: a built-in the
    # user changed keeps the word, and the line of facts beside it says what the team now is.
    return {"name": name, "words": BUILTIN.get(name, {}).get("words", ""), "about": str(p.get("about") or ""), "agents": agents(p["agents"], name),
            "steps": steps(p["steps"], f"preset {name}"), "side_bar": side_bar(p["side_bar"], f"preset {name}")}


def names(cfg=None):
    cfg = config() if cfg is None else cfg
    return [*BUILTIN, *[n for n in (cfg.get("presets") or {}) if n not in BUILTIN]]


def agents(listed, where):
    """The sessions of a preset, each {name, role, model, effort, instructions}, checked: who talks to the user must be
    one session named coordinator (role coordinator or solo); solo works alone; a coordinator needs a builder."""
    if not isinstance(listed, list) or not listed:
        raise Wrong(f"preset {where}: agents must be a list with at least one session")
    out = []
    for a in listed:
        if not isinstance(a, dict):
            raise Wrong(f"preset {where}: each agent is an object such as {{\"role\": \"builder\", \"model\": \"opus\", \"effort\": \"medium\"}}")
        role = a.get("role") or a.get("name")
        if role not in ROLES:
            raise Wrong(f"preset {where}: role {role!r} is not one of {', '.join(ROLES)}")
        name = a.get("name") or ("coordinator" if role == "solo" else role)
        if not isinstance(name, str) or not NAME.fullmatch(name) or name == "conversation":
            raise Wrong(f"preset {where}: a session's name is 1 to 11 small letters and digits, starting with a letter (got {name!r})")
        effort, model, extra = a.get("effort") or "medium", a.get("model") or "sonnet", a.get("instructions") or ""
        if effort not in EFFORTS:
            raise Wrong(f"preset {where}: {name}'s effort {effort!r} is not one of {', '.join(EFFORTS)}")
        if not isinstance(model, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,63}", model):
            raise Wrong(f"preset {where}: {name}'s model {model!r} is not a model name (for example opus, sonnet, haiku)")
        if not isinstance(extra, str) or len(extra) > 4000:
            raise Wrong(f"preset {where}: {name}'s instructions must be text, 4000 characters at most")
        out.append({"name": name, "role": role, "model": model, "effort": effort, "instructions": extra})
    seen = [a["name"] for a in out]
    if len(set(seen)) != len(seen):
        raise Wrong(f"preset {where}: two sessions share a name ({', '.join(sorted({n for n in seen if seen.count(n) > 1}))}); give each its own \"name\"")
    lead = [a for a in out if a["role"] in ("coordinator", "solo")]
    if len(lead) != 1 or lead[0]["name"] != "coordinator":
        raise Wrong(f"preset {where}: exactly one session talks to the user, with role coordinator or solo, and its name is coordinator")
    if lead[0]["role"] == "solo" and len(out) > 1:
        raise Wrong(f"preset {where}: a solo session plans and builds alone; use role coordinator to give it a builder or a tester")
    if lead[0]["role"] == "coordinator" and not any(a["role"] == "builder" for a in out):
        raise Wrong(f"preset {where}: a coordinator writes no code, so it needs at least one session with role builder")
    return out


def steps(listed, where):
    if not isinstance(listed, list) or not listed:
        raise Wrong(f"{where}: steps must be a list with at least one step")
    out = []
    for s in listed:
        s = {"name": s} if isinstance(s, str) else s
        if not isinstance(s, dict) or not isinstance(s.get("name"), str) or not 0 < len(s["name"].strip()) <= 24:
            raise Wrong(f"{where}: each step has a name of 24 characters at most, such as {{\"name\": \"Review\", \"when\": \"tested\"}}")
        when = s.get("when") or next((k for k, d in zip([x["when"] for x in STEPS], STEPS) if d["name"].lower() == s["name"].strip().lower()), None)
        if isinstance(when, dict):
            if not isinstance(when.get("file"), str) or not when["file"] or when["file"].startswith(("/", "~")) or ".." in when["file"]:
                raise Wrong(f"{where}: step {s['name']}: \"file\" is a pattern inside the task's notes folder, such as reports/staging.md")
            when = {"file": when["file"], **({"text": str(when["text"])} if when.get("text") else {})}
        elif when not in SIGNS:
            raise Wrong(f"{where}: step {s['name']}: \"when\" must be one of {', '.join(SIGNS)}, or {{\"file\": \"<pattern>\"}}")
        out.append({"name": s["name"].strip(), "when": when})
    if len({s["name"].lower() for s in out}) != len(out):
        raise Wrong(f"{where}: two steps share a name")
    return out


def side_bar(listed, where):
    if not isinstance(listed, list) or any(x not in SIDE_BAR for x in listed):
        raise Wrong(f"{where}: side_bar is a list of any of: {', '.join(SIDE_BAR)}")
    return list(dict.fromkeys(listed))


def permissions(own, where):
    """Each kind's permission, the user's over the default."""
    if not isinstance(own, dict) or any(k not in KINDS or v not in PERMISSIONS for k, v in own.items()):
        raise Wrong(f"{where}: permissions name any of {', '.join(KINDS)}, each as one of {', '.join(PERMISSIONS)}")
    return {**DEFAULTS["permissions"], **own}


def for_task(g):
    """What one task shows: the steps and side bar of the preset it started with, changed by its record's overrides.
    A setting that cannot be used falls back to the defaults and is named in "problem", so the window never breaks
    on a typing mistake."""
    g = Path(g)
    j = load(g / "group.json", {})
    try:
        cfg = config()
        name = j.get("preset") if j.get("preset") in names(cfg) else None
        p = preset(name or cfg.get("preset"), cfg) if name or cfg.get("preset") in names(cfg) else preset("medium", cfg)
        over = record_of(g).get("overrides") or {}
        return {"preset": j.get("preset") or p["name"], "steps": steps(over["steps"], "this task's overrides") if "steps" in over else p["steps"],
                "side_bar": side_bar(over["side_bar"], "this task's overrides") if "side_bar" in over else p["side_bar"],
                "permissions": permissions({**permissions(cfg.get("permissions") or {}, "config.json"), **(over.get("permissions") or {})}, "this task's overrides"),
                "problem": None}
    except Wrong as e:  # a setting that cannot be read never loosens anything: every kind is then asked each time
        return {"preset": j.get("preset") or "medium", "steps": STEPS, "side_bar": SIDE_BAR,
                "permissions": {k: "ask-each-time" for k in KINDS}, "problem": str(e)}


PRESET_NAME = re.compile(r"[a-z][a-z0-9-]{0,23}")


def pull_requests(own):
    if not isinstance(own, dict) or set(own) - set(DEFAULTS["pull_requests"]):
        raise Wrong(f"pull_requests may hold: {', '.join(DEFAULTS['pull_requests'])}")
    out = merged(DEFAULTS["pull_requests"], own)
    if out["made_in_task"] not in ("mine", "anyone", "off") or not isinstance(out["match_task_id"], bool):
        raise Wrong('pull_requests: "made_in_task" is mine, anyone or off, and "match_task_id" is true or false')
    for key, allowed in (("match_in", ("title", "description", "branch")), ("ignore_branches", None)):
        v = out[key]
        if not isinstance(v, list) or not all(isinstance(x, str) and x and (allowed is None or x in allowed) for x in v):
            raise Wrong(f'pull_requests: "{key}" is a list of ' + ("branch names" if allowed is None else ", ".join(allowed)))
    return out


def own_file():
    """config.json as the user wrote it; {} when there is none. Refused in words when it cannot be read."""
    if not CONFIG.exists():
        return {}
    try:
        own = json.loads(CONFIG.read_text())
    except ValueError as e:
        raise Wrong(f"{tilde(CONFIG)} is not valid JSON: {mistake_at(e)}. Fix it by hand first; nothing was saved.") from e
    if not isinstance(own, dict):
        raise Wrong(f"{CONFIG} must hold one JSON object")
    return own


def overview(g=None):
    """Everything a settings page shows: every preset in full, what holds for every task, what this task changed for
    itself, and the words a page may offer (roles, efforts, signs, side bar groups, kinds of approval)."""
    out = {"path": str(CONFIG), "roles": list(ROLES), "efforts": list(EFFORTS), "signs": SIGNS, "groups": SIDE_BAR, "kinds": list(KINDS),
           "permission_values": list(PERMISSIONS), "usual_steps": STEPS, "problem": None, "presets": [], "task": None}
    try:
        cfg = config()
    except Wrong as e:
        cfg, out["problem"] = merged(DEFAULTS, {}), str(e)
    out["default"] = cfg.get("preset") if cfg.get("preset") in names(cfg) else "medium"
    for n in names(cfg):
        source = "built in" if n in BUILTIN and n not in (cfg.get("presets") or {}) else "built in, changed by you" if n in BUILTIN else "yours"
        try:
            out["presets"].append({**preset(n, cfg), "source": source, "problem": None})
        except Wrong as e:
            out["presets"].append({"name": n, "words": BUILTIN.get(n, {}).get("words", ""), "about": "", "agents": [], "steps": STEPS, "side_bar": SIDE_BAR, "source": source, "problem": str(e)})
    for key, check, usual in (("side_bar", lambda v: side_bar(v, "config.json"), SIDE_BAR), ("permissions", lambda v: permissions(v, "config.json"), DEFAULTS["permissions"]),
                              ("pull_requests", pull_requests, DEFAULTS["pull_requests"])):
        try:
            out[key] = check(cfg[key]) if key in cfg else usual
        except Wrong as e:
            out[key], out["problem"] = usual, out["problem"] or str(e)
    out["artifacts"] = {"record": bool((cfg.get("artifacts") or {}).get("record", True))}
    if g is not None:
        g = Path(g)
        shown = for_task(g)
        try:
            over = record_of(g).get("overrides") or {}
        except Wrong:
            over = {}
        out["task"] = {"id": task_id(g.name), "file": str(g / f"{task_id(g.name)}.json"), "preset": shown["preset"], "steps": shown["steps"], "side_bar": shown["side_bar"],
                       "permissions": shown["permissions"], "own": sorted(k for k in ("steps", "side_bar", "permissions") if k in over), "problem": shown["problem"]}
    return out


def act(action, data, g=None):
    """One change the user makes on a settings page, checked whole before anything is written. Returns what to say."""
    data = data if isinstance(data, dict) else {}
    name = data.get("name")
    if action == "task":  # this task only: its record's overrides; a part given as null goes back to the preset's
        if g is None:
            raise Wrong("no task is open")
        path = Path(g) / f"{task_id(Path(g).name)}.json"
        record = record_of(g)
        over = dict(record.get("overrides") or {})
        for key, check in (("steps", lambda v: steps(v, "this task")), ("side_bar", lambda v: side_bar(v, "this task")), ("permissions", lambda v: permissions(v, "this task"))):
            if key in data:
                if data[key] is None:
                    over.pop(key, None)
                else:  # permissions keep only what the task itself says: the rest stays whatever holds for every task
                    over[key] = dict(data[key]) if check(data[key]) and key == "permissions" else check(data[key])
        record["overrides"] = over
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(record, indent=2) + "\n")
        tmp.replace(path)
        return "Saved for this task only."
    own = own_file()
    presets = own.setdefault("presets", {})
    if action == "preset_import" and isinstance(data.get("preset"), dict):
        name = name or data["preset"].get("name")  # the name written in the file, unless another is given
    if action in ("preset_save", "preset_copy", "preset_rename", "preset_import") and (not isinstance(name, str) or not PRESET_NAME.fullmatch(name)):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    if action == "preset_save":
        kept = presets.get(name) if isinstance(presets.get(name), dict) else {}
        new = {**kept, "agents": [{k: v for k, v in a.items() if v != "" or k != "instructions"} for a in agents(data.get("agents"), name)],
               "steps": steps(data.get("steps"), f"preset {name}")}
        presets[name] = new
        said = f"Saved preset {name}. It applies to tasks you start next."
    elif action in ("preset_copy", "preset_rename"):
        src = data.get("from")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}")
        if action == "preset_rename":
            if src not in presets or src in BUILTIN:
                raise Wrong(f"{src} is built in, so it cannot be renamed; copy it instead")
            own["presets"] = presets = {(name if k == src else k): v for k, v in presets.items()}  # it keeps its place in the list
            if own.get("preset") == src:
                own["preset"] = name
            said = f"Renamed {src} to {name}."
        else:
            p = preset(src, merged(DEFAULTS, own))
            presets[name] = {"about": f"Copy of {src}", "agents": [{k: v for k, v in a.items() if v != "" or k != "instructions"} for a in p["agents"]], "steps": p["steps"]}
            said = f"Copied {src} to {name}."
    elif action == "preset_import":  # a preset written elsewhere, as one JSON object
        p = data.get("preset")
        if not isinstance(p, dict):
            raise Wrong('an imported preset is one JSON object, such as {"name": "mine", "agents": [{"role": "coordinator"}, {"role": "builder"}]}')
        if set(p) - {"name", "about", "agents", "steps", "side_bar"}:
            raise Wrong(f"an imported preset may hold name, about, agents, steps and side_bar, not: {', '.join(sorted(set(p) - {'name', 'about', 'agents', 'steps', 'side_bar'}))}")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}. Give this one another name, or delete that one first")
        new = {"about": str(p.get("about") or "")[:200], "agents": [{k: v for k, v in a.items() if v != "" or k != "instructions"} for a in agents(p.get("agents"), name)]}
        for key, check in (("steps", lambda v: steps(v, f"preset {name}")), ("side_bar", lambda v: side_bar(v, f"preset {name}"))):
            if key in p:  # a part the file leaves out is medium's, as for any preset
                new[key] = check(p[key])
        presets[name] = new
        said = f"Imported preset {name}. It applies to tasks you start next."
    elif action == "preset_delete":
        if name not in presets:
            raise Wrong(f"{name} is built in and unchanged, so there is nothing to delete")
        del presets[name]
        if own.get("preset") == name and name not in BUILTIN:
            del own["preset"]
        said = f"{name} is back to how it is built in." if name in BUILTIN else f"Deleted preset {name}."
    elif action == "preset_from_task":
        if g is None:
            raise Wrong("no task is open")
        save(name, g)
        return f"Saved this task's team, steps and side bar as preset {name}."
    elif action == "default":
        if name not in names(merged(DEFAULTS, own)):
            raise Wrong(f"no preset named {name}")
        own["preset"] = name
        said = f"New tasks start with {name}."
    elif action == "every_task":  # what holds for every task, whatever its preset
        for key, check in (("side_bar", lambda v: side_bar(v, "the side bar")), ("permissions", lambda v: permissions(v, "permissions")), ("pull_requests", pull_requests)):
            if key in data:
                own[key] = dict(data[key]) if check(data[key]) and key == "permissions" else check(data[key])
        if "artifacts" in data:
            own["artifacts"] = {"record": bool((data["artifacts"] or {}).get("record"))}
        said = "Saved for every task."
    else:
        raise Wrong(f"unknown change: {action}")
    if not presets:
        own.pop("presets", None)
    write(own)
    return said


def save(name, group=None):
    """Keep a preset under a name in config.json: the one a task runs with (its sessions as started, its steps and
    side bar as shown), or with no task a copy of the default preset, ready to edit."""
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,23}", name):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    if name in BUILTIN and group is None:
        raise Wrong(f"{name} is built in. Save under another name, or edit \"presets\" in {CONFIG} by hand to change it.")
    if group:
        j, shown = load(Path(group) / "group.json", {}), for_task(group)
        listed = [{"name": n, **{k: a.get(k) for k in ("role", "model", "effort", "instructions") if a.get(k)}} for n, a in (j.get("agents") or {}).items()]
        if not listed:  # a task started before presets: its sessions as recorded, on the role cards of their names
            listed = [{"name": r, "role": "solo" if j.get("card") == "solo" else r, **(j.get("models") or {}).get(r, {})} for r in j.get("roles") or []]
        new = {"about": f"Saved from task {task_id(Path(group).name)}", "agents": agents(listed, name), "steps": shown["steps"], "side_bar": shown["side_bar"]}
    else:
        p = preset(None)
        new = {"about": f"Copy of {p['name']}", "agents": p["agents"], "steps": p["steps"], "side_bar": p["side_bar"]}
    own = load(CONFIG, {}) if CONFIG.exists() else {}
    if not isinstance(own, dict):
        raise Wrong(f"{CONFIG} must hold one JSON object")
    own.setdefault("presets", {})[name] = new
    write(own)
    return new


def remove(name):
    own = load(CONFIG, {})
    if not isinstance(own, dict) or name not in (own.get("presets") or {}):
        raise Wrong(f"no saved preset named {name}" + (" (it is built in)" if name in BUILTIN else ""))
    del own["presets"][name]
    if own.get("preset") == name:
        del own["preset"]  # back to the default
    write(own)


def write(own):
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG.with_suffix(".tmp")
    tmp.write_text(json.dumps(own, indent=2) + "\n")
    tmp.replace(CONFIG)


def listing(cfg=None):
    cfg = config() if cfg is None else cfg
    rows = []
    for n in names(cfg):
        try:
            p = preset(n, cfg)
            who = ", ".join(f"{a['name']} ({a['model']}, {a['effort']})" for a in p["agents"])
        except Wrong as e:
            who = f"cannot be used: {e}"
        source = "built in" if n in BUILTIN and n not in (cfg.get("presets") or {}) else "built in, changed by you" if n in BUILTIN else "yours"
        rows.append((n + (" *" if n == cfg.get("preset") else ""), source, who))
    return rows


def selftest():
    global CONFIG
    import tempfile
    cfg = merged(DEFAULTS, {})
    assert [a["name"] for a in preset("medium", cfg)["agents"]] == ["coordinator", "builder", "tester"]
    assert preset("medium", cfg)["agents"][0] == {"name": "coordinator", "role": "coordinator", "model": "opus", "effort": "high", "instructions": ""}
    assert preset("low", cfg)["agents"] == [{"name": "coordinator", "role": "solo", "model": "sonnet", "effort": "medium", "instructions": ""}]
    assert preset(None, cfg)["name"] == "medium" and preset("high", cfg)["steps"] == STEPS and preset("low", cfg)["side_bar"] == SIDE_BAR
    mine = merged(cfg, {"preset": "pair", "presets": {
        "pair": {"agents": [{"role": "coordinator", "model": "sonnet"}, {"role": "builder"}, {"name": "builder2", "role": "builder", "instructions": "Only the frontend."}],
                 "steps": ["Plan", {"name": "Staging", "when": {"file": "reports/staging.md"}}], "side_bar": ["team", "steps"]},
        "medium": {"agents": [{"role": "coordinator"}, {"role": "builder", "model": "haiku"}]}}})
    p = preset(None, mine)
    assert p["name"] == "pair" and [a["name"] for a in p["agents"]] == ["coordinator", "builder", "builder2"] and p["agents"][2]["instructions"] == "Only the frontend."
    assert p["steps"] == [{"name": "Plan", "when": "plan_agreed"}, {"name": "Staging", "when": {"file": "reports/staging.md"}}] and p["side_bar"] == ["team", "steps"]
    assert preset("medium", mine)["agents"][1]["model"] == "haiku", "the user's preset of a built-in's name wins"
    assert names(mine) == ["low", "medium", "high", "pair"]
    assert agents([{"role": "coordinator"}, {"role": "builder", "name": "b" * 11}], "t")[1]["name"] == "b" * 11
    for bad, said in (([{"role": "coordinator"}, {"role": "builder", "name": "b" * 12}], "1 to 11 small letters"),
                      ([{"role": "builder"}], "exactly one session talks to the user"), ([{"role": "coordinator"}], "needs at least one session with role builder"),
                      ([{"role": "solo"}, {"role": "builder"}], "plans and builds alone"), ([{"role": "coordinator"}, {"role": "builder"}, {"role": "builder"}], "share a name"),
                      ([{"role": "coordinator"}, {"role": "builder", "effort": "huge"}], "effort"), ([{"role": "coordinator"}, {"role": "builder", "name": "Bad Name"}], "small letters"),
                      ([{"role": "coordinator"}, {"role": "wizard"}], "not one of"), ([{"name": "lead", "role": "coordinator"}, {"role": "builder"}], "its name is coordinator"),
                      ([{"role": "coordinator"}, {"role": "builder", "model": "x; rm -rf"}], "not a model name")):
        try:
            agents(bad, "t")
            raise AssertionError(f"accepted: {bad}")
        except Wrong as e:
            assert said in str(e), (said, str(e))
    for bad in ([], [{"name": "X", "when": "never"}], [{"name": "A", "when": {"file": "../x"}}], ["Plan", "plan"], [{"name": "A" * 30, "when": "start"}]):
        try:
            steps(bad, "t")
            raise AssertionError(f"accepted: {bad}")
        except Wrong:
            pass
    try:
        preset("nope", cfg)
        raise AssertionError("an unknown preset was accepted")
    except Wrong as e:
        assert "no preset named nope" in str(e)
    with tempfile.TemporaryDirectory() as d:  # files: a task's overrides, a broken setting, save and rm
        CONFIG = Path(d) / "config.json"
        g = Path(d) / "sloth-pla-9"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "low", "roles": ["coordinator"], "card": "solo",
                                                  "agents": {"coordinator": {"role": "solo", "model": "sonnet", "effort": "medium", "instructions": ""}}}))
        assert for_task(g) == {"preset": "low", "steps": STEPS, "side_bar": SIDE_BAR, "permissions": {k: "ask" for k in KINDS}, "problem": None}
        CONFIG.write_text(json.dumps({"permissions": {"push": "ask-each-time", "slack-message": "deny"}}))
        (g / "pla-9.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "ask"}}}))
        assert for_task(g)["permissions"] == {"implement": "ask", "commit": "ask", "push": "ask-each-time", "linear-comment": "ask", "slack-message": "ask"}, "the task's own over the file's over the default"
        (g / "pla-9.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "sometimes"}}}))
        assert set(for_task(g)["permissions"].values()) == {"ask-each-time"} and "permissions name any of" in for_task(g)["problem"], "a mistake never loosens: all asked each time"
        CONFIG.unlink()
        (g / "pla-9.json").write_text(json.dumps({"overrides": {"side_bar": ["files"], "steps": ["Plan", "Done"]}}))
        assert for_task(g)["side_bar"] == ["files"] and [s["name"] for s in for_task(g)["steps"]] == ["Plan", "Done"]
        (g / "pla-9.json").write_text(json.dumps({"overrides": {"side_bar": ["nope"]}}))
        assert for_task(g)["side_bar"] == SIDE_BAR and "side_bar is a list of" in for_task(g)["problem"], "a mistake falls back and is named"
        (g / "pla-9.json").write_text("{not json")
        assert set(for_task(g)["permissions"].values()) == {"ask-each-time"} and "pla-9.json in the task's notes folder is not valid JSON" in for_task(g)["problem"]
        (g / "pla-9.json").unlink()
        assert save("quick", g)["agents"][0]["role"] == "solo" and preset("quick")["agents"][0]["model"] == "sonnet"
        assert save("mine")["agents"] == preset("medium")["agents"] and names() == ["low", "medium", "high", "quick", "mine"]
        remove("quick")
        assert names() == ["low", "medium", "high", "mine"]
        CONFIG.write_text("{not json")
        try:
            config()
            raise AssertionError("broken JSON was accepted")
        except Wrong as e:
            assert "not valid JSON: the mistake is at line " in str(e) and "Expecting" not in str(e), "said in a reader's words"
        assert for_task(g)["steps"] == STEPS and "not valid JSON" in for_task(g)["problem"] and set(for_task(g)["permissions"].values()) == {"ask-each-time"}
    with tempfile.TemporaryDirectory() as d:  # the settings pages: what they are shown, and each change they may make
        CONFIG = Path(d) / "config.json"
        g = Path(d) / "sloth-pla-9"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "medium", "roles": ["coordinator", "builder", "tester"]}))
        o = overview(g)
        assert [p["name"] for p in o["presets"]] == ["low", "medium", "high"] and o["default"] == "medium" and o["task"]["own"] == [] and o["problem"] is None
        team = [{"role": "coordinator", "model": "sonnet", "effort": "high"}, {"role": "builder", "instructions": "Only the api."}, {"name": "builder2", "role": "builder"}]
        assert act("preset_save", {"name": "pair", "agents": team, "steps": ["Plan", {"name": "Staging", "when": {"file": "reports/s.md"}}]}) == "Saved preset pair. It applies to tasks you start next."
        saved = json.loads(CONFIG.read_text())["presets"]["pair"]
        assert [a["name"] for a in saved["agents"]] == ["coordinator", "builder", "builder2"] and "instructions" not in saved["agents"][0] and saved["agents"][1]["instructions"] == "Only the api."
        for bad in ({"name": "Bad Name", "agents": team, "steps": ["Plan"]}, {"name": "x", "agents": [{"role": "builder"}], "steps": ["Plan"]}, {"name": "x", "agents": team, "steps": []}):
            try:
                act("preset_save", bad)
                raise AssertionError(f"saved: {bad}")
            except Wrong:
                pass
        assert "x" not in json.loads(CONFIG.read_text())["presets"], "a change that is wrong in one part saves nothing"
        act("default", {"name": "pair"})
        act("preset_copy", {"from": "pair", "name": "pair-two"})
        z = {"name": "came-in", "about": "From a file", "agents": [{"role": "coordinator"}, {"role": "builder", "instructions": "Only the api."}]}
        assert act("preset_import", {"preset": z}) == "Imported preset came-in. It applies to tasks you start next."
        assert preset("came-in")["agents"][1]["instructions"] == "Only the api." and preset("came-in")["steps"] == STEPS, "a part the file leaves out is medium's"
        for bad, why in (({"preset": z}, "already a preset named came-in"), ({"preset": {**z, "name": "x1", "tools": []}}, "not: tools"), ({"preset": {"name": "x2", "agents": [{"role": "builder"}]}}, "exactly one session talks to the user")):
            try:
                act("preset_import", bad)
                raise AssertionError(f"imported: {bad}")
            except Wrong as e:
                assert why in str(e), str(e)
        act("preset_delete", {"name": "came-in"})
        act("preset_rename", {"from": "pair", "name": "duo"})
        o = overview()
        assert [p["name"] for p in o["presets"]] == ["low", "medium", "high", "duo", "pair-two"] and o["default"] == "duo", "a renamed default stays the default"
        act("preset_save", {"name": "low", "agents": [{"name": "coordinator", "role": "solo", "model": "haiku", "effort": "low"}], "steps": ["Plan", "Done"]})
        assert next(p for p in overview()["presets"] if p["name"] == "low")["source"] == "built in, changed by you"
        assert act("preset_delete", {"name": "low"}) == "low is back to how it is built in." and preset("low")["agents"][0]["model"] == "sonnet"
        act("preset_delete", {"name": "duo"})
        assert overview()["default"] == "medium", "deleting the default falls back to medium"
        for wrong in (("preset_rename", {"from": "medium", "name": "m2"}), ("preset_copy", {"from": "pair-two", "name": "high"}), ("preset_delete", {"name": "high"}), ("default", {"name": "nope"})):
            try:
                act(*wrong)
                raise AssertionError(f"done: {wrong}")
            except Wrong:
                pass
        act("every_task", {"side_bar": ["team", "steps"], "permissions": {"push": "ask-each-time"}, "pull_requests": {"made_in_task": "off"}, "artifacts": {"record": False}})
        o = overview(g)
        assert o["side_bar"] == ["team", "steps"] and o["permissions"]["push"] == "ask-each-time" and o["pull_requests"]["made_in_task"] == "off" and o["artifacts"] == {"record": False}
        assert o["task"]["side_bar"] == ["team", "steps"] and preset("pair-two")["side_bar"] == ["team", "steps"], "the side bar set for every task reaches a task and a preset without its own"
        assert act("task", {"side_bar": ["files"], "steps": ["Plan", "Done"], "permissions": {"slack-message": "deny"}}, g) == "Saved for this task only."
        o = overview(g)["task"]
        assert o["own"] == ["permissions", "side_bar", "steps"] and o["side_bar"] == ["files"] and o["permissions"]["slack-message"] == "deny" and o["permissions"]["push"] == "ask-each-time"
        (g / "pla-9.json").write_text(json.dumps({**json.loads((g / "pla-9.json").read_text()), "pull_requests": [{"url": "u"}]}))
        act("task", {"side_bar": None}, g)
        kept = json.loads((g / "pla-9.json").read_text())
        assert "side_bar" not in kept["overrides"] and kept["pull_requests"] == [{"url": "u"}] and overview(g)["task"]["side_bar"] == ["team", "steps"], "the task's record keeps the rest"
        act("preset_from_task", {"name": "from-task"}, g)
        assert [a["name"] for a in preset("from-task")["agents"]] == ["coordinator", "builder", "tester"]
        CONFIG.write_text("{not json")
        try:
            act("default", {"name": "medium"})
            raise AssertionError("saved over a file that cannot be read")
        except Wrong as e:
            assert "nothing was saved" in str(e) and CONFIG.read_text() == "{not json"
        assert "not valid JSON" in overview(g)["problem"]
    print("settings: self-test passed")


def main(argv):
    try:
        if argv == ["--selftest"]:
            selftest()
        elif argv[:1] == ["launch"] and len(argv) <= 2:
            p = preset(argv[1] if len(argv) == 2 else None)
            print(json.dumps({"preset": p["name"], "agents": p["agents"]}))
        elif argv[:1] == ["show"] and len(argv) <= 2:
            print(json.dumps(preset(argv[1] if len(argv) == 2 else None), indent=2))
        elif argv == ["list"]:
            rows = [("PRESET", "FROM", "SESSIONS"), *listing()]
            w = [max(len(r[i]) for r in rows) for i in (0, 1)]
            print("\n".join(f"{r[0]:<{w[0]}}  {r[1]:<{w[1]}}  {r[2]}" for r in rows) + "\n* the one a new task starts with")
        elif argv[:1] == ["save"] and 2 <= len(argv) <= 3:
            save(argv[1], argv[2] if len(argv) == 3 else None)
            print(f"saved preset {argv[1]} in {CONFIG}")
        elif argv[:1] == ["rm"] and len(argv) == 2:
            remove(argv[1])
            print(f"deleted preset {argv[1]}")
        elif argv == ["path"]:
            print(CONFIG)
        else:
            sys.exit(__doc__)
    except Wrong as e:
        sys.exit(f"settings: {e}")


if __name__ == "__main__":
    main(sys.argv[1:])
