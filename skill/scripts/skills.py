#!/usr/bin/env python3
"""The skills ai_sloth sessions load, and no others: one folder the user owns and edits in the window's Skills tab.

<settings folder>/skills/ (settings.skills_dir) holds plugin folders. Every session starts with --setting-sources
project,local and one --plugin-dir per folder (group.sh launch), so it loads these skills, the repository's own and the
Claude Code skills its preset names (overrides), never the skills or plugins in ~/.claude:
  aisloth/    the user's own local skills, and every new one made here; a session calls them aisloth:<name>
  <plugin>/   a copy of an installed plugin (pstack, ponytail) with only the chosen skills; names stay <plugin>:<name>
Import copies from ~/.claude and never changes anything there. The copies are frozen: import --refresh copies the
installed version again, the old copy kept in .prev/. The first use imports the skills today's sessions use (TICKED).

  skills.py list                           every skill by folder, aisloth first, with how many roles name it (JSON)
  skills.py read <plugin>:<name>           one SKILL.md (JSON)
  skills.py save <plugin>:<name>           the text on stdin: front matter checked, written, the old copy kept as SKILL.md.prev
  skills.py new <name>                     aisloth:<name> from the template
  skills.py remove <plugin>:<name>         moved to .prev/; says which presets still name it
  skills.py usage <plugin>:<name>          who uses it: roles that name it, report rules that require it, tasks that called it (JSON)
  skills.py import --list                  what ~/.claude has, the usual ones ticked (JSON)
  skills.py import [--refresh] [name ...]  copy those (none named: the ticked ones); one already here is kept unless --refresh
  skills.py builtin                        Claude Code's bundled skills and the roles that turn each on (JSON)
  skills.py dirs                           the plugin folders, one per line (group.sh launch)
  skills.py overrides <group folder>       skillOverrides: every bundled skill that task's preset does not name, off (JSON)"""
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import settings as SET  # noqa: E402

OWN = "aisloth"
# Never copied out of ~/.claude: environment files and credential folders stay where the user keeps them.
SKIP = shutil.ignore_patterns(".git", ".in_use", ".env", ".env.*", "*.env", "credentials", "secrets.sh")
TEMPLATE = Path(__file__).resolve().parents[1] / "templates" / "skill.md"
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
FULL = re.compile(r"([a-z0-9][a-z0-9_.-]{0,63}):([a-z0-9][a-z0-9_-]{0,63})")
# What today's sessions use (the zuper preset, SKILL.md, group.sh): ticked on the import page and copied on first use.
# poteto-mode comes with pstack because its other skills read it.
TICKED = ("kickoff", "linear-formatter", "pr-review", "slack-notice", "fundamentals-report", "artifact-builder", "coding-discipline",
          "mock-live-env", "init-task", "ponytail:ponytail", "ponytail:ponytail-review", "pstack:poteto-mode", "pstack:how", "pstack:why",
          "pstack:blast-radius", "pstack:architect", "pstack:unslop", "pstack:thermos", "pstack:thermo-nuclear-review",
          "pstack:thermo-nuclear-code-quality-review", "pstack:principle-fix-root-causes",
          "pstack:principle-test-behavior-not-implementation", "pstack:principle-prove-it-works",
          "pstack:principle-explain-the-number", "pstack:typescript-best-practices")


def claude_home():
    return Path(os.environ.get("AI_SLOTH_CLAUDE_HOME", "~/.claude")).expanduser()


def folder():
    """The skills folder; the first use copies in the ticked skills and points the presets at them."""
    d = SET.skills_dir()
    if not d.exists():
        d.parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix=".skills-", dir=d.parent))
        take(tmp, TICKED)
        try:
            tmp.rename(d)
        except OSError:  # another session made it first
            shutil.rmtree(tmp, ignore_errors=True)
        rewrite_presets()
    own_plugin(d / OWN)
    return d


def own_plugin(p):
    if not (p / ".claude-plugin/plugin.json").is_file():
        (p / ".claude-plugin").mkdir(parents=True, exist_ok=True)
        (p / "skills").mkdir(exist_ok=True)
        (p / ".claude-plugin/plugin.json").write_text(json.dumps({"name": OWN, "description": "The user's own skills for ai_sloth sessions"}, indent=2) + "\n")


def plugins():
    return [p for p in sorted(folder().iterdir()) if p.is_dir() and not p.name.startswith(".")]


def front(text):
    """A SKILL.md's front matter as {key: text}; None when it has none. Folded (>) and indented lines are joined."""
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


def skill_dir(full):
    """The folder of an existing skill named <plugin>:<name>; None when there is none."""
    m = FULL.fullmatch(full or "")
    d = folder() / m[1] / "skills" / m[2] if m else None
    return d if d and (d / "SKILL.md").is_file() else None


def backup(root, plugin, skill):
    """Move a skill folder out of what sessions load, to .prev/<plugin>/<name> (one older copy kept)."""
    to = root / ".prev" / plugin / skill
    shutil.rmtree(to, ignore_errors=True)
    to.parent.mkdir(parents=True, exist_ok=True)
    (root / plugin / "skills" / skill).rename(to)


# ---- import from Claude Code ------------------------------------------------------------------------------------

def sources():
    """What ~/.claude has: {name: (skill folder, plugin folder or None)}. Own skills by bare name, plugin skills as plugin:name."""
    home = claude_home()
    out = {f.parent.name: (f.parent, None) for f in sorted(home.glob("skills/*/SKILL.md"))}
    roots = {}
    for f in home.glob("plugins/cache/*/*/*/skills/*/SKILL.md"):
        roots.setdefault(f.parents[3].name, set()).add(f.parents[2])
    for plugin, found in sorted(roots.items()):
        root = max(found, key=lambda r: r.stat().st_mtime)  # shortcut: the newest cached version, not the one installed_plugins.json names; read that file if two versions ever stay cached
        for f in sorted(root.glob("skills/*/SKILL.md")):
            out[f"{plugin}:{f.parent.name}"] = (f.parent, root)
    return out


def plugin_shell(root, to):
    """Copy a plugin's own files (manifest, agents, hooks) without its skills; skills are copied one by one."""
    top = str(root)
    shutil.copytree(root, to, dirs_exist_ok=True, ignore=lambda d, names: [*SKIP(d, names), *(["skills"] if d == top else [])])
    (to / "skills").mkdir(exist_ok=True)
    for f in (root / "skills").iterdir():
        if f.is_file() and not SKIP(str(root / "skills"), [f.name]):
            shutil.copy2(f, to / "skills" / f.name)


def take(dest, names, refresh=False):
    """Copy the named skills from ~/.claude into dest: {copied, kept, missing}. One already there stays unless refresh."""
    src, out, shells = sources(), {"copied": [], "kept": [], "missing": []}, set()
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


def rewrite_presets():
    """Presets name the user's own skills as sloth:<name> (agents' skills, report rule patterns): the presets changed."""
    own = sorted((p.name for p in (SET.skills_dir() / OWN / "skills").glob("*") if (p / "SKILL.md").is_file()), key=len, reverse=True)
    if not own:
        return []
    bare = re.compile(r"(?<![\w:-])(" + "|".join(map(re.escape, own)) + r")(?![\w-])")

    def fix(p):
        new = json.loads(json.dumps(p))
        for a in new.get("agents") or []:
            if isinstance(a, dict) and isinstance(a.get("skills"), list):
                a["skills"] = [f"{OWN}:{s}" if s in own else s for s in a["skills"]]
        for r in new.get("report_rules") or []:
            if isinstance(r, dict) and isinstance(r.get("pattern"), str):
                r["pattern"] = bare.sub(rf"{OWN}:\1", r["pattern"])
        return new

    changed = []
    raw = SET.load(SET.CONFIG, {})
    if isinstance(raw, dict) and isinstance(raw.get("presets"), dict):
        kept = {k: fix(v) if isinstance(v, dict) else v for k, v in raw["presets"].items()}
        if kept != raw["presets"]:
            changed += [k for k in kept if kept[k] != raw["presets"][k]]
            SET.write({**raw, "presets": kept})
    for f in sorted(SET.presets_dir().glob("*/preset.json")):
        p = SET.load(f, None)
        if isinstance(p, dict) and fix(p) != p:
            tmp = f.with_name("preset.json.tmp")
            tmp.write_text(json.dumps(fix(p), indent=2) + "\n")
            tmp.replace(f)
            changed.append(f.parent.name)
    return changed


# ---- who uses a skill -------------------------------------------------------------------------------------------

def named_by():
    """{skill: [{preset, role}]}: the sessions of every preset that name each skill."""
    try:
        cfg = SET.config()
    except SET.Wrong:
        return {}
    out = {}
    for name in SET.names(cfg):
        try:
            p = SET.preset(name, cfg)
        except SET.Wrong:
            continue
        for a in p["agents"]:
            for s in a["skills"]:
                out.setdefault(s, []).append({"preset": name, "role": a["name"]})
    return out


def usage(full):
    """Worked out when asked, never written into the SKILL.md: named by, required by, used in tasks."""
    required = []
    try:
        names = SET.names(SET.config())
    except SET.Wrong:
        names = []
    for name in names:
        try:
            rules = SET.parts_for(name)["report_rules"]
        except SET.Wrong:
            continue
        required += [{"preset": name, "reports": r["reports"], "say": r["say"]} for r in rules if re.search(r["pattern"], full)]
    return {"skill": full, "named_by": named_by().get(full, []), "required_by": required, "used": used(full)}


def used(full):
    """The Skill tool calls of this skill by each session of every ai_sloth task here, from the sessions' histories."""
    root = Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser()
    projects = Path(os.environ.get("CLAUDE_PROJECTS") or "~/.claude/projects").expanduser()
    out = []
    for gj in sorted(root.glob("*/group.json")):
        g = SET.load(gj, {})
        if not isinstance(g, dict) or g.get("front") != "ai_sloth":
            continue
        for role, sid in (g.get("sessions") or {}).items():
            if not isinstance(sid, str) or not re.fullmatch(r"[\w-]+", sid):
                continue
            calls, last = 0, ""
            for t in projects.glob(f"*/{sid}.jsonl"):
                with open(t, errors="replace") as fh:
                    for line in fh:
                        if '"Skill"' not in line or full not in line:
                            continue
                        try:
                            e = json.loads(line)
                        except ValueError:
                            continue
                        for c in (e.get("message") or {}).get("content") or []:
                            if isinstance(c, dict) and c.get("name") == "Skill" and (c.get("input") or {}).get("skill") == full:
                                calls += 1
                                last = max(last, e.get("timestamp") or "")
            if calls:
                out.append({"task": SET.task_id(gj.parent.name), "role": role, "calls": calls, "last": last})
    return out


def builtin(by=None):
    by = named_by() if by is None else by
    return [{"name": n, "on": bool(by.get(n)), "by": by.get(n, [])} for n in SET.BUNDLED_SKILLS]


def overrides(g):
    """skillOverrides for a task's sessions: each bundled skill no session of its preset names is off."""
    agents = (SET.load(Path(g) / "group.json", {}) or {}).get("agents") or {}
    named = {s for a in agents.values() if isinstance(a, dict) for s in a.get("skills") or []}
    return {n: "off" for n in SET.BUNDLED_SKILLS if n not in named}


# ---- the window's commands --------------------------------------------------------------------------------------

def listing():
    d = folder()  # first: a first use rewrites the presets that named_by reads
    by = named_by()
    out = []
    for p in plugins():
        rows = []
        for f in sorted((p / "skills").glob("*/SKILL.md")):
            full = f"{p.name}:{f.parent.name}"
            rows.append({"name": f.parent.name, "full": full, "description": (front(f.read_text(errors="replace")) or {}).get("description", ""),
                         "file": str(f), "roles": len({(u["preset"], u["role"]) for u in by.get(full, [])})})
        out.append({"plugin": p.name, "folder": str(p), "skills": rows})
    out.sort(key=lambda x: (x["plugin"] != OWN, x["plugin"]))
    return {"folder": str(d), "plugins": out, "builtin": builtin(by)}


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
    tmp = d / ".SKILL.md.tmp"
    tmp.write_text(text)
    os.replace(tmp, f)
    return {"saved": full, "file": str(f)}


def new(name):
    if not NAME.fullmatch(name or ""):
        return {"problems": ["A skill's name is 1 to 64 small letters, digits and dashes, starting with a letter or digit."]}
    d = folder() / OWN / "skills" / name
    if d.exists():
        return {"problems": [f"There is already a skill {OWN}:{name}."]}
    d.mkdir(parents=True)
    (d / "SKILL.md").write_text(TEMPLATE.read_text().replace("{name}", name))
    return {"made": f"{OWN}:{name}", "file": str(d / "SKILL.md")}


def remove(full):
    d = skill_dir(full)
    if d is None:
        return {"problems": [f"There is no skill {full}."]}
    plugin, skill = full.split(":", 1)
    backup(folder(), plugin, skill)
    return {"removed": full, "still_named_by": named_by().get(full, [])}


def main(argv):
    cmd, args = (argv[0] if argv else ""), argv[1:]
    if cmd == "list" and not args:
        out = listing()
    elif cmd == "read" and len(args) == 1:
        d = skill_dir(args[0])
        out = {"problems": [f"There is no skill {args[0]}."]} if d is None else {"skill": args[0], "file": str(d / "SKILL.md"), "text": (d / "SKILL.md").read_text()}
    elif cmd == "save" and len(args) == 1:
        out = save(args[0], sys.stdin.read())
    elif cmd == "new" and len(args) == 1:
        out = new(args[0])
    elif cmd == "remove" and len(args) == 1:
        out = remove(args[0])
    elif cmd == "usage" and len(args) == 1:
        out = usage(args[0])
    elif cmd == "import" and args == ["--list"]:
        have = {f"{p.name}:{f.parent.name}" for p in plugins() for f in (p / "skills").glob("*/SKILL.md")}
        out = [{"name": n, "skill": n if root else f"{OWN}:{n}", "ticked": n in TICKED, "here": (n if root else f"{OWN}:{n}") in have,
                "description": (front((path / "SKILL.md").read_text(errors="replace")) or {}).get("description", "")}
               for n, (path, root) in sources().items()]
    elif cmd == "import":
        refresh = "--refresh" in args
        names = [a for a in args if a != "--refresh"] or list(TICKED)
        out = {**take(folder(), names, refresh), "presets_changed": rewrite_presets()}
    elif cmd == "builtin" and not args:
        out = builtin()
    elif cmd == "dirs" and not args:
        print("\n".join(str(p) for p in plugins()))
        return 0
    elif cmd == "overrides" and len(args) == 1:
        out = overrides(args[0])
    else:
        print(__doc__, file=sys.stderr)
        return 2
    print(json.dumps(out, ensure_ascii=False))
    return 1 if isinstance(out, dict) and out.get("problems") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
