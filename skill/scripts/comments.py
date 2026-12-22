#!/usr/bin/env python3
HELP = """Review comments on the task's code (ai_sloth tasks): reviewers, lint and agents put findings on diff lines,
and the user resolves, closes or assigns each one. One store, <group>/comments.jsonl: one JSON line per change, the
latest line per id wins. The window and the sessions' tools (notepad_mcp.py) both come through here. Every write also
keeps the comment's entity (ids.py: its id is its handle, with who made it and where) and its state in the task database.

A record: {id, at, by, file, line, end_line, side, commit, text, kind, rule, severity, blocking, body, status, assignee,
replies}. file is relative to the working folder, or doc:<slug> for a page; commit null means the working tree; text is the commented lines
as they were, so the window finds them again after edits. Two sorts: a review comment (kind review or lint) needs an end
state (resolved, resolved_by_ai accepted by the user, closed or cancelled) and may block the Review stage while open; an
info comment (kind info) never blocks, needs no action, and may be deleted: a line with status "deleted" keeps the history.
Only the user resolves, closes, cancels, assigns, or accepts "resolved_by_ai"; an agent may set resolved_by_ai with a reply.

  comments.py list <group> [--file F] [--status S] [--blocking]     the comments (JSON)
  comments.py add <group> <by> <file> <line> <body> [--end N] [--kind K] [--severity S] [--rule R] [--commit SHA]
  comments.py reply <group> <id> <by> <body>
  comments.py status <group> <id> <by> <open|resolved|resolved_by_ai|closed> [<reply>]
  comments.py delete <group> <id> <by>                              an info comment: the user, or the session that wrote it;
                                                                     the user's own comment of any kind (the window undoes it)
  comments.py assign <group> <id> <role>                             the user only: prints the line to send the coordinator
  comments.py lint <group>                                           the changed files against Lint rules.json, as lint comments"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards
import disk
import ids
import system
from disk import now

KINDS = ("review", "lint", "info")
SEVERITIES = ("blocker", "major", "minor", "info")
STATUSES = ("open", "replied", "resolved", "resolved_by_ai", "closed", "cancelled")


def store(g):
    return Path(g) / "comments.jsonl"


def locked(g):
    return disk.locked(Path(g) / ".comments.lock")


def records(g):
    return [r for r in disk.latest_rows(store(g)) if isinstance(r.get("status"), str)]


def write(g, r):
    fd = os.open(store(g), os.O_CREAT | os.O_WRONLY | os.O_APPEND | system.NO_FOLLOW, 0o600)
    with os.fdopen(fd, "a", encoding="utf-8", newline="\n") as fh:
        cut = fh.tell() and not store(g).read_bytes().endswith(b"\n")
        fh.write(("\n" if cut else "") + json.dumps(r, ensure_ascii=False) + "\n")
    indexed(g, lambda c: ids.comment(c, r))
    return r


def indexed(g: Path, fn):
    import db

    def go(c):
        with c:
            return fn(c)
    return db.with_task(g, go)


def listing(g, file=None, status=None, blocking=None):
    return [r for r in records(g) if r["status"] != "deleted" and (file is None or r["file"] == file) and (status is None or r["status"] == status)
            and (blocking is None or r["blocking"] == blocking)]


def lines_of(g, file, commit):
    if str(file).startswith("doc:"):
        import task_docs
        slug = file[4:]
        if commit is not None or slug not in {e.get("slug") for e in task_docs.index(g)}:
            return None, f"There is no page {file} (a report, plan or document, as doc:<slug>, with no commit)."
        return task_docs.file_of(g, slug).read_text(encoding="utf-8", errors="replace").splitlines(), None
    w = cards.work(g)
    if not w:
        return None, "This task names no working folder."
    p = (w / file).resolve()
    if Path(file).is_absolute() or ".." in Path(file).parts or not cards.inside(p, w):
        return None, f"\"{file}\" is a path inside the task's folder, as app/src/a.ts."
    if commit is None:
        try:
            return p.read_text(encoding="utf-8", errors="replace").splitlines(), None
        except OSError:
            return None, f"There is no file {file} in the task's folder."
    if not re.fullmatch(r"[0-9a-fA-F]{7,40}", str(commit)):
        return None, "commit is a commit hash (7 to 40 hex digits), or left out for the files as they are now."
    top = subprocess.run(["git", "-C", str(p.parent), "rev-parse", "--show-toplevel"], capture_output=True, encoding="utf-8")
    repo = Path(top.stdout.strip() or w).resolve()
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "--verify", "--quiet", "--end-of-options", f"{commit}^{{commit}}"], capture_output=True, encoding="utf-8")
    shown = subprocess.run(["git", "-C", str(repo), "show", f"{sha.stdout.strip()}:{p.relative_to(repo).as_posix()}"], capture_output=True, encoding="utf-8") \
        if not (top.returncode or sha.returncode) else None
    if shown is None or shown.returncode:
        return None, f"{file} is not in commit {commit}."
    return shown.stdout.splitlines(), None


def add(g, by, file, line, body, end_line=None, side="new", commit=None, kind="review", rule=None, severity="minor", blocking=None):
    end_line = line if end_line is None else end_line
    file = file.replace("\\", "/") if system.WINDOWS else file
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
                         "blocking": kind != "info" and (severity in ("blocker", "major") if blocking is None else bool(blocking)),
                         "body": str(body).strip(), "status": "open", "assignee": None, "replies": [],
                         **({"review_round": review_round(g)} if kind != "info" else {})}), None


def reviewed(g: Path, rid: str, by: str, handles: list) -> None:
    indexed(g, lambda c: ids.review(c, rid, by, handles, review_round(g)))


def review_round(g: Path) -> int:
    agents = (cards.load(Path(g) / "group.json", {}).get("agents") or {}).values()
    return max(1, sum(1 for a in agents if isinstance(a, dict) and a.get("step") == "review"))


def change(g, cid, f):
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
    def f(r):
        if r["kind"] != "info" and not by == r["by"] == "user":
            return r, f"Comment {cid} is a review comment: it ends resolved, closed or cancelled, never deleted."
        if r["status"] == "deleted":
            return r, f"Comment {cid} is already deleted."
        if by != "user" and by != r["by"]:
            return r, f"Only the user or {r['by']}, who wrote it, deletes comment {cid}."
        out = {**r, "status": "deleted", "before_delete": {k: r[k] for k in CHAT_STATE if k in r},
               "replies": r["replies"] + [{"by": by, "at": now(), "body": "Deleted."}]}
        if chat_knows(r):
            return {**out, "delivered_at": None, "chat_change": "withdrawn"}, None
        return {k: v for k, v in out.items() if k not in ("delivered_to", "delivered_at", "chat_change")}, None
    return change(g, cid, f)


CHAT_STATE = ("status", "delivered_to", "delivered_at", "chat_change")


def chat_knows(r: dict) -> bool:
    return bool(r.get("delivered_at")) or r.get("chat_change") in ("edited", "restored")


def undelete(g, cid, by):
    def f(r):
        if r["status"] != "deleted" or "before_delete" not in r:
            return r, f"Comment {cid} is not deleted, so there is nothing to undo."
        if by != r["by"]:
            return r, f"Only {r['by']}, who wrote it, brings comment {cid} back."
        before = r["before_delete"]
        base = {k: v for k, v in r.items() if k not in (*CHAT_STATE, "before_delete")}
        base["replies"] = r["replies"] + [{"by": by, "at": now(), "body": "Restored."}]
        if r.get("chat_change") == "withdrawn" and r.get("delivered_at"):
            return {**base, "status": before["status"], "delivered_to": r["delivered_to"], "delivered_at": None, "chat_change": "restored"}, None
        return {**base, **before}, None
    return change(g, cid, f)


def edit(g, cid, by, body):
    if not str(body or "").strip():
        return None, "A comment says something."

    def f(r):
        if by != r["by"]:
            return r, f"Only {r['by']}, who wrote it, edits comment {cid}."
        if r["status"] == "deleted":
            return r, f"Comment {cid} is deleted; undo the delete first."
        again = {"delivered_at": None, "chat_change": "edited" if r.get("delivered_at") else r["chat_change"]} if chat_knows(r) else {}
        return {**r, **again, "body": str(body).strip(), "edited_at": now()}, None
    return change(g, cid, f)


def assign(g, cid, role):
    r, why = change(g, cid, lambda r: ({**r, "assignee": role}, None))
    if why:
        return None, why
    where = f"{r['file']}:{r['line']}" + (f"-{r['end_line']}" if r["end_line"] != r["line"] else "")
    return r, f"[from the user] fix review comment {cid} on {where}: {r['body']}"


VERDICTS = {"comment": "Comment", "request_changes": "Request changes", "approve": "Approve"}
CHANGES = {"edited": "The user edited comment {id}; this text replaces the one you had.",
           "withdrawn": "The user withdrew comment {id}; leave what it asked.",
           "restored": "The user restored comment {id}; it holds again."}


def comment_card(r: dict) -> dict:
    change_said = CHANGES[r["chat_change"]].format(id=r["id"]) if r.get("chat_change") in CHANGES else None
    return {"id": r["id"], "file": r["file"], "line": r["line"], "end_line": r.get("end_line"), "level": r["severity"], "body": r["body"],
            "answer": r.get("resolve_note"), "status": r["status"], "review": r.get("review"), "chat_change": r.get("chat_change"),
            "said": change_said}


def waiting_for_chat(r: dict, role: str) -> bool:
    waiting = r.get("delivered_to") == role and "delivered_at" in r and r["delivered_at"] is None
    return waiting and (r["status"] != "deleted" or r.get("chat_change") == "withdrawn")


def queue_for_chat(g: Path, r: dict, to: str = "coordinator") -> dict:
    row, why = change(g, r["id"], lambda x: ({**x, "delivered_to": to, "delivered_at": None}, None))
    if why:
        raise LookupError(why)
    return row


def submit_user_review(g: Path, verdict: str | None, to: str = "coordinator") -> tuple:
    import db
    if verdict not in VERDICTS:
        return None, "Pick Comment, Request changes or Approve."
    with locked(g):
        replied = [r for r in records(g) if r["status"] == "replied"]
        for r in replied:
            write(g, {**r, "at": now(), "status": "resolved", "review": verdict, "delivered_to": to, "delivered_at": None})
    if replied:
        indexed(g, lambda c: ids.verdict(c, [r["id"] for r in replied], verdict))
    db.add_decision(g, what=f"Review: {VERDICTS[verdict]}", reason=f"{len(replied)} answered findings sent to the chat", by="user")
    return [r["id"] for r in replied], None


def take_waiting(g: Path, role: str) -> list:
    if not store(g).exists():
        return []
    with locked(g):
        waiting = [r for r in records(g) if waiting_for_chat(r, role)]
        for r in waiting:
            write(g, {**r, "delivered_at": now()})
    return waiting


def take_delivered(g: Path, role: str) -> str:
    waiting = take_waiting(g, role)
    return handed_over(g, role, waiting) if waiting else ""


def chat_text(waiting: list) -> str:
    return json.dumps({"kind": "comments", "comments": [comment_card(r) for r in waiting]}, ensure_ascii=False)


def handed_over(g: Path, role: str, waiting: list) -> str:
    entry = {"at": now(), "from": "ai_sloth", "to": role, "kind": "comments", "comments": [comment_card(r) for r in waiting]}
    with disk.locked(Path(g) / ".inbox.lock"), open(Path(g) / "inbox.jsonl", "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return chat_text(waiting)


def from_lint(g, findings, repo):
    out = []
    w = cards.work(g)
    still = {(r["file"], r["line"], r["rule"]): r for r in records(g) if r["kind"] == "lint" and r["status"] in ("open", "resolved_by_ai")}
    for f in findings:
        rel = (Path(repo) / f["path"]).resolve().relative_to(w).as_posix() if w and cards.inside(Path(repo) / f["path"], w) else f["path"]
        if (rel, f["lines"][0], f["rule"]) in still:
            out.append(still[(rel, f["lines"][0], f["rule"])])
            continue
        said = f'{"Warning, " if f.get("level") != "block" else ""}{f["rule"]} "{f["words"]}": {f["what"]}'
        r, why = add(g, "lint", rel, f["lines"][0], said, end_line=f["lines"][1], kind="lint", rule=f["rule"], severity="minor")
        out.append(r or {"problem": why, "finding": f})
    return out


def changed(repo):
    names = subprocess.run(["git", "-C", repo, "diff", "--name-only", "HEAD"], capture_output=True, encoding="utf-8").stdout.split() + \
        subprocess.run(["git", "-C", repo, "ls-files", "--others", "--exclude-standard"], capture_output=True, encoding="utf-8").stdout.split()
    return sorted(set(names))


def lint_changed(g, only=None):
    import rule_gate
    out, missing = [], []
    for repo in cards.folders(g):
        if not (Path(repo) / ".git").exists():
            continue
        for name in changed(repo):
            f = Path(repo, name)
            if not f.is_file() or (only is not None and f.resolve().relative_to(cards.work(g)).as_posix() not in only):
                continue
            old = subprocess.run(["git", "-C", repo, "show", f"HEAD:{name}"], capture_output=True, encoding="utf-8")
            found, miss = rule_gate.change_findings(g, repo, name, old.stdout if old.returncode == 0 else "", f.read_text(encoding="utf-8", errors="replace"))
            out += from_lint(g, found, repo)
            missing += [m for m in miss if m not in missing]
    return {"comments": out, "missing": missing}


def options(rest, flags=()):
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
        else:
            print(HELP, file=sys.stderr)
            return 2
    except ValueError as e:
        print(json.dumps({"problems": [f"{e}; line numbers are whole numbers."]}))
        return 1
    if cmd not in ("list", "lint") and out is None:
        print(json.dumps({"problems": [why]}))
        return 1
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
