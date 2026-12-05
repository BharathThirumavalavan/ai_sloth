#!/usr/bin/env python3
import json
import re
import sys
from pathlib import Path

import group_read as R
import disk
from disk import now


class Refused(ValueError):
    pass


def entries(g):
    merged = disk.latest_rows(Path(g) / "notepad.jsonl", lambda o, r: {**o, **r, "at": o.get("at"), "by": o.get("by")})
    return [e for e in merged if not e.get("removed")]


def listing(g):
    f = Path(g) / "notepad.jsonl"
    if not f.exists() or not f.stat().st_size:
        return "the notepad is empty\n"
    word = lambda v: v if isinstance(v, str) else json.dumps(v)
    return "".join(f"## {word(e.get('title'))}   ({word(e.get('id'))}, by {word(e.get('by'))}, {word(e.get('edited') or e.get('at'))})\n{word(e.get('text'))}\n"
                   + (f"files kept with it: {', '.join(f['path'] for f in e['files'])}\n" if e.get("files") else "") + "\n" for e in entries(g))


def blank(s):
    return not s.replace(" ", "")


def change(g, who, args):
    g = Path(g)
    roles = R.roles_of(R.load(g / "group.json", {}))
    if who != "you" and who not in roles:
        raise Refused(f"pad: who writes must be one of this task's sessions: {' '.join(roles)} ")
    f = g / "notepad.jsonl"
    with disk.locked(g / ".notepad.lock"), open(f, "a") as fh:
        add = lambda row: (fh.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n"), fh.flush())
        entry = lambda i: next((e for e in entries(g) if e.get("id") == i), None)
        missing = lambda i: Refused(f'pad: there is no entry "{i}" on the notepad (group.sh pad {g.name} lists every entry with its id)')
        act, src, files = (args[0] if args else ""), None, None
        if act == "pin":
            n = args[1] if len(args) > 1 else "last"
            if not re.fullmatch(r"[0-9]+|last", n):
                raise Refused("pad: pin takes a note's number (as group.sh inbox lists them) or last")
            notes = [r for r in disk.rows(g / "inbox.jsonl") if r.get("kind") != "card"]
            try:
                row = notes[-1 if n == "last" else int(n) - 1]
            except IndexError:
                raise Refused(f"pad: there is no note {n} to pin") from None
            lines = str(row.get("text") or "").split("\n")
            title, text, src = lines[0].replace("**", ""), "\n".join(lines[1:]), {"note": row.get("at")}
        elif act == "edit":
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
        elif act == "remove":
            i = args[1] if len(args) > 1 else ""
            if who != "you":
                raise Refused("pad: only the user removes an entry, in the window")
            if not entry(i):
                raise missing(i)
            add({"id": i, "at": now(), "removed": True})
            return f"removed {i} from the notepad"
        else:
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
    except ValueError as e:
        sys.exit(f"error: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
