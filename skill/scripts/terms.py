#!/usr/bin/env python3
"""Word meanings for one task (ai_sloth groups): every term a note uses that a newcomer would not know comes with a
meaning that fits THIS task, and is looked up as cheaply as possible.

Where a meaning comes from, in order (the first three cost nothing):
  1. the task's own list (terms.jsonl): what was explained before in this task, and what the user dropped
  2. the writer: --term "name=meaning" on the note
  3. the team's word list (note_words.known_terms), with the entries that depend on the task filled in from the task
  4. what is left: phrases found in the note that none of the above knows. Only these go to the small model, in one
     call per note (group.sh makes it); its verdicts are remembered per task, so no phrase is ever judged twice.

  terms.py resolve <group> [--term "name=meaning" ...]   note text on stdin →
      {"terms": {name: meaning}, "problems": [...], "candidates": [phrases for the small model]}
  terms.py judged <group> --plain <phrase> ...            remember phrases the small model found plain
  terms.py flagged <group> <phrase> ...                   list the phrases it called jargon, not explained yet
  terms.py list <group>                                   the task's terms as JSON (the window's Words list)
  terms.py mark <group> <ok|dropped> <name>               the user's own answer to a term (from the window)
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import note_words as W  # noqa: E402  the team's word list and its matching rules
from disk import now  # noqa: E402

UNEXPLAINED = "Not explained yet: a newcomer may not know this word"
COMMON_CAPS = {"OK", "API", "URL", "JSON", "PDF", "UI", "ID", "CSV", "HTML", "SQL", "HTTP", "HTTPS", "CSS", "CPU", "RAM", "USB", "FAQ", "PR"}
LEAD = r"(?:the|a|an|this|that|each|every|its|your|our|new)"
FORM = {"what happened", "what i need from you", "nothing needed", "why i ask", "answer changes"}  # the note's own labels
# A pair of words holding one of these is a piece of a sentence ("change and", "fix is"), not a name for a thing.
GLUE = set("""and or of to is are was were be been in on at by for with from that this these those it its as so but if when
then than not no now only also still more less will can may must has have had do does did into over under before after
between about per each every all any some both one two up out off there here which who what how why""".split())


def rows(path):
    try:
        return [json.loads(l) for l in Path(path).read_text().splitlines() if l.strip()]
    except (OSError, ValueError):
        return []


def store(g):
    """{lower-case name: its newest row} of the task's own terms."""
    out = {}
    for r in rows(g / "terms.jsonl"):
        if isinstance(r.get("term"), str):
            out[r["term"].lower()] = {**out.get(r["term"].lower(), {}), **r}
    return out


def save(g, term, **fields):
    with open(g / "terms.jsonl", "a") as fh:
        fh.write(json.dumps({"term": term, "at": now(), **fields}, ensure_ascii=False) + "\n")


def dictionary(g):
    """The team's word list as it applies to this task. Entries whose meaning depends on the task are filled in from
    the task itself; "go" is left out, because in an ai_sloth task a typed go approves nothing."""
    terms = dict(W.known_terms())
    try:
        title = json.loads((g / "group.json").read_text()).get("task_title") or ""
    except (OSError, ValueError):
        title = ""
    if "main issue" in terms:
        terms["main issue"] = f"The problem this task is about: {title}" if title else "The problem this task is about"
    terms.pop("go", None)
    return terms


def seen(g):
    """What the user wrote themselves, and the task's title: a phrase from there needs no explaining to them."""
    try:
        title = json.loads((g / "group.json").read_text()).get("task_title") or ""
    except (OSError, ValueError):
        title = ""
    return (title + "\n" + "\n".join(str(r.get("text", "")) for r in rows(g / "talk-sent.jsonl"))).lower()


def find(text):
    """Phrases in a note that may be the team's own names: quoted or code-marked labels, identifiers, abbreviations in
    capitals, and the two words after 'the', 'a', 'this' ... Found by form alone, at no cost; most are plain."""
    plain = re.sub(r"\*\*|\[([^\]]+)\]\([^)]*\)", lambda m: m[1] or "", text)
    out = []
    out += re.findall(r"`([^`\n]{2,40})`", plain)
    out += [m for m in re.findall(r"[\"“']([A-Za-z][A-Za-z0-9 _-]{1,38})[\"”']", plain) if 1 <= len(m.split()) <= 4]
    out += re.findall(r"\b[a-z]+(?:[A-Z][a-z0-9]+)+\b|\b[A-Za-z][a-z0-9]*(?:_[a-z0-9]+)+\b", plain)
    out += [m for m in re.findall(r"\b[A-Z][A-Z0-9]{2,}\b", plain) if m not in COMMON_CAPS]
    out += re.findall(rf"\b{LEAD}\s+([a-z][a-z-]+\s+[a-z][a-z-]+)\b", plain)  # two words: enough to name the thing to the model
    seen_, uniq = set(), []
    for c in (c.strip() for c in out):
        if c and c.lower() not in seen_ and c.lower() not in FORM and not (set(c.lower().split()) & GLUE):
            seen_.add(c.lower())
            uniq.append(c)
    return uniq


def resolve(g, text, given):
    known, words, problems, used = store(g), dictionary(g), [], {}
    for name, meaning in given.items():  # the writer's own meanings: for this note, and kept for the task
        if W.used(name, text) < 0:
            problems.append(f'--term "{name}=...": the note does not use "{name}". Name the term as the note writes it.')
            continue
        if not meaning or len(meaning.split()) > 25:
            problems.append(f'--term "{name}=...": give its meaning in 1 to 25 plain words.')
            continue
        old = known.get(name.lower())
        if old and old.get("status") == "dropped":
            continue  # the user dropped this word: a new meaning does not bring it back (refused below)
        if not old or old.get("meaning") != meaning:
            save(g, name, meaning=meaning, source="writer", status="changed" if old and old.get("status") != "unexplained" else "new")
            known[name.lower()] = {"term": name, "meaning": meaning, "status": "new"}
    for key, row in known.items():
        if W.used(row["term"], text) < 0:
            continue
        if row.get("status") == "dropped":
            problems.append(f'The user asked not to use the word "{row["term"]}". Say it in plain words instead.')
        elif row.get("meaning"):
            used[row["term"]] = row["meaning"]
    low = {t.lower() for t in used}
    for t, m in words.items():  # the team's words: a name of several words, a role, or a one-word entry used as a noun
        sure = " " in t or t.lower() in W.ROLES or re.search(rf"(?<![\w-]){W.NOUN}{re.escape(t)}s?(?![\w-])", text, re.I)
        if sure and W.used(t, text) >= 0 and t.lower() not in low and (known.get(t.lower()) or {}).get("status") != "dropped":
            used[t] = m
    covered = {t.lower() for t in used} | {t.lower() for t in words} | set(known)
    judged = {str(r.get("phrase", "")).lower() for r in rows(g / "terms-plain.jsonl")}
    told = seen(g)
    candidates = [c for c in find(text)
                  if c.lower() not in covered and c.lower() not in judged and c.lower() not in told
                  and not any(c.lower() in t or t in c.lower() for t in covered if " " in t)
                  and not (set(c.lower().split()) & covered)  # "builder finished": a known word plus an ordinary one
                  and not W.explained(c, text)]
    return {"terms": used, "problems": problems, "candidates": candidates}


def mark(g, status, name):
    """The user's own answer to a term, from the window: ok (keep using it) or dropped (do not use this word)."""
    row = store(g).get(str(name).lower())
    if status not in ("ok", "dropped") or not row:
        return False
    save(g, row["term"], status=status, source="user")
    return True


def main(argv):
    cmd, g = argv[1], Path(argv[2])
    if cmd == "resolve":
        given, rest = {}, argv[3:]
        for i, a in enumerate(rest):
            if a == "--term" and i + 1 < len(rest) and "=" in rest[i + 1]:
                name, meaning = rest[i + 1].split("=", 1)
                given[name.strip()] = meaning.strip()
        print(json.dumps(resolve(g, sys.stdin.read(), given), ensure_ascii=False))
    elif cmd == "judged":
        with open(g / "terms-plain.jsonl", "a") as fh:
            for i, a in enumerate(argv[3:]):
                if a == "--plain" and i + 4 < len(argv):
                    fh.write(json.dumps({"phrase": argv[i + 4].lower(), "at": now()}) + "\n")
    elif cmd == "flagged":  # the small model's jargon: listed for the user, never asked about again
        known = store(g)
        for phrase in argv[3:]:
            if phrase.lower() not in known:
                save(g, phrase, meaning=UNEXPLAINED, source="check", status="unexplained")
    elif cmd == "list":
        print(json.dumps([{k: r.get(k) for k in ("term", "meaning", "source", "status")} for r in store(g).values()], ensure_ascii=False))
    elif cmd == "mark":
        return 0 if mark(g, argv[3], argv[4]) else 1
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
