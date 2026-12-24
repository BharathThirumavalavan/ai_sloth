import json
import re
from pathlib import Path

import additions
import card_tools
import import_device
import server_launch
import setup_tools
import skill_install
import skills

TEXT = {"type": "string"}
MOST_ITEMS, ABOUT, FOLDERS, PROGRAMS = 40, 100, 20, 8
TITLES = {"servers": "Tool servers", "skills": "Skills", "subagents": "Subagents", "commands": "Commands",
          "instructions": "Written instructions", "hooks": "Hooks", "never": "Never allow"}
OTHER_FILE = re.compile(r"^@(\S+)", re.MULTILINE)
KNOWN = {"claude": import_device.own_claude, "claude-app": import_device.claude_app}
FROM = "claude for the user's own Claude Code, claude-app for the Claude desktop app, or a project's folder in full"
TOOLS = [
    {"name": "setup_find",
     "description": "Find what the user already has elsewhere on this computer and can bring into ai_sloth: tool servers, skills, subagents, "
                    "commands, written instructions (CLAUDE.md, rules, output styles), hooks and never-allow rules, each new, "
                    "changed or imported already. Reads only; a secret's value never shows. Also names the project folders that have tool servers of their own.",
     "inputSchema": {"type": "object", "properties": {
         "from": {**TEXT, "description": f"{FROM}. Leave out to look in both Claudes"},
         "find": {**TEXT, "description": "Only items whose name or description holds this text, as linear"}}}},
    {"name": "setup_import",
     "description": "Ask the user on one card to bring over items setup_find listed. The card names each one and what would run; the user picks this "
                    "task, every task or none, and only their answer copies anything. Nothing changes where the items come from.",
     "inputSchema": {"type": "object", "required": ["items", "why"], "properties": {
         "items": {"type": "array", "items": {"type": "object", "required": ["from", "kind", "name"], "properties": {
             "from": {**TEXT, "description": FROM}, "kind": {"type": "string", "enum": list(TITLES)}, "name": TEXT}}},
         "why": {**TEXT, "description": "What the user wants them for, in one sentence"}}}},
]


def short(group: str, name: str) -> str:
    return name.rpartition(":")[2] if group == "skills" else name


def source_of(word: str) -> import_device.Source:
    if word in KNOWN:
        return KNOWN[word]()
    folder = Path(word).expanduser()
    if not folder.is_absolute() or not folder.is_dir():
        raise ValueError(f"{word or 'An empty place'} is not a place to look: give {FROM}.")
    return import_device.project(folder)


def shown(item: dict) -> dict:
    hidden = item["group"] == "hooks" and server_launch.SECRET_VALUE.search(item["name"])
    if hidden:
        return {"kind": "hooks", "name": item["name"].split(":")[0], "state": "cannot be imported: its command holds what looks like a secret"}
    return {"kind": item["group"], "name": item["name"], "about": item["about"][:ABOUT], "state": item["state"]}


def other_folders() -> list[dict]:
    known = additions.read_json(import_device.skills.claude_state_file()).get("projects")
    found = [import_device.project(Path(folder)) for folder in (known if isinstance(known, dict) else {}) if Path(folder).is_dir()]
    return [{"from": source.id, "servers": sorted(source.servers)} for source in found if source.servers][:FOLDERS]


def setup_find(g: Path, role: str, a: dict) -> tuple[bool, str]:
    asked, text = str(a.get("from") or "").strip(), str(a.get("find") or "").strip().lower()
    try:
        places = [source_of(asked)] if asked else [make() for make in KNOWN.values()]
        found = {source.id: [shown(item) for item in import_device.items_in(source, g)] for source in places}
        folders = [] if asked else other_folders()
    except (OSError, ValueError) as e:
        return False, str(e)
    out = {place: [item for item in items if text in f"{item['name']} {item.get('about', '')}".lower()] for place, items in found.items()}
    return True, json.dumps({"found": out, "other_folders_with_tool_servers": folders}, ensure_ascii=False)


def skill_line(source: import_device.Source, name: str) -> str:
    path, root = import_device.skills_in(source)[name]
    programs = [f for f in import_device.tree_marks(path) if not f.endswith((".md", ".txt")) and f.rsplit("/", 1)[-1] not in skill_install.LICENCES]
    more = f" and {len(programs) - PROGRAMS} more" if len(programs) > PROGRAMS else ""
    notes = [*skills.runs_unasked((path / "SKILL.md").read_text(encoding="utf-8", errors="replace")),
             *([f"holds {', '.join(programs[:PROGRAMS])}{more}"] if programs else []),
             *([f"for every task, the hooks of the {name.partition(':')[0]} plugin come too and run by themselves"] if root and (root / "hooks").is_dir() else [])]
    return "; ".join([name, *notes])


def line_of(source: import_device.Source, group: str, name: str) -> str:
    if group == "skills":
        return skill_line(source, name)
    if group == "servers":
        server = import_device.without_values(source.servers[name])
        needs = ", ".join(server_launch.needed(server))
        return f"{name}: {'connects to' if server.get('url') else 'runs'} {additions.server_about(server)}" + (f"; needs {needs}" if needs else "")
    if group == "hooks":
        event, matcher, hook = import_device.hook_named(source, name)
        made, copies, _ = import_device.portable(source, hook)
        scripts = ", ".join(file.name for file in copies)
        when = f"On {event}" + (f" for {matcher}" if matcher else "")
        return f"{when}, runs without asking: {made.get('command', '')}" + (f" (copies {scripts})" if scripts else "")
    if group in ("commands", "instructions"):
        text = import_device.texts_in(source, group)[name].read_text(encoding="utf-8", errors="replace")
        others = ", ".join(OTHER_FILE.findall(text)[:PROGRAMS]) if group == "instructions" else ""
        notes = [*(["every session reads it"] if group == "instructions" else skills.runs_unasked(text)), *([f"names files that do not come along: {others}"] if others else [])]
        return "; ".join([name, *notes])
    return name


def row_of(source: import_device.Source, group: str, name: str) -> dict:
    line = line_of(source, group, name)
    if group == "hooks":
        return {"kind": group, "name": name.split(":")[0], "about": line}
    file = import_device.skills_in(source)[name][0] / "SKILL.md" if group == "skills" else import_device.texts_in(source, group)[name] if group in additions.TEXTS else None
    said = import_device.described(file) if file and group != "instructions" else ""
    detail = line.removeprefix(name).lstrip(":; ")
    return {"kind": group, "name": name, "about": "; ".join(filter(None, [said, detail[:1].upper() + detail[1:]]))}


def item_problem(source: import_device.Source, group: str, name: str) -> str:
    if group not in import_device.ANY_NAME and not import_device.SAFE_NAME.match(name) or not import_device.mark(source, group, name):
        return f"{name} is not in {source.words}; use the names setup_find gives"
    if group == "servers" and (problem := setup_tools.server_problem(name, import_device.without_values(source.servers[name]))):
        return f"{name}: {problem}"
    if group == "skills" and not skills.NAME.fullmatch(name.rpartition(":")[2]):
        return f"{name} is not a usable skill name"
    if group in additions.TEXTS and (problem := import_device.text_problem(import_device.texts_in(source, group)[name])):
        return f"{name}: {problem}"
    if group == "hooks":
        event, _, hook = import_device.hook_named(source, name)
        if hook.get("type") != "command" or event not in setup_tools.EVENTS:
            return f"{name}: only hooks that run a command can come over"
        if server_launch.SECRET_VALUE.search(str(hook.get("command"))):
            return "A hook's command holds what looks like a secret"
    return ""


def setup_import(g: Path, role: str, a: dict) -> tuple[bool, str]:
    asked, why = a.get("items"), str(a.get("why") or "").strip()
    if not why or not isinstance(asked, list) or not 1 <= len(asked) <= MOST_ITEMS or not all(isinstance(one, dict) for one in asked):
        return False, f"setup_import needs why, and 1 to {MOST_ITEMS} items as {{from, kind, name}}."
    picked, rows, lines, wrong = [], [], {group: [] for group in TITLES}, []
    here = {(row["kind"], short(row["kind"], row["name"])) for row in additions.rows(g)}
    try:
        sources = {word: source_of(word) for word in {str(one.get("from") or "") for one in asked}}
        for one in asked:
            source, group, name = sources[str(one.get("from") or "")], one.get("kind"), str(one.get("name") or "")
            if problem := f"{group} is not one of {', '.join(TITLES)}" if group not in TITLES else item_problem(source, group, name):
                wrong.append(problem)
                continue
            picked.append({"from": source.id, "group": group, "name": name, "mark": import_device.mark(source, group, name)})
            again = "; you have one of this name" if (group, short(group, name)) in here else ""
            rows.append(row_of(source, group, name))
            rows[-1]["about"] = "; ".join(filter(None, [rows[-1]["about"], again.lstrip("; "), source.words if len(sources) > 1 else ""]))
            lines[group].append(f"- {line_of(source, group, name)} (from {source.words}{again})")
    except (OSError, ValueError) as e:
        return False, str(e)
    if wrong:
        return False, f"No card was shown. {'. '.join(wrong)}. Leave these out or fix them, and say so to the user."
    if len({(one["group"], short(one["group"], one["name"])) for one in picked}) < len(picked):
        return False, "Two items have the same kind and name; ask the user which one they want."
    about = "\n".join(line for group, title in TITLES.items() if lines[group] for line in [f"{title}:", *lines[group]])
    count = f"{len(picked)} item{'' if len(picked) == 1 else 's'}"
    whose = f" from {next(iter(sources.values())).words}" if len(sources) == 1 else ""
    changes = [f"{count} copied; sessions of this task get them when they next start", f"{count} copied; sessions of every task get them when they next start",
               "Nothing is copied"]
    return card_tools.card(g, role, "setup_import", f"Bring over {count}{whose}?", {"items": picked, "rows": sorted(rows, key=lambda row: list(TITLES).index(row["kind"]))}, ["For this task only", "For every task", "Do not import"],
                           context={"about": about, "why": why, "changes": changes})


def take(one: dict, place: Path | None) -> str:
    source = source_of(one["from"])
    if import_device.mark(source, one["group"], one["name"]) != one["mark"]:
        return f"{one['name']} changed after the card was shown, so it was not copied; ask again"
    return import_device.TAKE[one["group"]](source, place, one["name"])


def answer_import(g: Path, b: dict, n: int, typed: str) -> tuple[bool, str]:
    if n not in setup_tools.LEVELS:
        return True, "The user does not want them; nothing was copied."
    level = setup_tools.LEVELS[n]
    place = g if level == "task" else None
    done, failed = [], []
    for one in b["items"]:
        try:
            problem = take(one, place)
        except (OSError, ValueError) as e:
            problem = f"{one['name']} could not be copied ({e})"
        if problem:
            failed.append(problem)
        else:
            done.append(one)
    servers = [one["name"] for one in done if one["group"] == "servers"]
    lost = sorted({name for server in servers for name in server_launch.missing(additions.server_at(place, server), g)})
    said = [f"{len(done)} of {len(b['items'])} copied for {setup_tools.WHERE[level]}. Sessions get them when they next start.", *failed,
            *([f"Ask the user to save {', '.join(lost)} in Secrets."] if lost else []), *([f"Then run setup_test for {', '.join(servers)}."] if servers else [])]
    return bool(done), " ".join(said)


HANDLERS = {"setup_find": setup_find, "setup_import": setup_import}
ANSWERS = {"setup_import": answer_import}
