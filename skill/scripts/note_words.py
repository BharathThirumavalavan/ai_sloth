#!/usr/bin/env python3
"""The team's own words and the group's state, joined into a note by value. No AI.

A note may use the team's words (builder, tester, plan, brief ...): the script that owns their meaning shows it under
the note, so the writer never has to spend its word budget on them or invent a substitute name.

  note_words.py <group-folder> [term the cold reader flagged ...]      note text on stdin
Prints JSON {"line": "Words: ..." or "", "unresolved": [flagged terms that no table and no bracket explains]}.
WORDS_SKIP=plan leaves the plan out (the note is the plan itself).
  note_words.py <group-folder> --state     JSON {"plan": the plan by value or "", "agreed": bool, "meanings": {word: meaning}}"""
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

RULES = Path(os.environ.get("READABLE_RULES", os.path.expanduser("~/.claude/readable/rules.md")))
SHORTHAND = Path(os.environ.get("READABLE_SHORTHAND", os.path.expanduser("~/.claude/readable/shorthand.md")))
OWN = Path(__file__).resolve().parent.parent / "roles/words.md"  # the skill's own nouns the shared list lacks
ROLES = ("coordinator", "builder", "tester")
LEAD = re.compile(r"^(the|a|an|this|that|our|your|its|both|no) ", re.I)
# A one-word entry (brief, point, case ...) is also an everyday word; it is the team's noun when a determiner leads it.
NOUN = r"(?:the|a|an|one|this|that|each|every|its|your|my|our|no|first|next|last|\d+)\s+"


def rows(path, section=None):
    """Cells of each markdown table row in a file (or in one '## section' of it); header and rule rows left out."""
    try:
        text = path.read_text()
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
    """{term: meaning}: the shared word list, the approved shorthands and the skill's own nouns (read only)."""
    terms = {c[0]: c[1] for c in rows(RULES, "## Word list")}
    terms.update({c[0]: c[1] for c in rows(SHORTHAND) if len(c) >= 3 and "approved" in c[2].lower()})
    terms.update({c[0]: c[1] for c in rows(OWN)})
    return terms


def plan_state(g):
    """The plan by value: its version, whether the user agreed, and what it changes. None when there is no plan."""
    try:
        head, _, body = (g / "plan.md").read_text().partition("\n---\n")
        v = int(re.search(r"^version: (\d+)", head, re.M)[1])
    except (OSError, TypeError, ValueError):
        return None
    agreed = ""
    try:
        for l in (g / "plan-approvals.jsonl").read_text().splitlines():
            a = json.loads(l)
            if a.get("version") == v:
                agreed = datetime.strptime(a["at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone().strftime("%-d %b %H:%M")
    except (OSError, ValueError, KeyError):
        pass
    whats = [re.sub(r"^\d+\.\s*", "", c[0]) for c in rows_of_table(body)]
    return f"version {v}, {'agreed ' + agreed if agreed else 'waiting for your yes'}; it changes: " \
        + "; ".join(f"({i}) {w}" for i, w in enumerate(whats, 1))


def rows_of_table(body):
    out = []
    for line in body.split("**Row details:**")[0].splitlines():
        c = [x.strip() for x in line.strip().strip("|").split("|")]
        if line.strip().startswith("|") and c[0].lower() != "what changes" and not set("".join(c)) <= set("-: "):
            out.append(c)
    return out


def used(term, text):
    m = re.search(rf"(?<![\w-]){re.escape(term)}s?(?![\w-])", text, re.I)
    return m.start() if m else -1


def explained(term, text):
    """The note itself says what the term is, in brackets right after it: 'ABC-12 (the login timeout bug)'."""
    return bool(re.search(rf"(?<![\w-]){re.escape(term)}s?\s*\((?!s\))", text, re.I))


def words(text, g, flagged=()):
    terms, out = known_terms(), {}
    low = {t.lower(): t for t in terms}
    title = ""
    try:
        title = json.loads((g / "group.json").read_text()).get("task_title") or ""
    except (OSError, ValueError):
        pass
    # State the script owns: the plan and the task's own id, by value.
    state = {}
    plan = None if os.environ.get("WORDS_SKIP") == "plan" else plan_state(g)
    if plan:
        state["plan"] = plan
    if title:
        state[g.name] = f"this task ({title})"

    def add(term, meaning):
        if term not in out and not explained(term, text):
            out[term] = meaning

    # Always: names that are unmistakably the team's (the roles, any multi-word entry, a one-word entry used as a
    # noun) and the script's own state.
    for t, m in terms.items():
        if t.lower() in state:
            continue
        sure = " " in t or t.lower() in ROLES or re.search(rf"(?<![\w-]){NOUN}{re.escape(t)}s?(?![\w-])", text, re.I)
        if sure and used(t, text) >= 0:
            add(t, m)
    for t, m in state.items():
        if used(t, text) >= 0:
            add(t, m)
    # What the cold reader flagged: explained from the tables where they can be; the rest goes back to the writer.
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
        sys.exit(__doc__)
    if sys.argv[2:] == ["--state"]:
        plan = plan_state(Path(sys.argv[1])) or ""
        print(json.dumps({"plan": plan, "agreed": ", agreed " in plan, "meanings": known_terms()}, ensure_ascii=False))
    else:
        print(json.dumps(words(sys.stdin.read(), Path(sys.argv[1]), sys.argv[2:]), ensure_ascii=False))
