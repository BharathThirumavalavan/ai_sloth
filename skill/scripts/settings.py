#!/usr/bin/env python3
HELP = """settings.py: what the user may set for ai_sloth tasks, and what holds when they set nothing.

Two files, both plain JSON the user edits by hand:
  ~/.config/ai_sloth/config.json       the rules for every task (never written by the tools, except `save` and `rm`
                                       below, which the user runs)
  <task folder>/<task id>.json         one task's record; its "overrides" change a rule for that task only

A PRESET is what a task's sessions get beyond their session type: its connections (the MCP servers they may use) and
which groups the window's side bar shows, in which order. "default" is built in and adds nothing; any other name is
the user's own, kept under "presets" in config.json. A preset that leaves a part out takes it from the default.

The settings folder (~/.config/ai_sloth) also holds presets/, notepads/ (the global notepads, rules.py), skills/ (skills.py) and steps/ (the user's session types, steps.py). Until it has anything in it, the older
~/.config/claude-group is read; the first change copies that folder's files into the new one (never moves or deletes).

A preset may also be a folder, presets/<name>/ beside config.json (settings.py install copies one there):
  preset.json   the parts above, plus what only a folder preset holds: allow and deny (extra tool rules), mcp (extra
                MCP servers, --mcp-config shape), hooks (extra hook entries; {preset} is the folder)
  roles/approvals.md   replaces the built-in rules on what needs the user's yes
  sections/*.md     extra prompt sections, in name order
A preset only adds: it can allow only the tools it names, and never a command the engine denies.

    settings.py launch [preset]            the preset a new task starts with, as JSON (checked; refused in words when wrong)
    settings.py show [preset]              one preset in full, as JSON
    settings.py list                       every preset: its name, where it comes from, its connections
    settings.py save <name> [group folder] keep a preset under that name: a running task's own, or a copy of the default
    settings.py rm <name>                  delete a saved preset
    settings.py path                       where config.json is
    settings.py command                    what starts each session: claude or ccs claude (session_command)
    settings.py folders                    the settings folder in use, then the older one it is copied from
    settings.py parts <group folder>       what the task's preset adds to its sessions' prompts and permissions, checked
    settings.py check [preset]             the tools a preset names that this machine lacks (a warning only)
    settings.py install <folder> [--replace]   copy a preset folder in; one of that name is replaced only with --replace
    settings.py --selftest
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import disk

SETTINGS_DIR = Path.home() / ".config/ai_sloth"
OLD_DIR = Path.home() / ".config/claude-group"


def settings_dir():
    return SETTINGS_DIR if any(SETTINGS_DIR.glob("*")) or not OLD_DIR.is_dir() else OLD_DIR


CONFIG = Path(os.environ["CLAUDE_GROUP_CONFIG"]).expanduser() if os.environ.get("CLAUDE_GROUP_CONFIG") else settings_dir() / "config.json"


def own_folder():
    global CONFIG
    if CONFIG.parent == OLD_DIR and not os.environ.get("CLAUDE_GROUP_CONFIG"):
        shutil.copytree(OLD_DIR, SETTINGS_DIR, dirs_exist_ok=True, symlinks=True)
        CONFIG = SETTINGS_DIR / "config.json"


def presets_dir():
    return CONFIG.parent / "presets"


def notepads_dir():
    return CONFIG.parent / "notepads"


def skills_dir():
    return CONFIG.parent / "skills"


def steps_dir():
    return CONFIG.parent / "steps"


EFFORTS = ("low", "medium", "high", "xhigh", "max")
SIDE_BAR = ["changes", "secrets", "pad", "files", "tasks"]
RETIRED_GROUPS = ("steps", "team")

KINDS = ("implement", "commit", "push", "pull-request", "pull-request-edit")
RETIRED = ("task_platform", "messages", "issue_pattern", "linear-comment", "slack-message", "agents", "steps", "includes", "report_rules")
PERMISSIONS = ("ask", "deny")

BUILTIN = {"default": {"words": "Default", "about": "No connections of its own."}}
DEFAULTS = {"preset": "default", "presets": {},
            "pull_requests": {"match_task_id": True, "match_in": ["title", "description", "branch"], "made_in_task": "mine",
                              "ignore_branches": ["main", "master", "dev-main"]},
            "artifacts": {"record": True}, "session_command": "claude",
            "permissions": {k: "ask" for k in KINDS}}


class Wrong(Exception):
    pass


def mistake_at(e):
    return f"the mistake is at line {e.lineno}, character {e.colno}" if isinstance(e, json.JSONDecodeError) else "it cannot be read"


def tilde(path):
    home = str(Path.home())
    return "~" + str(path)[len(home):] if str(path).startswith(home + os.sep) else str(path)


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


BUNDLED_SKILLS = ("artifact-capabilities", "artifact-design", "artifact-diagramming", "batch", "claude-api", "claude-approvals",
                  "claude-in-chrome", "code-review", "dataviz", "debug", "deep-research", "design", "design-sync", "doctor",
                  "fewer-permission-prompts", "init", "keybindings-help", "loop", "plugin-authoring", "run", "run-skill-generator",
                  "schedule", "security-review", "ship", "ship-local", "simplify", "steward", "update-config", "verify",
                  "workflow-authoring")


NO_CONNECTIONS = {"tools": []}
NEVER_ALLOWED = ("git commit", "git push", "gh pr create", "gh pr merge", "herdr-core send", "hc send")
FOLDER_KEYS = {"name", "about", "words", "side_bar", "connections", "allow", "deny", "mcp", "hooks", *RETIRED}
STAGED = {}


def current(own):
    return {k: v for k, v in own.items() if k not in RETIRED} if isinstance(own, dict) else own


def folder_preset(name):
    if name in BUILTIN or not isinstance(name, str) or not PRESET_NAME.fullmatch(name):
        return None
    d = STAGED.get(name) or presets_dir() / name
    f = d / "preset.json"
    if not f.is_file():
        return None
    try:
        p = json.loads(f.read_text())
    except ValueError as e:
        raise Wrong(f"{tilde(f)} is not valid JSON: {mistake_at(e)}") from e
    if not isinstance(p, dict) or set(p) - FOLDER_KEYS:
        raise Wrong(f"{tilde(f)} must be one object with any of: {', '.join(sorted(FOLDER_KEYS - set(RETIRED)))}")
    return d, current(p)


def connections(c, where):
    c = NO_CONNECTIONS if c is None else current(c)
    if not isinstance(c, dict) or set(c) - set(NO_CONNECTIONS) \
            or not isinstance(c.get("tools", []), list) or not all(isinstance(t, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", t) for t in c.get("tools", [])):
        raise Wrong(f'preset {where}: connections is {{"tools": [MCP server names]}}')
    return {"tools": list(dict.fromkeys(c.get("tools", [])))}


def allowed(rule, servers, where):
    m = re.fullmatch(r"mcp__([A-Za-z0-9_-]+?)(?:__\w+)?", rule) if isinstance(rule, str) else None
    if m and m[1] in servers and not m[1].startswith(("claude_ai_Linear", "claude_ai_Slack")):
        return rule
    b = re.fullmatch(r"Bash\((.+)\)", rule) if isinstance(rule, str) else None
    cmd = re.sub(r"\s+", " ", b[1].rstrip("*").strip()) if b else ""
    if b and cmd and not any(n.startswith(cmd) or cmd.startswith(n) or f"/{n}" in cmd for n in NEVER_ALLOWED):
        return rule
    raise Wrong(f"preset {where}: allow rule {rule!r} is refused. A preset may allow only an MCP tool it names (mcp__<a server in its "
                f"connections.tools or mcp>) or a shell command Bash(<command>*) that the engine never denies; it can never "
                f"loosen a deny rule, a card or a guard")


def parts(g):
    j = load(Path(g) / "group.json", {})
    try:
        cfg = config()
    except Wrong:
        cfg = {}
    name = j.get("preset") or cfg.get("preset") or "default"
    kept = ((cfg.get("presets") or {}).get(name) or {}) if isinstance((cfg.get("presets") or {}).get(name), dict) else {}
    out = {"name": name, "dir": None, "connections": dict(NO_CONNECTIONS), "allow": [], "deny": [], "mcp": {}, "hooks": {}, "roles": {}, "sections": []}
    found = folder_preset(name)
    if "connections" in kept:
        out["connections"] = connections(kept["connections"], name)
    if not found:
        return out
    d, p = found
    conn = connections(kept["connections"] if "connections" in kept else p.get("connections"), name)
    mcp = p.get("mcp") or {}
    if not isinstance(mcp, dict) or set(mcp) - {"mcpServers"} or not isinstance(mcp.get("mcpServers", {}), dict):
        raise Wrong(f'preset {name}: mcp is {{"mcpServers": {{<name>: {{"command": ..., "args": [...]}}}}}}')
    servers = {*conn["tools"], *mcp.get("mcpServers", {})}
    deny = p.get("deny") or []
    if not isinstance(deny, list) or not all(isinstance(x, str) and x for x in deny):
        raise Wrong(f"preset {name}: deny is a list of permission rules")
    hooks = p.get("hooks") or {}
    if not isinstance(hooks, dict) or not all(isinstance(v, list) and all(isinstance(h, dict) for h in v) for v in hooks.values()):
        raise Wrong(f"preset {name}: hooks is {{<event>: [{{\"matcher\": ..., \"hooks\": [{{\"type\": \"command\", \"command\": ...}}]}}]}}")
    approvals = d / "roles" / "approvals.md"
    out.update(dir=str(d), connections=conn, allow=[allowed(a, servers, name) for a in p.get("allow") or []], deny=deny, mcp=mcp,
               hooks=json.loads(json.dumps(hooks).replace("{preset}", str(d))),
               roles={"approvals": str(approvals)} if approvals.is_file() else {},
               sections=[str(f) for f in sorted((d / "sections").glob("*.md"))])
    return out


def installed():
    home = Path(os.environ.get("AI_SLOTH_CLAUDE_HOME", "~/.claude")).expanduser()
    skills = {f"{f.parents[2].name}:{f.parent.name}" for f in skills_dir().glob("*/skills/*/SKILL.md") if not f.parents[2].name.startswith(".")}
    tools = set()
    for f in (home.parent / ".claude.json", home / ".claude.json") if "AI_SLOTH_CLAUDE_HOME" not in os.environ else (home / ".claude.json",):
        tools |= set((load(f, {}) or {}).get("mcpServers") or {})
    return {"skills": sorted(skills | set(BUNDLED_SKILLS)), "tools": sorted(tools)}


def check(name=None):
    p, have = preset(name), installed()
    return {"missing_tools": [t for t in p["connections"]["tools"] if t not in have["tools"]]}


def install(src, replace=False):
    src = Path(src).expanduser().resolve()
    own_folder()
    if not (src / "preset.json").is_file():
        raise Wrong(f"{tilde(src)} has no preset.json: a preset folder holds preset.json, and may hold roles/, sections/ and scripts/")
    try:
        name = json.loads((src / "preset.json").read_text()).get("name") or src.name
    except (ValueError, AttributeError) as e:
        raise Wrong(f"{tilde(src / 'preset.json')} is not one JSON object") from e
    if not isinstance(name, str) or not PRESET_NAME.fullmatch(name) or name in BUILTIN:
        raise Wrong(f"{name!r} cannot be a folder preset's name: small letters, digits and dashes, and not default")
    dest = presets_dir() / name
    if dest.exists() and not replace:
        raise Wrong(f"there is already a preset {name} in {tilde(presets_dir())}; nothing was copied")
    tmp = presets_dir() / f".{name}.new"
    shutil.rmtree(tmp, ignore_errors=True)
    shutil.copytree(src, tmp)
    STAGED[name] = tmp
    try:
        preset(name, merged(DEFAULTS, {}))
        parts_for(name)
    except Wrong:
        shutil.rmtree(tmp)
        raise
    finally:
        STAGED.pop(name, None)
    if dest.exists():
        shutil.rmtree(dest)
    tmp.replace(dest)
    return name


def with_imported(p: dict) -> dict:
    imported = (load(CONFIG.parent / "mcp.json", {}) or {}).get("mcpServers") or {}
    return {**p, "mcp": {"mcpServers": {**imported, **(p["mcp"].get("mcpServers") or {})}}} if imported else p


def parts_for(name):
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        (Path(t) / "group.json").write_text(json.dumps({"preset": name}))
        return parts(t)


def merged(base, over):
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = merged(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def config():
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
    return re.sub(r"^(sloth|ai-plier)-", "", folder_name)


def record_of(g):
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


def default_of(cfg):
    return cfg.get("preset") if cfg.get("preset") in names(cfg) else "default"


def preset(name=None, cfg=None):
    cfg = config() if cfg is None else cfg
    name = name or default_of(cfg)
    own = (cfg.get("presets") or {}).get(name)
    folder = folder_preset(name)
    if name not in BUILTIN and own is None and folder is None:
        raise Wrong(f"no preset named {name}. There are: {', '.join(names(cfg))}.")
    if own is not None and not isinstance(own, dict):
        raise Wrong(f"preset {name} must be an object with any of: about, connections, side_bar")
    every = side_bar(cfg["side_bar"], "config.json") if "side_bar" in cfg else SIDE_BAR
    p = merged(merged(merged({"side_bar": every}, BUILTIN.get(name)), folder[1] if folder else None), current(own))
    return {"name": name, "words": str(p.get("words") or ""), "about": str(p.get("about") or ""),
            "side_bar": side_bar(p["side_bar"], f"preset {name}"), "connections": connections(p.get("connections"), name),
            "folder": str(folder[0]) if folder else None}


def names(cfg=None):
    cfg = config() if cfg is None else cfg
    folders = sorted(f.parent.name for f in presets_dir().glob("*/preset.json") if PRESET_NAME.fullmatch(f.parent.name) and f.parent.name not in BUILTIN)
    return list(dict.fromkeys([*BUILTIN, *[n for n in (cfg.get("presets") or {}) if n not in BUILTIN], *folders]))


def side_bar(listed, where):
    listed = [x for x in listed if x not in RETIRED_GROUPS] if isinstance(listed, list) else listed
    if not isinstance(listed, list) or any(x not in SIDE_BAR for x in listed):
        raise Wrong(f"{where}: side_bar is a list of any of: {', '.join(SIDE_BAR)}")
    return list(dict.fromkeys(listed))


def permissions(own, where):
    own = current(own)
    if isinstance(own, dict):
        own = {k: "ask" if v == "ask-each-time" else v for k, v in own.items()}
    if not isinstance(own, dict) or any(k not in KINDS or v not in PERMISSIONS for k, v in own.items()):
        raise Wrong(f"{where}: permissions name any of {', '.join(KINDS)}, each as one of {', '.join(PERMISSIONS)}")
    return {**DEFAULTS["permissions"], **own}


def for_task(g):
    g = Path(g)
    j = load(g / "group.json", {})
    try:
        cfg = config()
        p = preset(j.get("preset") if j.get("preset") in names(cfg) else None, cfg)
        over = record_of(g).get("overrides") or {}
        return {"preset": j.get("preset") or p["name"],
                "side_bar": side_bar(over["side_bar"], "this task's overrides") if "side_bar" in over else p["side_bar"],
                "permissions": permissions({**permissions(cfg.get("permissions") or {}, "config.json"), **(over.get("permissions") or {})}, "this task's overrides"),
                "problem": None}
    except Wrong as e:
        return {"preset": j.get("preset") or "default", "side_bar": SIDE_BAR, "permissions": {k: "ask" for k in KINDS}, "problem": str(e)}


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


SESSION_COMMANDS = ("claude", "ccs claude")


def session_command(v):
    if v not in SESSION_COMMANDS:
        raise Wrong(f'"session_command" (Sessions start with) is claude or ccs claude, not: {v!r}')
    return v


def own_file():
    if not CONFIG.exists():
        return {}
    try:
        own = json.loads(CONFIG.read_text())
    except ValueError as e:
        raise Wrong(f"{tilde(CONFIG)} is not valid JSON: {mistake_at(e)}. Fix it by hand first; nothing was saved.") from e
    if not isinstance(own, dict):
        raise Wrong(f"{CONFIG} must hold one JSON object")
    return own


def source_of(n, cfg):
    return "built in" if n in BUILTIN and n not in (cfg.get("presets") or {}) else "built in, changed by you" if n in BUILTIN else "yours"


def overview(g=None):
    out = {"path": str(CONFIG), "efforts": list(EFFORTS), "groups": SIDE_BAR, "kinds": list(KINDS), "problem": None, "presets": [], "task": None}
    try:
        cfg = config()
    except Wrong as e:
        cfg, out["problem"] = merged(DEFAULTS, {}), str(e)
    out["default"] = default_of(cfg)
    out["installed"] = installed()
    for n in names(cfg):
        try:
            out["presets"].append({**preset(n, cfg), "source": source_of(n, cfg), "problem": None})
        except Wrong as e:
            out["presets"].append({"name": n, "words": BUILTIN.get(n, {}).get("words", ""), "about": "", "side_bar": SIDE_BAR,
                                   "connections": dict(NO_CONNECTIONS), "folder": None, "source": source_of(n, cfg), "problem": str(e)})
    for key, check, usual in (("side_bar", lambda v: side_bar(v, "config.json"), SIDE_BAR), ("permissions", lambda v: permissions(v, "config.json"), DEFAULTS["permissions"]),
                              ("pull_requests", pull_requests, DEFAULTS["pull_requests"]), ("session_command", session_command, "claude")):
        try:
            out[key] = check(cfg[key]) if key in cfg else usual
        except Wrong as e:
            out[key], out["problem"] = usual, out["problem"] or str(e)
    out["artifacts"] = {"record": bool((cfg.get("artifacts") or {}).get("record", True))}
    out["user"] = user_of(cfg)
    out["theme"] = theme_of(cfg)
    out["outside_services"] = outside_of(cfg)
    if g is not None:
        g = Path(g)
        shown = for_task(g)
        try:
            over = record_of(g).get("overrides") or {}
        except Wrong:
            over = {}
        out["task"] = {"id": task_id(g.name), "file": str(g / f"{task_id(g.name)}.json"), "preset": shown["preset"], "side_bar": shown["side_bar"],
                       "permissions": shown["permissions"], "own": sorted(k for k in ("side_bar", "permissions") if k in over), "problem": shown["problem"]}
    return out


USER_FIELDS = {"name": 80, "email": 120, "about": 200}


def git_user(key):
    try:
        return subprocess.run(["git", "config", "--get", key], cwd=Path.home(), capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def user_of(cfg):
    own = cfg.get("user") if isinstance(cfg.get("user"), dict) else {}
    found = {"name": own.get("name") or git_user("user.name"), "email": own.get("email") or git_user("user.email"), "about": own.get("about")}
    return {k: str(found[k] or "")[:n] for k, n in USER_FIELDS.items()}


THEME_COLOURS = ("primary", "secondary", "tertiary", "background")
HEX_COLOUR = re.compile(r"#[0-9a-f]{6}")


def theme_of(cfg):
    own = cfg.get("theme") if isinstance(cfg.get("theme"), dict) else {}
    return {k: own[k] for k in THEME_COLOURS if isinstance(own.get(k), str) and HEX_COLOUR.fullmatch(own[k])}


OUTSIDE = {"github": "GITHUB_TOKEN"}


def outside_of(cfg):
    own = cfg.get("outside_services") if isinstance(cfg.get("outside_services"), dict) else {}
    return {k: {"chosen": own[k] if isinstance(own.get(k), bool) else None, "secret": name} for k, name in OUTSIDE.items()}


def outside_refusal(service):
    try:
        chosen = outside_of(config())[service]["chosen"]
    except Wrong as e:
        return f"the settings could not be read ({e}); nothing was sent."
    name = {"github": "GitHub"}[service]
    return f"{name} is switched off in ai_sloth's settings (Outside services); nothing was sent." if chosen is False else None


def act(action, data, g=None):
    data = data if isinstance(data, dict) else {}
    name = data.get("name")
    own_folder()
    if action == "task":
        if g is None:
            raise Wrong("no task is open")
        path = Path(g) / f"{task_id(Path(g).name)}.json"
        record = record_of(g)
        over = dict(record.get("overrides") or {})
        for key, check in (("side_bar", lambda v: side_bar(v, "this task")), ("permissions", lambda v: permissions(v, "this task"))):
            if key in data:
                if data[key] is None:
                    over.pop(key, None)
                else:
                    over[key] = dict(data[key]) if check(data[key]) and key == "permissions" else check(data[key])
        record["overrides"] = over
        disk.save(path, json.dumps(record, indent=2) + "\n")
        return "Saved for this task only."
    own = own_file()
    presets = own.setdefault("presets", {})
    if action == "preset_import" and isinstance(data.get("preset"), dict):
        name = name or data["preset"].get("name")
    if action in ("preset_save", "preset_copy", "preset_rename", "preset_import") and (not isinstance(name, str) or not PRESET_NAME.fullmatch(name)):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    folder = folder_preset(name) if isinstance(name, str) else None
    if action == "preset_save" and folder:
        p = json.loads((folder[0] / "preset.json").read_text())
        disk.save(folder[0] / "preset.json", json.dumps({**p, "connections": connections(data.get("connections"), name)}, indent=2) + "\n")
        presets.pop(name, None)
        said = f"Saved preset {name}. It applies to tasks you start next."
    elif action == "preset_delete" and folder and name not in presets:
        shutil.rmtree(folder[0])
        if own.get("preset") == name:
            del own["preset"]
        said = f"Deleted preset {name}."
    elif action == "preset_save":
        kept = current(presets.get(name)) if isinstance(presets.get(name), dict) else {}
        presets[name] = {**kept, "connections": connections(data.get("connections"), name)}
        said = f"Saved preset {name}. It applies to tasks you start next."
    elif action in ("preset_copy", "preset_rename"):
        src = data.get("from")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}")
        source = folder_preset(src)
        if source and src not in presets:
            shutil.copytree(source[0], presets_dir() / name) if action == "preset_copy" else source[0].rename(presets_dir() / name)
            f = presets_dir() / name / "preset.json"
            f.write_text(json.dumps({**json.loads(f.read_text()), "name": name}, indent=2) + "\n")
            if action == "preset_rename" and own.get("preset") == src:
                own["preset"] = name
            said = f"{'Copied' if action == 'preset_copy' else 'Renamed'} {src} to {name}."
        elif action == "preset_rename":
            if src not in presets or src in BUILTIN:
                raise Wrong(f"{src} is built in, so it cannot be renamed; copy it instead")
            own["presets"] = presets = {(name if k == src else k): v for k, v in presets.items()}
            if own.get("preset") == src:
                own["preset"] = name
            said = f"Renamed {src} to {name}."
        else:
            p = preset(src, merged(DEFAULTS, own))
            presets[name] = {"about": f"Copy of {src}", "connections": p["connections"]}
            said = f"Copied {src} to {name}."
    elif action == "preset_import":
        p = data.get("preset")
        if not isinstance(p, dict):
            raise Wrong('an imported preset is one JSON object, such as {"name": "mine", "connections": {"tools": ["sentry"]}}')
        p = current(p)
        if set(p) - {"name", "about", "connections", "side_bar"}:
            raise Wrong(f"an imported preset may hold name, about, connections and side_bar, not: {', '.join(sorted(set(p) - {'name', 'about', 'connections', 'side_bar'}))}")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}. Give this one another name, or delete that one first")
        new = {"about": str(p.get("about") or "")[:200]}
        for key, check in (("connections", lambda v: connections(v, name)), ("side_bar", lambda v: side_bar(v, f"preset {name}"))):
            if key in p:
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
        return f"Saved this task's connections and side bar as preset {name}."
    elif action == "default":
        if name not in names(merged(DEFAULTS, own)):
            raise Wrong(f"no preset named {name}")
        own["preset"] = name
        said = f"New tasks start with {name}."
    elif action == "every_task":
        for key, check in (("side_bar", lambda v: side_bar(v, "the side bar")), ("permissions", lambda v: permissions(v, "permissions")), ("pull_requests", pull_requests)):
            if key in data:
                own[key] = dict(data[key]) if check(data[key]) and key == "permissions" else check(data[key])
        if "artifacts" in data:
            own["artifacts"] = {"record": bool((data["artifacts"] or {}).get("record"))}
        if "session_command" in data:
            own["session_command"] = session_command(data["session_command"])
        said = "Saved for every task."
    elif action == "user":
        for k, n in USER_FIELDS.items():
            if not isinstance(data.get(k, ""), str) or len(data.get(k, "")) > n:
                raise Wrong(f"your {k} is text, {n} characters at most")
        own["user"] = {k: data.get(k, "").strip() for k in USER_FIELDS}
        said = "Saved your profile."
    elif action == "theme":
        colours = {k: str(v).lower() for k, v in data.items()}
        for k, v in colours.items():
            if k not in THEME_COLOURS or not HEX_COLOUR.fullmatch(v):
                raise Wrong(f"a colour is one of {', '.join(THEME_COLOURS)} with a value like #51d7ef, not: {k} {v}")
        own["theme"] = colours
        if not colours:
            own.pop("theme")
        said = "Saved the colours." if colours else "The colours are the default again."
    elif action == "outside_services":
        bad = [k for k, v in data.items() if k not in OUTSIDE or not isinstance(v, (bool, type(None)))]
        if bad:
            raise Wrong(f"an outside service is {' or '.join(OUTSIDE)}, set to true, false or null (on once its token is saved), not: {', '.join(bad)}")
        kept = {k: v["chosen"] for k, v in outside_of(own).items()} | data
        own["outside_services"] = {k: v for k, v in kept.items() if v is not None}
        said = "Saved which outside services ai_sloth may call."
    else:
        raise Wrong(f"unknown change: {action}")
    if not presets:
        own.pop("presets", None)
    write(own)
    return said


def save(name, group=None):
    if not PRESET_NAME.fullmatch(name):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    if name in BUILTIN:
        raise Wrong(f"{name} is built in. Save under another name, or edit \"presets\" in {CONFIG} by hand to change it.")
    if group:
        shown = for_task(group)
        p = preset(shown["preset"] if shown["preset"] in names() else None)
        new = {"about": f"Saved from task {task_id(Path(group).name)}", "connections": p["connections"], "side_bar": shown["side_bar"]}
    else:
        p = preset(None)
        new = {"about": f"Copy of {p['name']}", "connections": p["connections"], "side_bar": p["side_bar"]}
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
        del own["preset"]
    write(own)


def write(own):
    own_folder()
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    disk.save(CONFIG, json.dumps(own, indent=2) + "\n")


def listing(cfg=None):
    cfg = config() if cfg is None else cfg
    rows = []
    for n in names(cfg):
        try:
            who = ", ".join(preset(n, cfg)["connections"]["tools"]) or "none"
        except Wrong as e:
            who = f"cannot be used: {e}"
        rows.append((n + (" *" if n == default_of(cfg) else ""), source_of(n, cfg), who))
    return rows


def must_fail(call, said):
    try:
        call()
    except Wrong as e:
        assert said in str(e), (said, str(e))
        return
    raise AssertionError(f"accepted, expected a refusal naming: {said}")


def selftest():
    global CONFIG
    import tempfile
    keep = CONFIG
    with tempfile.TemporaryDirectory() as d:
        CONFIG = Path(d) / "config.json"
        cfg = merged(DEFAULTS, {})
        assert preset(None, cfg) == {"name": "default", "words": "Default", "about": "No connections of its own.", "side_bar": SIDE_BAR,
                                     "connections": NO_CONNECTIONS, "folder": None}
        old = merged(cfg, {"preset": "medium", "side_bar": ["steps", "team", "files"], "presets": {"pair": {"agents": [{"role": "coordinator"}], "steps": ["Plan"],
                                                                                                         "connections": {"tools": ["sentry"]}}}})
        assert preset(None, old)["name"] == "default", "a default that is no preset any more falls back to the built-in one"
        assert preset("pair", old) == {"name": "pair", "words": "", "about": "", "side_bar": ["files"], "connections": {"tools": ["sentry"]}, "folder": None}, \
            "the parts a preset no longer holds are ignored, and so are the side bar groups that are gone"
        must_fail(lambda: preset("nope", cfg), "no preset named nope")
        must_fail(lambda: side_bar(["nope"], "t"), "side_bar is a list of")
        g = Path(d) / "sloth-abc-9"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "medium"}))
        assert for_task(g) == {"preset": "medium", "side_bar": SIDE_BAR, "permissions": {k: "ask" for k in KINDS}, "problem": None}
        CONFIG.write_text(json.dumps({"permissions": {"push": "ask-each-time", "commit": "deny", "slack-message": "deny"}}))
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"permissions": {"commit": "ask"}}}))
        assert for_task(g)["permissions"] == {k: "ask" for k in KINDS}, "the task's own over the file's over the default; a retired kind is dropped"
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"permissions": {"commit": "sometimes"}}}))
        assert set(for_task(g)["permissions"].values()) == {"ask"} and "permissions name any of" in for_task(g)["problem"], "a mistake allows nothing by itself"
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"side_bar": ["files"], "steps": ["Plan"]}}))
        assert for_task(g)["side_bar"] == ["files"]
        (g / "abc-9.json").write_text("{not json")
        assert "abc-9.json in the task's notes folder is not valid JSON" in for_task(g)["problem"]
        (g / "abc-9.json").unlink()
        CONFIG.write_text("{not json")
        must_fail(config, "not valid JSON: the mistake is at line ")
        must_fail(lambda: act("default", {"name": "default"}), "nothing was saved")
        assert CONFIG.read_text() == "{not json" and "not valid JSON" in overview(g)["problem"]
        CONFIG.unlink()
        o = overview(g)
        assert [p["name"] for p in o["presets"]] == ["default"] and o["default"] == "default" and o["task"]["own"] == [] and o["problem"] is None
        assert act("preset_save", {"name": "pair", "connections": {"tools": ["sentry"]}}) == "Saved preset pair. It applies to tasks you start next."
        assert json.loads(CONFIG.read_text())["presets"]["pair"] == {"connections": {"tools": ["sentry"]}}
        must_fail(lambda: act("preset_save", {"name": "Bad Name", "connections": NO_CONNECTIONS}), "small letters")
        act("default", {"name": "pair"})
        act("preset_copy", {"from": "pair", "name": "pair-two"})
        assert preset("pair-two")["connections"] == {"tools": ["sentry"]}
        assert act("preset_import", {"preset": {"name": "came-in", "about": "From a file", "agents": [], "side_bar": ["files"]}}) == "Imported preset came-in. It applies to tasks you start next."
        assert preset("came-in")["side_bar"] == ["files"] and preset("came-in")["connections"] == NO_CONNECTIONS
        must_fail(lambda: act("preset_import", {"preset": {"name": "x1", "tools": []}}), "not: tools")
        must_fail(lambda: act("preset_import", {"preset": {"name": "came-in"}}), "already a preset named came-in")
        act("preset_delete", {"name": "came-in"})
        act("preset_rename", {"from": "pair", "name": "duo"})
        assert [p["name"] for p in overview()["presets"]] == ["default", "duo", "pair-two"] and overview()["default"] == "duo", "a renamed default stays the default"
        act("preset_save", {"name": "default", "connections": {"tools": ["linear"]}})
        assert next(p for p in overview()["presets"] if p["name"] == "default")["source"] == "built in, changed by you"
        assert act("preset_delete", {"name": "default"}) == "default is back to how it is built in." and preset("default")["connections"] == NO_CONNECTIONS
        act("preset_delete", {"name": "duo"})
        assert overview()["default"] == "default", "deleting the default falls back to the built-in one"
        for wrong in (("preset_copy", {"from": "pair-two", "name": "default"}), ("preset_delete", {"name": "default"}), ("default", {"name": "nope"})):
            must_fail(lambda: act(*wrong), "")
        act("every_task", {"side_bar": ["files", "changes"], "permissions": {"push": "deny"}, "pull_requests": {"made_in_task": "off"}, "artifacts": {"record": False}})
        o = overview(g)
        assert o["side_bar"] == ["files", "changes"] and o["permissions"]["push"] == "deny" and o["pull_requests"]["made_in_task"] == "off" and o["artifacts"] == {"record": False}
        assert o["task"]["side_bar"] == ["files", "changes"], "the side bar set for every task reaches a task without its own"
        assert act("user", {"name": " Ada Lovelace ", "email": "ada@example.com", "about": "Reviews the plans"}) == "Saved your profile."
        assert overview()["user"] == {"name": "Ada Lovelace", "email": "ada@example.com", "about": "Reviews the plans"}
        assert act("every_task", {"session_command": "ccs claude"}) and own_file()["session_command"] == "ccs claude"
        must_fail(lambda: act("every_task", {"session_command": "rm -rf ~"}), "Sessions start with")
        assert act("theme", {"primary": "#6750A4"}) == "Saved the colours." and overview()["theme"] == {"primary": "#6750a4"}
        must_fail(lambda: act("theme", {"accent": "#ffffff"}), "like #51d7ef")
        assert act("theme", {}) == "The colours are the default again." and "theme" not in own_file()
        assert act("task", {"side_bar": ["files"], "permissions": {"commit": "deny"}}, g) == "Saved for this task only."
        o = overview(g)["task"]
        assert o["own"] == ["permissions", "side_bar"] and o["side_bar"] == ["files"] and o["permissions"]["commit"] == "deny"
        act("task", {"side_bar": None}, g)
        assert overview(g)["task"]["side_bar"] == ["files", "changes"]
        act("preset_from_task", {"name": "from-task"}, g)
        assert preset("from-task")["side_bar"] == ["files", "changes"]
        remove("from-task")
        must_fail(lambda: save("default"), "built in")
    with tempfile.TemporaryDirectory() as d:
        CONFIG = Path(d) / "config.json"
        src = Path(d) / "src" / "team"
        (src / "roles").mkdir(parents=True)
        (src / "sections").mkdir()
        base = {"name": "team", "about": "Ours", "connections": {"messages": None, "tools": ["helper"]}, "agents": [{"role": "coordinator"}],
                "allow": ["mcp__helper", "Bash(make test*)"], "deny": ["Bash(rm -rf*)"], "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "{preset}/scripts/x.sh"}]}]}}
        (src / "preset.json").write_text(json.dumps(base))
        (src / "roles" / "approvals.md").write_text("# Ours\n")
        (src / "sections" / "b.md").write_text("B")
        (src / "sections" / "a.md").write_text("A")
        assert install(src) == "team" and "team" in names()
        must_fail(lambda: install(src), "already a preset team")
        g = Path(d) / "sloth-x"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "team"}))
        pt, home = parts(g), presets_dir() / "team"
        assert pt["connections"] == {"tools": ["helper"]} and pt["allow"] == ["mcp__helper", "Bash(make test*)"] and pt["roles"] == {"approvals": str(home / "roles/approvals.md")}
        assert pt["sections"] == [str(home / "sections/a.md"), str(home / "sections/b.md")] and pt["hooks"]["Stop"][0]["hooks"][0]["command"] == f"{home}/scripts/x.sh"
        (g / "group.json").write_text(json.dumps({"preset": "default"}))
        assert parts(g)["connections"] == NO_CONNECTIONS and parts(g)["roles"] == {} and parts(g)["allow"] == []
        for bad in (["Bash(git push*)"], ["Bash(*)"], ["Edit(/etc/**)"], ["mcp__claude_ai_Linear__save_issue"], ["mcp__other"], ["Bash(/usr/bin/herdr-core send x*)"]):
            (home / "preset.json").write_text(json.dumps({**base, "allow": bad}))
            must_fail(lambda: parts_for("team"), "never loosen")
        (home / "preset.json").write_text(json.dumps(base))
        act("preset_save", {"name": "team", "connections": {"tools": []}})
        saved = json.loads((home / "preset.json").read_text())
        assert saved["connections"] == {"tools": []} and saved["allow"] == base["allow"], "the rest of the folder stays"
        act("preset_copy", {"from": "team", "name": "team-two"})
        assert json.loads((presets_dir() / "team-two/preset.json").read_text())["name"] == "team-two"
        assert act("preset_delete", {"name": "team-two"}) == "Deleted preset team-two." and not (presets_dir() / "team-two").exists()
        (Path(d) / "claude").mkdir()
        (Path(d) / "claude/.claude.json").write_text(json.dumps({"mcpServers": {"helper": {}}}))
        act("preset_save", {"name": "team", "connections": {"tools": ["helper", "gone"]}})
        os.environ["AI_SLOTH_CLAUDE_HOME"] = str(Path(d) / "claude")
        try:
            assert check("team") == {"missing_tools": ["gone"]}
        finally:
            del os.environ["AI_SLOTH_CLAUDE_HOME"]
    CONFIG = keep
    print("settings: self-test passed")


def main(argv):
    try:
        if argv == ["--selftest"]:
            selftest()
        elif argv[:1] == ["launch"] and len(argv) <= 2:
            p = preset(argv[1] if len(argv) == 2 else None)
            parts_for(p["name"])
            print(json.dumps({"preset": p["name"]}))
        elif argv[:1] == ["show"] and len(argv) <= 2:
            print(json.dumps(preset(argv[1] if len(argv) == 2 else None), indent=2))
        elif argv == ["list"]:
            rows = [("PRESET", "FROM", "CONNECTIONS"), *listing()]
            w = [max(len(r[i]) for r in rows) for i in (0, 1)]
            print("\n".join(f"{r[0]:<{w[0]}}  {r[1]:<{w[1]}}  {r[2]}" for r in rows) + "\n* the one a new task starts with")
        elif argv[:1] == ["save"] and 2 <= len(argv) <= 3:
            save(argv[1], argv[2] if len(argv) == 3 else None)
            print(f"saved preset {argv[1]} in {CONFIG}")
        elif argv[:1] == ["rm"] and len(argv) == 2:
            remove(argv[1])
            print(f"deleted preset {argv[1]}")
        elif argv == ["command"]:
            print(session_command(config()["session_command"]))
        elif argv == ["path"]:
            print(CONFIG)
        elif argv == ["folders"]:
            print(f"{CONFIG.parent}\t{OLD_DIR}")
        elif argv[:1] == ["parts"] and len(argv) == 2:
            print(json.dumps(with_imported(parts(argv[1]))))
        elif argv[:1] == ["check"] and len(argv) <= 2:
            print(json.dumps(check(argv[1] if len(argv) == 2 else None)))
        elif argv[:1] == ["install"] and len(argv) in (2, 3) and argv[2:] in ([], ["--replace"]):
            name = install(argv[1], replace=len(argv) == 3)
            print(f"installed preset {name} in {presets_dir() / name}; start a task with it: ai_sloth start <id> --preset {name}")
        else:
            sys.exit(HELP)
    except Wrong as e:
        sys.exit(f"settings: {e}")


if __name__ == "__main__":
    main(sys.argv[1:])
