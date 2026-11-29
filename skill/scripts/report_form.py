#!/usr/bin/env python3
"""The parts a report must have when the user asked for detail (group.sh check-report <file> --form <form>).

  report_form.py <report.md> <detail|again|how> [<group folder>]
      prints one problem per line ("- ..."); nothing when the report passes. With the group folder, the values of the
      task's saved secrets (cards.secret_names) found in this process's environment are refused too: group.sh loads
      them with the task's secrets.sh, as a session does. A value is never printed, only its secret's name.

detail: every "## " heading states its result after a colon (the fixed parts below excepted).
again:  as detail, every heading numbered in order ("## 1. ..."), and "## Timeline": | Time | What happened | Where |,
        3 rows or more, times rising.
how:    as detail, plus "## Request", "## Response", "## Logs" (each line starts with its time) and "## Where it broke",
        in that order; Request and Response may say "Does not apply: <why>".
Every form: no secret in the clear (an Authorization value, a token, key, password or cookie value, a JWT, a password
in a connection address, an AWS key id, a GitHub, Slack or sk- token, a long key-like run, a saved secret's value);
each is refused with its line number."""
import os
import re
import sys

FIXED = {"For the human", "Appendix", "Skills used", "Request", "Response", "Logs", "Where it broke", "Timeline"}
UNNUMBERED = {"For the human", "Appendix", "Skills used"}
HOW = ("Request", "Response", "Logs", "Where it broke")
TIME = re.compile(r"^[\s>*`\[(-]*(?:\d{4}-\d{2}-\d{2}[T ])?\d{1,2}:\d{2}")
SECRETS = [
    (re.compile(r"Authorization:\s*(?:Bearer|Basic)\s+(?!\*\*\*)\S", re.I), "an Authorization header with its value"),
    (re.compile(r"\b(?:token|api[_-]?key|secret|password|cookie)\b[\"']?\s*[:=]\s*[\"']?(?!\*\*\*)[^\s\"',;]{6,}", re.I),
     "a token, key, secret, password or cookie value"),
    (re.compile(r"\beyJ[\w-]+\.[\w-]+\."), "a JWT"),
    (re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s/:@]+:(?!\*\*\*@)[^\s/@]+@", re.I), "a password in a connection address"),
    (re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), "an AWS access key id"),
    (re.compile(r"\b(?:ghp_[A-Za-z0-9]{16,}|github_pat_\w{16,}|xox[bp]-[\w-]{10,}|sk-[\w-]{16,})"), "a GitHub, Slack or API token"),
    # letters and digits mixed, 32 or more with no break: a key or a hash. A path breaks at its slashes, a name has no digit.
    (re.compile(r"(?=[A-Za-z0-9+_=-]{32,})(?=[^\s/.]*\d)(?=[^\s/.]*[A-Za-z])[A-Za-z0-9+_=-]{32,}"), "a long key-like run of characters"),
]


def name(heading):
    return re.sub(r"^\d+\.\s+", "", heading)


def problems(text, form, saved=None):
    """saved: {secret name: value} of the task's saved secrets; a line holding a value is refused by the name."""
    lines = text.splitlines()
    # shortcut: a value's lines under 6 characters are not looked for (they would match ordinary words); raise if one leaks
    parts = {part.strip(): n for n, v in (saved or {}).items() for part in v.splitlines() if len(part.strip()) >= 6}
    heads = [(i, l[3:].strip()) for i, l in enumerate(lines, 1) if l.startswith("## ")]
    names = [name(h) for _, h in heads]
    p, n = [], 0
    for i, h in heads:
        if form == "again" and name(h) not in UNNUMBERED:
            n += 1
            if not re.match(rf"{n}\.\s", h):
                p.append(f"line {i}: '## {h}': in a start-to-finish report every heading is numbered in order, this one '## {n}. ...'.")
        if name(h) not in FIXED and ":" not in name(h):
            p.append(f"line {i}: '## {h}' names a topic; a heading states its result after a colon ('## Login: the token had expired').")

    def section(s):
        out, on = [], False
        for l in lines:
            if l.startswith("## "):
                on = name(l[3:].strip()) == s
            elif on:
                out.append(l)
        return out

    if form == "how":
        missing = [s for s in HOW if s not in names]
        p += [f"A 'how did this happen' report needs '## {s}' (Request and Response may say 'Does not apply: <why>')." for s in missing]
        p += [f"'## {s}' is empty." for s in HOW if s in names and not any(l.strip() for l in section(s))]
        if not missing and [names.index(s) for s in HOW] != sorted(names.index(s) for s in HOW):
            p.append("Its parts go in this order: Request, Response, Logs, Where it broke.")
        late = next((l.strip() for l in section("Logs") if l.strip() and not l.strip().startswith("```") and not TIME.match(l)), None)
        if late:
            p.append(f"'## Logs': each line starts with its time; this one does not: {late[:80]}")
    if form == "again":
        rows = [[c.strip() for c in l.strip().strip("|").split("|")] for l in section("Timeline") if l.strip().startswith("|")]
        rows = [r for r in rows if not set("".join(r)) <= set("-: ")]
        if "Timeline" not in names or not rows or [c.lower() for c in rows[0][:3]] != ["time", "what happened", "where"]:
            p.append("A start-to-finish report needs '## Timeline' with the table | Time | What happened | Where |.")
        else:
            times = [[int(x) for x in re.findall(r"\d+", r[0])] for r in rows[1:]]
            if len(times) < 3:
                p.append("'## Timeline' has 3 rows or more.")
            elif not all(times) or times != sorted(times):
                p.append("'## Timeline': every row has its time, and the times rise from the first row to the last.")
    for i, l in enumerate(lines, 1):
        what = next((f"the saved secret {n} in the clear" for part, n in parts.items() if part in l), None) \
            or next((w for rx, w in SECRETS if rx.search(l)), None)
        if what:
            p.append(f"line {i}: {what}. Mask it as *** (a commit id: its first 10 characters).")
    return p


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4) or sys.argv[2] not in ("detail", "again", "how"):
        sys.exit(__doc__)
    saved = {}
    if len(sys.argv) == 4:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import cards
        saved = {n: os.environ[n] for n in cards.secret_names(sys.argv[3]) if os.environ.get(n)}
    with open(sys.argv[1], encoding="utf-8", errors="replace") as fh:
        print("\n".join(f"- {x}" for x in problems(fh.read(), sys.argv[2], saved)))
