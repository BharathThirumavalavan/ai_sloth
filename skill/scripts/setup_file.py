import json
import re
import shutil
import stat
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

import additions
import disk
import server_launch
import setup_tools
import skills

FORMAT = 1
MANIFEST = "manifest.json"
MOST_FILES, MOST_BYTES = 5000, 100_000_000
KINDS = ("skills", *additions.TEXTS, "servers", "hooks", "never")
OWN_SCRIPT = re.compile(r"\$\{CLAUDE_PLUGIN_ROOT\}/hooks/([\w.-]+)")
TEXT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}(?::[A-Za-z0-9][A-Za-z0-9_.-]{0,63}){0,4}")
PROGRAMS_SHOWN = 8
LEFT_OUT = {".git", "credentials", "__pycache__"}


def files_of(folder: Path) -> list[Path]:
    return [f for f in sorted(folder.rglob("*")) if f.is_file() and not f.is_symlink() and not LEFT_OUT & set(f.relative_to(folder).parts)
            and not re.fullmatch(r"\.env(\..*)?|.*\.env|secrets\.sh|SKILL\.md\.prev", f.name)]


def exportable(group: Path) -> list[dict]:
    return [{key: row[key] for key in ("kind", "name", "level", "about", "types")} for row in additions.rows(group)]


def packed_item(group: Path, row: dict) -> tuple[dict, list[tuple[str, Path]]]:
    place, kind, name = group if row["level"] == "task" else None, row["kind"], row["name"]
    item, root = {"kind": kind, "name": name, "types": row["types"]}, additions.plugin(place)
    if kind == "servers":
        server = additions.read_json(additions.servers_file(place))["mcpServers"][name]
        return {**item, "server": server}, []
    if kind == "skills":
        plugin, _, skill = name.partition(":")
        own = plugin in (additions.TASK_PLUGIN, skills.OWN)
        folder, item["name"] = root.parent / plugin / "skills" / skill, skill if own else name
        return item, [(f"skills/{'own' if own else plugin}/{skill}/{f.relative_to(folder).as_posix()}", f) for f in files_of(folder)]
    if kind in additions.TEXTS:
        file = additions.text_file(root, kind, name)
        return item, [(file.relative_to(root).as_posix(), file)]
    if kind == "hooks":
        event, matcher, hook = next(e for e in additions.hook_entries(additions.hooks_file(place)) if additions.hook_name(*e) == name)
        scripts = OWN_SCRIPT.findall(str(hook.get("command") or ""))
        return {**item, "event": event, "matcher": matcher, "hook": hook}, [(f"hooks/{s}", root / "hooks" / s) for s in scripts]
    return item, []


def secret_in(item: dict, files: list[tuple[str, Path]]) -> str:
    if item["kind"] == "servers" and server_launch.secret_problem(item["server"]):
        return "a value in its settings"
    if item["kind"] == "hooks" and server_launch.SECRET_VALUE.search(json.dumps(item["hook"])):
        return "its command"
    return next((name.rsplit("/", 1)[-1] for name, path in files if server_launch.TOKEN.search(path.read_text(encoding="utf-8", errors="ignore"))), "")


def export(group: Path, picked: list[dict], to: Path, version: str) -> tuple[bool, str]:
    wanted = {(str(p.get("kind")), str(p.get("level")), str(p.get("name"))) for p in picked}
    items, files, held = [], {}, []
    for row in exportable(group):
        if (row["kind"], row["level"], row["name"]) not in wanted:
            continue
        item, its_files = packed_item(group, row)
        if gone := next((path.name for _, path in its_files if not path.is_file()), ""):
            held.append(f"{row['name']} was left out: its file {gone} is missing")
        elif where := secret_in(item, its_files):
            held.append(f"{row['name']} was left out: {where} looks like a secret")
        elif any((kept["kind"], kept["name"]) == (item["kind"], item["name"]) for kept in items):
            held.append(f"{row['name']} was left out: another item in the file has its name")
        else:
            items.append(item)
            files.update(its_files)
    if not items:
        return False, ". ".join(["Nothing was saved", *held]) + "."
    part = to.with_name(f"{to.name}.part")
    with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as out:
        out.writestr(MANIFEST, json.dumps({"format": FORMAT, "ai_sloth": version, "system": sys.platform, "items": items}, indent=2, ensure_ascii=False))
        for name, path in files.items():
            out.write(path, name)
    disk.system.replace_file(part, to)
    return True, ". ".join([f"Saved {len(items)} item{'' if len(items) == 1 else 's'} in {to.name}, with secret names and no values", *held]) + "."


def unsafe(entry: zipfile.ZipInfo) -> bool:
    path = PurePosixPath(entry.filename)
    return (path.is_absolute() or ".." in path.parts or bool(re.search(r'[\\:*?"<>|\x00-\x1f]', entry.filename))
            or any(part != part.rstrip(". ") for part in path.parts) or stat.S_ISLNK(entry.external_attr >> 16))


def item_problem(item: object) -> str:
    if not isinstance(item, dict) or item.get("kind") not in KINDS or not isinstance(item.get("name"), str) or not item["name"]:
        return "an item without a known kind and a name"
    kind, name, types = item["kind"], item["name"], item.get("types") or []
    if not isinstance(types, list) or not all(isinstance(t, str) for t in types):
        return f"{name}: its session types"
    if kind == "servers":
        return setup_tools.server_problem(name, item.get("server")) and f"{name}: {setup_tools.server_problem(name, item.get('server'))}"
    if kind == "skills" and not (skills.FULL.fullmatch(name) or skills.NAME.fullmatch(name)) or kind in additions.TEXTS and not TEXT_NAME.fullmatch(name):
        return f"{name}: its name"
    hook = item.get("hook")
    good = kind != "hooks" or (item.get("event") in setup_tools.EVENTS and isinstance(item.get("matcher"), str) and isinstance(hook, dict)
                               and set(hook) <= {"type", "command", "timeout"} and hook.get("type") == "command" and isinstance(hook.get("command"), str))
    if kind == "hooks" and good and "hooks.json" in [script.lower() for script in OWN_SCRIPT.findall(hook["command"])]:
        return f"{name}: it would replace the list of hooks"
    return "" if good else f"{name}: its hook"


def opened(file: Path) -> tuple[zipfile.ZipFile, list[dict]]:
    try:
        archive = zipfile.ZipFile(file)
    except (OSError, zipfile.BadZipFile) as e:
        raise ValueError(f"{file.name} is not a setup file ai_sloth can open.") from e
    try:
        entries = archive.infolist()
        if len(entries) > MOST_FILES or sum(e.file_size for e in entries) > MOST_BYTES:
            raise ValueError(f"{file.name} is too large to be a setup file.")
        if bad := next((e.filename for e in entries if unsafe(e)), None):
            raise ValueError(f"{file.name} holds a file with an unsafe path ({bad[:80]}); nothing was read from it.")
        try:
            manifest = json.loads(archive.read(MANIFEST))
        except (KeyError, ValueError) as e:
            raise ValueError(f"{file.name} is not a setup file: its list of items cannot be read.") from e
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT:
            raise ValueError(f"{file.name} was made by another version of ai_sloth, whose format this one does not read.")
        items = manifest.get("items") if isinstance(manifest.get("items"), list) else []
        if wrong := next((problem for item in items if (problem := item_problem(item))), None):
            raise ValueError(f"{file.name} cannot be used. {wrong}")
        names = [(item["kind"], item["name"]) for item in items]
        if twice := next((name for kind, name in names if names.count((kind, name)) > 1), None):
            raise ValueError(f"{file.name} cannot be used: it holds {twice} twice.")
    except ValueError:
        archive.close()
        raise
    return archive, items


def skill_parts(item: dict) -> tuple[str, str]:
    plugin, _, skill = item["name"].rpartition(":")
    return plugin, skill


def inside(archive: zipfile.ZipFile, item: dict) -> dict[str, str]:
    if item["kind"] == "skills":
        plugin, skill = skill_parts(item)
        start = f"skills/{plugin or 'own'}/{skill}/"
        return {name: name.removeprefix(start) for name in archive.namelist() if name.startswith(start) and not name.endswith("/")}
    if item["kind"] in additions.TEXTS:
        return {name: name for name in (additions.text_file(Path(), item["kind"], item["name"]).as_posix(),) if name in archive.namelist()}
    if item["kind"] == "hooks":
        scripts = OWN_SCRIPT.findall(item["hook"]["command"])
        return {f"hooks/{s}": f"hooks/{s}" for s in scripts if f"hooks/{s}" in archive.namelist()}
    return {}


def landing(item: dict) -> Path:
    if item["kind"] == "skills":
        plugin, skill = skill_parts(item)
        return skills.folder() / (plugin or skills.OWN) / "skills" / skill
    return additions.plugin(None)


def state(archive: zipfile.ZipFile, item: dict) -> str:
    kind, name = item["kind"], item["name"]
    if kind == "servers":
        mine = additions.server_at(None, name)
        return "new" if mine is None else "imported" if mine == item["server"] else "changed"
    if kind == "never":
        return "imported" if name in additions.record(None)["never"] else "new"
    here = {landing(item) / to: archive.read(name) for name, to in inside(archive, item).items()}
    same = [path.is_file() and path.read_bytes() == data for path, data in here.items()]
    if kind == "hooks" and any(path.exists() and not alike for path, alike in zip(here, same, strict=True)):
        return "changed"
    if kind == "hooks" and (item["event"], item["matcher"], item["hook"]) not in additions.hook_entries(additions.hooks_file(None)):
        return "new"
    return "imported" if all(same) else "changed" if any(path.exists() for path in here) else "new"


def about(archive: zipfile.ZipFile, item: dict) -> str:
    if item["kind"] == "servers":
        command, words, mine = item["server"].get("command"), additions.server_about(item["server"]), additions.server_at(None, item["name"])
        words += f" · replaces {additions.server_about(mine)}" if mine and mine != item["server"] else ""
        return f"{words} · {command} is not on this computer" if command and not server_launch.program_of(command) else words
    if item["kind"] == "hooks":
        return f"Runs {item['hook']['command']}"
    if item["kind"] == "never":
        return "Sessions may never do this"
    names = inside(archive, item)
    main = next((name for name in names if name.endswith("SKILL.md") or item["kind"] in additions.TEXTS), None)
    text = archive.read(main).decode("utf-8", errors="replace") if main else ""
    programs = [to for to in names.values() if not to.endswith((".md", ".txt"))]
    more = f" and {len(programs) - PROGRAMS_SHOWN} more" if len(programs) > PROGRAMS_SHOWN else ""
    return " · ".join(filter(None, [str((skills.front(text) or {}).get("description") or ""), *skills.runs_unasked(text),
                                    f"holds {', '.join(programs[:PROGRAMS_SHOWN])}{more}" if programs else ""]))


def listed(group: Path, file: Path) -> list[dict]:
    archive, items = opened(file)
    with archive:
        return [{"group": item["kind"], "name": item["name"], "from": file.name, "about": about(archive, item), "state": state(archive, item),
                 **({"secrets": server_launch.secrets_of(item["server"], group)}
                    if item["kind"] == "servers" else {})} for item in items]


def write_files(archive: zipfile.ZipFile, item: dict, to: Path) -> None:
    for name, relative in inside(archive, item).items():
        (to / relative).parent.mkdir(parents=True, exist_ok=True)
        (to / relative).write_bytes(archive.read(name))


def take_skill(archive: zipfile.ZipFile, item: dict) -> str:
    if "SKILL.md" not in inside(archive, item).values():
        return "The file does not hold this skill."
    plugin, skill = skill_parts(item)
    root = skills.folder() / (plugin or skills.OWN)
    skills.own_plugin(root, plugin or skills.OWN)
    with tempfile.TemporaryDirectory(dir=skills.folder(), prefix=".incoming-") as made:
        write_files(archive, item, Path(made) / skill)
        skills.put(root, skill, Path(made) / skill)
    additions.change_record(None, "skills", item["name"], {"types": item.get("types") or []})
    return ""


def keep_old(item: dict, path: Path) -> None:
    if path.is_file():
        old = skills.folder() / ".prev" / item["kind"] / path.name
        old.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, old)


def take(archive: zipfile.ZipFile, item: dict) -> str:
    if item["kind"] == "skills":
        return take_skill(archive, item)
    if item["kind"] == "servers":
        additions.save_server(None, item["name"], item["server"])
        additions.change_record(None, "servers", item["name"], {"types": item.get("types") or []})
        return ""
    if item["kind"] == "never":
        additions.add_never(None, item["name"])
        return ""
    root = additions.plugin_ready(None)
    for relative in inside(archive, item).values():
        keep_old(item, root / relative)
    write_files(archive, item, root)
    if item["kind"] == "hooks":
        additions.add_hook(None, item["event"], item["matcher"], item["hook"])
    return ""


def take_picked(file: Path, picked: list[dict]) -> list[dict]:
    archive, items = opened(file)
    with archive:
        found = {(item["kind"], item["name"]): item for item in items}
        done = []
        for one in picked:
            item = found.get((one.get("group"), one.get("name")))
            why = take(archive, item) if item else "It is not in the file."
            done.append({"group": one.get("group"), "name": one.get("name"), "ok": not why, "status": why or "Imported."})
        return done
