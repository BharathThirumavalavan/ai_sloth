#!/usr/bin/env python3
"""The ai_sloth window as a session's tools: answer, draw, ask, review, report, lint, check, point and stage.
Usage: window.py mermaid [--blocks] < diagrams (split at %%next lines); prints each problem"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import cards
import comments
import group_read as R
import stages

DIAGRAMS = ("flowchart", "graph", "stateDiagram", "stateDiagram-v2", "classDiagram", "erDiagram", "sequenceDiagram", "gantt", "pie",
            "journey", "mindmap", "timeline")
MERMAID_MAX = 8000
RUNNERS = {"pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "package-lock.json": "npm"}


def mermaid_problems(text):
    """What keeps a Mermaid diagram from being drawn; [] when nothing does."""
    first = next((line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("%%")), "")
    kind = first.split()[0] if first else ""
    return ([] if kind in DIAGRAMS else [f"It starts with its type ({', '.join(DIAGRAMS)}), not \"{first[:40]}\"."]) + \
           ([f"It is {len(text)} characters; {MERMAID_MAX} at most."] if len(text) > MERMAID_MAX else [])


def draft(g, name, text):
    """A file in the group folder for one group.sh call; the caller removes it."""
    (g / "notes").mkdir(exist_ok=True)
    f = g / "notes" / f".{name}-{time.time_ns()}"
    f.write_text(text)
    return f


def reply_args(g, reply_to):
    """(["re:N"], None) for a reply to the user's chat message uN, ([], None) for none, (None, why) for anything else."""
    if reply_to in (None, ""):
        return [], None
    if not re.fullmatch(r"u\d+", str(reply_to)) or reply_to not in {m["id"] for m in R.messages(g)}:
        return None, f"reply_to is a message of the user's in the chat, as u12; {reply_to} is not one."
    return [f"re:{reply_to[1:]}"], None


def note(g, run, role, text, reply_to, *more):
    """A chat note through group.sh note and all its checks; it answers reply_to."""
    re_args, why = reply_args(g, reply_to)
    if why:
        return False, why
    ok, out = run(role, "info", str(text), *re_args, *more, verb="note")
    return (True, f"Sent message n{len(R.jsonl(g / 'inbox.jsonl'))}") if ok else (False, out)


def send_diagram(g, run, role, mermaid, caption, reply_to):
    f = draft(g, "diagram", str(mermaid))
    try:
        return note(g, run, role, caption, reply_to, "--mermaid", str(f))
    finally:
        f.unlink()


def ask_approval(g, run, card, reply_to):
    re_args, why = reply_args(g, reply_to)
    if why:
        return False, why
    f = draft(g, "card", json.dumps(card))
    try:
        return run(str(f), *re_args, verb="card")
    finally:
        f.unlink()


def submit_review(g, by, summary, found):
    """A review the user reads in the window: a summary, and a comment on lines for each finding."""
    if not str(summary or "").strip() or not isinstance(found, list) or not found:
        return False, "A review has a summary and at least one comment."
    ids, bad = [], []
    for c in found:
        c = c if isinstance(c, dict) else {}
        r, why = comments.add(g, by, str(c.get("file", "")), c.get("line"), c.get("body"), c.get("end_line"), kind=c.get("kind") or "review",
                              rule=c.get("rule"), severity=c.get("severity") or "minor")
        if r:
            ids.append(r["id"])
        else:
            bad.append(f"{c.get('file')}:{c.get('line')}: {why}")
    if not ids:
        return False, "No comment could be placed: " + " ".join(bad)
    n = len(R.jsonl(g / "reviews.jsonl")) + 1
    R.record(g, "reviews.jsonl", {"at": R.now(), "id": f"r{n}", "by": by, "summary": str(summary).strip(), "comments": ids})
    return True, json.dumps({"review": f"r{n}", "comments": ids, "not_placed": bad})


def write_report(g, run, role, title, markdown, kind):
    f = draft(g, "report", str(markdown))
    try:
        ok, out = run(f"agent:{role}", str(kind), str(title), str(f), verb="report")
    finally:
        f.unlink()
    return (True, f"Written; point to it as doc:{json.loads(out)['slug']}") if ok else (False, out)


def read_comments(g, target):
    """The comments on a report or plan (doc:<slug>), on the code (code), or of one review (r<N>), with their replies."""
    every = comments.listing(g)
    if target == "code":
        return True, json.dumps([c for c in every if not c["file"].startswith("doc:")], ensure_ascii=False)
    if str(target).startswith("doc:"):
        return True, json.dumps([c for c in every if c["file"] == target], ensure_ascii=False)
    review = next((r for r in R.jsonl(g / "reviews.jsonl") if r.get("id") == target), None)
    if review is None:
        return False, "target is doc:<slug>, code, or a review's id as r2."
    return True, json.dumps([c for c in every if c["id"] in review["comments"]], ensure_ascii=False)


def run_lint(g, files=None):
    out = comments.lint_changed(g, set(files) if files else None)
    placed = [c["id"] for c in out["comments"] if "id" in c]
    return True, json.dumps({"lint_comments": placed, "not_placed": [c for c in out["comments"] if "id" not in c], "not_checked": out["missing"]})


def run_checks(g):
    """The Testing stage's check: lint, then each changed repository's own build script and its changed test files."""
    found = {"lint": json.loads(run_lint(g)[1]), "runs": []}
    for repo in cards.folders(g):
        names = comments.changed(repo) if (Path(repo) / ".git").exists() else []
        scripts = R.load(Path(repo) / "package.json", {}).get("scripts") or {}
        tool = next((t for f, t in RUNNERS.items() if (Path(repo) / f).exists()), "npm")
        tests = [n for n in names if re.search(r"\.(test|spec)\.\w+$", n)]
        for step, cmd in (("build", [tool, "run", "build"]), ("test", [tool, "test", "--", *tests])):
            if names and step in scripts and (step == "build" or tests):
                try:
                    r = subprocess.run(cmd, cwd=repo, capture_output=True, text=True, timeout=900)
                    ok, tail = r.returncode == 0, (r.stdout + r.stderr)[-1500:]
                except (OSError, subprocess.TimeoutExpired) as e:
                    ok, tail = False, str(e)
                found["runs"].append({"repo": repo, "step": step, "command": " ".join(cmd), "passed": ok, "output_end": tail})
    return True, json.dumps(found, ensure_ascii=False)


def show_file(g, role, path, line=None):
    """Ask the window to open a file of the task at a line: an event row the window reads."""
    lines, why = comments.lines_of(g, str(path), None)
    if why:
        return False, why
    if line is not None and not (cards.whole(line) and 1 <= line <= len(lines)):
        return False, f"{path} has {len(lines)} lines; line is one of them, or left out."
    R.record(g, "window-events.jsonl", {"at": R.now(), "by": role, "kind": "show_file", "path": str(path), "line": line})
    return True, f"Asked the window to open {path}" + (f":{line}" if line else "")


def stage_status(g):
    s = stages.load(g)
    if not s or s is stages.BROKEN:
        return False, "This task has no stages, or its stage.json cannot be read."
    return True, json.dumps({"line": stages.line(s), "stage": s["stage"], "name": stages.NAMES[s["stage"] - 1],
                             "signed_by_agent": (s.get("signed") or {}).get("agent"), "code_edits": s["stage"] in stages.EDITS,
                             "open_blocking_comments": [c["id"] for c in comments.open_blocking(g)],
                             "reasons_to_pick_up": [r["why"] for r in s.get("reopened") or [] if not r.get("done")]})


def sign_stage(g, stage, what):
    s = stages.load(g)
    if s and s is not stages.BROKEN and stage != s["stage"]:
        return False, f"The task is at stage {s['stage']}; you sign off only the stage it is at."
    return stages.sign(g, what)


def tool(g, role, by, name, a, run):
    """One window tool call: (ok, its answer as text). run calls group.sh as the session."""
    if name == "send_message":
        return note(g, run, role, a.get("text", ""), a.get("reply_to"))
    if name == "send_diagram":
        return send_diagram(g, run, role, a.get("mermaid", ""), a.get("caption", ""), a.get("reply_to"))
    if name == "ask_approval":
        return ask_approval(g, run, a.get("card"), a.get("reply_to"))
    if name == "submit_review":
        return submit_review(g, by, a.get("summary"), a.get("comments"))
    if name == "write_report":
        return write_report(g, run, role, a.get("title", ""), a.get("markdown", ""), a.get("kind") or "report")
    if name == "read_comments":
        return read_comments(g, a.get("target", "code"))
    if name == "run_lint":
        return run_lint(g, a.get("files"))
    if name == "run_checks":
        return run_checks(g)
    if name == "show_file":
        return show_file(g, role, a.get("path", ""), a.get("line"))
    if name == "stage_status":
        return stage_status(g)
    if name == "sign_stage":
        return sign_stage(g, a.get("stage"), a.get("what", ""))
    return False, f"There is no window tool called {name}."


def main(argv):
    if argv[:1] == ["mermaid"]:
        text = sys.stdin.read()
        blocks = text.split("%%next\n") if "--blocks" in argv else [text]
        for problem in [p for block in blocks if block.strip() for p in mermaid_problems(block)]:
            print(problem)
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
