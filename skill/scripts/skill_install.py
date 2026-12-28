#!/usr/bin/env python3
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

import steps

HELP = """The app's "install skill" action: copy one skill folder into ai_sloth's plugin (plugin/skills/<name>) and add its row
to plugin/skills/sources.json with where it came from, the commit and the licence. Only from a local folder or a GitHub
link, fetched by this code (no gh command); started by the user's yes, never by a session on its own.
After an install, add-to-step puts the skill on a step file's skills list.

  skill_install.py <local folder | https://github.com/<owner>/<repo>/tree/<ref>/<path>>
  skill_install.py add-to-step <step id> <skill name>"""
SKILLS_LIST = re.compile(r'("skills"\s*:\s*\[)([^\]]*)\]')
PLUGIN = Path(__file__).resolve().parents[1] / "plugin" / "skills"
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
LINK = re.compile(r"https://github\.com/([\w.-]+)/([\w.-]+)/(?:tree|blob)/([^/]+)/(.+?)(?:/SKILL\.md)?/?")
SKIP = shutil.ignore_patterns(".git", ".env", ".env.*", "*.env", "credentials", "secrets.sh")
LICENCES = ("LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING")


def github(path, fetch):
    with fetch(urllib.request.Request(f"https://api.github.com/repos/{path}", headers={"Accept": "application/vnd.github+json",
                                                                                         "User-Agent": "ai_sloth"}), timeout=60) as r:
        return r.read()


def licence_of(folder):
    for d in (folder, *folder.parents):
        for n in LICENCES:
            if (d / n).is_file():
                return next((l.strip() for l in (d / n).read_text(encoding="utf-8", errors="replace").splitlines() if l.strip()), "")
    return ""


def from_github(link, into, fetch):
    owner, repo, ref, sub = LINK.fullmatch(link).groups()
    sha = json.loads(github(f"{owner}/{repo}/commits/{ref}", fetch))["sha"]
    try:
        lic = json.loads(github(f"{owner}/{repo}/license", fetch)).get("license", {}).get("spdx_id") or ""
    except OSError:
        lic = ""
    with tarfile.open(fileobj=io.BytesIO(github(f"{owner}/{repo}/tarball/{sha}", fetch))) as t:
        for m in t.getmembers():
            rel = Path(*Path(m.name).parts[1:])
            if not rel.as_posix().startswith(sub.rstrip("/") + "/") or ".." in rel.parts or not (m.isfile() or m.isdir()):
                continue
            dest = into / rel.relative_to(sub)
            if m.isdir():
                dest.mkdir(parents=True, exist_ok=True)
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(t.extractfile(m).read())
    return {"repo": f"https://github.com/{owner}/{repo}", "commit": sha, "path": sub, "license": lic or "not stated"}


def from_folder(src, into):
    shutil.copytree(src, into, ignore=SKIP, symlinks=False, dirs_exist_ok=True)
    r = subprocess.run(["git", "-C", str(src), "rev-parse", "HEAD"], capture_output=True, encoding="utf-8")
    return {"repo": "", "commit": r.stdout.strip() if r.returncode == 0 else "", "path": str(src), "license": licence_of(src) or "not stated"}


def name_of(source: str) -> str:
    source = str(source).strip()
    link = LINK.fullmatch(source)
    return (link.group(4).rstrip("/").split("/")[-1] if link else Path(source).expanduser().resolve().name).lower()


def add_to_step(step_id: str, name: str) -> tuple:
    path = steps.ROOT / "steps" / f"{step_id}.json"
    if not NAME.fullmatch(str(step_id)) or not path.is_file():
        return False, f"There is no step file called {step_id}, so {name} was not added to a step."
    text = path.read_text(encoding="utf-8")
    if name in (json.loads(text).get("skills") or []):
        return True, f"The {step_id} step already uses {name}."
    def append(m: re.Match) -> str:
        return f"{m[1]}{m[2].rstrip()}{', ' if m[2].strip() else ''}{json.dumps(name)}]"
    added = SKILLS_LIST.sub(append, text, count=1)
    schema = json.loads((steps.ROOT / "schema" / "step.schema.json").read_text(encoding="utf-8"))
    bad = steps.validate(schema, json.loads(added)) if added != text else ["it has no skills list"]
    if bad:
        return False, f"{name} was not added to the {step_id} step file: {'; '.join(bad)}."
    path.write_text(added, encoding="utf-8", newline="\n")
    return True, f"{name} is on the {step_id} step's skills list from its next session."


def install(source, plugin=None, fetch=urllib.request.urlopen):
    source, plugin = str(source).strip(), Path(plugin or PLUGIN)
    is_link = source.startswith("https://")
    if is_link and not LINK.fullmatch(source):
        return False, "A GitHub link to a skill's folder looks like https://github.com/<owner>/<repo>/tree/<branch or commit>/<path>."
    src = None if is_link else Path(source).expanduser().resolve()
    if src is not None and not (src / "SKILL.md").is_file():
        return False, f"{source} is not a skill folder: it has no SKILL.md."
    name = name_of(source)
    if not NAME.fullmatch(name):
        return False, f"{name} is not a usable skill name (lowercase letters, digits and dashes)."
    if (plugin / name).exists():
        return False, f"A skill called {name} is already in ai_sloth; nothing was changed."
    with tempfile.TemporaryDirectory() as tmp:
        into = Path(tmp) / name
        try:
            row = from_github(source, into, fetch) if is_link else from_folder(src, into)
        except (OSError, ValueError, KeyError, tarfile.TarError) as e:
            return False, f"The skill could not be fetched ({type(e).__name__}: {e}); nothing was changed."
        if not (into / "SKILL.md").is_file():
            return False, "The link's folder has no SKILL.md, so it is not a skill; nothing was changed."
        shutil.move(str(into), plugin / name)
    book = plugin / "sources.json"
    data = json.loads(book.read_text(encoding="utf-8"))
    key = row["repo"].removeprefix("https://github.com/") or f"local:{name}"
    if data["sources"].get(key, row).get("commit") != row["commit"]:
        key += "@" + row["commit"][:10]
    data["sources"].setdefault(key, {k: row[k] for k in ("repo", "commit", "path", "license")})
    data["skills"].append({"name": name, "source": key, "changed": ""})
    book.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return True, f"Skill {name} is installed in ai_sloth from {row['repo'] or row['path']}" + (f" at commit {row['commit'][:10]}" if row["commit"] else "") \
        + f", licence {row['license']}."


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "add-to-step":
        ok, said = add_to_step(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 2:
        ok, said = install(sys.argv[1])
    else:
        sys.exit(HELP)
    print(said)
    sys.exit(0 if ok else 1)
