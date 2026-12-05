#!/usr/bin/env python3
import json
import re
import subprocess
from pathlib import Path

import cards
import db
import disk
import group_read as R
import stages
import steps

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


def missing_headings(path: str) -> str | None:
    h, why = headings()
    if why:
        return why
    f = Path(path)
    if not f.is_file():
        return f"The handoff file {f} is not there; the step writes it with handoff_write before it ends."
    gone = steps.missing_headings(h, steps.sections(f.read_text()))
    return f"{f.name} needs these headings: {', '.join(gone)}." if gone else None


def sign(g: Path, what: str, stage: int | None = None) -> tuple:
    last = (list(step_agents(g).values()) or [{}])[-1]
    path = last.get("handoff")
    why = missing_headings(path) if path else None
    if why:
        return False, f"{why} The step's handoff comes first; not signed off."
    ok, said = stages.sign(g, what, stage)
    if ok and path:
        R.record_glance(g, last["step"], path)
    return ok, said


def git(repo: str, *args: str) -> str:
    done = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, timeout=30)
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
        elif len(f.read_text(errors="replace").splitlines()) < int(line):
            out.append(f"file:{path} has no line {line} now.")
    return out


def read(g: Path, role: str) -> tuple:
    mine = step_agents(g).get(role)
    path = mine.get("after") if mine else last_handoff(g)
    if not path or not Path(path).is_file():
        return False, "No step before this one left a handoff; start from the user's words in the chat."
    text = Path(path).read_text()
    have = steps.sections(text)
    bad = header_mismatches(g, have.get("Header", [])) + change_mismatches(g, have.get("Changes", []))
    return True, json.dumps({"file": path, "text": text, "resume_check": {"matches": not bad, "mismatches": bad},
                             "next": "Tell the user in the chat what does not match before any work starts." if bad else "Everything matches."},
                            ensure_ascii=False)


def write_problems(h: dict, parts: object, glance: object) -> list:
    heads, fields = [x["heading"] for x in h["file_sections"]], [x["field"] for x in h["glance_fields"]]
    if not isinstance(parts, dict) or not all(isinstance(v, str) for v in parts.values()):
        return [f"sections is an object of heading -> markdown text, with these headings: {', '.join(heads)}."]
    bad = [f"sections needs {', '.join(x for x in heads if x not in parts)}; a section with nothing in it says None."] if set(heads) - set(parts) else []
    bad += [f"{', '.join(x for x in parts if x not in heads)} is not a handoff heading."] if set(parts) - set(heads) else []
    if not isinstance(glance, dict) or [x for x in fields if not str(glance.get(x) or "").strip()]:
        bad.append(f"glance needs {', '.join(fields)}, each as text.")
    return bad


def write(g: Path, role: str, a: dict) -> tuple:
    h, why = headings()
    if why:
        return False, why
    mine = step_agents(g).get(role)
    if not mine or not mine.get("handoff"):
        return False, "Only a step's session writes a handoff; this session runs no step."
    bad = write_problems(h, a.get("sections"), a.get("glance"))
    if bad:
        return False, " ".join(bad)
    parts, glance = a["sections"], a["glance"]
    text = "\n\n".join(f"## {x['heading']}\n\n{parts[x['heading']].strip() or 'None'}" for x in h["file_sections"]) + "\n"
    Path(mine["handoff"]).parent.mkdir(parents=True, exist_ok=True)
    disk.save(mine["handoff"], text)
    db.add_change(g, f"agent:{role}", f"step:{role}", "update")
    seen = "; ".join(f"{x['field']}: {str(glance[x['field']]).strip()}" for x in h["glance_fields"])
    signed, said = sign(g, seen)
    return True, f"Handoff saved as {mine['handoff']}. " + (said if signed else f"Not signed off yet: {said}")
