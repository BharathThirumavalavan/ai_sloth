#!/usr/bin/env python3
"""The user's global notepads (ai_sloth): guidelines for every task and every session, and the rules checked in them.

A notepad is one Markdown (.md) or HTML (.html) file in <settings folder>/notepads/ (settings.notepads_dir), named for
its file and listed A to Z. The first run copies in the shipped ones (skill/notepads/) when that folder is missing.
Sessions read them with the notepad tool's guidelines and never write them (cards.kept). Any line that ends in a
`check: <checker> [args] [langs]` tag is also a machine rule; its first word is its id:
    - C1 A comment is one line at most. `check: comment-lines 1`
A code rule refuses an edit that breaks it (cards.py gate) and pauses the work when a build step broke it anyway
(deviation.py); a plan rule refuses a plan or approach card (cards.py new). A waiver card the user approved lets one
exact text through (approach/extra.json, kind "rule").

  rules.py notepads                         every notepad, A to Z (JSON)
  rules.py names                            their names on one line, for a session's prompt
  rules.py read <name>                      one notepad: its name, format and text (JSON)
  rules.py check <name>                     the text on stdin as it would be saved: its rules and problems, nothing written (JSON)
  rules.py save <name> [--format md|html]   the text on stdin: checked, ids added to new rules, written; the old copy kept as <file>.prev
  rules.py show                             every machine rule, the problems and the checkers (JSON)
  rules.py notes <group> c<n> <version>     two models read a plan or approach card against the notepads
  rules.py lint <repo> <path>               the text on stdin against Lint rules.json, by the installed linter (JSON:
                                            findings, and what could not be checked: a missing linter only warns)
  rules.py lint-repo <group> [repo]         every lint rule that holds, over each whole task repository (or the one
                                            named); kept as <group>/lint-repo.json (JSON)
  rules.py lint-report <group>              the last lint-repo as a Markdown report, with the name of its notepad (JSON)"""
import ast
import difflib
import hashlib
import html
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards  # noqa: E402
import disk  # noqa: E402
import settings as SET  # noqa: E402

TEMPLATES = Path(__file__).resolve().parents[1] / "notepads"
# Shipped before .shipped kept count: a folder without it had these offered already, so one the user deleted stays deleted.
FIRST_SHIPPED = ("Code guidelines.md", "Lint guidelines.md", "Planning guidelines.md", "Prettier guidelines.md")
FORMATS = ("md", "html")
NAME = re.compile(r"[^\W_][\w .,()'&+-]{0,79}")
TAG = {"md": re.compile(r"`\s*check:\s*([^`]+?)\s*`\s*$"), "html": re.compile(r"\bcheck:\s*(.+?)\s*$")}
RULE_ID = re.compile(r"[A-Z]{1,3}\d+")
BULLET = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
LANGS = {**{e: {"line": "#", "block": None} for e in ("py", "sh", "bash")},
         **{e: {"line": "//", "block": ("/*", "*/")} for e in ("js", "jsx", "ts", "tsx", "mjs", "cjs", "go", "java", "kt", "rs", "c", "cpp", "h")},
         "css": {"line": None, "block": ("/*", "*/")}}
JS = {"js", "jsx", "ts", "tsx", "mjs", "cjs"}
DIRECTIVE = re.compile(r"^(?:noqa|type:|pragma|pylint:|fmt:|mypy:|shellcheck|eslint|prettier|@ts-|istanbul|-\*-|go:|nolint)", re.I)
MARKS = re.compile(r"\b(TODO|FIXME|XXX|HACK)\b")
CODE = [re.compile(p) for p in (
    r"[;{}]\s*$", r"^[\w.]+\(.*\)\s*;?$", r"^[A-Za-z_][\w.\[\]'\"]*\s*[-+*/%|&]?=(?!=)\s*\S", r"^(?:def|class)\s+\w+.*:\s*$",
    r"^(?:const|let|var)\s+\w+\s*=", r"^import\s+[\w{*]", r"^from\s+[\w.]+\s+import\s", r"^(?:if|for|while|switch)\s*\(.*\)\s*\{?\s*$",
    r"^(?:if|elif|while)\s+.+:\s*$", r"^for\s+\w+(?:\s*,\s*\w+)*\s+in\s+.+:\s*$", r"^function\s*\w*\s*\(", r"^(?:await|yield)\s+\S")]
JS_DEBUG = re.compile(r"\bconsole\.(?:log|debug)\s*\(|^\s*debugger\s*;?\s*$")
PY_DEBUG = re.compile(r"\bbreakpoint\(\)|\bpdb\.set_trace\(|^\s*import\s+pdb\b")
JS_SIG = re.compile(r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w*)\s*\("
                    r"|^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|\w+\s*=>)"
                    r"|^\s*(?:(?:public|private|protected|static|async|get|set|readonly)\s+)*(?!(?:if|for|while|switch|catch|return|function)\b)(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$")


# ---- the notepads ----------------------------------------------------------------------------------------------

def folder():
    """The notepads folder; on the first run the shipped notepads are copied in whole, never over the user's. A notepad
    shipped later (Session rules) is copied in once; one the user deleted stays deleted (.shipped lists those offered)."""
    d = SET.notepads_dir()
    if not d.exists():
        d.parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix=".notepads-", dir=d.parent))
        shutil.copytree(TEMPLATES, tmp, dirs_exist_ok=True)
        try:
            tmp.rename(d)
        except OSError:  # another session copied them first
            shutil.rmtree(tmp, ignore_errors=True)
    mark = d / ".shipped"
    offered = set(mark.read_text().splitlines()) if mark.exists() else set(FIRST_SHIPPED)
    new = [t for t in sorted(TEMPLATES.iterdir()) if t.name not in offered]
    if new:
        for t in new:
            if not (d / t.name).exists():
                shutil.copy2(t, d / t.name)
        mark.write_text("".join(f"{n}\n" for n in sorted(offered | {t.name for t in new})))
    if (d / FOLDED).exists():
        with disk.locked(d / ".lock"):
            fold_lint_guidelines(d)
    return d


FOLDED = "Lint guidelines.md"
# The lines of the Lint guidelines notepad as shipped that only said what the notepad was: they are not moved
FOLDED_INTRO = {"# Lint guidelines", "The lint rules every session's code must pass, in every task and repository. Each line ends in a `check:` tag, so it is",
                "checked by machine before each edit and again after each build step. An edit that breaks one is refused."}
CODE_INTRO = ("these lines. The machine-checked rules are in Lint guidelines.",
              "these lines. The machine-checked rules are in Lint rules (the Rules page) and in the lines below that end in a `check:` tag.")
# checker: {language: the linter's rule for the checker's arguments}; a language without one keeps the notepad line
MOVES = {
    "todo": {"javascript": lambda a: {"rule": "no-warning-comments", "options": [{"terms": ["todo", "fixme", "xxx", "hack"], "location": "anywhere"}]},
             "python": lambda a: {"rule": ["FIX001", "FIX002", "FIX003", "FIX004"]}},
    "debug-print": {"javascript": lambda a: {"rule": "no-restricted-syntax", "options": [
        "DebuggerStatement", {"selector": "CallExpression[callee.object.name='console'][callee.property.name=/^(log|debug)$/]", "message": "No debugging output left in."}]}},
    "commented-code": {"python": lambda a: {"rule": "ERA001"}},
    "function-lines": {"javascript": lambda a: {"rule": "max-lines-per-function", "options": [{"max": a[0]}]}},
    "file-lines": {"javascript": lambda a: {"rule": "max-lines", "options": [{"max": a[0]}]}},
}


def moved(check, args, langs):
    """(enforce, the languages the notepad line still checks) of one Lint guidelines rule; enforce is {} when no
    linter has it. Only JavaScript and Python have linters, so only their files stay with the line."""
    reads, wanted = CHECKERS[check][3], set(langs or LANGS)
    enforce = {lang: {"linter": LINTERS[lang], **make(args)} for lang, make in MOVES.get(check, {}).items() if LINT_LANGS[lang] & wanted}
    left = (JS | {"py"}) & wanted & (reads if reads is not None else set(LANGS)) - {e for lang in enforce for e in LINT_LANGS[lang]}
    return enforce, sorted(left)


def fold_lint_guidelines(d):
    """Lint guidelines and Lint rules are one list: each rule a linter has moves into Lint rules.json; whatever cannot
    (another checker, a language no linter reads, the user's own text) moves to Code guidelines, still checked, and the
    old file is kept as Lint guidelines.md.moved."""
    old = d / FOLDED
    if not old.exists():
        return
    text, entries, kept = old.read_text(errors="replace"), [], []
    rules_at = {n: (rid, words, tag) for n, rid, words, tag in tagged(text, "md")}
    for n, line in enumerate(text.splitlines(), 1):
        if line.strip() in FOLDED_INTRO:
            continue
        rid, words, tag = rules_at.get(n, (None, None, None))
        try:
            check, args, langs = parse_tag(tag) if tag else (None, None, None)
        except ValueError:
            check = None
        enforce, left = moved(check, args, langs) if check else ({}, None)
        if enforce:
            entries.append({"words": words, "scope": "global", "enforce": enforce, "from": rid})
            if left:
                m = TAG["md"].search(line)
                kept.append(f"{line[:m.start(1)]}{' '.join([check, *map(str, args), ','.join(left)])}{line[m.end(1):]}")
        else:
            kept.append(line)
    lint = d / LINT_FILE
    try:
        data = json.loads(lint.read_text()) if lint.exists() else {"version": 1, "rules": []}
        have = [r for r in data["rules"] if isinstance(r, dict)]
    except (OSError, ValueError, KeyError, TypeError):
        return  # the user's Lint rules.json is broken (the Rules page says so): Lint guidelines stays a notepad until it is fixed
    shipped = {r["id"]: r for r in json.loads((TEMPLATES / LINT_FILE).read_text())["rules"]}
    old_samples = [r for r in have if r.get("approved") == "sample" and "scope" not in r and shipped.get(r.get("id"), {}).get("words") == r.get("words")]
    for r in old_samples:
        r["scope"] = shipped[r["id"]].get("scope", "global")
    if old_samples:
        disk.save(lint, json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    same = {(r.get("words"), json.dumps(r.get("enforce"), sort_keys=True)) for r in have}
    for e in entries:
        if (e["words"], json.dumps(e["enforce"], sort_keys=True)) not in same:
            add_lint_rules([e], f"moved from Lint guidelines {e['from'] or 'without an id'} on {cards.now()[:10]}", lint)
    body = "\n".join(kept).strip()
    if body:
        code = d / "Code guidelines.md"
        was = (code.read_text() if code.exists() else "# Code guidelines\n").replace(*CODE_INTRO)
        disk.save(code, was.rstrip("\n") + "\n\n## Moved from Lint guidelines\n\nLint guidelines is part of Lint rules now (the Rules page). These "
                  "lines have no\nlinter rule for the files their tag names, so they stay here and are still checked there by machine.\n\n" + body + "\n")
    old.rename(d / f"{FOLDED}.moved")


def notepads():
    """Every notepad, A to Z: {name, format, file}."""
    found = [{"name": f.stem, "format": f.suffix[1:], "file": str(f)} for f in folder().iterdir()
             if f.is_file() and not f.name.startswith(".") and f.suffix[1:] in FORMATS]
    return sorted(found, key=lambda n: (n["name"].casefold(), n["name"]))


def text_of(pad):
    return Path(pad["file"]).read_text(errors="replace")


def tagged(text, fmt):
    """[(line number, id or None, words, tag)] for each tagged line of a notepad, past fenced code in Markdown."""
    out, fence = [], False
    for n, raw in enumerate(text.splitlines(), 1):
        if fmt == "md" and raw.lstrip().startswith(("```", "~~~")):
            fence = not fence
            continue
        line = html.unescape(re.sub(r"<[^>]+>", " ", raw)) if fmt == "html" else raw
        m = None if fence else TAG[fmt].search(line)
        if m:
            body = BULLET.sub("", line[:m.start()]).strip().split(maxsplit=1)
            rid = body[0] if body and RULE_ID.fullmatch(body[0]) else None
            words = (body[1] if len(body) > 1 else "") if rid else " ".join(body)
            out.append((n, rid, words.strip(), m[1]))
    return out


# ---- the checkers ----------------------------------------------------------------------------------------------

class Change:
    """One file before and after an edit: its lines, the lines the edit added, and the old line of each kept line."""

    def __init__(self, path, old, new):
        self.path, self.ext = path, Path(path).suffix[1:].lower()
        self.lang, self.old, self.new = LANGS.get(self.ext), old.splitlines(), new.splitlines()
        self.added, self.same = set(), {}
        for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, self.old, self.new, autojunk=False).get_opcodes():
            if op == "equal":
                self.same.update({j + 1: i + 1 for i, j in zip(range(i1, i2), range(j1, j2))})
            elif op in ("replace", "insert"):
                self.added.update(range(j1 + 1, j2 + 1))


def comments(lines, lang, docs=False):
    """{line number: body} of the whole-line comments; a tool directive (noqa) is not one. A doc block (/** */) counts
    only with docs: its @returns {T} tags would read as code to the commented-code check."""
    out, block, doc = {}, False, False
    for n, raw in enumerate(lines, 1):
        s = raw.strip()
        if block:
            block = lang["block"][1] not in s
            if docs or not doc:
                out[n] = re.sub(r"^\*+|\*+/$", "", s).strip()
        elif lang["line"] and s.startswith(lang["line"]) and not (n == 1 and s.startswith("#!")):
            if not DIRECTIVE.match(s[len(lang["line"]):].strip()):
                out[n] = s[len(lang["line"]):].strip()
        elif lang["block"] and s.startswith(lang["block"][0]):
            doc, block = s.startswith("/**") and not s.startswith("/**/"), lang["block"][1] not in s[2:]
            if docs or not doc:
                out[n] = re.sub(r"^/\*+|\*+/$", "", s).strip()
    return out


def docstrings(lines):
    """{line number: text} of every string that stands alone as a statement (a docstring); {} when it does not parse."""
    try:
        tree = ast.parse("\n".join(lines))
    except (SyntaxError, ValueError):
        return {}
    return {n: lines[n - 1].strip() for x in ast.walk(tree) if isinstance(x, ast.Expr) and isinstance(x.value, ast.Constant)
            and isinstance(x.value.value, str) for n in range(x.lineno, x.end_lineno + 1)}


def runs(numbers):
    """Consecutive line numbers as (first, last) pairs."""
    out = []
    for n in sorted(numbers):
        if out and out[-1][1] == n - 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return [tuple(r) for r in out]


def comment_lines(c, r):
    said = lambda lines: {**comments(lines, c.lang, docs=True), **(docstrings(lines) if c.ext == "py" else {})}
    limit, before = r["args"][0], {}
    for a, b in runs(said(c.old)):
        before.update({i: b - a + 1 for i in range(a, b + 1)})
    out = []
    for a, b in runs(said(c.new)):
        size, span = b - a + 1, range(a, b + 1)
        if size > limit and c.added & set(span) and size > max(before.get(c.same.get(i), 0) for i in span):
            out.append((a, b, "\n".join(c.new[a - 1:b]), f"a {size}-line comment; make it {limit} line{'s' if limit > 1 else ''} or remove it"))
    return out


def todo(c, r):
    marks = [re.escape(m) for m in (c.lang["line"], c.lang["block"] and c.lang["block"][0]) if m]
    out = []
    for n in sorted(c.added):
        m = re.search(rf"(?:{'|'.join(marks)}).*?{MARKS.pattern}", c.new[n - 1])
        if m:
            out.append((n, n, c.new[n - 1], f"{m[1]} left in a comment"))
    return out


def debug_print(c, r):
    said = comments(c.new, c.lang)
    quiet_print = Path(c.path).name.startswith("test_") or Path(c.path).stem.endswith("_test") or any("if __name__ ==" in l for l in c.new)
    out = []
    for n in sorted(c.added - set(said)):
        line = c.new[n - 1]
        if (c.ext in JS and JS_DEBUG.search(line)) or (c.ext == "py" and (PY_DEBUG.search(line) or (re.match(r"\s*print\(", line) and not quiet_print))):
            out.append((n, n, line, f"debugging output: {line.strip()[:80]}"))
    return out


def commented_code(c, r):
    said = comments(c.new, c.lang)
    return [(n, n, c.new[n - 1], f"commented-out code: {said[n][:80]}") for n in sorted(c.added & set(said))
            if not said[n].lower().startswith("shortcut:") and any(p.search(said[n]) for p in CODE)]


def js_end(lines, i):
    """The last line of a function whose signature is on line i (0-based), by counting braces.
    shortcut: braces inside strings and comments miscount; upgrade to a real parser if false alarms show."""
    depth, started = 0, False
    for k in range(i, len(lines)):
        for ch in lines[k]:
            depth += (ch == "{") - (ch == "}")
            started = started or ch == "{"
            if started and depth == 0:
                return k + 1
        if not started and k > i + 3:
            return None
    return None


def functions(lines, ext):
    """{(name, nth of that name): (first line, last line)}; None when the file does not parse."""
    found = []
    if ext == "py":
        try:
            tree = ast.parse("\n".join(lines))
        except (SyntaxError, ValueError):
            return None
        found = [(n.lineno, n.end_lineno, n.name) for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    else:
        for i, line in enumerate(lines):
            m = JS_SIG.match(line)
            end = m and js_end(lines, i)
            if end:
                found.append((i + 1, end, next((g for g in m.groups() if g), "") or "(anonymous)"))
    out, seen = {}, {}
    for a, b, name in sorted(found):
        seen[name] = seen.get(name, 0) + 1
        out[(name, seen[name])] = (a, b)
    return out


def function_lines(c, r):
    limit, new, old = r["args"][0], functions(c.new, c.ext), functions(c.old, c.ext) or {}
    out = []
    for key, (a, b) in (new or {}).items():
        size, was, name = b - a + 1, old.get(key), key[0]
        if size > limit and c.added & set(range(a, b + 1)) and size > (was[1] - was[0] + 1 if was else 0):
            out.append((a, a, c.new[a - 1], f"function {name} is {size} lines (limit {limit}), and this edit makes it longer"))
    return out


def file_lines(c, r):
    limit = r["args"][0]
    return [(1, len(c.new), "(the whole file)", f"the file is {len(c.new)} lines (limit {limit}), and this edit makes it longer")] \
        if len(c.new) > limit and len(c.new) > len(c.old) and c.added else []


def pattern(c, r):
    rx = re.compile(r["args"][0])
    return [(n, n, c.new[n - 1], f"matches {r['args'][0]}") for n in sorted(c.added) if rx.search(c.new[n - 1])]


COMMENTED = set(LANGS)
# name: (what it reads, its argument, the function, the files it reads: None for any file)
CHECKERS = {
    "comment-lines": ("code", "number", comment_lines, COMMENTED),
    "todo": ("code", None, todo, COMMENTED),
    "debug-print": ("code", None, debug_print, JS | {"py"}),
    "commented-code": ("code", None, commented_code, COMMENTED),
    "function-lines": ("code", "number", function_lines, JS | {"py"}),
    "file-lines": ("code", "number", file_lines, None),
    "pattern": ("code", "pattern", pattern, None),
    "effort-reason": ("plan", None, None, None),
    "plan-pattern": ("plan", "pattern", None, None),
}
WHEN = {"code": ["before each edit", "after each build step"], "plan": ["when a plan or approach card is issued"]}


def parse_tag(tag):
    """(checker, args, langs) of a `check:` tag; ValueError says what is wrong in the user's words."""
    try:
        words = shlex.split(tag)
    except ValueError:
        raise ValueError("its tag has a quote that never closes")
    if not words or words[0] not in CHECKERS:
        raise ValueError(f'"{words[0] if words else ""}" is not a checker; the checkers are {", ".join(CHECKERS)}')
    name, rest = words[0], words[1:]
    target, takes, _, reads = CHECKERS[name]
    args = []
    if takes == "number":
        if not rest or not rest[0].isdigit() or int(rest[0]) < 1:
            raise ValueError(f"{name} needs a whole number above 0, as in `check: {name} 60`")
        args = [int(rest.pop(0))]
    elif takes == "pattern":
        if not rest:
            raise ValueError(f'{name} needs a pattern in quotes, as in `check: {name} "time\\.sleep\\("`')
        try:
            re.compile(rest[0])
        except re.error as e:
            raise ValueError(f"bad pattern {rest[0]!r} ({e})")
        args = [rest.pop(0)]
    if not rest:
        return name, args, None
    if target == "plan" or len(rest) > 1 or not re.fullmatch(r"\w+(?:,\w+)*", rest[0]):
        raise ValueError(f"unexpected words after {name}: {' '.join(rest)}")
    langs = rest[0].lower().split(",")
    if reads is not None and set(langs) - reads:
        raise ValueError(f"{name} does not read {', '.join(sorted(set(langs) - reads))} files; it reads {', '.join(sorted(reads))}")
    return name, args, langs


def parse(pads):
    """(rules, problems) of [(notepad name, format, text)]: a broken line is named and skipped, the rest still hold."""
    rules, problems, seen = [], [], {}
    for name, fmt, text in pads:
        for n, rid, words, tag in tagged(text, fmt):
            where = f"{name}, line {n}"
            try:
                check, args, langs = parse_tag(tag)
            except ValueError as e:
                problems.append(f"{where}: {e}. This line is not checked.")
                continue
            if not rid:
                problems.append(f"{where}: the rule has no id; start it with one (C10, P5). This line is not checked.")
            elif rid in seen:
                problems.append(f"{where}: the id {rid} is already used ({seen[rid]}). This line is not checked.")
            else:
                seen[rid] = where
                rules.append({"id": rid, "notepad": name, "line": n, "words": words, "check": check, "args": args, "langs": langs,
                              "target": CHECKERS[check][0], "when": WHEN[CHECKERS[check][0]]})
    return rules, problems


def load():
    """(rules, problems) of every notepad as saved."""
    return parse([(p["name"], p["format"], text_of(p)) for p in notepads()])


def guidelines():
    """Every notepad's text under its name: what the models read. Session rules bind the sessions, not the code, and
    every session has them in full already (group.sh build_prompt)."""
    return "\n\n".join(f"### {p['name']}\n{text_of(p)}" for p in notepads() if p["name"] != "Session rules")


# ---- code: before an edit, and after a build step --------------------------------------------------------------

def reads(r, ext):
    files, langs = CHECKERS[r["check"]][3], r["langs"]
    return r["target"] == "code" and (files is None or ext in files) and (langs is None or ext in langs)


def code_findings(path, old, new, rules):
    """What the added lines of one file break: [{rule, words, notepad, path, lines, text, what}]."""
    if "\0" in new:
        return []
    c = Change(path, old, new)
    out = []
    for r in rules:
        if reads(r, c.ext):
            out += [{"rule": r["id"], "words": r["words"], "notepad": r["notepad"], "path": path, "lines": [a, b], "text": text, "what": what}
                    for a, b, text, what in CHECKERS[r["check"]][2](c, r)]
    return out


def waived(g, f, extra):
    """Has the user approved a waiver for this finding: the same rule, file and text (spaces aside)?"""
    same = lambda s: " ".join(str(s).split())
    return any(isinstance(i, dict) and i.get("kind") == "rule" and i.get("rule") == f["rule"] and i.get("path") == f["path"]
               and cards.repo_path(g, i.get("repo") or "") == str(f["repo"]) and same(i.get("text", "")) == same(f["text"]) for i in extra)


def where(f):
    a, b = f["lines"]
    return f"line {a}" if a == b else f"lines {a}-{b}"


def applied(old, tool, ti):
    """A file's text after an Edit, MultiEdit or Write; None when the edit would not apply (the tool fails anyway)."""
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
    """The task repository a file is in (the deepest task folder that holds it)."""
    return max((Path(f) for f in cards.folders(g) if cards.inside(p, f)), key=lambda f: len(f.parts), default=cards.work(g))


def edit_refusal(g, tool, ti, cwd, kind=None):
    """Why an Edit, MultiEdit or Write into a task repository may not be written: the code rules its added lines break."""
    if tool not in ("Edit", "Write", "MultiEdit") or (kind and not cards.builds(g, kind)):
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
    repo, path = repo_of(g, p), str(p.relative_to(repo_of(g, p)))
    extra = cards.load(g / "approach" / "extra.json", [])
    linted, missing = lint_findings(repo, path, old, new)
    found = [f for f in code_findings(path, old, new, load()[0]) + linted if not waived(g, {**f, "repo": str(repo)}, extra)]
    if not found:
        return None  # a missing linter only warns (rules.py lint and show say which); it never blocks an edit
    lines = [f'- {f["rule"]} "{f["words"]}" ({f["notepad"]}): {f["path"]} {where(f)}, {f["what"]}.'
             + (f"\n  ```\n  {f['text'].replace(chr(10), chr(10) + '  ')}\n  ```" if f["text"] else "") for f in found[:10]]
    first = found[0]
    return ("Not written: this edit breaks the code rules in the user's global notepads.\n" + "\n".join(lines)
            + (f"\n...and {len(found) - 10} more." if len(found) > 10 else "")
            + f"\nIf one is a false alarm, do not work around it: message the coordinator `QUESTION Point <n> — rule {first['rule']} at "
            f"{first['path']}:{first['lines'][0]} is a false alarm because <why>`, with the lines above word for word. The user decides with a waiver card."
            + "".join(f"\n(Not checked: {m})" for m in missing))


def diff_findings(g, pairs, extra):
    """(deviation items for what a build step's files break, the lint run per repository and language): pairs are
    (repository, path, text before, text after); the lint run is {(repo, lang): {"rules", "files", "found", "missing"}}."""
    rules, out, lint = load()[0], [], {}
    for repo, path, old, new in pairs:
        if old is None or new is None:
            continue
        linted, missing = lint_findings(repo, path, old, new)
        lang = lint_lang(path)
        held = rules_for(repo, lang) if lang else []
        if held:
            run = lint.setdefault((repo, lang), {"rules": [r["id"] for r in held], "files": 0, "found": [], "missing": []})
            run["files"] += 1
            run["missing"] += [m for m in missing if m not in run["missing"]]
        for f in code_findings(path, old, new, rules) + linted:
            if not waived(g, {**f, "repo": repo}, extra):
                out.append({"kind": "rule", "rule": f["rule"], "what": f'rule {f["rule"]} "{f["words"]}": {Path(repo).name}/{path} {where(f)}, {f["what"]}',
                            "repo": repo, "path": path, "lines": f["lines"], "text": f["text"], "source": "rules"})
                if f["notepad"] == LINT_FILE and held:
                    lint[(repo, lang)]["found"].append(out[-1]["what"])
    return out, lint


def lint_note(g, lint):
    """After a build step: one short chat note of the lint run (passed, the findings, or what could not be checked). A
    missing linter or package is said in full once per repository and language until its message changes; that new
    text comes back, for the session that built. Nothing is posted when no lint rule held for the changed files."""
    if not lint:
        return ""
    told_file = g / "approach" / "lint-told.json"
    told = cards.load(told_file, {})
    lines, new, found = [], [], 0
    for (repo, lang), run in sorted(lint.items()):
        name, key = Path(repo).name, f"{repo}\t{lang}"
        install = next((m for m in run["missing"] if "Install" in m), None)
        others = [m for m in run["missing"] if m != install]
        if install and told.get(key) != install:
            new.append(install)
            lines.append(f"- {name}: {install}")
        elif install:
            lines.append(f"- {name}: lint rules {', '.join(run['rules'])} still not checked; the install command was given earlier.")
        if not install:
            told.pop(key, None)
            found += len(run["found"])
            lines += [f"- {w}" for w in run["found"][:3]] + ([f"- ...and {len(run['found']) - 3} more, on the deviation card."] if len(run["found"]) > 3 else [])
            if not run["found"] and not others:
                lines.append(f"- {name}: {run['files']} changed {LINT_LANGS_NAME[lang]} file{'s' if run['files'] != 1 else ''} pass lint rules {', '.join(run['rules'])}.")
        else:
            told[key] = install
        lines += [f"- {name}: {m}" for m in others]
    result = f"{found} finding{'s' if found != 1 else ''}" if found else "not all checked" if any(r["missing"] for r in lint.values()) else "passed"
    need = "**What I need from you:**\n- Install what is named above in that repository; until then those rules are not checked there." if new else "**Nothing needed**"
    text = f"**Lint after the build step: {result}**\n**What happened:**\n" + "\n".join(lines) + f"\n{need}"
    with disk.locked(g / ".inbox.lock"):
        with open(g / "inbox.jsonl", "a") as fh:
            fh.write(json.dumps({"at": cards.now(), "from": "coordinator", "kind": "info", "text": text, "report": None, "by": "script"}, ensure_ascii=False) + "\n")
    disk.save(told_file, json.dumps(told, ensure_ascii=False))
    return " ".join(new)


# ---- lint rules: one JSON file of the user's rules, enforced by the linters the user installed ------------------
# Lint rules.json sits in the notepads folder (copied in once like a notepad). The app ships no linter: a rule names,
# per language, the linter and its own rule, and runs only where that linter is installed; a missing one only warns.

LINT_FILE = "Lint rules.json"
LINT_LANGS = {"javascript": JS, "python": {"py"}}
LINTERS = {"javascript": "eslint", "python": "ruff"}
LINT_LANGS_NAME = {"javascript": "JavaScript", "python": "Python"}
LINT_ID = re.compile(r"L\d+")
LINT_TIMEOUT = float(os.environ.get("SLOTH_LINT_TIMEOUT", "30"))
REPO_TIMEOUT = float(os.environ.get("SLOTH_LINT_REPO_TIMEOUT", "300"))
# A framework rule's scope: its language, and the package whose presence in the repository's dependencies turns it on
FRAMEWORKS = {"react": ("javascript", "react"), "vue": ("javascript", "vue"), "next": ("javascript", "next"),
              "django": ("python", "django"), "fastapi": ("python", "fastapi")}


def lint_problem(r):
    """What is wrong with one rule of Lint rules.json, in the user's words; None when it is whole."""
    if not isinstance(r, dict) or not isinstance(r.get("words"), str) or not r["words"].strip():
        return "a rule needs \"words\": the user's own words for it"
    enforce = r.get("enforce")
    if not isinstance(enforce, dict) or not enforce or not set(enforce) <= set(LINT_LANGS):
        return f"rule \"{r['words']}\" needs \"enforce\" with one or more of: {', '.join(LINT_LANGS)}"
    for lang, e in enforce.items():
        if not isinstance(e, dict) or e.get("linter") != LINTERS[lang]:
            return f"rule \"{r['words']}\", {lang}: \"linter\" is {LINTERS[lang]}"
        rule = e.get("rule")
        if not (isinstance(rule, str) and rule) and not (isinstance(rule, list) and rule and all(isinstance(x, str) and x for x in rule)):
            return f"rule \"{r['words']}\", {lang}: \"rule\" is the linter's rule name, or a list of them"
        if "options" in e and not isinstance(e["options"], list):
            return f"rule \"{r['words']}\", {lang}: \"options\" is a list, as the linter takes them after the severity"
        if "plugin" in e and not isinstance(e["plugin"], str):
            return f"rule \"{r['words']}\", {lang}: \"plugin\" is the npm package the rule comes from"
    scope = r.get("scope", "global")
    if scope != "global" and scope not in FRAMEWORKS:
        return f"rule \"{r['words']}\": \"scope\" is \"global\" or a framework: {', '.join(FRAMEWORKS)}"
    if scope != "global" and set(enforce) != {FRAMEWORKS[scope][0]}:
        return f"rule \"{r['words']}\": a {scope} rule is enforced for {FRAMEWORKS[scope][0]} only"
    return None


def lint_file():
    return folder() / LINT_FILE


def lint_rules():
    """(rules, problems) of Lint rules.json; a broken rule is left out and named, the others still run."""
    f = lint_file()
    if not f.exists():
        return [], []
    try:
        data = json.loads(f.read_text())
    except (OSError, ValueError) as e:
        return [], [f"{LINT_FILE} could not be read: {e}"]
    out, problems = [], []
    for r in data.get("rules") or [] if isinstance(data, dict) else []:
        bad = lint_problem(r) or (None if isinstance(r.get("id"), str) and LINT_ID.fullmatch(r["id"]) else "a rule needs an \"id\" like L1")
        (problems.append(f"{LINT_FILE}: {bad}") if bad else out.append({**r, "scope": r.get("scope", "global")}))
    return out, problems


def add_lint_rules(entries, approved, f=None):
    """Append rules (a lint-rule card's entry, or rules moved from a notepad) with the next free ids; returns the ids."""
    f = f or lint_file()
    data = json.loads(f.read_text()) if f.exists() else {"version": 1, "rules": []}
    ids = [int(r["id"][1:]) for r in data["rules"] if isinstance(r, dict) and LINT_ID.fullmatch(str(r.get("id")))]
    out = []
    for n, e in enumerate(entries, max(ids, default=0) + 1):
        out.append(f"L{n}")
        data["rules"].append({"id": f"L{n}", "words": e["words"], "scope": e.get("scope", "global"), "approved": approved, "enforce": e["enforce"]})
    disk.save(f, json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    return out


def add_lint_rule(entry, approved):
    return add_lint_rules([entry], approved)[0]


def frameworks(repo):
    """The frameworks a repository uses: its package.json dependencies, and the packages its pyproject.toml or
    requirements files name. shortcut: only the repository's top folder is read; read nested ones if monorepos need it."""
    root, deps = Path(repo), set()
    try:
        pkg = json.loads((root / "package.json").read_text())
        deps = {n for k in ("dependencies", "devDependencies", "peerDependencies") if isinstance(pkg.get(k), dict) for n in pkg[k]}
    except (OSError, ValueError, AttributeError):
        pass
    py = "\n".join(f.read_text(errors="replace") for f in [root / "pyproject.toml", *sorted(root.glob("requirements*.txt"))] if f.is_file())
    named = lambda name: re.search(rf"(?im)(?:^\s*|[\"']){re.escape(name)}(?![\w.-])", py)
    return {fw for fw, (lang, name) in FRAMEWORKS.items() if (name in deps if lang == "javascript" else named(name))}


def lint_lang(path):
    ext = Path(path).suffix[1:].lower()
    return next((k for k, exts in LINT_LANGS.items() if ext in exts), None)


def rules_for(repo, lang):
    """The lint rules that hold in this repository for one language: every global one, and those of its frameworks."""
    on = {"global", *frameworks(repo)}
    return [r for r in lint_rules()[0] if lang in r["enforce"] and r["scope"] in on]


def rule_names(e):
    return e["rule"] if isinstance(e["rule"], list) else [e["rule"]]


def installed(repo, rel):
    """The nearest node_modules/<rel> from the repository up (how Node finds a package); None when there is none."""
    for d in (Path(repo).resolve(), *Path(repo).resolve().parents):
        if (d / "node_modules" / rel).exists():
            return d / "node_modules" / rel
    return None


def eslint_config(repo, entries):
    """An ESLint flat config with only these rules on, written in the app's settings folder, never in the repository.
    Its packages load from the repository's own node_modules (createRequire), where the user installed them."""
    plugins = {n.rsplit("/", 1)[0]: e["plugin"] for e in entries if e.get("plugin") for n in rule_names(e) if "/" in n}
    rules_on = {n: ["error", *e.get("options", [])] for e in entries for n in rule_names(e)}
    body = (f'import {{ createRequire }} from "node:module";\n'
            f'const require = createRequire({json.dumps(str(Path(repo).resolve() / "package.json"))});\n'
            'const load = (n) => { const m = require(n); return m.default ?? m; };\n'
            'let parser; try { parser = load("@typescript-eslint/parser"); } catch { parser = undefined; }\n'
            'export default [{\n  files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],\n'
            '  languageOptions: { ...(parser ? { parser } : {}), parserOptions: { ecmaFeatures: { jsx: true } } },\n'
            f'  plugins: {{ {", ".join(f"{json.dumps(ns)}: load({json.dumps(pkg)})" for ns, pkg in sorted(plugins.items()))} }},\n'
            f'  rules: {json.dumps(rules_on)},\n}}];\n')
    d = SET.notepads_dir().parent / "lint"
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"eslint-{hashlib.sha1(body.encode()).hexdigest()[:12]}.config.mjs"
    if not f.exists():
        disk.save(f, body)
    return f


def lint_command(repo, lang, rules, typescript):
    """(the linter's command before its file arguments, None), or (None, what is missing and the command that installs it)."""
    ids = ", ".join(r["id"] for r in rules)
    if lang == "python":
        exe = shutil.which("ruff") or next((str(p) for p in [Path(repo) / ".venv/bin/ruff"] if p.exists()), None)
        if not exe:
            return None, f"Ruff is not installed, so lint rules {ids} are not checked. Install it with `pipx install ruff`."
        names = sorted({n for r in rules for n in rule_names(r["enforce"][lang])})
        return [exe, "check", "--isolated", "--output-format", "json", "--select", ",".join(names)], None
    exe = installed(repo, ".bin/eslint") or shutil.which("eslint")
    need = [p for p in sorted({r["enforce"][lang].get("plugin") for r in rules} - {None}) if not installed(repo, p)]
    if typescript and not installed(repo, "@typescript-eslint/parser"):
        need.append("@typescript-eslint/parser")
    if not exe or need:
        pkgs = " ".join((["eslint"] if not exe else []) + need)
        return None, (f"{pkgs} {'is' if len(pkgs.split()) == 1 else 'are'} not installed for {Path(repo).name}, so lint rules {ids} are not "
                      f"checked there. Install it in {repo} with `npm install --save-dev {pkgs}`.")
    return [str(exe), "--config", str(eslint_config(repo, [r["enforce"][lang] for r in rules])), "--format", "json"], None


def run_linter(cmd, text, repo, timeout=LINT_TIMEOUT):
    try:
        r = subprocess.run(cmd, input=text, cwd=repo, capture_output=True, text=True, timeout=timeout)
        if r.returncode > 1:  # 0 clean, 1 findings; more is the linter failing (a bad config, a plugin that does not load)
            return [], f"{Path(cmd[0]).name} failed: {(r.stderr.strip().splitlines() or ['no message'])[-1][:200]}"
        return json.loads(r.stdout or "[]"), None
    except subprocess.TimeoutExpired:
        return [], f"{Path(cmd[0]).name} took over {timeout:.0f} s"
    except (OSError, ValueError) as e:
        return [], f"{Path(cmd[0]).name} gave no readable answer ({str(e)[:120]})"


def hits(lang, out):
    """[(file, linter rule, first line, last line, message)] of a linter's JSON answer."""
    if lang == "python":
        return [(x.get("filename"), x.get("code"), (x.get("location") or {}).get("row"), (x.get("end_location") or {}).get("row"), x.get("message", ""))
                for x in out if isinstance(x, dict)]
    return [(f.get("filePath"), m.get("ruleId"), m.get("line"), m.get("endLine"), m.get("message", ""))
            for f in out if isinstance(f, dict) for m in f.get("messages") or []]


def lint_finding(by, path, lines, code, a, b, what):
    """One linter hit in code_findings' form; None when no lint rule names its linter rule."""
    r = by.get(code)
    if not r or not isinstance(a, int):
        return None
    b = b if isinstance(b, int) and b >= a else a
    return {"rule": r["id"], "words": r["words"], "notepad": LINT_FILE, "path": path, "lines": [a, b], "text": "\n".join(lines[a - 1:b]), "what": f"{code}: {what}"}


def by_name(rules, lang):
    return {n: r for r in rules for n in rule_names(r["enforce"][lang])}


def lint_findings(repo, path, old, new):
    """(findings, missing): what the added lines break of the lint rules that hold in this repository, by the linter
    installed for this file's language, in code_findings' form; and why they could not be checked (only a warning)."""
    lang = lint_lang(path)
    rules = rules_for(repo, lang) if lang and "\0" not in new else []
    if not rules:
        return [], []
    cmd, why = lint_command(repo, lang, rules, Path(path).suffix in (".ts", ".tsx"))
    if why:
        return [], [why]
    stdin = ["--stdin-filename", path, "-"] if lang == "python" else ["--stdin", "--stdin-filename", path]
    out, err = run_linter(cmd + stdin, new, repo)
    c, by = Change(path, old, new), by_name(rules, lang)
    found = [lint_finding(by, path, c.new, code, a, b, what) for _, code, a, b, what in hits(lang, out) if a in c.added]
    return [f for f in found if f], [f"lint rules were not checked for {path}: {err}"] if err else []


def tracked(repo):
    done = subprocess.run(["git", "-C", str(repo), "ls-files", "-z", "--cached", "--others", "--exclude-standard"], capture_output=True, text=True)
    return [p for p in done.stdout.split("\0") if p and (Path(repo) / p).is_file()]


def lint_repo(repo):
    """Every lint rule that holds in a repository, over all its files (git's tracked and new ones, never ignored ones):
    {repo, files, rules, findings, missing}."""
    repo, files, found, missing, ran = str(Path(repo).resolve()), tracked(repo), [], [], []
    for lang, exts in LINT_LANGS.items():
        mine = [p for p in files if Path(p).suffix[1:].lower() in exts]
        rules = rules_for(repo, lang) if mine else []
        if not rules:
            continue
        cmd, why = lint_command(repo, lang, rules, any(Path(p).suffix in (".ts", ".tsx") for p in mine))
        if why:
            missing.append(why)
            continue
        ran += [r["id"] for r in rules]
        by = by_name(rules, lang)
        for i in range(0, len(mine), 400):  # a long list of files goes in parts: a command line has a length limit
            out, err = run_linter(cmd + mine[i:i + 400], "", repo, REPO_TIMEOUT)
            if err:
                missing.append(f"lint rules were not checked for part of {Path(repo).name}: {err}")
            for file, code, a, b, what in hits(lang, out):
                path = os.path.relpath(Path(repo, file or ""), repo)
                text = Path(repo, path).read_text(errors="replace").splitlines() if (Path(repo) / path).is_file() else []
                f = lint_finding(by, path, text, code, a, b, what)
                found += [f] if f else []
    return {"repo": repo, "files": len(files), "rules": sorted(set(ran), key=lambda x: int(x[1:])), "findings": found, "missing": missing}


def repo_check(g, only=None):
    """Check whole repo: every lint rule that holds, over each task repository (or the one named), not only changed
    lines; the answer is kept as lint-repo.json in the group folder, where the Rules page reads the last one."""
    repos = [f for f in cards.folders(g) if (Path(f) / ".git").exists() and only in (None, "", Path(f).name)]
    out = {"at": cards.now(), "repos": [{**lint_repo(r), "folder": os.path.relpath(r, cards.folders(g)[0])} for r in repos]}
    if repos:
        disk.save(g / "lint-repo.json", json.dumps(out, ensure_ascii=False))
    return out


# what lint_command says is missing: the rules waiting, and the command that installs it (in that folder, when named)
MISSING = re.compile(r"^(?P<what>.*?),? so lint rules (?P<ids>.+?) are not checked(?: there)?\. Install it(?: in (?P<where>.+?))? with `(?P<cmd>[^`]+)`\.$")


def lint_report(g):
    """The last whole repo check as the user's report notepad: what was checked (each repository's branch and last
    commit), then what is missing to check it all, with the command that installs it, then the findings, file:line."""
    check = cards.load(g / "lint-repo.json", {})
    when = datetime.fromisoformat(check.get("at", disk.now()).replace("Z", "+00:00")).astimezone()

    def git(repo, *a):
        return subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True).stdout.strip()
    out = [f"# Lint check, {when:%Y-%m-%d %H:%M}", "", "## Checked", "", f"Ran {when:%Y-%m-%d at %H:%M}.", ""]
    for r in check.get("repos", []):
        repo, name = r["repo"], Path(r["repo"]).name
        last = git(repo, "log", "-1", "--format=%h %s (%cs)") or "no commit yet"
        dirty = ", plus uncommitted changes" if git(repo, "status", "--porcelain") else ""
        out.append(f"- **{name}** in `{r.get('folder') or repo}`: branch `{git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')}`, last commit {last}{dirty}")
    out += ["", "## Missing", ""]
    missing = [(Path(r["repo"]).name, m) for r in check.get("repos", []) for m in r["missing"]]
    for name, m in missing:
        hit = MISSING.match(m)
        out += [f"### {name}", ""]
        out += ([f"{hit['what']}. Lint rules {hit['ids']} wait on it.", "", f"Install it in `{hit['where']}`:" if hit["where"] else "Install it:",
                 "", "```sh", hit["cmd"], "```", ""] if hit else [m, ""])
    if not missing:
        out += ["Nothing: every linter and plugin the rules need is installed.", ""]
    out += ["## Findings", ""]
    for r in check.get("repos", []):
        out += [f"### {Path(r['repo']).name}", ""] + ([f"- `{f['path']}:{f['lines'][0]}` {f['rule']} {f['what']}" for f in r["findings"]] or ["No findings."]) + [""]
    return {"name": f"lint-check-repo-{when:%Y-%m-%d-%H%M}", "text": "\n".join(out)}


# ---- plans: when a plan or approach card is issued -------------------------------------------------------------

def strings(v, at):
    if isinstance(v, str):
        yield at, v
    elif isinstance(v, dict):
        for k, x in v.items():
            yield from strings(x, f"{at}.{k}")
    elif isinstance(v, list):
        for i, x in enumerate(v, 1):
            yield from strings(x, f"{at}[{i}]")


def plan_problems(spec):
    """What a plan (implement) or approach card breaks of the plan rules; [] for other cards."""
    kind, e = spec.get("kind"), spec.get("exact") or {}
    if kind not in ("approach", "implement"):
        return []
    out = []
    for r in load()[0]:
        head = f'{r["id"]} "{r["words"]}" ({r["notepad"]})'
        if r["check"] == "effort-reason" and kind == "approach":
            if not re.match(r"\s*[SML]\s*:\s*\S", str(e.get("effort") or "")):
                out.append(f'{head}: "exact.effort" is "{e.get("effort")}"; write it as "S, M or L: why" (M: two files and one migration).')
            if not re.match(r"\s*[^:\s][^:]*:\s*\S", str(e.get("blast_radius") or "")):
                out.append(f'{head}: "exact.blast_radius" is "{e.get("blast_radius")}"; write it as "who: what" (the reminders screen: its send time moves).')
        elif r["check"] == "plan-pattern":
            out += [f'{head}: "{at}" has "{m[0]}".' for at, s in strings(e, "exact") for m in [re.search(r["args"][0], s)] if m]
    return out


NOTES_PROMPT = """You read one card the user is about to approve (a plan, or the approach for one point of it) against the user's own guidelines, before any work starts.
You get the card (JSON) and the guidelines (the user's notepads). List every place the card breaks a guideline, however small. Judge only what the card says. A guideline line that starts with an id (P4, C7) is named by that id, else by its notepad's name.
Answer with JSON only, no prose: {"verdict": "match" or "mismatch", "items": [{"kind": "rule", "rule": "the id or the notepad's name", "what": "one plain line", "evidence": "the step or field it concerns"}]}. The verdict is match only when items is empty."""
NOTES_TIMEOUT = 90  # seconds a model gets: the coordinator's command waits for the notes


def plan_notes(g, cid, version):
    """Two models read the card against the notepads; saved as cards/<id>.v<version>.rules.json for the window. Never refuses."""
    import deviation
    card = json.loads((g / "cards" / f"{cid}.v{version}.json").read_text())
    text = (f"The card:\n{json.dumps({k: card.get(k) for k in ('kind', 'title', 'why', 'exact')}, indent=1, ensure_ascii=False)}\n\n"
            f"The user's guidelines:\n{guidelines()}")
    with ThreadPoolExecutor(len(deviation.MODELS)) as pool:
        models = dict(zip(deviation.MODELS, pool.map(lambda m: deviation.ask_model(m, text, NOTES_PROMPT, min(NOTES_TIMEOUT, deviation.TIMEOUT)), deviation.MODELS)))
    out = {"card": cid, "version": version, "at": cards.now(), "items": [i for a in models.values() for i in a["items"]],
           "models": {m: {k: v for k, v in a.items() if k != "items"} for m, a in models.items()}}
    deviation.save(g / "cards" / f"{cid}.v{version}.rules.json", out)
    return out


# ---- the window's commands -------------------------------------------------------------------------------------

def save(name, text, fmt=None):
    """Write a notepad: {saved, file, added} or {problems}. A new rule line gets the next free id (C for code, P for plans)."""
    if not NAME.fullmatch(name or ""):
        return {"problems": ["A notepad's name is 1 to 80 letters, digits, spaces and . , ( ) ' & + -, starting with a letter or digit."]}
    pads = notepads()
    old = next((p for p in pads if p["name"] == name), None)
    fmt = fmt or (old["format"] if old else "md")
    if fmt not in FORMATS:
        return {"problems": [f"A notepad is md or html, not {fmt}."]}
    if old and old["format"] != fmt:
        return {"problems": [f"{name} is a .{old['format']} notepad; it stays one."]}
    others = [(p["name"], p["format"], text_of(p)) for p in pads if p["name"] != name]
    first = lambda t: [w[0] for w in (BULLET.sub("", line).split(maxsplit=1) for line in t.splitlines()) if w and RULE_ID.fullmatch(w[0])]
    used = [rid for _, _, t in others for rid in first(t)] + first(text)  # judged lines' ids too: C7 stays C7's
    lines, added = text.splitlines(keepends=True), []
    for n, rid, _, tag in tagged(text, fmt):
        try:
            check = parse_tag(tag)[0]
        except ValueError:
            continue
        if rid is None and fmt == "md":
            letter = "C" if CHECKERS[check][0] == "code" else "P"
            new = letter + str(max([int(u[1:]) for u in used if u[:1] == letter and u[1:].isdigit()] or [0]) + 1)
            used.append(new)
            added.append(new)
            raw = lines[n - 1]
            m = BULLET.match(raw)
            at = m.end() if m else len(raw) - len(raw.lstrip())
            lines[n - 1] = f"{raw[:at]}{new} {raw[at:]}"
    text = "".join(lines)
    problems = parse(others + [(name, fmt, text)])[1]
    problems = [p for p in problems if p.startswith(f"{name}, line ")]
    if problems:
        return {"problems": problems}
    f = folder() / f"{name}.{fmt}"
    if f.exists():
        shutil.copy2(f, f"{f}.prev")
    disk.save(f, text)
    return {"saved": name, "file": str(f), "added": added}


def table(rules):
    return [{k: r[k] for k in ("id", "notepad", "line", "words", "check", "args", "langs", "target", "when")} for r in rules]


def main(argv):
    cmd = argv[0] if argv else ""
    if cmd == "notepads":
        rules = load()[0]
        out = [{**p, "rules": sum(r["notepad"] == p["name"] for r in rules)} for p in notepads()]
    elif cmd == "names":
        print(", ".join(p["name"] for p in notepads()) or "none")
        return 0
    elif cmd == "read" and len(argv) == 2:
        pad = next((p for p in notepads() if p["name"] == argv[1]), None)
        if pad is None:
            print(json.dumps({"problems": [f"There is no notepad {argv[1]}."]}))
            return 1
        out = {**pad, "text": text_of(pad)}
    elif cmd == "check" and len(argv) == 2:
        text = sys.stdin.read()
        pad = next((p for p in notepads() if p["name"] == argv[1]), None)
        rules, problems = parse([(p["name"], p["format"], text_of(p)) for p in notepads() if p["name"] != argv[1]]
                                + [(argv[1], pad["format"] if pad else "md", text)])
        out = {"rules": table([r for r in rules if r["notepad"] == argv[1]]), "problems": [p for p in problems if p.startswith(f"{argv[1]}, line ")]}
    elif cmd == "save" and len(argv) in (2, 4) and (len(argv) == 2 or argv[2] == "--format"):
        out = save(argv[1], sys.stdin.read(), argv[3] if len(argv) == 4 else None)
    elif cmd == "show":
        rules, problems = load()
        lint, lint_bad = lint_rules()
        out = {"folder": str(folder()), "rules": table(rules), "problems": problems,
               "checkers": [{"name": k, "target": t, "argument": a, "reads": sorted(f) if f is not None else "any file"} for k, (t, a, _, f) in CHECKERS.items()],
               "lint": {"file": str(lint_file()), "rules": lint, "problems": lint_bad}}
    elif cmd == "lint-repo" and len(argv) in (2, 3):
        out = repo_check(Path(argv[1]).resolve(), argv[2] if len(argv) == 3 else None)
    elif cmd == "lint-report" and len(argv) == 2:
        out = lint_report(Path(argv[1]).resolve())
    elif cmd == "lint" and len(argv) == 3:
        found, missing = lint_findings(argv[1], argv[2], "", sys.stdin.read())
        out = {"findings": found, "missing": missing}
    elif cmd == "notes" and len(argv) == 4:
        out = plan_notes(Path(argv[1]).resolve(), argv[2], int(argv[3]))
    else:
        print(__doc__, file=sys.stderr)
        return 2
    print(json.dumps(out, ensure_ascii=False))
    return 1 if isinstance(out, dict) and out.get("problems") and cmd in ("save", "read") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
