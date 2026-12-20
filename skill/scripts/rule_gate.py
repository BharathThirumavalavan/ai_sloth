#!/usr/bin/env python3
from pathlib import Path

import cards
import rules

WAY_THROUGH = ('\nTake the smallest fix, or, when the rule is wrong here or right but there is no way around it, tell the user in the chat '
               'and put ONE waiver card per rule (kind waiver, "reason": "false alarm" or "no way around it", "findings": each path with its '
               'lines word for word). On the user\'s Approve the same text is written. Never work around the guard.')
SHOWN_GROUPS = 3


def waived(g, f, extra):
    same = lambda s: " ".join(str(s).split())
    return any(isinstance(i, dict) and i.get("kind") == "rule" and i.get("rule") == f["rule"] and i.get("path") == f["path"]
               and cards.repo_path(g, i.get("repo") or "") == str(f["repo"]) and same(i.get("text", "")) == same(f["text"]) for i in extra)


def where(f):
    a, b = f["lines"]
    return f"line {a}" if a == b else f"lines {a}-{b}"


def applied(old, tool, ti):
    if tool == "Write":
        return str(ti.get("content") or "")
    text = old
    for e in (ti.get("edits") or []) if tool == "MultiEdit" else [ti]:
        a, b = str(e.get("old_string") or ""), str(e.get("new_string") or "")
        if not a and not text:
            text = b
        elif not a or a not in text:
            return None
        else:
            text = text.replace(a, b) if e.get("replace_all") else text.replace(a, b, 1)
    return text


def repo_of(g, p):
    return max((Path(f) for f in cards.folders(g) if cards.inside(p, f)), key=lambda f: len(f.parts), default=cards.work(g))


def edit_refusal(g, tool, ti, cwd, kind=None):
    if tool not in ("Edit", "Write", "MultiEdit") or (kind and kind != "build"):
        return None
    p, w = Path(cwd, str(ti.get("file_path") or "")).resolve(), cards.work(g)
    if not w or not cards.inside(p, w) or cards.inside(p, g):
        return None
    try:
        old = p.read_text() if p.is_file() else ""
    except (OSError, UnicodeDecodeError):
        return None
    new = applied(old, tool, ti)
    if new is None:
        return None
    repo = repo_of(g, p)
    found, missing = change_findings(g, repo, str(p.relative_to(repo)), old, new)
    blocks, warns = [f for f in found if f["level"] == "block"], [f for f in found if f["level"] != "block"]
    unchecked = "".join(f"\n(Not checked: {m})" for m in missing)
    if blocks:
        return ("Not written yet: this edit goes against rules the user set to Blocks. Each line says what the rule asks, where, and the "
                "smallest fix.\n" + summary(blocks) + WAY_THROUGH
                + (f"\nAlso, to help (rules set to Warns, which never hold an edit):\n{summary(warns)}" if warns else "") + unchecked)
    if warns:
        return {"additionalContext": "Written. A note from the user's rules, to help: this edit goes against rules set to Warns. Each line says "
                "what the rule asks, where, and the smallest fix.\n" + summary(warns)
                + "\nTell the user in one short line in the chat, one entry per rule; take the smallest fix when it is simple, otherwise go on."
                + unchecked}
    return None


def change_findings(g, repo, path, old, new):
    extra = cards.load(g / "approach" / "extra.json", [])
    linted, missing = rules.lint_findings(repo, path, old, new)
    found = rules.code_findings(path, old, new, rules.load()[0]) + linted
    return [f for f in found if not waived(g, {**f, "repo": str(repo)}, extra)], missing


def summary(found):
    if len(found) <= SHOWN_GROUPS:
        return "\n".join(f'- {f["rule"]} "{f["words"]}" ({f["notepad"]}): {f["path"]} {where(f)}, {f["what"]}.'
                         + (f"\n  ```\n  {f['text'].replace(chr(10), chr(10) + '  ')}\n  ```" if f["text"] else "") for f in found)
    return "\n".join(f'- {fs[0]["rule"]} "{fs[0]["words"]}" ({fs[0]["notepad"]}): {len(fs)} break{"s" if len(fs) > 1 else ""}, at '
                     + ", ".join(f'{f["path"]} {where(f)}' for f in fs[:SHOWN_GROUPS])
                     + (f" and {len(fs) - SHOWN_GROUPS} more" if len(fs) > SHOWN_GROUPS else "") + f'; the first: {fs[0]["what"]}.' for fs in by_rule(found))


def by_rule(found):
    groups = {}
    for f in found:
        groups.setdefault(f["rule"], []).append(f)
    return sorted(groups.values(), key=len, reverse=True)
