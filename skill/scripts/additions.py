import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import disk
import server_launch
import settings
import skills

TASK_PLUGIN = "task"
RESERVED = "notepad"
KINDS = ("skills", "servers")
TEXTS = {"subagents": "agents", "commands": "commands", "instructions": "instructions"}


def home(group: Path | None) -> Path:
    return Path(group) / "setup" if group else settings.CONFIG.parent


def levels(group: Path | None) -> list[Path | None]:
    return [None, Path(group)] if group else [None]


def read_json(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as e:
        raise ValueError(f"{path} is not valid JSON: {settings.mistake_at(e)}") from e
    return data if isinstance(data, dict) else {}


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    disk.save(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


@contextmanager
def changing(group: Path | None) -> Iterator[None]:
    home(group).mkdir(parents=True, exist_ok=True)
    with disk.locked(home(group) / ".setup.lock"):
        yield


def record_file(group: Path | None) -> Path:
    return home(group) / "setup.json"


def servers_file(group: Path | None) -> Path:
    return home(group) / "mcp.json"


def record(group: Path | None) -> dict:
    data = read_json(record_file(group))
    off = data.get("off") or {}
    return {**data, **{kind: data.get(kind) or {} for kind in KINDS}, "never": data.get("never") or [],
            "off": {kind: off.get(kind) or [] for kind in KINDS}}


def plugin(group: Path | None) -> Path:
    if not group:
        return skills.folder() / skills.OWN
    return home(group) / "skills" / TASK_PLUGIN


def plugin_ready(group: Path | None) -> Path:
    folder = plugin(group)
    skills.own_plugin(folder, TASK_PLUGIN if group else skills.OWN)
    return folder


def plugins(group: Path) -> list[Path]:
    folder = plugin(group)
    return [folder] if folder.is_dir() else []


def text_file(root: Path, kind: str, name: str) -> Path:
    return root / TEXTS[kind] / f"{name.replace(':', '/')}.md"


def texts(root: Path, kind: str) -> dict[str, Path]:
    folder = root / TEXTS[kind]
    return {f.relative_to(folder).with_suffix("").as_posix().replace("/", ":"): f for f in sorted(folder.rglob("*.md"))}


def text_about(kind: str, file: Path) -> str:
    text = file.read_text(encoding="utf-8", errors="replace")
    said = str((skills.front(text) or {}).get("description") or "")
    return said or ("Every session reads it when it starts" if kind == "instructions" else "")


def instructions(group: Path) -> str:
    found = [(name, file) for level in levels(group) for name, file in texts(plugin(level), "instructions").items()]
    if not found:
        return ""
    parts = [f"### {name}\n\n{file.read_text(encoding='utf-8').strip()}\n" for name, file in found]
    return "\n".join(["\n## The user's own instructions\n\nThe user brought these over from their own Claude Code. "
                      "Where one goes against a rule of ai_sloth, the rule of ai_sloth wins.\n", *parts])


def for_type(added: dict, step: str | None) -> bool:
    types = added.get("types") or []
    return not types or step in types


def servers(group: Path | None, step: str | None) -> dict[str, dict]:
    chosen, off = {}, record(group)["off"]["servers"] if group else []
    for level in levels(group):
        kept = record(level)["servers"]
        for name, server in (read_json(servers_file(level)).get("mcpServers") or {}).items():
            chosen.pop(name, None)
            if isinstance(server, dict) and name != RESERVED and for_type(kept.get(name) or {}, step):
                chosen[name] = server
    return {name: server for name, server in chosen.items() if name not in off}


def server_at(place: Path | None, name: str) -> dict | None:
    return (read_json(servers_file(place)).get("mcpServers") or {}).get(name)


def server_named(group: Path, name: str) -> dict | None:
    return next((server for level in reversed(levels(group)) if (server := server_at(level, name))), None)


def skills_on(group: Path, step: str | None) -> set[str]:
    off, on = record(group)["off"]["skills"], set()
    for level in levels(group):
        prefix = TASK_PLUGIN if level else skills.OWN
        on |= {name if ":" in name else f"{prefix}:{name}" for name, added in record(level)["skills"].items() if for_type(added, step)}
    return on - set(off)


def skills_here(group: Path) -> list[str]:
    return [f"{TASK_PLUGIN}:{f.parent.name}" for f in sorted((plugin(group) / "skills").glob("*/SKILL.md"))]


def never(group: Path) -> list[str]:
    return [rule for level in levels(group) for rule in record(level)["never"]]


def switch_on_new(names: list[str]) -> None:
    kept = record(None)["skills"]
    for name in names:
        if name.removeprefix(f"{skills.OWN}:") not in kept:
            change_record(None, "skills", name.removeprefix(f"{skills.OWN}:"), {"types": []})


def change_record(group: Path | None, kind: str, name: str, added: dict | None) -> None:
    with changing(group):
        data = record(group)
        data[kind].pop(name, None)
        if added is not None:
            data[kind][name] = added
        write_json(record_file(group), data)


def switch(group: Path, kind: str, name: str, on: bool) -> None:
    with changing(group):
        data = record(group)
        data["off"][kind] = sorted({*data["off"][kind]} - {name} if on else {*data["off"][kind], name})
        write_json(record_file(group), data)


def add_never(group: Path | None, rule: str) -> None:
    with changing(group):
        data = record(group)
        if rule not in data["never"]:
            write_json(record_file(group), {**data, "never": [*data["never"], rule]})


def drop_never(group: Path | None, rule: str) -> None:
    with changing(group):
        data = record(group)
        write_json(record_file(group), {**data, "never": [kept for kept in data["never"] if kept != rule]})


def save_server(group: Path | None, name: str, server: dict | None) -> None:
    with changing(group):
        data = read_json(servers_file(group))
        kept = dict(data.get("mcpServers") or {})
        old = kept.pop(name, None)
        if old and old != server:
            write_json(plugin(group).parent / ".prev" / "servers" / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', name)}.json", {name: old})
        write_json(servers_file(group), {**data, "mcpServers": {**kept, **({name: server} if server else {})}})


def hook_name(event: str, matcher: str, hook: dict) -> str:
    return f"{event}{f' ({matcher})' if matcher else ''}: {hook.get('command') or hook.get('type', '')}"


def hooks_file(group: Path | None) -> Path:
    return plugin(group) / "hooks" / "hooks.json"


def hook_entries(path: Path) -> list[tuple[str, str, dict]]:
    hooks = read_json(path).get("hooks") or {}
    return [(event, entry.get("matcher", ""), hook) for event, entries in sorted(hooks.items())
            for entry in entries for hook in entry.get("hooks", [])]


def add_hook(group: Path | None, event: str, matcher: str, hook: dict) -> None:
    plugin_ready(group)
    with changing(group):
        data = read_json(hooks_file(group))
        entries = data.setdefault("hooks", {}).setdefault(event, [])
        entry = next((e for e in entries if e.get("matcher", "") == matcher), None)
        if entry is None:
            entry = {**({"matcher": matcher} if matcher else {}), "hooks": []}
            entries.append(entry)
        if hook not in entry["hooks"]:
            entry["hooks"].append(hook)
        write_json(hooks_file(group), data)


def drop_hook(group: Path | None, name: str) -> None:
    with changing(group):
        data, left = read_json(hooks_file(group)), {}
        for event, entries in (data.get("hooks") or {}).items():
            for entry in entries:
                hooks = [hook for hook in entry.get("hooks", []) if hook_name(event, entry.get("matcher", ""), hook) != name]
                if hooks:
                    left.setdefault(event, []).append({**entry, "hooks": hooks})
        write_json(hooks_file(group), {**data, "hooks": left})


def server_about(server: dict) -> str:
    runs = str(server["url"]) if server.get("url") else " ".join(str(word) for word in [server.get("command", ""), *(server.get("args") or [])])
    given = [f"{name}: {value}" for part in ("env", "headers") for name, value in (server.get(part) or {}).items()]
    return f"{runs} · with {'; '.join(given)}" if given else runs


def rows(group: Path) -> list[dict]:
    out, off = [], record(group)["off"]
    for level in levels(group):
        kept, where = record(level), "task" if level else "every"
        for name, server in sorted((read_json(servers_file(level)).get("mcpServers") or {}).items()):
            if not isinstance(server, dict):
                continue
            out.append({"kind": "servers", "name": name, "level": where, "about": server_about(server), "web": bool(server.get("url")),
                        "secrets": server_launch.secrets_of(server, group),
                        "types": (kept["servers"].get(name) or {}).get("types") or [], "on": name not in off["servers"]})
        prefix = TASK_PLUGIN if level else skills.OWN
        for name, added in sorted(kept["skills"].items()):
            full = name if ":" in name else f"{prefix}:{name}"
            folder, _, skill = full.partition(":")
            file = plugin(level).parent / folder / "skills" / skill / "SKILL.md"
            if file.is_file():
                out.append({"kind": "skills", "name": full, "level": where, "about": skills.description_of(file),
                            "types": added.get("types") or [], "on": full not in off["skills"]})
        out += [{"kind": kind, "name": name, "level": where, "types": [], "on": True, "about": text_about(kind, file)}
                for kind in TEXTS for name, file in texts(plugin(level), kind).items()]
        out += [{"kind": "hooks", "name": hook_name(*entry), "level": where, "about": f"Runs on {entry[0]}", "types": [], "on": True}
                for entry in hook_entries(hooks_file(level))]
        out += [{"kind": "never", "name": rule, "level": where, "about": "Sessions may never do this", "types": [], "on": True}
                for rule in kept["never"]]
    return out


def find(group: Path, kind: str, level: str, name: str) -> dict | None:
    return next((row for row in rows(group) if (row["kind"], row["level"], row["name"]) == (kind, level, name)), None)


def remove(group: Path, kind: str, level: str, name: str) -> str:
    if not find(group, kind, level, name):
        return f"{name} is not set up here."
    place = group if level == "task" else None
    if kind == "servers":
        save_server(place, name, None)
        change_record(place, kind, name, None)
    elif kind == "skills":
        folder, _, skill = name.partition(":")
        skills.backup(plugin(place).parent, folder, skill)
        change_record(place, kind, skill if folder in (TASK_PLUGIN, skills.OWN) else name, None)
    elif kind in TEXTS:
        old = plugin(place).parent / ".prev" / kind / f"{name.replace(':', '-')}.md"
        old.parent.mkdir(parents=True, exist_ok=True)
        text_file(plugin(place), kind, name).replace(old)
    elif kind == "hooks":
        drop_hook(place, name)
    else:
        drop_never(place, name)
    if kind in KINDS and not any((row["kind"], row["name"]) == (kind, name) for row in rows(group)):
        switch(group, kind, name, True)
    return ""
