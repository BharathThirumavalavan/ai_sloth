import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path

import disk
import guard_paths
import settings
import system
from settings import Wrong

MODES = (
    {"id": "careful", "label": "Hands on",
     "about": "Shows a plan and waits for your yes. Small steps, asks when unsure."},
    {"id": "balanced", "label": "Balanced",
     "about": "You approve the plan once, then it carries on without asking."},
    {"id": "free", "label": "Break and fix",
     "about": "Starts straight away, tries things, fixes them, then shows you the result."},
)
MOST_CAREFUL_FIRST = [mode["id"] for mode in MODES]
LABELS = {mode["id"]: mode["label"] for mode in MODES}
ORIGIN = re.compile(r'^\s*\[remote "origin"\]\s*$(.*?)(?=^\s*\[|\Z)', re.MULTILINE | re.DOTALL)
URL = re.compile(r'^\s*url\s*=\s*"?([^"\n]+?)"?\s*$', re.MULTILINE)
UNREADABLE = (Wrong, OSError, ValueError, TypeError, AttributeError, RecursionError)


def modes_file() -> Path:
    return settings.CONFIG.parent / "work-modes.json"


def main_checkout(repository: Path) -> Path:
    here = repository.resolve()
    git = here / ".git"
    if not git.is_file():
        return here
    own = (here / git.read_text(encoding="utf-8").removeprefix("gitdir:").strip()).resolve()
    back, shared = own / "gitdir", own.parent.parent
    # A session can write its own .git file, but git's list of worktrees is in the main checkout.
    if own.parent.name != "worktrees" or not back.is_file():
        return here
    if (own / back.read_text(encoding="utf-8").strip()).resolve() != git:
        return here
    return shared.parent if shared.name == ".git" else shared


def name_of(checkout: Path) -> str:
    config = next((c for c in (checkout / ".git/config", checkout / "config") if c.is_file()), None)
    section = ORIGIN.search(config.read_text(encoding="utf-8", errors="replace")) if config else None
    url = URL.search(section[1]) if section else None
    last = re.split(r"[/\\:@]", url[1].strip().rstrip("/").removesuffix(".git"))[-1] if url else ""
    return last.lower() or checkout.name


def folder_of(g: Path | None) -> str:
    group = settings.load(Path(g) / "group.json", {}) if g else {}
    return str((group.get("cwd") or {}).get("coordinator") or "")


def repositories(g: Path | None) -> list[Path]:
    folder = folder_of(g)
    if not folder or not Path(folder).is_dir():
        return []
    home = Path(folder)
    return [p for p in (home, *sorted(home.iterdir())) if (p / ".git").exists()] or [home]


def projects(g: Path | None) -> dict[str, str]:
    found = {}
    for repository in repositories(g):
        checkout = main_checkout(repository)
        name = name_of(checkout)
        found[f"{checkout.name}-{sha256(guard_paths.as_text(checkout).encode()).hexdigest()[:16]}"] = name
    return found


def is_entry(entry: object, text: str) -> bool:
    return isinstance(entry, dict) and isinstance(entry.get(text), str) and entry.get("mode") in MOST_CAREFUL_FIRST


def is_task(entry: object) -> bool:
    keys = entry.get("projects") if is_entry(entry, "folder") else None
    return isinstance(keys, list) and all(isinstance(key, str) for key in keys)


def read_modes() -> dict[str, dict]:
    try:
        kept = json.loads(modes_file().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"projects": {}, "tasks": {}}
    except (ValueError, RecursionError):
        kept = None
    parts = [kept.get("projects"), kept.get("tasks")] if isinstance(kept, dict) else [None]
    if (all(isinstance(part, dict) for part in parts) and all(is_entry(p, "name") for p in parts[0].values())
            and all(is_task(task) for task in parts[1].values())):
        return kept
    raise Wrong(f"{settings.tilde(modes_file())} is damaged, so every task works as Hands on. "
                "Pick a mode to start the file again; the damaged one is kept beside it.")


@contextmanager
def changing(repair: bool = False) -> Iterator[dict[str, dict]]:
    modes_file().parent.mkdir(parents=True, exist_ok=True)
    with disk.locked(modes_file().with_name(".work-modes.lock")):
        try:
            kept = read_modes()
        except Wrong:
            if not repair:
                raise
            system.replace_file(modes_file(), modes_file().with_name("work-modes.damaged.json"))
            kept = read_modes()
        yield kept
        disk.save(modes_file(), json.dumps(kept, indent=2, ensure_ascii=False) + "\n")


def most_careful(keys: list[str], known: dict[str, dict]) -> str:
    chosen = [known[key]["mode"] if key in known else "careful" for key in keys]
    return min(chosen, key=MOST_CAREFUL_FIRST.index, default="careful")


def task_entry(kept: dict[str, dict], g: Path | None) -> dict | None:
    entry = kept["tasks"].get(Path(g).name) if g else None
    # A new task may take the name of a deleted one.
    return entry if entry and entry["folder"] == folder_of(g) else None


def mode_of(g: Path | None) -> str:
    try:
        return (task_entry(read_modes(), g) or {"mode": "careful"})["mode"]
    except UNREADABLE:
        return "careful"


def remember_task(g: Path, found: dict[str, str]) -> None:
    settings.own_folder()
    with changing() as kept:
        if not task_entry(kept, g):
            kept["tasks"][Path(g).name] = {"folder": folder_of(g), "projects": list(found),
                                           "mode": most_careful(list(found), kept["projects"])}


def overview(g: Path | None) -> dict:
    out = {"mode": "careful", "modes": [dict(mode) for mode in MODES], "projects": [], "problem": None}
    try:
        known = task_entry(read_modes(), g)
        out["mode"] = mode_of(g)
        found = projects(g)
        out["projects"] = list(found.values())
        if found and not known:
            remember_task(g, found)
        return {**out, "mode": mode_of(g)}
    except UNREADABLE as e:
        return {**out, "problem": str(e)}


def message_line(g: Path | None) -> str:
    return f"Working mode: {LABELS[mode_of(g)]}"


def set_mode(g: Path | None, mode: str) -> str:
    if mode not in MOST_CAREFUL_FIRST:
        raise Wrong(f"a working mode is one of {', '.join(LABELS)}")
    settings.own_folder()
    try:
        found = projects(g)
        if not found:
            raise Wrong("no task with a project folder is open")
        with changing(repair=True) as kept:
            before, known = (task_entry(kept, g) or {}).get("projects", []), kept["projects"]
            chosen = {key: known[key]["name"] for key in before if key in known} | found
            kept["projects"] |= {key: {"name": name, "mode": mode} for key, name in chosen.items()}
            kept["tasks"][Path(g).name] = {"folder": folder_of(g), "projects": list(chosen), "mode": mode}
            for task in kept["tasks"].values():
                if chosen.keys() & set(task["projects"]):
                    task["mode"] = most_careful(task["projects"], kept["projects"])
    except (OSError, ValueError) as e:
        why = "another program has its file open. Try again" if isinstance(e, PermissionError) else str(e)
        raise Wrong(f"the working mode could not be saved: {why}") from e
    return f"{LABELS[mode]} is on for {', '.join(dict.fromkeys(chosen.values()))}."
