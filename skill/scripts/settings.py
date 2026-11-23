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
Three presets are built in: low (one session that plans and builds), medium (the three sessions as they always
were) and high (the three sessions on the strongest model). "custom" and any other name are the user's own, kept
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
    "low": {"about": "One session that plans and builds. The cheapest; for a small, clear change.",
            "agents": [{"name": "coordinator", "role": "solo", "model": "sonnet", "effort": "medium"}]},
    "medium": {"about": "Coordinator, builder and tester: the team as it always was.",
               "agents": [{"name": "coordinator", "role": "coordinator", "model": "opus", "effort": "high"},
                          {"name": "builder", "role": "builder", "model": "opus", "effort": "medium"},
                          {"name": "tester", "role": "tester", "model": "sonnet", "effort": "medium"}]},
    "high": {"about": "Coordinator, builder and tester, all on the strongest model. For hard or risky work.",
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
        raise Wrong(f"{CONFIG} is not valid JSON ({e}). Fix it, or move it away to start from the defaults.") from e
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
        raise Wrong(f"{path.name} in the task's notes folder is not valid JSON ({e})") from e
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
    p = merged(merged({"agents": BUILTIN["medium"]["agents"], "steps": STEPS, "side_bar": SIDE_BAR}, BUILTIN.get(name)), own)
    return {"name": name, "about": str(p.get("about") or ""), "agents": agents(p["agents"], name),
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
            assert "not valid JSON" in str(e)
        assert for_task(g)["steps"] == STEPS and "not valid JSON" in for_task(g)["problem"] and set(for_task(g)["permissions"].values()) == {"ask-each-time"}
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
