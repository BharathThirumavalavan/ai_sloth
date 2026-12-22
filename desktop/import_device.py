import json
import os
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

import cards
import settings
import skills
import system

ENV_REF = re.compile(r"^\$\{[A-Za-z_][A-Za-z0-9_]*\}$")
GROUPS = ("skills", "subagents", "servers", "hooks")
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")


def claude_json() -> Path:
    home = skills.claude_home()
    return home / ".claude.json" if "AI_SLOTH_CLAUDE_HOME" in os.environ else home.parent / ".claude.json"


def read_json(path: Path) -> dict:
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {}


def own() -> Path:
    plugin = skills.folder() / skills.OWN
    skills.own_plugin(plugin)
    return plugin


def servers_file() -> Path:
    return settings.CONFIG.parent / "mcp.json"


def hooks_file() -> Path:
    return own() / "hooks" / "hooks.json"


def state(mine: object, theirs: object) -> str:
    if theirs is None:
        return "new"
    return "imported" if mine == theirs else "changed"


def first_line(text: str) -> str:
    return " ".join(str(text or "").split())[:160]


def file_item(group: str, name: str, source: Path, there: Path) -> dict:
    text = source.read_text(encoding="utf-8")
    return {"group": group, "name": name, "from": str(source.parent if group == "skills" else source),
            "about": first_line((skills.front(text) or {}).get("description")),
            "state": state(text, there.read_text(encoding="utf-8") if there.exists() else None)}


def skill_items() -> list:
    out = []
    for name, (path, root) in sorted(skills.sources().items()):
        plugin, skill = name.split(":", 1) if root else (skills.OWN, name)
        there = skills.folder() / plugin / "skills" / skill / "SKILL.md"
        out.append(file_item("skills", name, path / "SKILL.md", there))
    return out


def subagent_items() -> list:
    return [file_item("subagents", f.stem, f, own() / "agents" / f.name)
            for f in sorted((skills.claude_home() / "agents").glob("*.md"))]


def secret_names(server: dict) -> list:
    return sorted({**(server.get("env") or {}), **(server.get("headers") or {})})


def without_values(server: dict) -> dict:
    out = dict(server)
    for key in ("env", "headers"):
        if server.get(key):
            out[key] = {n: v if ENV_REF.match(str(v)) else f"${{{n}}}" for n, v in server[key].items()}
    return out


def server_about(server: dict) -> str:
    if server.get("url"):
        site = urlsplit(str(server["url"]))
        return f"{site.scheme}://{site.hostname or ''}"
    return Path(str(server.get("command", ""))).name


def server_items(g: Path) -> list:
    mine = read_json(servers_file()).get("mcpServers") or {}
    saved = cards.secret_names(g) if g else set()
    out = []
    for name, server in sorted((read_json(claude_json()).get("mcpServers") or {}).items()):
        if not isinstance(server, dict):
            continue
        out.append({"group": "servers", "name": name, "from": str(claude_json()), "about": server_about(server),
                    "state": state(without_values(server), mine.get(name)),
                    "secrets": [{"name": n, "set": n in saved} for n in secret_names(server)]})
    return out


def hook_entries(path: Path) -> list:
    hooks = read_json(path).get("hooks") or {}
    return [(event, group.get("matcher", ""), hook) for event, groups in sorted(hooks.items())
            for group in groups for hook in group.get("hooks", [])]


def hook_name(event: str, matcher: str, hook: dict) -> str:
    return f"{event}{f' ({matcher})' if matcher else ''}: {hook.get('command') or hook.get('type', '')}"


def home_file(word: str) -> Path | None:
    home, word = skills.claude_home(), system.shell_path(word)
    for prefix in ("~/.claude/", "$HOME/.claude/", "${HOME}/.claude/", f"{system.shell_path(home)}/"):
        if word.startswith(prefix):
            path = home / word[len(prefix):]
            return path if path.is_file() else None
    return None


def portable(hook: dict) -> tuple:
    words, copies, uses = str(hook.get("command") or "").split(" "), [], []
    for i, word in enumerate(words):
        found = home_file(word.strip("'\""))
        if found:
            copies.append(found)
            words[i] = f"${{CLAUDE_PLUGIN_ROOT}}/hooks/{found.name}"
        elif word.startswith(("/", "~/")) or Path(word).is_absolute():
            uses.append(word)
    return ({**hook, "command": " ".join(words)} if copies else hook), copies, uses


def hook_items() -> list:
    source = skills.claude_home() / "settings.json"
    mine = [e[2] for e in hook_entries(hooks_file())]
    out = []
    for event, matcher, hook in hook_entries(source):
        made, _, uses = portable(hook)
        about = "; ".join([first_line(hook.get("command")), *(f"uses {u}" for u in uses)])
        out.append({"group": "hooks", "name": hook_name(event, matcher, hook), "from": str(source), "about": about,
                    "state": "imported" if made in mine else "new"})
    return out


def import_list(task: str, g: Path) -> dict:
    items = skill_items() + subagent_items() + server_items(Path(g) if g else None) + hook_items()
    groups = {k: [i for i in items if i["group"] == k] for k in GROUPS}
    waiting = sum(i["state"] != "imported" for i in items)
    return {"ok": True, "status": f"{waiting} new or changed on this device.", "groups": groups}


def take_skill(name: str) -> str:
    done = skills.take(skills.folder(), [name], refresh=True)
    return "" if done["copied"] else f"{name} is no longer in ~/.claude."


def take_subagent(name: str) -> str:
    source = skills.claude_home() / "agents" / f"{name}.md"
    if not source.is_file():
        return f"{name} is no longer in ~/.claude/agents."
    (own() / "agents").mkdir(exist_ok=True)
    shutil.copyfile(source, own() / "agents" / source.name)
    return ""


def take_server(name: str) -> str:
    server = (read_json(claude_json()).get("mcpServers") or {}).get(name)
    if not isinstance(server, dict):
        return f"{name} is no longer in ~/.claude.json."
    data = read_json(servers_file())
    data["mcpServers"] = {**(data.get("mcpServers") or {}), name: without_values(server)}
    servers_file().parent.mkdir(parents=True, exist_ok=True)
    servers_file().write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
    return ""


def take_hook(name: str) -> str:
    found = next((e for e in hook_entries(skills.claude_home() / "settings.json") if hook_name(*e) == name), None)
    if not found:
        return f"{name} is no longer in ~/.claude/settings.json."
    event, matcher, original = found
    hook, copies, _ = portable(original)
    hooks_file().parent.mkdir(parents=True, exist_ok=True)
    for path in copies:
        shutil.copy2(path, hooks_file().parent / path.name)
    data = read_json(hooks_file())
    groups = (data.setdefault("hooks", {})).setdefault(event, [])
    group = next((x for x in groups if x.get("matcher", "") == matcher), None)
    if group is None:
        group = {"matcher": matcher, "hooks": []} if matcher else {"hooks": []}
        groups.append(group)
    if hook not in group["hooks"]:
        group["hooks"].append(hook)
    hooks_file().parent.mkdir(parents=True, exist_ok=True)
    hooks_file().write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
    return ""


TAKE = {"skills": take_skill, "subagents": take_subagent, "servers": take_server, "hooks": take_hook}


def import_one(item: dict) -> dict:
    group, name = item.get("group"), str(item.get("name") or "")
    if group not in TAKE:
        return {"group": group, "name": name, "ok": False, "status": f"{group} is not one of {', '.join(GROUPS)}."}
    if group != "hooks" and not SAFE_NAME.match(name):
        what = name or "An empty name"
        return {"group": group, "name": name, "ok": False, "status": f"{what} is not a name to import."}
    why = TAKE[group](name)
    return {"group": group, "name": name, "ok": not why, "status": why or "Imported."}


def import_run(task: str, g: Path, items: list | None = None) -> dict:
    done = [import_one(i) for i in items or [] if isinstance(i, dict)]
    count = sum(d["ok"] for d in done)
    if not done:
        return {"ok": False, "status": "Nothing was ticked.", "items": []}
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
    names = ", ".join(n.split(":", 1)[1] for n in done["copied"])
    return {"ok": True, "status": f"Imported {names}; running sessions see them after a restart.", "imported": done["copied"]}


COMMANDS = {"import_list": import_list, "import_run": import_run, "skill_import_folder": skill_import_folder}
