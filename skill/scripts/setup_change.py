import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import additions
import card_tools
import disk
import lint_adapter
import lint_run
import rules
import server_launch
import settings
import steps
import work_mode
import yaana_link
from settings import Wrong

TEXT = {"type": "string"}
KINDS = ("guideline", "lint_rule", "session_type", "setting")
EVERY, THIS = "Every task", "This task"
ASKS = {"ask": "Asks you first", "deny": "Never allowed", "implement": "Starting work on a plan", "commit": "A commit", "push": "A push",
        "pull-request": "Opening a pull request", "pull-request-edit": "Changing a pull request's title and description"}
SET_BY_APP = {"id", "made_by", "based_on", "removed"}
LINT_FIELDS = {"words", "scope", "level", "enforce"}
READS_ONLY = {"Read", "Grep", "Glob"}
TOOLS = [
    {"name": "setup_read",
     "description": "Read how ai_sloth is set now, before you answer or propose a change. guideline: their names and session types, or with name the full "
                    "text of one. lint_rule: every lint rule. session_type: each type, or with name all its fields. setting: every other setting, "
                    "what it does and its value.",
     "inputSchema": {"type": "object", "required": ["what"], "properties": {"what": {"type": "string", "enum": list(KINDS)}, "name": TEXT}}},
    {"name": "setup_change",
     "description": "Propose one change to a guideline, a lint rule, a session type or a setting, on a card that shows the exact lines before and "
                    "after. Only the user's yes saves it. Read the current value with setup_read first.",
     "inputSchema": {"type": "object", "required": ["what", "why"], "properties": {
         "what": {"type": "string", "enum": list(KINDS)},
         "name": {**TEXT, "description": "The guideline's name, the lint rule's id as L3 (leave out for a new one), the session type's id, or the setting's name"},
         "old": {**TEXT, "description": "For a guideline: the exact text to replace, found once in it; leave out to add new at the end"},
         "new": {**TEXT, "description": "For a guideline: the text that comes in its place; empty removes old. With a name no guideline has, it makes that guideline"},
         "types": {"type": "array", "items": TEXT, "description": "For a guideline: the ids of the session types that get it; an empty list means every type"},
         "value": {"description": "For the others, only what changes. A lint rule: {words, scope, level: block|warn|off, enforce: {javascript: {linter: eslint, "
                                  "rule, options, plugin}, python: {linter: ruff, rule}}}. A session type: its fields; the user's own words for a type "
                                  "ai_sloth ships go in custom_instruction, and a new type needs every field setup_read shows. A setting: its value, or an object of "
                                  "the parts that change, where null puts a part back to its default"},
         "action": {"type": "string", "enum": ["change", "remove", "reset"],
                    "description": "change if left out; remove takes away a lint rule or a session type; reset puts a session type back as ai_sloth ships it"},
         "why": {**TEXT, "description": "What the user wants it for, in one sentence"}}}},
]


@dataclass(frozen=True)
class Setting:
    about: str
    read: Callable
    check: Callable
    save: Callable
    wider: Callable = lambda before, after: ""
    where: Callable = lambda g: EVERY
    words: dict = field(default_factory=dict)


@dataclass(frozen=True)
class Proposal:
    name: str
    title: str
    before: object
    after: object
    lines: list
    yes: str = "Change"
    where: str = EVERY
    wider: str = ""


def mark(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def stop_on(problems: list) -> None:
    if problems:
        raise Wrong(" ".join(problems))


def as_text(value: object) -> str:
    if isinstance(value, dict):
        return "\n".join(f"{k}: {v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)}" for k, v in value.items())
    if isinstance(value, list):
        return "\n".join(map(str, value))
    if isinstance(value, bool):
        return "On" if value else "Off"
    return "" if value is None else str(value)


def neighbour(lines: list[str]) -> str:
    end = len(lines)
    while end and not lines[end - 1].strip():
        end -= 1
    start = max(end - 1, 0)
    while start and lines[start - 1].strip() and not rules.BULLET.match(lines[start]) and not lines[start].startswith("#"):
        start -= 1
    return " ".join(line.strip() for line in lines[start:end])


def shown(before: str, after: str) -> list[dict]:
    old, new = before.splitlines(), after.splitlines()
    top = next((i for i, (a, b) in enumerate(zip(old, new, strict=False)) if a != b), min(len(old), len(new)))
    most = min(len(old), len(new)) - top
    end = next((i for i in range(most) if old[-1 - i] != new[-1 - i]), most)
    parts = [(" ", neighbour(old[:top])), ("-", "\n".join(old[top:len(old) - end]).strip("\n")), ("+", "\n".join(new[top:len(new) - end]).strip("\n"))]
    bare = [(sign, rules.BULLET.sub("", text)) for sign, text in parts]
    return [{"mark": sign, "text": text} for sign, text in (parts if bare[1][1] == bare[2][1] else bare) if text.strip()]


def field_lines(label: str, before: object, after: object) -> list[dict]:
    old, new = as_text(before), as_text(after)
    if "\n" in old + new:
        return [{"mark": " ", "text": label}, *(line for line in shown(old, new) if line["mark"] != " ")]
    return [{"mark": sign, "text": f"{label}: {text or 'none'}"} for sign, value, text in (("-", before, old), ("+", after, new)) if value is not None]


def changed_fields(before: dict, after: dict) -> list[dict]:
    keys = [k for k in {**before, **after} if before.get(k) != after.get(k)]
    return [line for k in keys for line in field_lines(k, before.get(k), after.get(k))]


def titled(fields: dict | None, leave: set) -> dict:
    return {k.replace("_", " ").capitalize(): v for k, v in (fields or {}).items() if k not in leave}


def pad_named(name: str) -> dict | None:
    return next((p for p in rules.notepads() if p["name"].casefold() == name.casefold()), None)


def guideline_now(g: Path, name: str) -> dict | None:
    pad = pad_named(name)
    return {"text": rules.text_of(pad), "types": rules.step_map()[0].get(pad["name"], [])} if pad else None


def text_after(name: str, pad: dict | None, text: str, old: str, new: str) -> str:
    if not old:
        if pad and pad["format"] == "html" and new:
            raise Wrong(f"{name} is a web page, so say in old which text the new one replaces")
        above = f"{text.rstrip()}\n" if text.strip() else ""
        return f"{above}{chr(10) if above and new.startswith('#') else ''}{new.strip(chr(10))}\n" if new else text
    if text.count(old) != 1:
        raise Wrong(f"old is {'not' if old not in text else 'more than once'} in {name}; give the exact text, long enough to be there once")
    at = text.index(old)
    whole_lines = not new and (at == 0 or text[at - 1] == "\n") and text[at + len(old):].startswith("\n")
    return text.replace(old + "\n" if whole_lines else old, new)


def blocking(name: str, fmt: str, text: str) -> set[str]:
    return {rule["id"] for rule in rules.parse([(name, fmt, text)])[0] if rule["level"] == "block"}


def guideline_wider(name: str, fmt: str, before: dict, after: dict, lines: list) -> str:
    if lost := sorted(blocking(name, fmt, before["text"]) - blocking(name, fmt, after["text"])):
        return f"Sessions are no longer stopped when they break {', '.join(lost)}."
    fewer = after["types"] and (not before["types"] or set(before["types"]) - set(after["types"]))
    if fewer and (stops := blocking(name, fmt, after["text"])):
        return f"Sessions of the other types are no longer stopped when they break {', '.join(sorted(stops))}."
    if name == "Session rules" and any(line["mark"] == "-" for line in lines):
        return "This changes or removes a rule every session must follow, so sessions may do more without asking you."
    return ""


def type_names(types: list) -> str:
    known = steps.offered()
    return ", ".join(known[t]["name"] if t in known else t for t in types) or "every type"


def guideline(g: Path, a: dict) -> Proposal:
    asked = str(a.get("name") or "").strip()
    name = re.sub(r"\.(md|html)$", "", asked)
    old, new, types, pad = str(a.get("old") or ""), str(a.get("new") or ""), a.get("types"), pad_named(name)
    name, before = pad["name"] if pad else name, guideline_now(g, name)
    if a.get("action", "change") != "change":
        raise Wrong("a whole guideline is removed by the user, in the window under Rules")
    if not pad and (old or not new.strip()):
        raise Wrong(f"there is no guideline called {name}; there are {', '.join(p['name'] for p in rules.notepads())}. To make a new one give new, without old")
    known = steps.offered()
    if types is not None and (not isinstance(types, list) or any(t not in known for t in types)):
        raise Wrong(f"types is a list of session type ids; they are {', '.join(known)}")
    was = before or {"text": "", "types": []}
    text = text_after(name, pad, was["text"], old, new)
    ready = rules.prepared(name, text, pad["format"] if pad else "md") if text != was["text"] else {"text": text}
    stop_on(ready.get("problems") or [])
    after = {"text": ready["text"], "types": was["types"] if types is None else list(dict.fromkeys(types))}
    lines = shown(was["text"], after["text"]) if after["text"] != was["text"] else []
    title, yes, marks = f"Change {name}", "Change", {line["mark"] for line in lines} - {" "}
    if not pad:
        title, yes = f"Add the guideline {name}", "Add"
    elif after["types"] == was["types"] and marks == {"+"}:
        title, yes = f"Add {'' if chr(10) in lines[-1]['text'] else 'a rule '}to {name}", "Add"
    elif after["types"] == was["types"] and marks == {"-"}:
        title, yes = f"Remove from {name}", "Remove"
    if after["types"] != was["types"]:
        lines += field_lines("Session types", type_names(was["types"]), type_names(after["types"]))
    return Proposal(name, title, before, after, lines, yes, wider=guideline_wider(name, pad["format"], was, after, lines) if pad else "")


def save_guideline(g: Path, name: str, before: dict | None, after: dict) -> str:
    if not before or before["text"] != after["text"]:
        stop_on(rules.save(name, after["text"]).get("problems") or [])
    if (before or {"types": []})["types"] != after["types"]:
        stop_on(rules.map_steps(name, after["types"]))
    return f"The guideline {name} is saved."


def lint_now(g: Path, name: str) -> dict | None:
    found, problems = rules.lint_rules()
    if problems and not found:
        raise Wrong(" ".join(problems))
    return next((rule for rule in found if rule["id"] == name), None)


def lint_rule(g: Path, a: dict) -> Proposal:
    name, value, removing = str(a.get("name") or "").strip(), a.get("value"), a.get("action") == "remove"
    before = lint_now(g, name)
    if name and not before:
        raise Wrong(f"there is no lint rule {name}; setup_read lists them, and a new one has no name")
    if a.get("action") == "reset" or removing and not before:
        raise Wrong("a lint rule is changed or removed by its id, as L3")
    if removing:
        value = {}
    if not isinstance(value, dict) or set(value) - LINT_FIELDS:
        raise Wrong(f"value is an object with any of {', '.join(sorted(LINT_FIELDS))}")
    after = None if removing else {"scope": "global", "level": "warn", **(before or {}), **value}
    if after and (problem := rules.lint_problem(after)):
        raise Wrong(problem)
    title, yes = ("Change lint rule " + name, "Change") if before else ("Add a lint rule", "Add")
    if removing:
        title, yes = f"Remove lint rule {name}", "Remove"
    off = before and before["level"] != "off" and (not after or after["level"] == "off")
    unblocked = before and before["level"] == "block" and (not after or after["level"] != "block")
    wider = "Sessions are no longer stopped when they break this rule." if unblocked else "Code is no longer checked against this rule." if off else ""
    return Proposal(name, title, before, after, changed_fields(titled(before, {"id", "approved"}), titled(after, {"id", "approved"})), yes, wider=wider)


def save_lint_rule(g: Path, name: str, before: dict | None, after: dict | None) -> str:
    if not before:
        name = rules.add_lint_rule(after, f"ai_sloth setup card, {disk.now()}")
        return f"The lint rule is added as {name}."
    stop_on((rules.change_lint_rule(name, lambda _: after) or {}).get("problems") or [])
    return f"The lint rule {name} is {'saved' if after else 'removed'}."


def type_now(g: Path, name: str) -> dict | None:
    return steps.load()[0].get(name)


def type_wider(before: dict, after: dict) -> str:
    gained = [tool for key in ("tools", "app_tools", "mcp_tools") for tool in after.get(key) or [] if tool not in (before.get(key) or [])]
    more = [tool for tool in gained if tool not in READS_ONLY and (tool.startswith("setup_") or tool not in (after.get("app_tools") or []))]
    can = [*(["change code"] if after.get("may_change_code") and not before.get("may_change_code") else []), *([f"use {', '.join(more)}"] if more else [])]
    return f"Sessions of this type may now {' and '.join(can)}." if can else ""


def session_type(g: Path, a: dict) -> Proposal:
    name, value, action = str(a.get("name") or "").strip(), a.get("value"), a.get("action") or "change"
    before = type_now(g, name)
    if action != "change" and (not before or before.get("removed") and action == "remove"):
        raise Wrong(f"there is no session type {name}; they are {', '.join(steps.offered())}")
    if action == "reset":
        after = steps.files(steps.ROOT / "steps")[0].get(name)
        if not after:
            raise Wrong(f"{before['name']} is the user's own session type, so there is no shipped one to go back to")
    elif action == "remove":
        after = None
    else:
        if not isinstance(value, dict) or set(value) & SET_BY_APP:
            raise Wrong(f"value is an object of the fields to change; ai_sloth itself sets {', '.join(sorted(SET_BY_APP))}")
        after = {**{k: v for k, v in (before or {"id": name}).items() if k != "removed"}, **value}
        stop_on(steps.problems(after, not before))
    label = (before or after)["name"]
    unseen = {"id", "made_by", "based_on"}
    lines = changed_fields(titled(before, unseen), titled(after, unseen)) if after else [{"mark": "-", "text": f"{label}: {before['goal']}"}]
    title = {"remove": f"Remove the session type {label}", "reset": f"Reset the session type {label}"}.get(action, f"{'Change' if before else 'Add'} the session type {label}")
    return Proposal(name, title, before, after, lines, title.split(maxsplit=1)[0], wider=type_wider(before or {}, after) if after else "")


def save_type(g: Path, name: str, before: dict | None, after: dict | None) -> str:
    if after and after == steps.files(steps.ROOT / "steps")[0].get(name):
        stop_on(steps.reset(name))
        return f"The session type {after['name']} is as ai_sloth ships it again."
    stop_on(steps.save(after, not before) if after else steps.remove(name))
    return f"The session type {(after or before)['name']} is {'saved' if after else 'removed'}."


def kinds_check(g: Path, after: dict) -> dict:
    return settings.permissions(after, "permissions")


def task_kinds_check(g: Path, after: dict) -> dict:
    return settings.permissions({**settings.overview()["permissions"], **after}, "this task")


def kinds_wider(before: dict, after: dict) -> str:
    freed = [ASKS[k][:1].lower() + ASKS[k][1:] for k in after if after[k] == "ask" and before.get(k) == "deny"]
    return f"Sessions may ask you for this again: {', '.join(freed)}." if freed else ""


def task_kinds(g: Path) -> dict:
    return settings.for_task(g)["permissions"]


def save_task_kinds(g: Path, after: dict) -> str:
    every = settings.overview()["permissions"]
    return settings.act("task", {"permissions": {k: v for k, v in after.items() if v != every[k]} or None}, g)


def presets(g: Path) -> dict:
    return {name: settings.preset(name)["connections"]["tools"] for name in settings.names()}


def presets_check(g: Path, after: dict) -> dict:
    if gone := set(presets(g)) - set(after):
        raise Wrong(f"{', '.join(sorted(gone))}: a preset is not removed here; give it an empty list of tools instead")
    if not all(settings.PRESET_NAME.fullmatch(name) for name in after):
        raise Wrong("a preset's name is small letters, digits and dashes, starting with a letter, 24 characters at most")
    return {name: settings.connections({"tools": tools}, name)["tools"] for name, tools in after.items()}


def presets_save(g: Path, after: dict) -> str:
    now = presets(g)
    return " ".join(settings.act("preset_save", {"name": name, "connections": {"tools": tools}}) for name, tools in after.items() if now.get(name) != tools)


def presets_wider(before: dict, after: dict) -> str:
    more = sorted({tool for name, tools in after.items() for tool in tools if tool not in before.get(name, [])})
    return f"Sessions may use {', '.join(more)} without asking you." if more else ""


def default_check(g: Path, after: object) -> object:
    if after not in settings.names():
        raise Wrong(f"no preset named {after}; there are {', '.join(settings.names())}")
    return after


def default_wider(before: str, after: str) -> str:
    return presets_wider({"": settings.preset(before)["connections"]["tools"]}, {"": settings.preset(after)["connections"]["tools"]})


def mode_check(g: Path, after: object) -> object:
    if after not in work_mode.MOST_CAREFUL_FIRST:
        raise Wrong(f"a working mode is one of {', '.join(work_mode.LABELS)}")
    if not work_mode.projects(g):
        raise Wrong("no task with a project folder is open")
    return after


def mode_wider(before: str, after: str) -> str:
    order = work_mode.MOST_CAREFUL_FIRST
    said = {mode["id"]: mode["about"] for mode in work_mode.MODES}
    return f"Sessions do more without asking you. {work_mode.LABELS[after]}: {said[after]}" if order.index(after) > order.index(before) else ""


def yaana_check(g: Path, after: object) -> object:
    if type(after) is not bool:
        raise Wrong("value is true or false")
    if after:
        yaana_link.command()
    return after


def additions_now(g: Path) -> dict:
    return {f"{row['kind']}/{row['name']}": row["on"] for row in additions.rows(g) if row["kind"] in additions.KINDS}


def switches_check(now: Callable) -> Callable:
    def check(g: Path, after: dict) -> dict:
        known = now(g)
        if set(after) != set(known) or not all(type(on) is bool for on in after.values()):
            raise Wrong(f"value is an object of name -> true or false; the names are {', '.join(known) or 'none yet'}")
        return after
    return check


def additions_save(g: Path, after: dict) -> str:
    now = additions_now(g)
    for key in [key for key in after if after[key] != now[key]]:
        additions.switch(g, *key.split("/", 1), after[key])
    return "Saved for this task."


def additions_wider(before: dict, after: dict) -> str:
    more = [key.split("/", 1)[1] for key in after if after[key] and not before[key]]
    return f"Sessions of this task may use {', '.join(more)} again." if more else ""


def builtin_now(g: Path) -> dict:
    saved = lint_adapter.builtin_saved()
    return {Path(repo).name: saved.get(lint_adapter.repo_key(Path(repo)), True) for repo in lint_run.task_repositories(g)}


def builtin_save(g: Path, after: dict) -> str:
    now = builtin_now(g)
    for repo in [Path(r) for r in lint_run.task_repositories(g) if after[Path(r).name] != now[Path(r).name]]:
        lint_adapter.save_builtin(repo, after[repo.name])
    return "Saved which repositories ai_sloth's own lint rules check."


def builtin_wider(before: dict, after: dict) -> str:
    less = [repo for repo in after if before[repo] and not after[repo]]
    return f"ai_sloth's own lint rules no longer check {', '.join(less)}." if less else ""


def outside_wider(before: dict, after: dict) -> str:
    return "ai_sloth may call GitHub with your saved token." if after.get("github") and not before.get("github") else ""


def of_config(key: str) -> Callable:
    return lambda g: settings.overview()[key]


SETTINGS = {
    "permissions": Setting("What sessions of every task may ask for, each ask or deny", of_config("permissions"), kinds_check,
                           lambda g, after: settings.act("every_task", {"permissions": after}), kinds_wider, words=ASKS),
    "permissions-of-this-task": Setting("The same for this task only", task_kinds, task_kinds_check, save_task_kinds, kinds_wider, lambda g: THIS, ASKS),
    "working-mode": Setting("How freely sessions work in this task's projects: " + "; ".join(f"{m['id']} ({m['label']}: {m['about']})" for m in work_mode.MODES),
                            work_mode.mode_of, mode_check, work_mode.set_mode, mode_wider,
                            lambda g: f"Every task in {', '.join(dict.fromkeys(work_mode.projects(g).values()))}", work_mode.LABELS),
    "connections": Setting("The tool servers each preset gives a task's sessions: {preset: [server names]}; a new name makes a new preset",
                           presets, presets_check, presets_save, presets_wider),
    "new-tasks-start-with": Setting("The preset a new task starts with", of_config("default"), default_check,
                                    lambda g, after: settings.act("default", {"name": after}), default_wider),
    "sessions-start-with": Setting(f"The program that starts a session: {' or '.join(settings.SESSION_COMMANDS)}", of_config("session_command"),
                                   lambda g, after: settings.session_command(after), lambda g, after: settings.act("every_task", {"session_command": after})),
    "additions": Setting("Which added tool servers and skills are on in this task: {servers/name or skills/name: true or false}", additions_now,
                         switches_check(additions_now), additions_save, additions_wider, lambda g: THIS),
    "built-in-lint": Setting("Whether ai_sloth's own lint rules check each repository: {repository: true or false}", builtin_now,
                             switches_check(builtin_now), builtin_save, builtin_wider),
    "yaana": Setting("Whether Yaana remembers how the user works, for new sessions: true or false", lambda g: yaana_link.is_on(), yaana_check,
                     lambda g, after: yaana_link.switch(after)),
    "outside-services": Setting("Whether ai_sloth may call a service: {github: true, false, or null for on once its token is saved}",
                                lambda g: {k: v["chosen"] for k, v in settings.outside_of(settings.config()).items()},
                                lambda g, after: settings.outside_choices(after),
                                lambda g, after: settings.act("outside_services", {**dict.fromkeys(settings.OUTSIDE), **after}), outside_wider),
    "colours": Setting(f"The window's colours, as #51d7ef: {', '.join(settings.THEME_COLOURS)}; the ones not shown are the default", of_config("theme"),
                       lambda g, after: settings.colours(after), lambda g, after: settings.act("theme", after)),
    "profile": Setting("The user's name, email and about, as sessions see them", of_config("user"), lambda g, after: settings.profile(after),
                       lambda g, after: settings.act("user", after)),
}


def setting_named(name: str) -> Setting:
    if name not in SETTINGS:
        raise Wrong(f"there is no setting {name or 'without a name'}; they are {', '.join(SETTINGS)}")
    return SETTINGS[name]


def setting_now(g: Path, name: str) -> object:
    return setting_named(name).read(g)


def in_words(value: object, words: dict) -> object:
    if isinstance(value, dict):
        return {words.get(k, k): words.get(v, v) if isinstance(v, str) else v for k, v in value.items()}
    return words.get(value, value) if isinstance(value, str) else value


def setting(g: Path, a: dict) -> Proposal:
    name, value = str(a.get("name") or "").strip(), a.get("value")
    chosen, title = setting_named(name), f"Change {name.replace('-', ' ')}"
    settings.own_file()
    before = chosen.read(g)
    if a.get("action", "change") != "change" or value is None:
        raise Wrong("a setting is changed by its value; null for a part puts that part back to its default")
    if isinstance(before, dict) != isinstance(value, dict):
        raise Wrong(f"{name} takes {'an object of the parts that change' if isinstance(before, dict) else 'one value'}. {chosen.about}")
    after = {k: v for k, v in {**before, **value}.items() if v is not None} if isinstance(before, dict) else value
    after = chosen.check(g, after)
    old, new = in_words(before, chosen.words), in_words(after, chosen.words)
    if isinstance(before, dict):
        lines = changed_fields(old, new)
    else:
        lines = field_lines(name.replace("-", " ").capitalize(), old, new) if before != after else []
    return Proposal(name, title, before, after, lines, where=chosen.where(g), wider=chosen.wider(before, after))


PROPOSE = {"guideline": guideline, "lint_rule": lint_rule, "session_type": session_type, "setting": setting}
NOW = {"guideline": guideline_now, "lint_rule": lint_now, "session_type": type_now, "setting": setting_now}
SAVE = {"guideline": save_guideline, "lint_rule": save_lint_rule, "session_type": save_type,
        "setting": lambda g, name, before, after: setting_named(name).save(g, after)}


def said_plainly(e: Exception) -> str:
    return f"{str(e)[:1].upper()}{str(e)[1:].rstrip('.')}."


def setup_change(g: Path, role: str, a: dict) -> tuple[bool, str]:
    what, why = a.get("what"), str(a.get("why") or "").strip()
    if what not in PROPOSE or not why:
        return False, f"setup_change needs what, one of {', '.join(KINDS)}, and why."
    try:
        made = PROPOSE[what](g, a)
    except (Wrong, OSError, ValueError, TypeError) as e:
        return False, f"No card was shown. {said_plainly(e)}"
    if not made.lines:
        return False, "No card was shown: it is already so."
    if server_launch.SECRET_VALUE.search("\n".join(line["text"] for line in made.lines if line["mark"] == "+")):
        return False, "No card was shown: the new text holds what looks like a secret. Never put its value here; ask the user to save it in Secrets."
    body = {"kind": what, "name": made.name, "before": mark(made.before), "after": made.after, "lines": made.lines, "where": made.where, "wider": made.wider}
    about = "\n".join([f"{made.where}:", *(f"{line['mark']} {line['text']}" for line in made.lines), *([made.wider] if made.wider else [])])
    return card_tools.card(g, role, "setup_change", made.title, body, [made.yes, "No"],
                           context={"about": about, "why": why, "changes": [f"Saved for: {made.where}", "Nothing changes"]})


def answer_change(g: Path, b: dict, n: int, typed: str) -> tuple[bool, str]:
    if n != 1:
        return True, "The user said no; nothing was changed."
    try:
        now = NOW[b["kind"]](g, b["name"]) if b["name"] else None
        if mark(now) != b["before"]:
            return True, f"Nothing was changed: {b['name']} is not what it was when this card was shown. Read it again and show a new card."
        said = SAVE[b["kind"]](g, b["name"], now, b["after"])
    except (Wrong, OSError, ValueError) as e:
        return False, f"it could not be saved. {said_plainly(e)}"
    return True, said if b["kind"] == "setting" else f"{said} Sessions started from now on follow it."


def value_of(g: Path, one: Setting) -> object:
    try:
        return one.read(g)
    except (Wrong, OSError, ValueError) as e:
        return f"could not be read: {e}"


def setup_read(g: Path, role: str, a: dict) -> tuple[bool, str]:
    what, name = a.get("what"), str(a.get("name") or "").strip()
    if what not in NOW:
        return False, f"setup_read needs what, one of {', '.join(KINDS)}."
    try:
        if name:
            found = NOW[what](g, name)
            return found is not None, json.dumps(found, ensure_ascii=False) if found is not None else f"There is no {what.replace('_', ' ')} {name}."
        types = rules.step_map()[0]
        every = {"guideline": lambda: [{"name": p["name"], "types": types.get(p["name"], [])} for p in rules.notepads()],
                 "lint_rule": lambda: dict(zip(("rules", "problems"), rules.lint_rules(), strict=True)),
                 "session_type": lambda: [{"id": i, **{k: s.get(k) for k in ("name", "goal", "model", "effort", "may_change_code")}} for i, s in steps.offered().items()],
                 "setting": lambda: {key: {"about": one.about, "value": value_of(g, one)} for key, one in SETTINGS.items()}}
        return True, json.dumps(every[what](), ensure_ascii=False)
    except (Wrong, OSError, ValueError) as e:
        return False, said_plainly(e)


HANDLERS = {"setup_read": setup_read, "setup_change": setup_change}
ANSWERS = {"setup_change": answer_change}
