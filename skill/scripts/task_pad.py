#!/usr/bin/env python3
import json
import re
import sys
from pathlib import Path

import disk
import group_read as R
import task_docs


class Refused(ValueError):
    pass


def author(who: str) -> str:
    return "user" if who in ("you", "user") else who if who.startswith("agent:") else f"agent:{who}"


def text_of(g: Path, slug: str) -> str:
    try:
        return task_docs.file_of(g, slug).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def entries(g):
    return [{**e, "id": e["slug"], "edited": e["updated_at"], "text": text_of(g, e["slug"])} for e in task_docs.index(g)]


def listing(g):
    rows = entries(g)
    if not rows:
        return "there are no task documents yet\n"
    return "".join(f"## {e['title']}   ({e['id']}, by {e['by']}, {e['edited'] or e['at']})\n{e['text']}\n\n" for e in rows)


def blank(s):
    return not s.replace(" ", "")


def done(out: tuple) -> dict:
    if out[0] is None:
        raise Refused(f"pad: {out[1]}")
    return out[0]


def pinned(g: Path, n: str) -> tuple:
    if not re.fullmatch(r"[0-9]+|last", n):
        raise Refused("pad: pin takes a note's number (counted in the task's inbox, cards left out) or last")
    notes = [r for r in disk.rows(g / "inbox.jsonl") if r.get("kind") != "card"]
    try:
        row = notes[-1 if n == "last" else int(n) - 1]
    except IndexError:
        raise Refused(f"pad: there is no note {n} to pin") from None
    lines = str(row.get("text") or "").split("\n")
    return lines[0].replace("**", ""), "\n".join(lines[1:]) or lines[0]


def edit(g: Path, by: str, args: list) -> str:
    i, title, text = (args + ["", "", ""])[:3]
    old = next((e for e in task_docs.index(g) if e["slug"] == i), None)
    if not old:
        raise Refused(f'pad: there is no task document "{i}" (group.sh pad {g.name} lists every document with its id)')
    if by != "user" and old["by"] != by:
        raise Refused(f"pad: {i} was written by {old['by']}; a session changes only its own documents. "
                      "Write a new one instead.")
    if blank(text):
        raise Refused('pad: give the whole new text: group.sh pad <issue> <role> edit <id> "<title, or empty to keep it>" "<text>"')
    done(task_docs.update(g, by, i, text))
    if not blank(title) and title.strip() != old["title"]:
        done(task_docs.rename(g, by, i, title))
    return f"changed the task document {i}"


def change(g, who, args):
    g = Path(g)
    sessions = list(R.load(g / "group.json", {}).get("agents") or {})
    if who != "you" and who not in sessions:
        raise Refused(f"pad: who writes must be one of this task's sessions: {' '.join(sessions)} ")
    act, by = (args[0] if args else ""), author(who)
    if act == "edit":
        return edit(g, by, args[1:])
    if act == "remove":
        raise Refused("pad: only the user removes a task document, in the window")
    if act == "pin":
        title, text = pinned(g, args[1] if len(args) > 1 else "last")
    else:
        rest = args[1:] if act == "write" else args
        title, text, _, fl = (rest + ["", "", "null", "null"])[:4]
        files = json.loads(fl or "null") or []
        kept = [str(f.get("path")) for f in files if isinstance(f, dict)]
        text += f"\n\nFiles kept with it: {', '.join(kept)}" if kept else ""
        if blank(title) or blank(text):
            raise Refused('pad: give a title and the text: group.sh pad <issue> <role> "<title>" "<text>"')
    return f"saved in the task documents as {done(task_docs.add(g, by, title, text))['slug']}"


def main(argv):
    g, args = Path(argv[0]), argv[1:]
    try:
        if (not args or args[0] not in ("you", "json")) and R.load(g / "group.json", {}).get("front") != "ai_sloth":
            raise Refused("pad: the task documents are for tasks started with ai_sloth")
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
