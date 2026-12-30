#!/usr/bin/env python3
HELP = """The ai_sloth window as a session's tools: answer, draw, ask, review, report, lint, check and point.
Usage: window.py mermaid [--blocks] < diagrams (split at %%next lines) | window.py guide <task> <role> <folder>"""
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import cards
import comments
import disk
import group_read as R
import message_blocks
import rules
import system

DIAGRAMS = ("flowchart", "graph", "stateDiagram", "stateDiagram-v2", "classDiagram", "erDiagram", "sequenceDiagram", "gantt", "pie",
            "journey", "mindmap", "timeline")
MERMAID_MAX = 8000
RUNNERS = {"pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "package-lock.json": "npm"}
GUIDE = Path(__file__).resolve().parents[1] / "roles" / "activity.md"


def mermaid_problems(text):
    first = next((line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("%%")), "")
    kind = first.split()[0] if first else ""
    problems = [] if kind in DIAGRAMS else [f"It starts with its type ({', '.join(DIAGRAMS)}), not \"{first[:40]}\"."]
    return problems + ([f"It is {len(text)} characters; {MERMAID_MAX} at most."] if len(text) > MERMAID_MAX else [])


def guide(task, role, folder):
    return GUIDE.read_text(encoding="utf-8").replace("{task}", task).replace("{role}", role).replace("{folder}", folder)


def draft(g, name, text):
    (g / "notes").mkdir(exist_ok=True)
    f = g / "notes" / f".{name}-{time.time_ns()}"
    f.write_text(text, encoding="utf-8", newline="\n")
    return f


def reply_args(g, reply_to):
    if reply_to in (None, ""):
        return [], None
    if not re.fullmatch(r"u\d+", str(reply_to)) or reply_to not in {m["id"] for m in R.messages(g)}:
        return None, f"reply_to is a message of the user's in the chat, as u12; {reply_to} is not one."
    return [f"re:{reply_to[1:]}"], None


def question_args(ask: dict) -> list[str]:
    choices = ask.get("choices") if isinstance(ask.get("choices"), list) else []
    args = [x for key in ("question", "why", "changes") for x in (f"--{key}", str(ask.get(key) or ""))]
    args += ["--if-no-answer", str(ask.get("if_no_answer") or ask.get("default") or "")]
    args += [x for c in choices for x in ("--choice", str(c))]
    return args + (["--answer", str(ask["answer"])] if ask.get("answer") else [])


def ask_args(ask: object) -> tuple[str, list[str]]:
    if not isinstance(ask, list) or not ask:
        return "info", []
    return "question", [x for one in ask for x in question_args(one if isinstance(one, dict) else {})]


def note(g, run, role, text, reply_to, *more, ask: object = None):
    re_args, why = reply_args(g, reply_to)
    if why:
        return False, why
    if ask is not None and not isinstance(ask, list):
        return False, "ask is a list of 1 to 4 questions, each {question, choices} and optionally why, changes, if_no_answer, answer; they show on one card."
    kind, asking = ask_args(ask)
    with disk.locked(g / ".inbox.lock"):
        ok, out = run(role, kind, str(text), *re_args, *asking, *more, verb="note")
        if not ok:
            return False, out
        hints = out.partition("\n")[2].strip()
        return True, f"Sent message n{len(R.jsonl(g / 'inbox.jsonl'))}" + (f"\n{hints}" if hints else "")


def image_args(g, images):
    if images in (None, []):
        return [], None
    w = cards.work(g)
    if not isinstance(images, list) or not w:
        return None, "images is a list of picture files in the task's folder, as shots/after.png."
    paths = [(w / str(p)).resolve() for p in images]
    outside = [str(p) for p, f in zip(images, paths) if not cards.inside(f, w)]
    if outside:
        return None, f"Only pictures inside the task's folder ({w}) are shown; not {', '.join(outside)}."
    return [x for f in paths for x in ("--image", str(f))], None


def find_block_pictures(g: Path, tree: object) -> str | None:
    for picture in message_blocks.pictures(tree):
        found, why = image_args(g, [picture["path"]])
        if why:
            return why
        picture["path"] = found[1]
    return None


def send_message(g, run, role, a):
    images, why = image_args(g, a.get("images"))
    why = why or find_block_pictures(g, a.get("blocks"))
    if why:
        return False, why
    drafts = [(flag, draft(g, name, json.dumps(a[name])))
              for flag, name in (("--with", "chart"), ("--blocks", "blocks")) if a.get(name) is not None]
    given = [x for flag, f in drafts for x in (flag, str(f))]
    try:
        return note(g, run, role, a.get("text", ""), a.get("reply_to"), *given, *images, ask=a.get("ask"))
    finally:
        for _, f in drafts:
            f.unlink()


def send_diagram(g, run, role, mermaid, caption, reply_to):
    f = draft(g, "diagram", str(mermaid))
    try:
        return note(g, run, role, caption, reply_to, "--mermaid", str(f))
    finally:
        f.unlink()


def ask_approval(g, run, card, reply_to, role=None):
    re_args, why = reply_args(g, reply_to)
    if why:
        return False, why
    f = draft(g, "card", json.dumps(card))
    try:
        return run(str(f), *re_args, *([f"by:{role}"] if role else []), verb="card")
    finally:
        f.unlink()


def place(g, by, c):
    c = c if isinstance(c, dict) else {}
    return comments.add(g, by, str(c.get("file", "")), c.get("line"), c.get("body"), c.get("end_line"), commit=c.get("commit") or None,
                        kind=c.get("kind") or "review", rule=c.get("rule"), severity=c.get("severity") or "minor")


def add_comment(g, by, c):
    r, why = place(g, by, c)
    return (True, json.dumps(r, ensure_ascii=False)) if r else (False, why)


def submit_review(g, by, summary, found):
    if not str(summary or "").strip() or not isinstance(found, list) or not found:
        return False, "A review has a summary and at least one comment."
    ids, bad = [], []
    for c in found:
        r, why = place(g, by, c)
        if r:
            ids.append(r["id"])
        else:
            bad.append(f"{c.get('file') if isinstance(c, dict) else c}: {why}")
    if not ids:
        return False, "No comment could be placed: " + " ".join(bad)
    with disk.locked(g / ".reviews.lock"):
        n = len(R.jsonl(g / "reviews.jsonl")) + 1
        R.record(g, "reviews.jsonl", {"at": R.now(), "id": f"r{n}", "by": by, "summary": str(summary).strip(), "comments": ids})
        comments.reviewed(g, f"r{n}", by, ids)
    return True, json.dumps({"review": f"r{n}", "comments": ids, "not_placed": bad})


def write_report(g, run, role, title, markdown, kind, summary="", folder="", fmt=""):
    f = draft(g, "report", str(markdown))
    try:
        return run(f"agent:{role}", str(kind), str(title), str(f), str(summary or ""), *([str(folder or ""), "html"] if fmt == "html" else [str(folder)] if folder else []), verb="report")
    finally:
        f.unlink()


def read_comments(g, target=None, status=None, blocking=None):
    every = comments.listing(g, status=status, blocking=blocking)
    if target in (None, ""):
        return True, json.dumps(every, ensure_ascii=False)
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


def lint_repo(g, repo=None):
    out = rules.repo_check(g, repo)
    if not out["repos"]:
        return False, f"No task repository is called {repo}." if repo else "This task has no repository yet."
    cut = [{**r, "findings": r["findings"][:50], "total": len(r["findings"])} for r in out["repos"]]
    return True, json.dumps({"repos": cut, "shown_on": "the Rules page"}, ensure_ascii=False)


def manifest(d):
    return any((d / f).exists() for f in ("package.json", "pyproject.toml"))


def projects(g):
    seen = {}
    for repo in cards.folders(g):
        root = Path(repo)
        if not (root / ".git").exists():
            continue
        names = comments.changed(repo)
        subs = [d for d in sorted(root.iterdir()) if d.is_dir() and d.name not in (".git", "node_modules") and manifest(d)]
        for p in ([root] if manifest(root) else []) + subs:
            prefix = "" if p == root else p.name + "/"
            mine = [n[len(prefix):] for n in names if n.startswith(prefix) and (prefix or not any(n.startswith(s.name + "/") for s in subs))]
            seen.setdefault(p.resolve(), [n for n in mine if (p / n).exists()])
    return [(p, names) for p, names in seen.items() if names]


def steps(p, names):
    if (p / "package.json").exists():
        scripts = R.load(p / "package.json", {}).get("scripts") or {}
        tool = next((t for f, t in RUNNERS.items() if (p / f).exists()), "npm")
        tests = [n for n in names if re.search(r"\.(test|spec)\.\w+$", n)]
        return ([("build", [tool, "run", "build"])] if "build" in scripts else []) + \
               ([("test", [tool, "test", "--", *tests])] if "test" in scripts and tests else [])
    tests = [n for n in names if re.search(r"(^|/)test_\w+\.py$|_test\.py$", n)]
    return [("test", ["python" if system.WINDOWS else "python3", "-m", "pytest", *tests])] if tests else []


def run_checks(g):
    found = {"lint": json.loads(run_lint(g)[1]), "runs": []}
    for p, names in projects(g):
        for step, cmd in steps(p, names):
            try:
                r = subprocess.run([shutil.which(cmd[0]) or cmd[0], *cmd[1:]], cwd=p, capture_output=True, encoding="utf-8",
                                   errors="replace", timeout=900)
                ok, tail = r.returncode == 0, (r.stdout + r.stderr)[-1500:]
            except (OSError, subprocess.TimeoutExpired) as e:
                ok, tail = False, str(e)
            found["runs"].append({"folder": str(p), "step": step, "command": " ".join(cmd), "passed": ok, "output_end": tail})
    return True, json.dumps(found, ensure_ascii=False)


def show_file(g, role, path, line=None):
    lines, why = comments.lines_of(g, str(path), None)
    if why:
        return False, why
    if line is not None and not (cards.whole(line) and 1 <= line <= len(lines)):
        return False, f"{path} has {len(lines)} lines; line is one of them, or left out."
    R.record(g, "window-events.jsonl", {"at": R.now(), "by": role, "kind": "show_file", "path": str(path), "line": line})
    return True, f"Asked the window to open {path}" + (f":{line}" if line else "")


def tool(g, role, by, name, a, run):
    if name == "send_message":
        return send_message(g, run, role, a)
    if name == "send_diagram":
        return send_diagram(g, run, role, a.get("mermaid", ""), a.get("caption", ""), a.get("reply_to"))
    if name == "ask_approval":
        return ask_approval(g, run, a.get("card"), a.get("reply_to"), role)
    if name == "add_comment":
        return add_comment(g, by, a)
    if name == "submit_review":
        return submit_review(g, by, a.get("summary"), a.get("comments"))
    if name == "write_report":
        return write_report(g, run, role, a.get("title", ""), a.get("markdown", ""), a.get("kind") or "report")
    if name == "add_doc":
        return write_report(g, run, role, a.get("title", ""), a.get("text", ""), "doc", a.get("summary") or "", a.get("folder") or "", a.get("format") or "")
    if name == "read_comments":
        return read_comments(g, a.get("target"), a.get("status"), True if a.get("blocking") else None)
    if name == "run_lint":
        return run_lint(g, a.get("files"))
    if name == "run_checks":
        return run_checks(g)
    if name == "lint_repo":
        return lint_repo(g, a.get("repo"))
    if name == "show_file":
        return show_file(g, role, a.get("path", ""), a.get("line"))
    return False, f"There is no window tool called {name}."


def main(argv):
    if argv[:1] == ["mermaid"]:
        text = sys.stdin.read()
        blocks = text.split("%%next\n") if "--blocks" in argv else [text]
        for problem in [p for block in blocks if block.strip() for p in mermaid_problems(block)]:
            print(problem)
        return 0
    if len(argv) == 4 and argv[0] == "guide":
        sys.stdout.write(guide(*argv[1:]))
        return 0
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
