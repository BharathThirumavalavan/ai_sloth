#!/usr/bin/env python3
"""The task's notepad (notepad.jsonl in the group folder): what the user and the sessions keep to come back to. One set
of rules for every writer: group.sh pad (the sessions' shell and tools) runs this file, and the window's bridge calls
it in its own process. Entries are rows; a later row with the same id changes that entry, a removed row ends it.

  task_pad.py <group> [json | <who> [write] "<title>" "<text>" [<source JSON> [<files JSON>]]
                      | <who> edit <id> "<title>" "<text>" | <who> pin <note number|last> | you remove <id>]"""
import fcntl
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import group_read as R


class Refused(ValueError):
    """What the command refuses, in its own words."""


def rows_of(path):
    try:
        lines = Path(path).read_text(errors="replace").splitlines()
    except OSError:
        return []
    out = []
    for l in lines:
        try:
            out.append(json.loads(l))
        except ValueError:
            continue
    return out


def entries(g):
    """Every entry, oldest first: its newest title and text, its first time and writer; removed ones left out."""
    rows = [r for r in rows_of(Path(g) / "notepad.jsonl") if isinstance(r, dict) and isinstance(r.get("id"), str)]
    gone = {r["id"] for r in rows if r.get("removed")}
    by = {}
    for r in rows:
        if not r.get("removed"):
            o = by.get(r["id"])
            by[r["id"]] = {**o, **r, "at": o.get("at"), "by": o.get("by")} if o else r
    return [e for i, e in by.items() if i not in gone]


def listing(g):
    """The notepad as text for a session to read."""
    f = Path(g) / "notepad.jsonl"
    if not f.exists() or not f.stat().st_size:
        return "the notepad is empty\n"
    word = lambda v: v if isinstance(v, str) else json.dumps(v)
    return "".join(f"## {word(e.get('title'))}   ({word(e.get('id'))}, by {word(e.get('by'))}, {word(e.get('edited') or e.get('at'))})\n{word(e.get('text'))}\n"
                   + (f"files kept with it: {', '.join(f['path'] for f in e['files'])}\n" if e.get("files") else "") + "\n" for e in entries(g))


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def blank(s):
    return not s.replace(" ", "")


def change(g, who, args):
    """One change by who (you, or one of the task's sessions): its answer line, or Refused."""
    g = Path(g)
    roles = R.roles_of(R.load(g / "group.json", {}))
    if who != "you" and who not in roles:
        raise Refused(f"pad: who writes must be one of this task's sessions: {' '.join(roles)} ")
    f = g / "notepad.jsonl"
    with open(f, "a") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)  # one writer at a time, the window and the sessions alike: two entries never get the same id
        add = lambda row: (fh.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n"), fh.flush())
        entry = lambda i: next((e for e in entries(g) if e.get("id") == i), None)
        missing = lambda i: Refused(f'pad: there is no entry "{i}" on the notepad (group.sh pad {g.name} lists every entry with its id)')
        act, src, files = (args[0] if args else ""), None, None
        if act == "pin":  # a note already sent to the user, kept as it was
            n = args[1] if len(args) > 1 else "last"
            if not re.fullmatch(r"[0-9]+|last", n):
                raise Refused("pad: pin takes a note's number (as group.sh inbox lists them) or last")
            notes = [r for r in rows_of(g / "inbox.jsonl") if not (isinstance(r, dict) and r.get("kind") == "card")]
            try:
                row = notes[-1 if n == "last" else int(n) - 1]
            except IndexError:
                raise Refused(f"pad: there is no note {n} to pin") from None
            lines = str(row.get("text") or "").split("\n")
            title, text, src = lines[0].replace("**", ""), "\n".join(lines[1:]), {"note": row.get("at")}
        elif act == "edit":  # a new row with its id; readers take the newest
            i, title, text = (args[1:] + ["", "", ""])[:3]
            old = entry(i)
            if not old:
                raise missing(i)
            if who != "you" and old.get("by") != who:
                raise Refused(f"pad: entry {i} was written by {old.get('by')}; a session changes only its own entries. Write a new one instead.")
            if blank(text):
                raise Refused('pad: give the whole new text: group.sh pad <issue> <role> edit <id> "<title, or empty to keep it>" "<text>"')
            at = now()
            add({"id": i, "at": at, "edited": at, "edited_by": who, "title": (title if not blank(title) else str(old.get("title")))[:120], "text": text})
            return f"changed {i} on the notepad"
        elif act == "remove":  # its id is never given again
            i = args[1] if len(args) > 1 else ""
            if who != "you":
                raise Refused("pad: only the user removes an entry, in the window")
            if not entry(i):
                raise missing(i)
            add({"id": i, "at": now(), "removed": True})
            return f"removed {i} from the notepad"
        else:  # "write" names the action, so a title that reads like one (pin, edit, remove) stays a title
            rest = args[1:] if act == "write" else args
            title, text, s, fl = (rest + ["", "", "null", "null"])[:4]
            src, files = json.loads(s or "null"), json.loads(fl or "null")
            if blank(title) or (blank(text) and files is None):
                raise Refused('pad: give a title and the text: group.sh pad <issue> <role> "<title>" "<text>"')
        i = "n%d" % (f.read_bytes().count(b"\n") + 1)
        add({"id": i, "at": now(), "by": who, "title": title[:120], "text": text, **({"source": src} if src is not None else {}),
             **({"files": files} if files is not None else {})})
        return f"saved on the notepad as {i}"


def main(argv):
    g, args = Path(argv[0]), argv[1:]
    try:
        if (not args or args[0] not in ("you", "json")) and R.load(g / "group.json", {}).get("front") != "ai_sloth":
            raise Refused("pad: the notepad is for tasks started with ai_sloth")
        if not args:
            sys.stdout.write(listing(g))
        elif args[0] == "json":
            print(json.dumps(entries(g), ensure_ascii=False, separators=(",", ":")))
        else:
            print(change(g, args[0], args[1:]))
    except (Refused, ValueError) as e:
        sys.exit(f"error: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
