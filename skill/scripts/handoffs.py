#!/usr/bin/env python3
import json
import re
import subprocess
from pathlib import Path

import cards
import db
import group_read as R
import steps
import task_docs

CHANGE = re.compile(r"file:([^\s#)]+)#L(\d+)")


def step_agents(g: Path) -> dict:
    agents = cards.load(Path(g) / "group.json", {}).get("agents") or {}
    return {name: a for name, a in agents.items() if isinstance(a, dict) and a.get("step")}


def last_handoff(g: Path) -> str | None:
    found = list(step_agents(g).values())
    return found[-1].get("handoff") if found else None


def headings() -> tuple:
    h, bad = steps.handoff()
    return (None, " ".join(bad)) if bad else (h, None)


def git(repo: str, *args: str) -> str:
    done = subprocess.run(["git", "-C", repo, *args], capture_output=True, encoding="utf-8", timeout=30)
    return done.stdout.strip() if done.returncode == 0 else ""


def header_mismatches(g: Path, header: list) -> list:
    out = []
    for repo in [f for f in cards.folders(g) if (Path(f) / ".git").exists()]:
        name, branch, head = Path(repo).name, git(repo, "rev-parse", "--abbrev-ref", "HEAD"), git(repo, "rev-parse", "HEAD")
        lines = [x for x in header if name in x]
        said = [t for x in lines for t in re.findall(r"\b[0-9a-f]{7,40}\b", x)]
        if not lines:
            out.append(f"The Header does not name {name}, which is on branch {branch} at {head[:7]}.")
        elif not any(branch in x for x in lines) or not any(head.startswith(t) for t in said):
            out.append(f"{name} is on branch {branch} at {head[:7]}; the Header says: {'; '.join(lines)}.")
    return out


def change_mismatches(g: Path, changes: list) -> list:
    work, out = cards.work(g), []
    for path, line in [m for x in changes for m in CHANGE.findall(x)]:
        f = (work / path) if work else None
        if f is None or not cards.inside(f, work) or not f.is_file():
            out.append(f"file:{path} is not there.")
        elif len(f.read_text(encoding="utf-8", errors="replace").splitlines()) < int(line):
            out.append(f"file:{path} has no line {line} now.")
    return out


def read(g: Path, role: str) -> tuple:
    mine = step_agents(g).get(role)
    path = mine.get("after") if mine else last_handoff(g)
    if not path or not Path(path).is_file():
        return False, "No step before this one left a handoff; start from the user's words in the chat."
    text = Path(path).read_text(encoding="utf-8")
    have = steps.sections(text)
    bad = header_mismatches(g, have.get("Header", [])) + change_mismatches(g, have.get("Changes", []))
    return True, json.dumps({"file": path, "text": text, "resume_check": {"matches": not bad, "mismatches": bad},
                             "next": "Tell the user in the chat what does not match before any work starts." if bad else "Everything matches."},
                            ensure_ascii=False)


def write_problems(h: dict, parts: object) -> list:
    heads = [x["heading"] for x in h["file_sections"]]
    if not isinstance(parts, dict) or not all(isinstance(v, str) for v in parts.values()):
        return [f"sections is an object of heading -> markdown text, with these headings: {', '.join(heads)}."]
    gone = [x["heading"] for x in h["file_sections"] if x.get("required") and not parts.get(x["heading"], "").strip()]
    bad = [f"sections needs {', '.join(gone)}; when nothing is left unproved, Not verified says None."] if gone else []
    return bad +([f"{', '.join(x for x in parts if x not in heads)} is not a handoff heading."] if set(parts) - set(heads) else [])


def session_handoff(g: Path, role: str, mine: dict, text: str) -> tuple:
    rel = Path(mine["handoff"]).resolve().relative_to((g / "docs").resolve()).with_suffix("").as_posix()
    known = next((d for d in task_docs.listing(g) if d["indexed"] and d["path"] == f"docs/{rel}.md"), None)
    by, label = f"agent:{role}", mine.get("label") or role
    doc, why = (task_docs.update(g, by, known["slug"], text) if known
                else task_docs.add(g, by, f"Handoff from {label}", text, kind="handoff", path=rel))
    if why:
        return False, why
    db.add_change(g, by, f"step:{role}", "update")
    R.record(g, "inbox.jsonl", {"at": R.now(), "from": role, "kind": "handoff", "file": mine["handoff"],
                                "doc": doc["slug"], "label": label})
    return True, f"Handoff saved as {mine['handoff']}. The user sees it as a card and picks the session it goes to."


def write(g: Path, role: str, a: dict) -> tuple:
    h, why = headings()
    if why:
        return False, why
    mine = step_agents(g).get(role)
    if not mine or not mine.get("handoff"):
        return False, "Only a step's session writes a handoff; this session runs no step."
    bad = write_problems(h, a.get("sections"))
    if bad:
        return False, " ".join(bad)
    parts = a["sections"]
    text = "\n\n".join(f"## {x['heading']}\n\n{parts[x['heading']].strip()}" for x in h["file_sections"] if parts.get(x["heading"], "").strip()) + "\n"
    return session_handoff(Path(g), role, mine, text)
