#!/usr/bin/env python3
"""Review comments on the task's code (ai_sloth tasks): reviewers, SonarQube, lint and agents put findings on diff lines,
and the user resolves, closes or assigns each one. One store, <group>/comments.jsonl: one JSON line per change, the
latest line per id wins. The window and the sessions' tools (notepad_mcp.py) both come through here.

A record: {id, at, by, file, line, end_line, side, commit, text, kind, rule, severity, blocking, body, status, assignee,
replies}. file is relative to the task's working folder, or doc:<slug> for a report or plan page; commit null means the working tree; text is the commented lines
as they were, so the window finds them again after edits. Two sorts: a review comment (kind review or lint) needs an end
state (resolved, resolved_by_ai accepted by the user, closed or cancelled) and may block the Review stage while open; an
info comment (kind info) never blocks, needs no action, and may be deleted: a line with status "deleted" keeps the history.
Only the user resolves, closes, cancels, assigns, or accepts "resolved_by_ai"; an agent may set resolved_by_ai with a reply.

  comments.py list <group> [--file F] [--status S] [--blocking]     the comments (JSON)
  comments.py add <group> <by> <file> <line> <body> [--end N] [--kind K] [--severity S] [--rule R] [--commit SHA]
  comments.py reply <group> <id> <by> <body>
  comments.py status <group> <id> <by> <open|resolved|resolved_by_ai|closed> [<reply>]
  comments.py delete <group> <id> <by>                              an info comment: the user, or the session that wrote it
  comments.py assign <group> <id> <role>                             the user only: prints the line to send the coordinator
  comments.py sonar <group> <changed-issues.json> [<repo folder in the task>]   sonar-review's findings as comments
  comments.py lint <group>                                           the changed files against Lint rules.json, as lint comments"""
import fcntl
import json
import os
import re
import subprocess
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards  # noqa: E402  the task's working folder

KINDS = ("review", "lint", "info")  # review and lint need an end state and may block; info never blocks and may be deleted
SEVERITIES = ("blocker", "major", "minor", "info")
STATUSES = ("open", "resolved", "resolved_by_ai", "closed", "cancelled")
SONAR = {"BLOCKER": "blocker", "CRITICAL": "major", "HIGH": "major", "MAJOR": "major", "MEDIUM": "major",
         "MINOR": "minor", "LOW": "minor", "INFO": "info"}


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def store(g):
    return Path(g) / "comments.jsonl"


@contextmanager
def locked(g):
    fd = os.open(Path(g) / ".comments.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)  # never through a link
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def records(g):
    """Every comment, oldest first; a later line with the same id is its newest state."""
    by, order = {}, []
    try:
        lines = store(g).read_text(errors="replace").splitlines()
    except OSError:
        lines = []
    for line in lines:
        try:
            r = json.loads(line)
        except ValueError:
            continue  # a cut-off line (a crash, a full disk) hides only itself
        if isinstance(r, dict) and isinstance(r.get("id"), str) and isinstance(r.get("status"), str):
            order += [] if r["id"] in by else [r["id"]]
            by[r["id"]] = r
    return [by[i] for i in order]


def write(g, r):
    fd = os.open(store(g), os.O_CREAT | os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "a") as fh:
        cut = fh.tell() and not store(g).read_bytes().endswith(b"\n")
        fh.write(("\n" if cut else "") + json.dumps(r, ensure_ascii=False) + "\n")
    return r


def listing(g, file=None, status=None, blocking=None):
    return [r for r in records(g) if r["status"] != "deleted" and (file is None or r["file"] == file) and (status is None or r["status"] == status)
            and (blocking is None or r["blocking"] == blocking)]


def open_blocking(g):
    """The blocking comments still open: while there is one, the Review stage does not move on."""
    return [r for r in records(g) if r["blocking"] and r["status"] in ("open", "resolved_by_ai")]


def lines_of(g, file, commit):
    """The file's lines at that commit (None: the working tree); (lines, None) or (None, why not)."""
    if str(file).startswith("doc:"):
        import task_docs
        slug = file[4:]
        if commit is not None or slug not in {e.get("slug") for e in task_docs.index(g)}:
            return None, f"There is no page {file} (a report, plan or document, as doc:<slug>, with no commit)."
        return (Path(g) / "docs" / f"{slug}.md").read_text(errors="replace").splitlines(), None
    w = cards.work(g)
    if not w:
        return None, "This task names no working folder."
    p = (w / file).resolve()
    if Path(file).is_absolute() or ".." in Path(file).parts or not cards.inside(p, w):
        return None, f"\"{file}\" is a path inside the task's folder, as app/src/a.ts."
    if commit is None:
        try:
            return p.read_text(errors="replace").splitlines(), None
        except OSError:
            return None, f"There is no file {file} in the task's folder."
    if not re.fullmatch(r"[0-9a-fA-F]{7,40}", str(commit)):
        return None, "commit is a commit hash (7 to 40 hex digits), or left out for the files as they are now."
    top = subprocess.run(["git", "-C", str(p.parent), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    repo = Path(top.stdout.strip() or w).resolve()
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "--verify", "--quiet", "--end-of-options", f"{commit}^{{commit}}"], capture_output=True, text=True)
    shown = subprocess.run(["git", "-C", str(repo), "show", f"{sha.stdout.strip()}:{p.relative_to(repo)}"], capture_output=True, text=True) \
        if not (top.returncode or sha.returncode) else None
    if shown is None or shown.returncode:
        return None, f"{file} is not in commit {commit}."
    return shown.stdout.splitlines(), None


def add(g, by, file, line, body, end_line=None, side="new", commit=None, kind="review", rule=None, severity="minor", blocking=None):
    """A new comment on lines that exist; (record, None) or (None, why not)."""
    end_line = line if end_line is None else end_line
    bad = ([f"kind is one of {', '.join(KINDS)}."] if kind not in KINDS else []) + \
          ([f"severity is one of {', '.join(SEVERITIES)}."] if severity not in SEVERITIES else []) + \
          (["side is new or old."] if side not in ("new", "old") else []) + \
          (["body says what is wrong, in plain words."] if not str(body or "").strip() else []) + \
          (["line and end_line are line numbers, end_line not before line."] if not (cards.whole(line) and cards.whole(end_line) and end_line >= line) else [])
    if bad:
        return None, " ".join(bad)
    lines, why = lines_of(g, file, commit)
    if why:
        return None, why
    if end_line > len(lines):
        return None, f"{file} has {len(lines)} lines{f' at {commit}' if commit else ''}; there is no line {end_line}."
    with locked(g):
        n = max([int(r["id"][1:]) for r in records(g) if r["id"][1:].isdigit()] or [0]) + 1
        return write(g, {"id": f"k{n}", "at": now(), "by": by, "file": file, "line": line, "end_line": end_line, "side": side, "commit": commit,
                         "text": "\n".join(lines[line - 1:end_line]), "kind": kind, "rule": rule, "severity": severity,
                         "blocking": kind != "info" and (bool(kind == "lint" or severity in ("blocker", "major")) if blocking is None else bool(blocking)),
                         "body": str(body).strip(), "status": "open", "assignee": None, "replies": []}), None


def change(g, cid, f):
    """Apply f to the newest state of comment cid and append it; (record, None) or (None, why not)."""
    with locked(g):
        r = next((x for x in records(g) if x["id"] == cid), None)
        if r is None:
            return None, f"There is no comment {cid}."
        new, why = f(json.loads(json.dumps(r)))
        return (None, why) if why else (write(g, {**new, "at": now()}), None)


def reply(g, cid, by, body):
    if not str(body or "").strip():
        return None, "A reply says something."
    return change(g, cid, lambda r: ({**r, "replies": r["replies"] + [{"by": by, "at": now(), "body": str(body).strip()}]}, None))


def set_status(g, cid, by, status, body=None):
    """The user sets any status (resolved accepts an agent's resolved_by_ai); an agent only resolved_by_ai, saying what changed."""
    if status not in STATUSES:
        return None, f"status is one of {', '.join(STATUSES)}."
    if by != "user" and status != "resolved_by_ai":
        return None, "Only the user resolves, closes or reopens a comment. After fixing it, mark it resolved_by_ai with a reply saying what changed."
    if by != "user" and not str(body or "").strip():
        return None, "Say what you changed: resolved_by_ai needs a reply."

    def f(r):
        if r["kind"] == "info" or r["status"] == "deleted":
            return r, f"Comment {cid} is an info comment: it needs no status. Delete it when it is no longer useful."
        if by != "user" and r["status"] in ("resolved", "closed", "cancelled"):
            return r, f"Comment {cid} is already {r['status']}."
        said = [{"by": by, "at": now(), "body": str(body).strip()}] if str(body or "").strip() else []
        return {**r, "status": status, "replies": r["replies"] + said}, None
    return change(g, cid, f)


def delete(g, cid, by):
    """An info comment goes away: a "deleted" line keeps who and when. Review comments end with a status instead."""
    def f(r):
        if r["kind"] != "info":
            return r, f"Comment {cid} is a review comment: it ends resolved, closed or cancelled, never deleted."
        if r["status"] == "deleted":
            return r, f"Comment {cid} is already deleted."
        if by != "user" and by != r["by"]:
            return r, f"Only the user or {r['by']}, who wrote it, deletes comment {cid}."
        return {**r, "status": "deleted", "replies": r["replies"] + [{"by": by, "at": now(), "body": "Deleted."}]}, None
    return change(g, cid, f)


def assign(g, cid, role):
    """The user hands a comment to a session; the line to send the coordinator comes back with the record."""
    r, why = change(g, cid, lambda r: ({**r, "assignee": role}, None))
    if why:
        return None, why
    where = f"{r['file']}:{r['line']}" + (f"-{r['end_line']}" if r["end_line"] != r["line"] else "")
    return r, f"[from the user] fix review comment {cid} on {where}: {r['body']}"  # the window's own wording for Assign


def from_lint(g, findings, repo):
    """rules.py lint findings (in code_findings' form) as blocking lint comments; repo is the repository folder. A finding
    with an open lint comment on the same file, line and rule keeps that comment."""
    out = []
    w = cards.work(g)
    still = {(r["file"], r["line"], r["rule"]): r for r in records(g) if r["kind"] == "lint" and r["status"] in ("open", "resolved_by_ai")}
    for f in findings:
        rel = str((Path(repo) / f["path"]).resolve().relative_to(w)) if w and cards.inside(Path(repo) / f["path"], w) else f["path"]
        if (rel, f["lines"][0], f["rule"]) in still:
            out.append(still[(rel, f["lines"][0], f["rule"])])
            continue
        r, why = add(g, "lint", rel, f["lines"][0], f'{f["rule"]} "{f["words"]}": {f["what"]}', end_line=f["lines"][1], kind="lint", rule=f["rule"], severity="major")
        out.append(r or {"problem": why, "finding": f})
    return out


def changed(repo):
    """The repository's changed and new files, by their paths in it."""
    names = subprocess.run(["git", "-C", repo, "diff", "--name-only", "HEAD"], capture_output=True, text=True).stdout.split() + \
        subprocess.run(["git", "-C", repo, "ls-files", "--others", "--exclude-standard"], capture_output=True, text=True).stdout.split()
    return sorted(set(names))


def lint_changed(g, only=None):
    """Every changed file of every task repository (only: those of these task paths) against Lint rules.json, as lint
    comments; and what could not be checked."""
    import rules
    out, missing = [], []
    for repo in cards.folders(g):
        if not (Path(repo) / ".git").exists():
            continue
        for name in changed(repo):
            f = Path(repo, name)
            if not f.is_file() or (only is not None and str(f.resolve().relative_to(cards.work(g))) not in only):
                continue
            old = subprocess.run(["git", "-C", repo, "show", f"HEAD:{name}"], capture_output=True, text=True)
            found, miss = rules.lint_findings(repo, name, old.stdout if old.returncode == 0 else "", f.read_text(errors="replace"))
            out += from_lint(g, found, repo)
            missing += [m for m in miss if m not in missing]
    return {"comments": out, "missing": missing}


def from_sonar(g, issues, folder=""):
    """sonar-review's changed-issues.json ({severity, type, file, line, message, rule}) as review comments; blocker and major block."""
    out = []
    for i in issues:
        file = str(Path(folder, i.get("file") or ""))
        r, why = add(g, "reviewer:sonarqube", file, i.get("line") or 1, f"{i.get('message', '')} ({i.get('type', '')})".strip(),
                     kind="review", rule=i.get("rule"), severity=SONAR.get(str(i.get("severity", "")).upper(), "info"))
        out.append(r or {"problem": why, "issue": i})
    return out


def options(rest, flags=()):
    """--name value pairs (and bare flags) after a command's fixed arguments; ValueError names a stray word."""
    out, i = {}, 0
    while i < len(rest):
        if rest[i] in flags:
            out[rest[i]], i = True, i + 1
        elif rest[i].startswith("--") and i + 1 < len(rest):
            out[rest[i]], i = rest[i + 1], i + 2
        else:
            raise ValueError(f"\"{rest[i]}\" is not an option here")
    return out


def main(argv):
    cmd, g = (argv[0], Path(argv[1])) if len(argv) >= 2 else ("", None)
    try:
        if cmd == "list":
            o = options(argv[2:], ("--blocking",))
            out = listing(g, o.get("--file"), o.get("--status"), True if o.get("--blocking") else None)
        elif cmd == "add" and len(argv) >= 6:
            o = options(argv[6:])
            out, why = add(g, argv[2], argv[3], int(argv[4]), argv[5], int(o["--end"]) if "--end" in o else None, commit=o.get("--commit"),
                           kind=o.get("--kind", "review"), rule=o.get("--rule"), severity=o.get("--severity", "minor"))
        elif cmd == "reply" and len(argv) == 5:
            out, why = reply(g, argv[2], argv[3], argv[4])
        elif cmd == "status" and len(argv) in (5, 6):
            out, why = set_status(g, argv[2], argv[3], argv[4], argv[5] if len(argv) == 6 else None)
        elif cmd == "delete" and len(argv) == 4:
            out, why = delete(g, argv[2], argv[3])
        elif cmd == "assign" and len(argv) == 4:
            rec, why = assign(g, argv[2], argv[3])
            out = {"comment": rec, "send": why} if rec else None
            why = None if rec else why
        elif cmd == "lint" and len(argv) == 2:
            out = lint_changed(g)
        elif cmd == "sonar" and len(argv) in (3, 4):
            out = from_sonar(g, json.loads(Path(argv[2]).read_text()), argv[3] if len(argv) == 4 else "")
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except ValueError as e:
        print(json.dumps({"problems": [f"{e}; line numbers are whole numbers."]}))
        return 1
    if cmd not in ("list", "sonar", "lint") and out is None:
        print(json.dumps({"problems": [why]}))
        return 1
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
