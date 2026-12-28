import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from urllib.parse import urlsplit

import additions
import cards
import server_launch
import skills
import system

PLAIN_VALUE = re.compile(r"[A-Za-z]{1,12}|\d{1,6}|[a-z]+/[a-z*+.-]+|https?://[\w.:-]+/?|(?:/|~|[A-Za-z]:[\\/])\S*")
GROUPS = ("skills", "subagents", "commands", "instructions", "servers", "hooks", "never")
ANY_NAME = ("hooks", "never")
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")
APP_SETTINGS = {"win32": "~/AppData/Roaming/Claude", "darwin": "~/Library/Application Support/Claude"}
PROJECT_HOME = re.compile(r"^(?:\$\{?CLAUDE_PROJECT_DIR\}?/|\./)?\.claude/(.+)$")


@dataclass(frozen=True)
class Source:
    id: str
    words: str
    home: Path | None
    servers_in: Path
    servers: dict
    own: bool = False


def servers_of(data: dict) -> dict:
    found = data.get("mcpServers")
    return {name: server for name, server in found.items() if isinstance(server, dict)} if isinstance(found, dict) else {}


def own_claude() -> Source:
    state_file = skills.claude_state_file()
    return Source("claude", "your own Claude Code", skills.claude_home(), state_file, servers_of(additions.read_json(state_file)), own=True)


def claude_app() -> Source:
    folder = skills.claude_home() if "AI_SLOTH_CLAUDE_HOME" in os.environ else Path(APP_SETTINGS.get(sys.platform, "~/.config/Claude")).expanduser()
    file = folder / "claude_desktop_config.json"
    return Source("claude-app", "the Claude desktop app", None, file, servers_of(additions.read_json(file)))


def project(folder: Path) -> Source:
    known = additions.read_json(skills.claude_state_file()).get("projects")
    mine = next((data for path, data in known.items() if Path(path) == folder and isinstance(data, dict)), {}) if isinstance(known, dict) else {}
    file = folder / ".mcp.json"
    return Source(str(folder), folder.name, folder / ".claude", file, {**servers_of(mine), **servers_of(additions.read_json(file))})


def state(mine: object, theirs: object) -> str:
    if theirs is None:
        return "new"
    return "imported" if mine == theirs else "changed"


def first_line(text: str) -> str:
    return " ".join(str(text or "").split())[:160]


def described(file: Path) -> str:
    return first_line((skills.front(file.read_text(encoding="utf-8", errors="replace")) or {}).get("description"))


def file_item(group: str, name: str, source: Path, there: Path) -> dict:
    text = source.read_text(encoding="utf-8")
    return {"group": group, "name": name, "from": str(source.parent if group == "skills" else source),
            "about": described(source),
            "state": state(text, there.read_text(encoding="utf-8") if there.exists() else None)}


def skills_in(source: Source) -> dict[str, tuple[Path, Path | None]]:
    if source.own:
        return skills.sources()
    return {f.parent.name: (f.parent, None) for f in sorted(source.home.glob("skills/*/SKILL.md"))} if source.home else {}


def skill_items(source: Source) -> list:
    out = []
    for name, (path, root) in sorted(skills_in(source).items()):
        plugin, skill = name.split(":", 1) if root else (skills.OWN, name)
        there = skills.folder() / plugin / "skills" / skill / "SKILL.md"
        out.append(file_item("skills", name, path / "SKILL.md", there))
    return out


def named_files(folder: Path, before: str = "") -> dict[str, Path]:
    return {before + f.relative_to(folder).with_suffix("").as_posix().replace("/", ":"): f for f in sorted(folder.rglob("*.md"))}


def texts_in(source: Source, group: str) -> dict[str, Path]:
    home = source.home
    if not home:
        return {}
    if group != "instructions":
        return named_files(home / additions.TEXTS[group])
    places = [home] if source.own else [home.parent, home]
    main = next((folder / "CLAUDE.md" for folder in places if (folder / "CLAUDE.md").is_file()), None)
    return {**({"CLAUDE": main} if main else {}), **named_files(home / "rules", "rules:"), **named_files(home / "output-styles", "output-style:")}


def text_items(source: Source, group: str) -> list:
    root = additions.plugin_ready(None)
    return [file_item(group, name, file, additions.text_file(root, group, name)) for name, file in texts_in(source, group).items()]


def kept_value(name: str, value: object) -> str:
    text = str(value)
    plain = PLAIN_VALUE.fullmatch(text) and not server_launch.SECRET_NAME.search(name)
    if (plain or server_launch.named(text)) and not server_launch.SECRET_VALUE.search(text):
        return text
    return f"${{{re.sub(r'[^A-Za-z0-9_]', '_', name)}}}"


def without_values(server: dict) -> dict:
    return {**server, **{part: {name: kept_value(name, value) for name, value in server[part].items()}
                         for part in ("env", "headers") if server.get(part)}}


def server_about(server: dict) -> str:
    if server.get("url"):
        site = urlsplit(str(server["url"]))
        return f"{site.scheme}://{site.hostname or ''}"
    return Path(str(server.get("command", ""))).name


def server_items(source: Source, g: Path | None) -> list:
    mine = additions.read_json(additions.servers_file(None)).get("mcpServers") or {}
    saved = cards.secret_names(g) if g else set()
    out = []
    for name, server in sorted(source.servers.items()):
        out.append({"group": "servers", "name": name, "from": str(source.servers_in), "about": server_about(server),
                    "state": state(without_values(server), mine.get(name)),
                    "secrets": [{"name": n, "set": n in saved} for n in server_launch.needed(without_values(server))]})
    return out


def home_file(source: Source, word: str) -> Path | None:
    home, word = source.home, system.shell_path(re.sub(r"['\"]", "", word))
    starts = ("~/.claude/", "$HOME/.claude/", "${HOME}/.claude/") if source.own else ()
    inside = next((word[len(start):] for start in (*starts, f"{system.shell_path(home)}/") if word.startswith(start)), None)
    if inside is None and not source.own and (found := PROJECT_HOME.match(word)):
        inside = found[1]
    path = (home / inside).resolve() if inside else None
    return path if path and path.is_file() and path.is_relative_to(home.resolve()) and path.name.lower() != "hooks.json" else None


def portable(source: Source, hook: dict) -> tuple:
    words, copies, uses = str(hook.get("command") or "").split(" "), [], []
    for i, word in enumerate(words):
        found = home_file(source, word)
        if found:
            copies.append(found)
            words[i] = f"${{CLAUDE_PLUGIN_ROOT}}/hooks/{found.name}"
        elif word.startswith(("/", "~/")) or Path(word).is_absolute():
            uses.append(word)
    return ({**hook, "command": " ".join(words)} if copies else hook), copies, uses


def hooks_in(source: Source) -> list[tuple[str, str, dict]]:
    return additions.hook_entries(source.home / "settings.json") if source.home else []


def hook_items(source: Source) -> list:
    mine = [e[2] for e in additions.hook_entries(additions.hooks_file(None))]
    out = []
    for event, matcher, hook in hooks_in(source):
        made, _, uses = portable(source, hook)
        about = "; ".join([first_line(hook.get("command")), *(f"uses {u}" for u in uses)])
        out.append({"group": "hooks", "name": additions.hook_name(event, matcher, hook), "from": str(source.home / "settings.json"), "about": about,
                    "state": "imported" if made in mine else "new"})
    return out


def never_rules(source: Source) -> list[str]:
    rules = (additions.read_json(source.home / "settings.json").get("permissions") or {}).get("deny") or [] if source.home else []
    return list(dict.fromkeys(rule for rule in rules if isinstance(rule, str)))


def never_items(source: Source) -> list:
    mine = additions.record(None)["never"]
    return [{"group": "never", "name": rule, "from": str(source.home / "settings.json"), "about": "Sessions may never do this",
             "state": "imported" if rule in mine else "new"} for rule in never_rules(source)]


def items_in(source: Source, g: Path | None) -> list[dict]:
    texts = [item for group in additions.TEXTS for item in text_items(source, group)]
    return skill_items(source) + texts + server_items(source, g) + hook_items(source) + never_items(source)


def import_list(task: str, g: Path) -> dict:
    items = items_in(own_claude(), Path(g) if g else None)
    groups = {k: [i for i in items if i["group"] == k] for k in GROUPS}
    waiting = sum(i["state"] != "imported" for i in items)
    return {"ok": True, "status": f"{waiting} new or changed on this device.", "groups": groups}


def tree_marks(folder: Path) -> dict[str, str]:
    skip = [path for path in folder.rglob("*") if skills.SKIP(str(path.parent), [path.name])]
    return {f.relative_to(folder).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(folder.rglob("*"))
            if f.is_file() and not any(f.is_relative_to(left_out) for left_out in skip)}


def hook_named(source: Source, name: str) -> tuple[str, str, dict] | None:
    return next((entry for entry in hooks_in(source) if additions.hook_name(*entry) == name), None)


def contents(source: Source, group: str, name: str) -> object:
    if group == "skills" and name in skills_in(source):
        path, root = skills_in(source)[name]
        return tree_marks(root or path)
    if group in additions.TEXTS and (file := texts_in(source, group).get(name)):
        return file.read_text(encoding="utf-8")
    if group == "servers" and name in source.servers:
        return without_values(source.servers[name])
    if group == "hooks" and (entry := hook_named(source, name)):
        made, copies, _ = portable(source, entry[2])
        return [*entry[:2], made, [hashlib.sha256(path.read_bytes()).hexdigest() for path in copies]]
    return name if group == "never" and name in never_rules(source) else None


def mark(source: Source, group: str, name: str) -> str:
    found = contents(source, group, name)
    return hashlib.sha256(json.dumps(found, sort_keys=True).encode()).hexdigest() if found is not None else ""


def take_skill(source: Source, place: Path | None, name: str) -> str:
    found = skills_in(source).get(name)
    if not found:
        return f"{name} is no longer in {source.words}."
    if source.own and not place:
        additions.switch_on_new(skills.take(skills.folder(), [name], refresh=True)["copied"])
        return ""
    skill, root = name.rpartition(":")[2], additions.plugin_ready(place)
    if not skills.NAME.fullmatch(skill):
        return f"{skill} is not a usable skill name (small letters, digits and dashes)."
    with tempfile.TemporaryDirectory(dir=root.parent, prefix=".incoming-") as made:
        shutil.copytree(found[0], Path(made) / skill, ignore=skills.SKIP)
        skills.put(root, skill, Path(made) / skill)
    additions.change_record(place, "skills", skill, {"types": []})
    return ""


def text_problem(file: Path) -> str:
    held = server_launch.TOKEN.search(file.read_text(encoding="utf-8", errors="replace"))
    return "It holds what looks like a secret; take the value out of the file first." if held else ""


def take_text(source: Source, place: Path | None, name: str, group: str) -> str:
    file = texts_in(source, group).get(name)
    if not file:
        return f"{name} is no longer in {source.words}."
    if problem := text_problem(file):
        return problem
    to = additions.text_file(additions.plugin_ready(place), group, name)
    to.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(file, to)
    return ""


def take_server(source: Source, place: Path | None, name: str) -> str:
    server = source.servers.get(name)
    if not server:
        return f"{name} is no longer in {source.words}."
    if problem := server_launch.secret_problem(without_values(server)):
        return problem
    additions.save_server(place, name, without_values(server))
    return ""


def take_hook(source: Source, place: Path | None, name: str) -> str:
    found = hook_named(source, name)
    if not found:
        return f"{name} is no longer in {source.words}."
    event, matcher, original = found
    hook, copies, _ = portable(source, original)
    additions.hooks_file(place).parent.mkdir(parents=True, exist_ok=True)
    for path in copies:
        shutil.copy2(path, additions.hooks_file(place).parent / path.name)
    additions.add_hook(place, event, matcher, hook)
    return ""


def take_never(source: Source, place: Path | None, name: str) -> str:
    if name not in never_rules(source):
        return f"{name} is no longer in {source.words}."
    additions.add_never(place, name)
    return ""


TAKE = {"never": take_never, "skills": take_skill, "servers": take_server, "hooks": take_hook,
        **{group: partial(take_text, group=group) for group in additions.TEXTS}}


def import_one(item: dict) -> dict:
    group, name = item.get("group"), str(item.get("name") or "")
    if group not in TAKE:
        return {"group": group, "name": name, "ok": False, "status": f"{group} is not one of {', '.join(GROUPS)}."}
    if group not in ANY_NAME and not SAFE_NAME.match(name):
        what = name or "An empty name"
        return {"group": group, "name": name, "ok": False, "status": f"{what} is not a name to import."}
    why = TAKE[group](own_claude(), None, name)
    return {"group": group, "name": name, "ok": not why, "status": why or "Imported."}


def import_run(task: str, g: Path, items: list | None = None) -> dict:
    done = [import_one(i) for i in items or [] if isinstance(i, dict)]
    if not done:
        return {"ok": False, "status": "Nothing was ticked.", "items": []}
    return imported(done)


def imported(done: list[dict]) -> dict:
    count = sum(d["ok"] for d in done)
    word = "item" if count == 1 else "items"
    status = f"{count} {word} imported; running sessions see them after a restart."
    if not count:
        status = "Nothing was imported."
    return {"ok": count > 0, "status": status, "items": done, "imported": count}


def skill_folders(root: Path) -> list:
    if (root / "SKILL.md").is_file():
        return [root]
    return sorted(f.parent for f in root.glob("*/SKILL.md"))


def skill_import_folder(task: str, g: Path, folder: str = "") -> dict:
    root = Path(folder).expanduser()
    if not folder or not root.is_dir():
        return {"ok": False, "status": f"{folder or 'That'} is not a folder."}
    found = skill_folders(root)
    if not found:
        return {"ok": False, "status": f"No SKILL.md in {root.name} or in the folders inside it."}
    bad = [d.name for d in found if not skills.NAME.fullmatch(d.name)]
    if bad:
        return {"ok": False, "status": f"{', '.join(bad)}: a skill's folder name is small letters, digits and dashes."}
    done = skills.take(skills.folder(), [d.name for d in found], refresh=True, src={d.name: (d, None) for d in found})
    additions.switch_on_new(done["copied"])
    names = ", ".join(n.split(":", 1)[1] for n in done["copied"])
    return {"ok": True, "status": f"Imported {names}; running sessions see them after a restart.", "imported": done["copied"]}


COMMANDS = {"import_list": import_list, "import_run": import_run, "skill_import_folder": skill_import_folder}
