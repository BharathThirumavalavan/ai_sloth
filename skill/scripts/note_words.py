#!/usr/bin/env python3
"""The team's own words and the group's state, joined into a note by value. No AI.

A note may use the team's words (builder, tester, plan, brief ...): the script that owns their meaning shows it under
the note, so the writer never has to spend its word budget on them or invent a substitute name.

  note_words.py <group-folder> [term the cold reader flagged ...]      note text on stdin
Prints JSON {"line": "Words: ..." or "", "unresolved": [flagged terms that no table and no bracket explains]}.
WORDS_SKIP=plan leaves the plan out (the note is the plan itself).
  note_words.py <group-folder> --state     JSON {"plan": the plan by value or "", "agreed": bool, "meanings": {word: meaning}}
  note_words.py <group-folder> --progress  JSON list: what each session and helper is on (group_read.progress)
  note_words.py <group-folder> --status    the same as a status note's table, plus the plan rows no session is on
  note_words.py <group-folder> --unanswered  JSON list: the user's messages no note answers yet (group_read.unanswered)"""
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from plan import plan_parts, read_plan  # noqa: E402  plan.md has one reader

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
    p = read_plan(g / "plan.md")
    if not p or not p["version"]:
        return None
    v, agreed = p["version"], ""
    try:
        for l in (g / "plan-approvals.jsonl").read_text().splitlines():
            a = json.loads(l)
            if a.get("version") == v:
                agreed = datetime.strptime(a["at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone().strftime("%-d %b %H:%M")
    except (OSError, ValueError, KeyError):
        pass
    whats = [re.sub(r"^\d+\.\s*", "", c[0]) for c in plan_parts(p["body"])[1]]
    return f"version {v}, {'agreed ' + agreed if agreed else 'waiting for your yes'}; it changes: " \
        + "; ".join(f"({i}) {w}" for i, w in enumerate(whats, 1))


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


STATE_WORDS = {"working": "🔄 working", "waiting": "⏳ waiting for you (a question on its screen)", "idle": "⏸ idle", "stopped": "⏹ not running"}


def status_table(g, progress):
    """The table of a status note, from group_read.progress rows: | Session | Doing | Plan row | Progress |, one line per
    session and helper, then every plan row no session is on: done, not started, or started with nobody on it now."""
    cell = lambda t: str(t).replace("|", "/").replace("\n", " ").strip() or "—"
    lines = ["| Session | Doing | Plan row | Progress |", "|---|---|---|---|"]
    shown = set()
    for x in progress:
        who = f"↳ helper of the {x['parent']}" if x["kind"] == "helper" else x["who"].capitalize()
        state = STATE_WORDS.get(x["state"], x["state"])
        if x["state"] == "idle" and x.get("at"):
            state += f" since {x['at'][11:16]} UTC"
        doing = state if x["state"] == "stopped" else f"{state}: {x['doing']}"
        rows = "; ".join(f"{n}. {what}" for n, what in x["rows"])
        shown |= {n for n, _ in x["rows"]}
        count = "—" if x.get("step") is None else (f"{x['step']} of {x['total']} plan rows done" if x["who"] == "coordinator" else f"step {x['step']} of {x['total']}")
        lines.append(f"| {cell(who)} | {cell(doing)} | {cell(rows)} | {cell(count)} |")
    import group_read as R
    plan = read_plan(g / "plan.md")
    whats = [re.sub(r"^\d+\.\s*", "", c[0]) for c in plan_parts(plan["body"])[1]] if plan else []
    points = R.row_points(g, len(whats))
    try:
        dec = (g / "decisions.md").read_text(errors="replace")
    except OSError:
        dec = ""
    approach_rows = set()
    for f in g.glob("cards/c*.v*.json"):
        card = R.load(f, {})
        if card.get("kind") == "approach" and isinstance((card.get("exact") or {}).get("rows"), list):
            approach_rows |= {r for r in card["exact"]["rows"] if isinstance(r, int)}
    for r, what in enumerate(whats, 1):
        if r in shown:
            continue
        p = points.get(r)
        if p is not None and re.search(rf"\bpoint {p} checked\b", dec):
            state = "✅ done"
        elif r in approach_rows or (p is not None and (g / "points" / f"{p}.md").exists()):
            state = "⏸ started, no session on it now"
        else:
            state = "⏳ not started"
        lines.append(f"| Plan row {r} | {state} | {cell(f'{r}. {what}')} | — |")
    return lines


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if sys.argv[2:] == ["--state"]:
        plan = plan_state(Path(sys.argv[1])) or ""
        print(json.dumps({"plan": plan, "agreed": ", agreed " in plan, "meanings": known_terms()}, ensure_ascii=False))
    elif sys.argv[2:] in (["--progress"], ["--status"]):
        import group_read as R  # herdr and the transcripts: only these commands need them
        g = Path(sys.argv[1])
        rows = R.progress(g, g.name, R.roles_of(R.load(g / "group.json", {})))
        print("\n".join(status_table(g, rows)) if sys.argv[2] == "--status" else json.dumps(rows, ensure_ascii=False))
    elif sys.argv[2:] == ["--unanswered"]:
        import group_read as R
        g = Path(sys.argv[1])
        print(json.dumps(R.unanswered(R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl"), datetime.now(timezone.utc)), ensure_ascii=False))
    else:
        print(json.dumps(words(sys.stdin.read(), Path(sys.argv[1]), sys.argv[2:]), ensure_ascii=False))
