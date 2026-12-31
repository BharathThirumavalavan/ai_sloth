#!/usr/bin/env python3
HELP = """The skills ai_sloth sessions load, and no others: one folder the user owns and edits in the window's Skills tab.

<settings folder>/skills/ (settings.skills_dir) holds plugin folders. Every session starts with --setting-sources
project,local and one --plugin-dir per folder (group.sh launch), never the skills or plugins in ~/.claude. Of these and
Claude Code's bundled skills it gets only those its session type names (overrides); the repository's own stay. The
folder holds:
  aisloth/    the user's own local skills, and every new one made here; a session calls them aisloth:<name>
  <plugin>/   a copy of an installed plugin (pstack, ponytail) with only the chosen skills; names stay <plugin>:<name>
Import copies from ~/.claude and never changes anything there. The copies are frozen: import --refresh copies the
installed version again, the old copy kept in .prev/.

  skills.py list                           every skill by folder, aisloth first, then the bundled ones by source (JSON)
  skills.py read <plugin>:<name>           one SKILL.md, bundled ones too (JSON)
  skills.py save <plugin>:<name>           the text on stdin: front matter checked, written, the old copy kept as SKILL.md.prev
  skills.py new <name>                     aisloth:<name> from the template
  skills.py remove <plugin>:<name>         moved to .prev/
  skills.py import --list                  what ~/.claude has (JSON)
  skills.py import [--refresh] <name ...>  copy those; one already here is kept unless --refresh
  skills.py builtin                        Claude Code's bundled skills, each on when a session type names it (JSON)
  skills.py dirs                           the plugin folders, one per line (group.sh launch)
  skills.py overrides <group folder> <session>  skillOverrides for one session: every skill its type does not name, off (JSON)"""
import json
import os
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import disk
import settings as SET

OWN = "aisloth"
SKIP = shutil.ignore_patterns(".git", ".in_use", ".env", ".env.*", "*.env", "credentials", "secrets.sh")
TEMPLATE = Path(__file__).resolve().parents[1] / "templates" / "skill.md"
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
FULL = re.compile(r"([a-z0-9][a-z0-9_.-]{0,63}):([a-z0-9][a-z0-9_-]{0,63})")


def claude_home():
    return Path(os.environ.get("AI_SLOTH_CLAUDE_HOME", "~/.claude")).expanduser()


def claude_state_file() -> Path:
    home = claude_home()
    return home / ".claude.json" if "AI_SLOTH_CLAUDE_HOME" in os.environ else home.parent / ".claude.json"


def folder():
    d = SET.skills_dir()
    own_plugin(d / OWN)
    return d


def own_plugin(p, name=OWN):
    if not (p / ".claude-plugin/plugin.json").is_file():
        (p / ".claude-plugin").mkdir(parents=True, exist_ok=True)
        (p / "skills").mkdir(exist_ok=True)
        about = {"name": name, "description": "The user's own skills for ai_sloth sessions"}
        (p / ".claude-plugin/plugin.json").write_text(json.dumps(about, indent=2) + "\n", encoding="utf-8", newline="\n")


def plugins():
    return [p for p in sorted(folder().iterdir()) if p.is_dir() and not p.name.startswith(".")]


def front(text):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    out, key = {}, None
    for line in lines[1:]:
        if line.strip() == "---":
            return out
        m = re.match(r"([A-Za-z][\w-]*):\s*(.*)$", line)
        if m:
            key, v = m[1], m[2].strip()
            if v in (">", "|", ">-", "|-"):
                v = ""
            elif v[:1] == '"':
                try:
                    v = json.loads(v)
                except ValueError:
                    v = v.strip('"')
            out[key] = v.strip("'") if isinstance(v, str) else v
        elif key and line[:1] in (" ", "\t"):
            out[key] = f"{out[key]} {line.strip()}".strip()
    return None


def runs_unasked(text: str) -> list[str]:
    head = front(text) or {}
    return [*(["runs hooks of its own"] if "hooks" in head else []),
            *([f"uses without asking: {head['allowed-tools']}"] if head.get("allowed-tools") else []),
            *(["runs commands when it opens"] if re.search(r"!`[^`]+`", text) else [])]


def put(root: Path, name: str, files: Path) -> None:
    if (root / "skills" / name).exists():
        backup(root.parent, root.name, name)
    shutil.move(str(files), root / "skills" / name)


def description_of(skill_file: Path) -> str:
    return (front(skill_file.read_text(encoding="utf-8", errors="replace")) or {}).get("description", "")


def skill_dir(full):
    m = FULL.fullmatch(full or "")
    d = folder() / m[1] / "skills" / m[2] if m else None
    return d if d and (d / "SKILL.md").is_file() else None


def backup(root, plugin, skill):
    to = root / ".prev" / plugin / skill
    shutil.rmtree(to, ignore_errors=True)
    to.parent.mkdir(parents=True, exist_ok=True)
    (root / plugin / "skills" / skill).rename(to)


def sources():
    home = claude_home()
    out = {f.parent.name: (f.parent, None) for f in sorted(home.glob("skills/*/SKILL.md"))}
    roots = {}
    for f in home.glob("plugins/cache/*/*/*/skills/*/SKILL.md"):
        roots.setdefault(f.parents[3].name, set()).add(f.parents[2])
    for plugin, found in sorted(roots.items()):
        root = max(found, key=lambda r: r.stat().st_mtime)
        for f in sorted(root.glob("skills/*/SKILL.md")):
            out[f"{plugin}:{f.parent.name}"] = (f.parent, root)
    return out


def plugin_shell(root, to):
    top = str(root)
    shutil.copytree(root, to, dirs_exist_ok=True, ignore=lambda d, names: [*SKIP(d, names), *(["skills"] if d == top else [])])
    (to / "skills").mkdir(exist_ok=True)
    for f in (root / "skills").iterdir():
        if f.is_file() and not SKIP(str(root / "skills"), [f.name]):
            shutil.copy2(f, to / "skills" / f.name)


def take(dest, names, refresh=False, src=None):
    src, out, shells = src or sources(),{"copied": [], "kept": [], "missing": []}, set()
    for n in dict.fromkeys(names):
        if n not in src:
            out["missing"].append(n)
            continue
        path, root = src[n]
        plugin, skill = n.split(":", 1) if root else (OWN, n)
        p = dest / plugin
        if root and (not p.exists() or refresh) and plugin not in shells:
            plugin_shell(root, p)
            shells.add(plugin)
        elif not root:
            own_plugin(p)
        if (p / "skills" / skill).exists():
            if not refresh:
                out["kept"].append(f"{plugin}:{skill}")
                continue
            backup(dest, plugin, skill)
        shutil.copytree(path, p / "skills" / skill, ignore=SKIP)
        out["copied"].append(f"{plugin}:{skill}")
    return out


ON_IN_EVERY_SESSION = {"claude-in-chrome", "ai-sloth:plain-read", "ai-sloth:post"}


def builtin():
    import steps
    named = ON_IN_EVERY_SESSION | {s for st in steps.load()[0].values() for s in st.get("skills") or []}
    return [{"name": n, "on": n in named} for n in SET.BUNDLED_SKILLS]


PLUGIN_DIR = Path(__file__).resolve().parents[1] / "plugin"
BUNDLED_PLUGIN = json.loads((PLUGIN_DIR / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))["name"]


def overrides(g, role):
    import additions
    import steps
    me = ((SET.load(Path(g) / "group.json", {}) or {}).get("agents") or {}).get(role)
    step = me.get("step") if isinstance(me, dict) else None
    named = {n for s in (steps.load()[0].get(step) or {}).get("skills") or [] for n in (f"{BUNDLED_PLUGIN}:{s.rsplit(':', 1)[-1]}", s)}
    own = [f"{BUNDLED_PLUGIN}:{f.parent.name}" for f in sorted((PLUGIN_DIR / "skills").glob("*/SKILL.md"))]
    every = [*SET.BUNDLED_SKILLS, *own, *(f"{p.name}:{f.parent.name}" for p in plugins() for f in sorted((p / "skills").glob("*/SKILL.md")))]
    named |= ON_IN_EVERY_SESSION | additions.skills_on(Path(g), step)
    return {n: "off" for n in [*every, *additions.skills_here(Path(g))] if n not in named}


def bundled():
    import steps
    src = json.loads((PLUGIN_DIR / "skills/sources.json").read_text(encoding="utf-8"))
    rows = {r["name"]: r["source"] for r in src["skills"]}
    types = [(s.get("name") or i, s.get("icon") or "chat_bubble", s.get("skills") or []) for i, s in steps.offered().items()]
    out = {k: [] for k in src["sources"]}
    for f in sorted((PLUGIN_DIR / "skills").glob("*/SKILL.md")):
        n, full = f.parent.name, f"{BUNDLED_PLUGIN}:{f.parent.name}"
        out.setdefault(rows.get(n, "ai_sloth"), []).append({
            "name": n, "full": full, "description": description_of(f), "file": str(f),
            "types": [{"name": t, "icon": i} for t, i, named in types if n in named or full in {*named, *ON_IN_EVERY_SESSION}]})
    return [{"source": k, "skills": v} for k, v in out.items() if v]


def bundled_dir(full):
    m = FULL.fullmatch(full or "")
    d = PLUGIN_DIR / "skills" / m[2] if m and m[1] == BUNDLED_PLUGIN else None
    return d if d and (d / "SKILL.md").is_file() else None


def listing():
    d = folder()
    out = []
    for p in plugins():
        rows = []
        for f in sorted((p / "skills").glob("*/SKILL.md")):
            full = f"{p.name}:{f.parent.name}"
            rows.append({"name": f.parent.name, "full": full, "description": description_of(f), "file": str(f)})
        out.append({"plugin": p.name, "folder": str(p), "skills": rows})
    out.sort(key=lambda x: (x["plugin"] != OWN, x["plugin"]))
    return {"folder": str(d), "plugins": out, "bundled": bundled(), "builtin": builtin()}


def save(full, text):
    d = skill_dir(full)
    if d is None:
        return {"problems": [f"There is no skill {full}; make one with new."]}
    fm, name = front(text), full.split(":", 1)[1]
    if fm is None:
        problems = ["A SKILL.md starts with front matter: a line ---, then name: and description:, then a line ---."]
    else:
        problems = ([] if fm.get("name") == name else [f"Its name must be {name}, the name of its folder."]) \
            + ([] if fm.get("description") else ["Its description must say what it does and when a session should use it."])
    if problems:
        return {"problems": problems}
    f = d / "SKILL.md"
    shutil.copy2(f, f"{f}.prev")
    disk.save(f, text)
    return {"saved": full, "file": str(f)}


def new(name):
    if not NAME.fullmatch(name or ""):
        return {"problems": ["A skill's name is 1 to 64 small letters, digits and dashes, starting with a letter or digit."]}
    d = folder() / OWN / "skills" / name
    if d.exists():
        return {"problems": [f"There is already a skill {OWN}:{name}."]}
    d.mkdir(parents=True)
    (d / "SKILL.md").write_text(TEMPLATE.read_text(encoding="utf-8").replace("{name}", name), encoding="utf-8", newline="\n")
    return {"made": f"{OWN}:{name}", "file": str(d / "SKILL.md")}


def remove(full):
    d = skill_dir(full)
    if d is None:
        return {"problems": [f"There is no skill {full}."]}
    plugin, skill = full.split(":", 1)
    backup(folder(), plugin, skill)
    return {"removed": full}


def main(argv):
    cmd, args = (argv[0] if argv else ""), argv[1:]
    if cmd == "list" and not args:
        out = listing()
    elif cmd == "read" and len(args) == 1:
        d = skill_dir(args[0]) or bundled_dir(args[0])
        out = {"problems": [f"There is no skill {args[0]}."]} if d is None else {"skill": args[0], "file": str(d / "SKILL.md"), "text": (d / "SKILL.md").read_text(encoding="utf-8")}
    elif cmd == "save" and len(args) == 1:
        out = save(args[0], sys.stdin.read())
    elif cmd == "new" and len(args) == 1:
        out = new(args[0])
    elif cmd == "remove" and len(args) == 1:
        out = remove(args[0])
    elif cmd == "import" and args == ["--list"]:
        have = {f"{p.name}:{f.parent.name}" for p in plugins() for f in (p / "skills").glob("*/SKILL.md")}
        out = [{"name": n, "skill": n if root else f"{OWN}:{n}", "here": (n if root else f"{OWN}:{n}") in have,
                "description": description_of(path / "SKILL.md")}
               for n, (path, root) in sources().items()]
    elif cmd == "import" and set(args) - {"--refresh"}:
        refresh = "--refresh" in args
        names = [a for a in args if a != "--refresh"]
        out = take(folder(), names, refresh)
    elif cmd == "builtin" and not args:
        out = builtin()
    elif cmd == "dirs" and not args:
        print("\n".join(str(p) for p in plugins()))
        return 0
    elif cmd == "overrides" and len(args) == 2:
        out = overrides(*args)
    else:
        print(HELP, file=sys.stderr)
        return 2
    print(json.dumps(out, ensure_ascii=False))
    return 1 if isinstance(out, dict) and out.get("problems") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
