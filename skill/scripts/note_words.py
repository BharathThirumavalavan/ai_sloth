#!/usr/bin/env python3
USAGE = """The app's own words, joined into a note by value. No AI.

A note may use the app's words (window ...): the script that owns their meaning shows it under the note, so the
writer never has to spend its word budget on them or invent a substitute name.

  note_words.py <group-folder> [term the cold reader flagged ...]      note text on stdin
Prints JSON {"line": "Words: ..." or "", "unresolved": [flagged terms that no table and no bracket explains]}."""
import json
import os
import re
import sys
from pathlib import Path

import settings

RULES = Path(os.environ.get("READABLE_RULES") or settings.CONFIG.parent / "readable/rules.md")
SHORTHAND = Path(os.environ.get("READABLE_SHORTHAND") or settings.CONFIG.parent / "readable/shorthand.md")
OWN = Path(__file__).resolve().parent.parent / "roles/words.md"
LEAD = re.compile(r"^(the|a|an|this|that|our|your|its|both|no) ", re.I)
NOUN = r"(?:the|a|an|one|this|that|each|every|its|your|my|our|no|first|next|last|\d+)\s+"


def block_kind(line: str) -> str:
    start = line.lstrip()
    if start.startswith(("- ", "* ")):
        return "-"
    if re.match(r"\d+[.)]\s", start):
        return "1"
    return "|" if start.startswith("|") else line


def blocks(text: str) -> str:
    kind, out, in_code = block_kind, [], False
    for line in text.splitlines():
        fence = line.lstrip().startswith("```")
        if in_code:
            in_code = not fence
            out.append(line)
            continue
        if not line.strip():
            continue
        in_code = fence
        if out and not (kind(line) in ("-", "1", "|") and kind(line) == kind(out[-1])):
            out.append("")
        out.append(line)
    return "\n".join(out)


def rows(path, section=None):
    try:
        text = path.read_text(encoding="utf-8")
        if section:
            text = text.split(section, 1)[1].split("\n## ", 1)[0]
    except (OSError, IndexError):
        return []
    out = []
    for line in text.splitlines():
        c = [x.strip() for x in line.strip().strip("|").split("|")]
        if line.strip().startswith("|") and len(c) >= 2 and c[0] and not set(c[0]) <= set("-: ") and c[0] not in ("Word", "Shorthand"):
            out.append(c)
    return out


def known_terms():
    terms = {c[0]: c[1] for c in rows(RULES, "## Word list")}
    terms.update({c[0]: c[1] for c in rows(SHORTHAND) if len(c) >= 3 and "approved" in c[2].lower()})
    terms.update({c[0]: c[1] for c in rows(OWN)})
    return terms


def task_words(g):
    if not (Path(g) / "ai_sloth.db").exists():
        return {}
    import db
    return {w["word"]: w["meaning"] for w in db.list_words(g)}


def used(term, text):
    m = re.search(rf"(?<![\w-]){re.escape(term)}s?(?![\w-])", text, re.I)
    return m.start() if m else -1


def explained(term, text):
    return bool(re.search(rf"(?<![\w-]){re.escape(term)}s?\s*\((?!s\))", text, re.I))


def words(text, g, flagged=()):
    terms, out = {**known_terms(), **task_words(g)}, {}
    low = {t.lower(): t for t in terms}
    title = ""
    try:
        title = json.loads((g / "group.json").read_text(encoding="utf-8")).get("task_title") or ""
    except (OSError, ValueError):
        pass
    state = {g.name: f"this task ({title})"} if title else {}

    def add(term, meaning):
        if term not in out and not explained(term, text):
            out[term] = meaning

    for t, m in terms.items():
        if t.lower() in state:
            continue
        sure = " " in t or re.search(rf"(?<![\w-]){NOUN}{re.escape(t)}s?(?![\w-])", text, re.I)
        if sure and used(t, text) >= 0:
            add(t, m)
    for t, m in state.items():
        if used(t, text) >= 0:
            add(t, m)
    unresolved = []
    for f in flagged:
        key = LEAD.sub("", f.strip().lower())
        if not key or explained(f, text) or explained(key, text):
            continue
        hit = next((s for s in state if s.lower() in key), None)
        if hit:
            add(hit, state[hit])
            continue
        hit = next((low[t] for t in sorted(low, key=len, reverse=True) if t in key or (len(key) > 3 and key in t)), None)
        if hit:
            add(hit, terms[hit])
        else:
            unresolved.append(f)
    order = sorted(out, key=lambda t: (used(t, text) < 0, used(t, text)))
    line = "Words: " + " · ".join(f"{t} = {out[t].rstrip('.')}" for t in order) if out else ""
    return {"line": line, "unresolved": unresolved}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(USAGE)
    print(json.dumps(words(sys.stdin.read(), Path(sys.argv[1]), sys.argv[2:]), ensure_ascii=False))
