#!/usr/bin/env python3
"""settings.py: what the user may set for ai_sloth tasks, and what holds when they set nothing.

Two files, both plain JSON the user edits by hand:
  ~/.config/ai_sloth/config.json       the rules for every task (never written by the tools, except `save` and `rm`
                                       below, which the user runs)
  <task folder>/<task id>.json         one task's record; its "overrides" change a rule for that task only

A PRESET is one named set of three things:
  agents    the sessions a task starts with: for each its name, its role card (coordinator, builder, tester or solo),
            extra instructions, model, effort and the skills it is meant to use
  steps     the steps the window lists, each with the sign that says the task reached it
  side_bar  which groups the window's side bar shows, in which order
Three presets are built in, and the window calls them by size: low (Small: one session that plans and builds), medium
(Medium: coordinator, builder and tester) and high (Large: the three sessions on the strongest model). "custom" and any other name are the user's own, kept
under "presets" in config.json. A preset that leaves a part out takes that part from medium.

The settings folder (~/.config/ai_sloth) also holds presets/, apps/, notepads/ (the global notepads, rules.py) and skills/ (skills.py). Until it has anything in it, the older
~/.config/claude-group is read; the first change copies that folder's files into the new one (never moves or deletes).

A preset may also be a folder, presets/<name>/ beside config.json (settings.py install copies one there):
  preset.json   the parts above, plus what only a folder preset holds: connections ({task_platform: "linear" or null,
                messages: "slack" or null, tools: [MCP server names its sessions may use]}), allow and deny (extra tool
                rules), mcp (extra MCP servers, --mcp-config shape), hooks (extra hook entries; {preset} is the folder),
                includes (files appended to a role card's prompt), issue_pattern (task ids that name an issue, the team
                is the first group), report_rules (skills a report must name)
  roles/<card>.md   replaces the built-in role card (or approvals.md) in full; a session's instructions follow it
  sections/*.md     extra prompt sections, in name order
A preset only adds: it can allow only the tools it names, and never a command the engine denies.

    settings.py launch [preset]            the sessions to start, as JSON (checked; refused in words when wrong)
    settings.py show [preset]              one preset in full, as JSON
    settings.py list                       every preset: its name, where it comes from, its sessions
    settings.py save <name> [group folder] keep a preset under that name: a running task's own, or a copy of the default
    settings.py rm <name>                  delete a saved preset
    settings.py path                       where config.json is
    settings.py command                    what starts each session: claude or ccs claude (session_command)
    settings.py folders                    the settings folder in use, then the older one it is copied from
    settings.py parts <group folder>       what the task's preset adds to its sessions' prompts and permissions, checked
    settings.py check [preset]             the skills and tools a preset names that this machine lacks (a warning only)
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

SETTINGS_DIR = Path.home() / ".config/ai_sloth"  # the one place that names the settings folder: config.json, presets/, apps/
OLD_DIR = Path.home() / ".config/claude-group"  # where they were kept before; read until the first change, then copied


def settings_dir():
    """The new folder once it holds anything; until then the older one, when there is one."""
    return SETTINGS_DIR if any(SETTINGS_DIR.glob("*")) or not OLD_DIR.is_dir() else OLD_DIR


CONFIG = Path(os.environ["CLAUDE_GROUP_CONFIG"]).expanduser() if os.environ.get("CLAUDE_GROUP_CONFIG") else settings_dir() / "config.json"


def own_folder():
    """Before the first change: the older folder's files are copied into the new one, so nothing is lost and the old
    folder stays as it was for anything that still reads it."""
    global CONFIG
    if CONFIG.parent == OLD_DIR and not os.environ.get("CLAUDE_GROUP_CONFIG"):
        shutil.copytree(OLD_DIR, SETTINGS_DIR, dirs_exist_ok=True, symlinks=True)
        CONFIG = SETTINGS_DIR / "config.json"

ROLES = ("coordinator", "builder", "tester", "solo")  # the role cards in roles/: what a session is told and allowed
CARDS_DIR = Path(__file__).resolve().parent.parent / "roles"  # the built-in role cards; approvals.md is shared by every role
EFFORTS = ("low", "medium", "high", "xhigh", "max")
# A session's name is part of its terminal's name (sloth-<task id>-<name>, 32 characters at most, so 11 here, the
# length of "coordinator") and of a shell variable, so it is small letters and digits only.
NAME = re.compile(r"[a-z][a-z0-9]{0,10}")

# Each step's sign is one of these names, or {"file": "<pattern in the task's notes folder>", "text": "<optional>"}.
SIGNS = {
    "start": "always: the first step",
    "plan_agreed": "the user approved the plan",
    "building": "a piece of work was approved for edits on this machine",
    "built": "every piece of work in the plan has its build report (reports/point-<n>-build.md); without a plan, any one",
    "tested": "every piece of work in the plan has its check report (reports/point-<n>-check.md); without a plan, any one",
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
KINDS = ("implement", "commit", "push", "pull-request", "pull-request-edit", "linear-comment", "slack-message")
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
            "artifacts": {"record": True}, "session_command": "claude",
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


def presets_dir():
    """Where folder presets live: one folder per preset beside config.json (the one place that says so)."""
    return CONFIG.parent / "presets"


def notepads_dir():
    """The user's global notepads (rules.py): one Markdown or HTML file each, beside config.json; no session writes here."""
    return CONFIG.parent / "notepads"


def skills_dir():
    """The skills ai_sloth sessions load (skills.py): one plugin folder each (sloth/ holds the user's own), beside config.json."""
    return CONFIG.parent / "skills"


# The skills bundled with Claude Code (2.1.332: an init event's list, and an interactive session's): not files, so
# they live in no folder. A session gets only those its preset names (skills.py overrides).
# shortcut: a skill a later Claude Code adds is not on this list and stays on; re-read the init event's "skills" then.
BUNDLED_SKILLS = ("artifact-capabilities", "artifact-design", "artifact-diagramming", "batch", "claude-api", "claude-approvals",
                  "claude-in-chrome", "code-review", "dataviz", "debug", "deep-research", "design", "design-sync", "doctor",
                  "fewer-permission-prompts", "init", "keybindings-help", "loop", "plugin-authoring", "run", "run-skill-generator",
                  "schedule", "security-review", "ship", "ship-local", "simplify", "steward", "update-config", "verify",
                  "workflow-authoring")


NO_CONNECTIONS = {"task_platform": None, "messages": None, "tools": []}
PLATFORMS = {"task_platform": (None, "linear"), "messages": (None, "slack")}  # what the engine can switch on for a task
# What a preset may never allow: every command the engine denies some session (group.sh permissions), however written.
NEVER_ALLOWED = ("git commit", "git push", "gh pr create", "gh pr merge", "claude-group env-add", "claude-group env-rm", "token-vault",
                 "herdr-core send", "hc send")
FOLDER_KEYS = {"name", "about", "words", "agents", "steps", "side_bar", "connections", "allow", "deny", "mcp", "hooks", "includes",
               "issue_pattern", "report_rules"}
ISSUE_PATTERN = r"^([a-z]+)-[0-9]+$"
STAGED = {}  # name → a folder being installed: checked as that preset before it replaces anything


def folder_preset(name):
    """A folder preset's (folder, preset.json); None when there is no such folder. Not JSON: refused in words."""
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
        raise Wrong(f"{tilde(f)} must be one object with any of: {', '.join(sorted(FOLDER_KEYS))}")
    return d, p


def connections(c, where):
    c = NO_CONNECTIONS if c is None else c
    if not isinstance(c, dict) or set(c) - set(NO_CONNECTIONS) or any(c.get(k) not in v for k, v in PLATFORMS.items()) \
            or not isinstance(c.get("tools", []), list) or not all(isinstance(t, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", t) for t in c.get("tools", [])):
        raise Wrong(f'preset {where}: connections is {{"task_platform": "linear" or null, "messages": "slack" or null, "tools": [MCP server names]}}')
    return {"task_platform": c.get("task_platform"), "messages": c.get("messages"), "tools": list(dict.fromkeys(c.get("tools", [])))}


def allowed(rule, servers, where):
    """A preset's own allow rule, refused unless it names a tool the preset brings or a command the engine never denies."""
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
    """What the preset of the task in group folder g adds to its sessions, checked. A built-in preset, one kept in
    config.json, or a name with no folder adds nothing: no connections, the built-in role cards."""
    j = load(Path(g) / "group.json", {})
    try:
        cfg = config()
    except Wrong:
        cfg = {}
    name = j.get("preset") or cfg.get("preset") or "medium"
    kept = ((cfg.get("presets") or {}).get(name) or {}) if isinstance((cfg.get("presets") or {}).get(name), dict) else {}
    out = {"name": name, "dir": None, "connections": dict(NO_CONNECTIONS), "allow": [], "deny": [], "mcp": {}, "hooks": {}, "includes": {},
           "issue_pattern": ISSUE_PATTERN, "report_rules": [], "roles": {}, "sections": []}
    found = folder_preset(name)
    if "connections" in kept:  # set in the settings file, over whatever a folder says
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
    includes = p.get("includes") or {}
    if not isinstance(includes, dict) or set(includes) - set(ROLES) or not all(
            isinstance(v, list) and all(isinstance(i, dict) and isinstance(i.get("file"), str) and isinstance(i.get("sections", []), list) for i in v)
            for v in includes.values()):
        raise Wrong(f'preset {name}: includes is {{<role card>: [{{"file": "<path>", "sections": ["<heading pattern>"], "name": "<label>"}}]}}')
    rules = p.get("report_rules") or []
    if not isinstance(rules, list) or not all(isinstance(r, dict) and isinstance(r.get("reports"), list) and isinstance(r.get("pattern"), str)
                                              and isinstance(r.get("say"), str) for r in rules):
        raise Wrong(f'preset {name}: report_rules is [{{"reports": ["*-build.md"], "pattern": "<what Skills used must name>", "say": "<the refusal>"}}]')
    pattern = p.get("issue_pattern") or ISSUE_PATTERN
    try:
        re.compile(pattern)
    except (re.error, TypeError) as e:
        raise Wrong(f"preset {name}: issue_pattern is not a pattern") from e
    home = lambda f: str(Path(f).expanduser())
    out.update(dir=str(d), connections=conn, allow=[allowed(a, servers, name) for a in p.get("allow") or []], deny=deny, mcp=mcp,
               hooks=json.loads(json.dumps(hooks).replace("{preset}", str(d))),
               includes={k: [{"name": i.get("name", ""), "file": home(i["file"]), "sections": i.get("sections", [])} for i in v] for k, v in includes.items()},
               issue_pattern=pattern, report_rules=rules,
               roles={c: str(d / "roles" / f"{c}.md") for c in (*ROLES, "approvals") if (d / "roles" / f"{c}.md").is_file()},
               sections=[str(f) for f in sorted((d / "sections").glob("*.md"))])
    return out


def role_text(role, folder=None):
    """A role card as a session gets it: the preset folder's own when it has one, else the built-in."""
    own = Path(folder) / "roles" / f"{role}.md" if folder else None
    return (own if own and own.is_file() else CARDS_DIR / f"{role}.md").read_text()


def installed():
    """The skills an ai_sloth session gets (its skills folder, and Claude Code's bundled ones) and the MCP servers this
    machine's Claude has, by name only (never a server's settings)."""
    home = Path(os.environ.get("AI_SLOTH_CLAUDE_HOME", "~/.claude")).expanduser()
    skills = {f"{f.parents[2].name}:{f.parent.name}" for f in skills_dir().glob("*/skills/*/SKILL.md") if not f.parents[2].name.startswith(".")}
    skills |= set(BUNDLED_SKILLS)
    tools = set()
    for f in (home.parent / ".claude.json", home / ".claude.json") if "AI_SLOTH_CLAUDE_HOME" not in os.environ else (home / ".claude.json",):
        tools |= set((load(f, {}) or {}).get("mcpServers") or {})
    return {"skills": sorted(skills), "tools": sorted(tools)}


def check(name=None):
    """What a preset names that this machine lacks: skills of its sessions, tools of its connections. A warning only."""
    p, have = preset(name), installed()
    want = list(dict.fromkeys(s for a in p["agents"] for s in a["skills"]))
    return {"missing_skills": [s for s in want if s not in have["skills"]], "missing_tools": [t for t in p["connections"]["tools"] if t not in have["tools"]]}


def install(src, replace=False):
    """Copy a preset folder into presets/<its name>; an existing one is replaced only when asked. Checked first."""
    src = Path(src).expanduser().resolve()
    own_folder()
    if not (src / "preset.json").is_file():
        raise Wrong(f"{tilde(src)} has no preset.json: a preset folder holds preset.json, and may hold roles/, sections/ and scripts/")
    try:
        name = json.loads((src / "preset.json").read_text()).get("name") or src.name
    except (ValueError, AttributeError) as e:
        raise Wrong(f"{tilde(src / 'preset.json')} is not one JSON object") from e
    if not isinstance(name, str) or not PRESET_NAME.fullmatch(name) or name in BUILTIN:
        raise Wrong(f"{name!r} cannot be a folder preset's name: small letters, digits and dashes, and not low, medium or high")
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


def parts_for(name):
    """parts() of a task that would start with this preset."""
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        (Path(t) / "group.json").write_text(json.dumps({"preset": name}))
        return parts(t)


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
    folder = folder_preset(name)
    if name not in BUILTIN and own is None and folder is None:
        hint = " `ai_sloth preset save custom` makes one for you to edit." if name == "custom" else ""
        raise Wrong(f"no preset named {name}. There are: {', '.join(names(cfg))}.{hint}")
    if own is not None and not isinstance(own, dict):
        raise Wrong(f"preset {name} must be an object with any of: agents, steps, side_bar")
    every = side_bar(cfg["side_bar"], "config.json") if "side_bar" in cfg else SIDE_BAR  # the side bar set for every task
    p = merged(merged(merged({"agents": BUILTIN["medium"]["agents"], "steps": STEPS, "side_bar": every}, BUILTIN.get(name)), folder[1] if folder else None), own)
    # "words" is what the window calls a built-in preset (its size). It names the preset, not its team: a built-in the
    # user changed keeps the word, and the line of facts beside it says what the team now is.
    return {"name": name, "words": BUILTIN.get(name, {}).get("words", "") or str(p.get("words") or ""), "about": str(p.get("about") or ""), "agents": agents(p["agents"], name),
            "steps": steps(p["steps"], f"preset {name}"), "side_bar": side_bar(p["side_bar"], f"preset {name}"),
            "connections": connections(p.get("connections"), name), "folder": str(folder[0]) if folder else None}


def names(cfg=None):
    cfg = config() if cfg is None else cfg
    folders = sorted(f.parent.name for f in presets_dir().glob("*/preset.json") if PRESET_NAME.fullmatch(f.parent.name) and f.parent.name not in BUILTIN)
    return list(dict.fromkeys([*BUILTIN, *[n for n in (cfg.get("presets") or {}) if n not in BUILTIN], *folders]))


def agents(listed, where):
    """The sessions of a preset, each {name, role, model, effort, instructions, skills}, checked: who talks to the user must be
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
        skills = a.get("skills") or []
        if not isinstance(skills, list) or not all(isinstance(k, str) and re.fullmatch(r"[\w.:-]{1,80}", k) for k in skills):
            raise Wrong(f"preset {where}: {name}'s skills are a list of skill names, such as [\"review:how\"]")
        out.append({"name": name, "role": role, "model": model, "effort": effort, "instructions": extra, "skills": list(dict.fromkeys(skills))})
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


SESSION_COMMANDS = ("claude", "ccs claude")


def session_command(v):
    """The words that start every session; a command line, so only the two known ones."""
    if v not in SESSION_COMMANDS:
        raise Wrong(f'"session_command" (Sessions start with) is claude or ccs claude, not: {v!r}')
    return v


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
    out["installed"] = installed()
    for n in names(cfg):
        source = "built in" if n in BUILTIN and n not in (cfg.get("presets") or {}) else "built in, changed by you" if n in BUILTIN else "yours"
        try:
            p = preset(n, cfg)
            out["presets"].append({**p, "agents": [{**a, **instructions_of(a, p["folder"])} for a in p["agents"]], "source": source, "problem": None})
        except Wrong as e:
            out["presets"].append({"name": n, "words": BUILTIN.get(n, {}).get("words", ""), "about": "", "agents": [], "steps": STEPS, "side_bar": SIDE_BAR,
                                   "connections": dict(NO_CONNECTIONS), "folder": None, "source": source, "problem": str(e)})
    for key, check, usual in (("side_bar", lambda v: side_bar(v, "config.json"), SIDE_BAR), ("permissions", lambda v: permissions(v, "config.json"), DEFAULTS["permissions"]),
                              ("pull_requests", pull_requests, DEFAULTS["pull_requests"]), ("session_command", session_command, "claude")):
        try:
            out[key] = check(cfg[key]) if key in cfg else usual
        except Wrong as e:
            out[key], out["problem"] = usual, out["problem"] or str(e)
    out["artifacts"] = {"record": bool((cfg.get("artifacts") or {}).get("record", True))}
    out["user"] = user_of(cfg)
    out["theme"] = theme_of(cfg)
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


USER_FIELDS = {"name": 80, "email": 120, "about": 200}


def git_user(key):
    try:
        return subprocess.run(["git", "config", "--get", key], cwd=Path.home(), capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def user_of(cfg):
    """The user's profile at the window's rail: what they saved, else the name and email git already knows."""
    own = cfg.get("user") if isinstance(cfg.get("user"), dict) else {}
    found = {"name": own.get("name") or git_user("user.name"), "email": own.get("email") or git_user("user.email"), "about": own.get("about")}
    return {k: str(found[k] or "")[:n] for k, n in USER_FIELDS.items()}


THEME_COLOURS = ("primary", "secondary", "tertiary", "background")
HEX_COLOUR = re.compile(r"#[0-9a-f]{6}")


def theme_of(cfg):
    """The window's base colours the user chose, each #rrggbb; one left out is the window's own."""
    own = cfg.get("theme") if isinstance(cfg.get("theme"), dict) else {}
    return {k: own[k] for k in THEME_COLOURS if isinstance(own.get(k), str) and HEX_COLOUR.fullmatch(own[k])}


def instructions_of(a, folder):
    """A session's whole instructions as its prompt starts: its role card (the preset's own, else the built-in), then
    its extra instructions. role_text is the card alone, the part a page saves back as the preset's role card."""
    card = role_text(a["role"], folder)
    return {"role_text": card, "instructions_full": card.rstrip("\n") + (f"\n\n{a['instructions']}" if a["instructions"] else ""),
            "instructions_changed": bool(folder) and (Path(folder) / "roles" / f"{a['role']}.md").is_file()}


def save_folder(name, data):
    """preset_save for a folder preset: preset.json's agents, steps and connections, and each role card a session's
    role_text changes (a card equal to the built-in one is the built-in again). Everything else in the folder stays."""
    found = folder_preset(name)
    d, old = found if found else (presets_dir() / name, {"name": name})
    listed = data.get("agents")
    team = agents(listed, name)
    new = {**old, "agents": [{k: v for k, v in a.items() if v not in ("", [])} for a in team], "steps": steps(data.get("steps"), f"preset {name}")}
    if "connections" in data:
        new["connections"] = connections(data["connections"], name)
    cards = {}
    for a, raw in zip(team, listed):
        t = raw.get("role_text")
        if t is None:
            continue
        if not isinstance(t, str) or not t.strip() or len(t) > 200000:
            raise Wrong(f"preset {name}: {a['name']}'s role card must be text")
        if cards.setdefault(a["role"], t) != t:
            raise Wrong(f"preset {name}: sessions with role {a['role']} share one role card; give them the same text")
    (d / "roles").mkdir(parents=True, exist_ok=True)
    for role, t in cards.items():
        f = d / "roles" / f"{role}.md"
        if t == (CARDS_DIR / f"{role}.md").read_text():
            f.unlink(missing_ok=True)
        else:
            f.write_text(t)
    disk.save(d / "preset.json", json.dumps(new, indent=2) + "\n")


def act(action, data, g=None):
    """One change the user makes on a settings page, checked whole before anything is written. Returns what to say."""
    data = data if isinstance(data, dict) else {}
    name = data.get("name")
    own_folder()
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
        disk.save(path, json.dumps(record, indent=2) + "\n")
        return "Saved for this task only."
    own = own_file()
    presets = own.setdefault("presets", {})
    if action == "preset_import" and isinstance(data.get("preset"), dict):
        name = name or data["preset"].get("name")  # the name written in the file, unless another is given
    if action in ("preset_save", "preset_copy", "preset_rename", "preset_import") and (not isinstance(name, str) or not PRESET_NAME.fullmatch(name)):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    folder = folder_preset(name) if isinstance(name, str) else None
    # a role card counts as changed only when its text differs from the one the session gets now (a page sends it back as shown)
    changed = lambda a: isinstance(a, dict) and isinstance(a.get("role_text"), str) and a.get("role") in ROLES and a["role_text"] != role_text(a["role"], folder and folder[0])
    if action == "preset_save" and (folder or any(changed(a) for a in data.get("agents") or [])):
        if name in BUILTIN:
            raise Wrong(f"{name} is built in: connections and role cards belong to a preset of your own. Copy it under another name first")
        save_folder(name, data)
        presets.pop(name, None)  # the folder is the preset now: a copy in config.json would hide its changes
        said = f"Saved preset {name}. It applies to tasks you start next."
    elif action == "instructions_reset":
        if not folder:
            raise Wrong(f"{name} has no role cards of its own")
        if data.get("role") not in (*ROLES, "approvals"):
            raise Wrong(f"role is one of {', '.join(ROLES)} or approvals")
        (folder[0] / "roles" / f"{data['role']}.md").unlink(missing_ok=True)
        return f"The {data['role']} card of {name} is the built-in one again."
    elif action == "preset_delete" and folder and name not in presets:
        shutil.rmtree(folder[0])
        if own.get("preset") == name:
            del own["preset"]
        said = f"Deleted preset {name}."
    elif action == "preset_save":
        kept = presets.get(name) if isinstance(presets.get(name), dict) else {}
        new = {**kept, "agents": [{k: v for k, v in a.items() if v not in ("", []) or k not in ("instructions", "skills")} for a in agents(data.get("agents"), name)],
               "steps": steps(data.get("steps"), f"preset {name}")}
        if "connections" in data:  # a connection only switches on its tools and its card kind; every guard stays
            new["connections"] = connections(data["connections"], name)
        presets[name] = new
        said = f"Saved preset {name}. It applies to tasks you start next."
    elif action in ("preset_copy", "preset_rename"):
        src = data.get("from")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}")
        source = folder_preset(src)
        if source and src not in presets:  # a folder preset is copied or renamed as a folder, role cards and all
            shutil.copytree(source[0], presets_dir() / name) if action == "preset_copy" else source[0].rename(presets_dir() / name)
            f = presets_dir() / name / "preset.json"
            f.write_text(json.dumps({**json.loads(f.read_text()), "name": name}, indent=2) + "\n")
            if action == "preset_rename" and own.get("preset") == src:
                own["preset"] = name
            said = f"{'Copied' if action == 'preset_copy' else 'Renamed'} {src} to {name}."
        elif action == "preset_rename":
            if src not in presets or src in BUILTIN:
                raise Wrong(f"{src} is built in, so it cannot be renamed; copy it instead")
            own["presets"] = presets = {(name if k == src else k): v for k, v in presets.items()}  # it keeps its place in the list
            if own.get("preset") == src:
                own["preset"] = name
            said = f"Renamed {src} to {name}."
        else:
            p = preset(src, merged(DEFAULTS, own))
            presets[name] = {"about": f"Copy of {src}", "agents": [{k: v for k, v in a.items() if v not in ("", []) or k not in ("instructions", "skills")} for a in p["agents"]], "steps": p["steps"]}
            said = f"Copied {src} to {name}."
    elif action == "preset_import":  # a preset written elsewhere, as one JSON object
        p = data.get("preset")
        if not isinstance(p, dict):
            raise Wrong('an imported preset is one JSON object, such as {"name": "mine", "agents": [{"role": "coordinator"}, {"role": "builder"}]}')
        if set(p) - {"name", "about", "agents", "steps", "side_bar"}:
            raise Wrong(f"an imported preset may hold name, about, agents, steps and side_bar, not: {', '.join(sorted(set(p) - {'name', 'about', 'agents', 'steps', 'side_bar'}))}")
        if name in names(merged(DEFAULTS, own)):
            raise Wrong(f"there is already a preset named {name}. Give this one another name, or delete that one first")
        new = {"about": str(p.get("about") or "")[:200], "agents": [{k: v for k, v in a.items() if v not in ("", []) or k not in ("instructions", "skills")} for a in agents(p.get("agents"), name)]}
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
        if "session_command" in data:
            own["session_command"] = session_command(data["session_command"])
        said = "Saved for every task."
    elif action == "user":
        for k, n in USER_FIELDS.items():
            if not isinstance(data.get(k, ""), str) or len(data.get(k, "")) > n:
                raise Wrong(f"your {k} is text, {n} characters at most")
        own["user"] = {k: data.get(k, "").strip() for k in USER_FIELDS}
        said = "Saved your profile."
    elif action == "theme":  # {} is the window's own colours again
        colours = {k: str(v).lower() for k, v in data.items()}
        for k, v in colours.items():
            if k not in THEME_COLOURS or not HEX_COLOUR.fullmatch(v):
                raise Wrong(f"a colour is one of {', '.join(THEME_COLOURS)} with a value like #51d7ef, not: {k} {v}")
        own["theme"] = colours
        if not colours:
            own.pop("theme")
        said = "Saved the colours." if colours else "The colours are the default again."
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
        listed = [{"name": n, **{k: a.get(k) for k in ("role", "model", "effort", "instructions") if a.get(k)}} for n, a in (j.get("agents") or {}).items() if not a.get("member")]  # a member the user added belongs to that task only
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
    own_folder()
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    disk.save(CONFIG, json.dumps(own, indent=2) + "\n")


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
    keep = CONFIG
    CONFIG = Path(tempfile.gettempdir()) / f"no-settings-{os.getpid()}" / "config.json"  # never made: no preset folder of the user reaches the checks below
    cfg = merged(DEFAULTS, {})
    assert [a["name"] for a in preset("medium", cfg)["agents"]] == ["coordinator", "builder", "tester"]
    assert preset("medium", cfg)["agents"][0] == {"name": "coordinator", "role": "coordinator", "model": "opus", "effort": "high", "instructions": "", "skills": []}
    assert preset("low", cfg)["agents"] == [{"name": "coordinator", "role": "solo", "model": "sonnet", "effort": "medium", "instructions": "", "skills": []}]
    assert preset("medium", cfg)["connections"] == NO_CONNECTIONS and preset("medium", cfg)["folder"] is None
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
        g = Path(d) / "sloth-abc-9"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "low", "roles": ["coordinator"], "card": "solo",
                                                  "agents": {"coordinator": {"role": "solo", "model": "sonnet", "effort": "medium", "instructions": ""}}}))
        assert for_task(g) == {"preset": "low", "steps": STEPS, "side_bar": SIDE_BAR, "permissions": {k: "ask" for k in KINDS}, "problem": None}
        CONFIG.write_text(json.dumps({"permissions": {"push": "ask-each-time", "slack-message": "deny"}}))
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "ask"}}}))
        assert for_task(g)["permissions"] == {"implement": "ask", "commit": "ask", "push": "ask-each-time", "pull-request": "ask", "pull-request-edit": "ask", "linear-comment": "ask", "slack-message": "ask"}, "the task's own over the file's over the default"
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "sometimes"}}}))
        assert set(for_task(g)["permissions"].values()) == {"ask-each-time"} and "permissions name any of" in for_task(g)["problem"], "a mistake never loosens: all asked each time"
        CONFIG.unlink()
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"side_bar": ["files"], "steps": ["Plan", "Done"]}}))
        assert for_task(g)["side_bar"] == ["files"] and [s["name"] for s in for_task(g)["steps"]] == ["Plan", "Done"]
        (g / "abc-9.json").write_text(json.dumps({"overrides": {"side_bar": ["nope"]}}))
        assert for_task(g)["side_bar"] == SIDE_BAR and "side_bar is a list of" in for_task(g)["problem"], "a mistake falls back and is named"
        (g / "abc-9.json").write_text("{not json")
        assert set(for_task(g)["permissions"].values()) == {"ask-each-time"} and "abc-9.json in the task's notes folder is not valid JSON" in for_task(g)["problem"]
        (g / "abc-9.json").unlink()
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
        g = Path(d) / "sloth-abc-9"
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
        assert set(o["user"]) == {"name", "email", "about"} and o["user"]["about"] == "", "with nothing saved the profile is git's name and email"
        assert act("user", {"name": " Ada Lovelace ", "email": "ada@example.com", "about": "Reviews the plans"}) == "Saved your profile."
        assert overview()["user"] == {"name": "Ada Lovelace", "email": "ada@example.com", "about": "Reviews the plans"}
        assert overview()["session_command"] == "claude" and act("every_task", {"session_command": "ccs claude"}) and own_file()["session_command"] == "ccs claude"
        try:
            act("every_task", {"session_command": "rm -rf ~"})
            raise AssertionError("a session command other than the two is refused")
        except Wrong as e:
            assert "Sessions start with" in str(e) and own_file()["session_command"] == "ccs claude"
        assert overview()["theme"] == {}, "with nothing saved the window keeps its own colours"
        assert act("theme", {"primary": "#6750A4", "background": "#1c1b1f"}) == "Saved the colours."
        assert overview()["theme"] == {"primary": "#6750a4", "background": "#1c1b1f"}
        for bad in ({"primary": "red"}, {"accent": "#ffffff"}, {"secondary": "#fff"}):
            try:
                act("theme", bad)
                raise AssertionError(f"saved: {bad}")
            except Wrong as e:
                assert "like #51d7ef" in str(e), str(e)
        assert act("theme", {}) == "The colours are the default again." and "theme" not in own_file() and overview()["theme"] == {}
        try:
            act("user", {"name": "x" * 81})
            raise AssertionError("a name of 81 characters was saved")
        except Wrong as e:
            assert "80 characters" in str(e), str(e)
        assert act("task", {"side_bar": ["files"], "steps": ["Plan", "Done"], "permissions": {"slack-message": "deny"}}, g) == "Saved for this task only."
        o = overview(g)["task"]
        assert o["own"] == ["permissions", "side_bar", "steps"] and o["side_bar"] == ["files"] and o["permissions"]["slack-message"] == "deny" and o["permissions"]["push"] == "ask-each-time"
        (g / "abc-9.json").write_text(json.dumps({**json.loads((g / "abc-9.json").read_text()), "pull_requests": [{"url": "u"}]}))
        act("task", {"side_bar": None}, g)
        kept = json.loads((g / "abc-9.json").read_text())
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
    with tempfile.TemporaryDirectory() as d:  # folder presets: install, what a task gets from one, and what one may never do
        CONFIG = Path(d) / "config.json"
        src = Path(d) / "src" / "team"
        (src / "roles").mkdir(parents=True)
        (src / "sections").mkdir()
        base = {"name": "team", "about": "Ours", "connections": {"task_platform": "linear", "messages": None, "tools": ["helper"]},
                "agents": [{"role": "coordinator", "skills": ["review:how"]}, {"role": "builder", "instructions": "Only the api."}],
                "allow": ["mcp__helper", "Bash(make test*)"], "deny": ["Bash(rm -rf*)"], "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "{preset}/scripts/x.sh"}]}]},
                "includes": {"builder": [{"file": "~/rules.md"}]}, "report_rules": [{"reports": ["*-build.md"], "pattern": "lint", "say": "build report: name lint"}]}
        (src / "preset.json").write_text(json.dumps(base))
        (src / "roles" / "builder.md").write_text("# Our builder\n")
        (src / "sections" / "b.md").write_text("B")
        (src / "sections" / "a.md").write_text("A")
        assert install(src) == "team" and "team" in names()
        try:
            install(src)
            raise AssertionError("installed over an existing preset")
        except Wrong as e:
            assert "already a preset team" in str(e)
        g = Path(d) / "sloth-x"
        g.mkdir()
        (g / "group.json").write_text(json.dumps({"preset": "team"}))
        pt, home = parts(g), presets_dir() / "team"
        assert pt["connections"] == {"task_platform": "linear", "messages": None, "tools": ["helper"]} and pt["allow"] == ["mcp__helper", "Bash(make test*)"]
        assert pt["roles"] == {"builder": str(home / "roles/builder.md")} and pt["sections"] == [str(home / "sections/a.md"), str(home / "sections/b.md")]
        assert pt["hooks"]["Stop"][0]["hooks"][0]["command"] == f"{home}/scripts/x.sh" and pt["includes"]["builder"][0]["file"] == str(Path.home() / "rules.md")
        (g / "group.json").write_text(json.dumps({"preset": "medium"}))
        assert parts(g)["connections"] == NO_CONNECTIONS and parts(g)["roles"] == {} and parts(g)["allow"] == []
        o = next(p for p in overview()["presets"] if p["name"] == "team")
        b = o["agents"][1]
        assert b["instructions_changed"] and b["instructions_full"] == "# Our builder\n\nOnly the api." and o["agents"][0]["skills"] == ["review:how"]
        assert not o["agents"][0]["instructions_changed"] and o["agents"][0]["role_text"] == (CARDS_DIR / "coordinator.md").read_text()
        for bad, why in ((["Bash(git push*)"], "refused"), (["Bash(git *)"], "refused"), (["Bash(*)"], "refused"), (["Edit(/etc/**)"], "refused"),
                         (["mcp__claude_ai_Linear__save_issue"], "refused"), (["mcp__other"], "refused"), (["Bash(/usr/bin/herdr-core send x*)"], "refused")):
            (home / "preset.json").write_text(json.dumps({**base, "allow": bad}))
            try:
                parts_for("team")
                raise AssertionError(f"allowed: {bad}")
            except Wrong as e:
                assert why in str(e) and "never loosen" in str(e), str(e)
        (home / "preset.json").write_text(json.dumps(base))
        team = [{"role": "coordinator", "role_text": "# Lead\n", "skills": ["review:why"]}, {"role": "builder", "role_text": (CARDS_DIR / "builder.md").read_text()}]
        act("preset_save", {"name": "team", "agents": team, "steps": ["Plan"], "connections": {"task_platform": None, "messages": "slack", "tools": []}})
        saved = json.loads((home / "preset.json").read_text())
        assert saved["connections"]["messages"] == "slack" and saved["allow"] == base["allow"] and saved["agents"][0]["skills"] == ["review:why"], "the rest of the folder stays"
        assert (home / "roles/coordinator.md").read_text() == "# Lead\n" and not (home / "roles/builder.md").exists(), "a card equal to the built-in is the built-in again"
        assert act("instructions_reset", {"name": "team", "role": "coordinator"}) == "The coordinator card of team is the built-in one again." and not (home / "roles/coordinator.md").exists()
        try:
            act("preset_save", {"name": "medium", "agents": team, "steps": ["Plan"], "connections": NO_CONNECTIONS})
            raise AssertionError("a built-in got connections")
        except Wrong:
            pass
        act("preset_save", {"name": "medium", "agents": [{"role": "coordinator"}, {"role": "builder"}], "steps": ["Plan"], "connections": {"task_platform": None, "messages": "slack", "tools": []}})
        assert json.loads(CONFIG.read_text())["presets"]["medium"]["connections"]["messages"] == "slack" and preset("medium")["connections"]["messages"] == "slack", "a built-in keeps its connections in config.json"
        (g / "group.json").write_text(json.dumps({"preset": "medium"}))
        assert parts(g)["connections"]["messages"] == "slack" and parts(g)["roles"] == {} and not (presets_dir() / "medium").exists()
        act("preset_delete", {"name": "medium"})
        act("preset_copy", {"from": "team", "name": "team-two"})
        assert json.loads((presets_dir() / "team-two/preset.json").read_text())["name"] == "team-two" and preset("team-two")["connections"]["messages"] == "slack"
        assert act("preset_delete", {"name": "team-two"}) == "Deleted preset team-two." and not (presets_dir() / "team-two").exists()
        (Path(d) / "claude/skills/kept").mkdir(parents=True)
        (Path(d) / "claude/skills/kept/SKILL.md").write_text("x")
        os.environ["AI_SLOTH_CLAUDE_HOME"] = str(Path(d) / "claude")
        try:
            assert check("team") == {"missing_skills": ["review:why"], "missing_tools": []}, "a skill only ~/.claude has is missing for a session"
            (skills_dir() / "review/skills/why").mkdir(parents=True)
            (skills_dir() / "review/skills/why/SKILL.md").write_text("x")
            assert check("team")["missing_skills"] == [], "a skill in the skills folder is there"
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
            parts_for(p["name"])  # a folder preset whose rules cannot be used starts nothing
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
        elif argv == ["command"]:
            print(session_command(config()["session_command"]))
        elif argv == ["path"]:
            print(CONFIG)
        elif argv == ["folders"]:
            print(f"{CONFIG.parent}\t{OLD_DIR}")
        elif argv[:1] == ["parts"] and len(argv) == 2:
            print(json.dumps(parts(argv[1])))
        elif argv[:1] == ["check"] and len(argv) <= 2:
            print(json.dumps(check(argv[1] if len(argv) == 2 else None)))
        elif argv[:1] == ["install"] and len(argv) in (2, 3) and argv[2:] in ([], ["--replace"]):
            name = install(argv[1], replace=len(argv) == 3)
            print(f"installed preset {name} in {presets_dir() / name}; start a task with it: ai_sloth start <id> --preset {name}")
        else:
            sys.exit(__doc__)
    except Wrong as e:
        sys.exit(f"settings: {e}")


if __name__ == "__main__":
    main(sys.argv[1:])
