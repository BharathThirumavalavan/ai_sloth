#!/usr/bin/env python3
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
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards
import disk
import lint_adapter
import settings as SET
import steps
import system

HELP = """The user's global notepads (ai_sloth): guidelines for every task and every session, and the rules checked in them.

A notepad is one Markdown (.md) or HTML (.html) file in <settings folder>/notepads/ (settings.notepads_dir), named for
its file and listed A to Z. The first run copies in the shipped ones (skill/notepads/) when that folder is missing.
Sessions read them with the notepad tool's guidelines and never write them (cards.kept). Any line that ends in a
`check: [block] <checker> [args] [langs]` tag is also a machine rule; its first word is its id:
    - C1 A comment is one line at most. `check: comment-lines 1`
Every rule Warns: the edit or card goes through and the session tells the user, grouped by rule. A rule the user set to
Blocks (the word block in its tag, "level": "block" in Lint rules.json, or the Rules page) refuses an edit that breaks it
(cards.py gate) or a Code change approval card (cards.py new). A waiver card the user approved, for one rule ("false alarm"
or "no way around it"), lets its exact texts through (approach/extra.json, kind "rule").
steps.json in the same folder names the steps each guideline goes to ({"version": 1, "guidelines": {name: [step ids]}});
a guideline it does not list goes to every step. A session and the change review (step "review") get only theirs.

  rules.py notepads                         every notepad, A to Z (JSON)
  rules.py names [step]                     their names on one line, for a session's prompt (only that step's, given one)
  rules.py read <name>                      one notepad: its name, format and text (JSON)
  rules.py check <name>                     the text on stdin as it would be saved: its rules and problems, nothing written (JSON)
  rules.py save <name> [--format md|html]   the text on stdin: checked, ids added to new rules, written; the old copy kept as <file>.prev
  rules.py show                             every machine rule, the problems and the checkers (JSON)
  rules.py level <id> block|warn            set one rule (C5, L8) to Blocks or Warns, in its notepad line or Lint rules.json
  rules.py lint <repo> <path>               the text on stdin against Lint rules.json, by the installed linter (JSON:
                                            findings, and what could not be checked: a missing linter only warns)
  rules.py lint-repo <group> [repo]         every lint rule that holds, over each whole task repository (or the one
                                            named); kept as <group>/lint-repo.json (JSON)
  rules.py lint-report <group>              the last lint-repo as a Markdown report, with the name of its notepad (JSON)
  rules.py baseline <group>                 when the task folder is made: the three lint sets (lint_adapter), kept as
                                            <group>/build-baseline.json"""
TEMPLATES = Path(__file__).resolve().parents[1] / "notepads"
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



def folder():
    d = SET.notepads_dir()
    if not d.exists():
        d.parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix=".notepads-", dir=d.parent))
        shutil.copytree(TEMPLATES, tmp, dirs_exist_ok=True)
        try:
            tmp.rename(d)
        except OSError:
            shutil.rmtree(tmp, ignore_errors=True)
    mark = d / ".shipped"
    offered = set(mark.read_text(encoding="utf-8").splitlines()) if mark.exists() else set(FIRST_SHIPPED)
    new = [t for t in sorted(TEMPLATES.iterdir()) if t.name not in offered]
    if new:
        for t in new:
            if not (d / t.name).exists():
                shutil.copy2(t, d / t.name)
        mark.write_text("".join(f"{n}\n" for n in sorted(offered | {t.name for t in new})), encoding="utf-8", newline="\n")
    if (d / FOLDED).exists():
        with disk.locked(d / ".lock"):
            fold_lint_guidelines(d)
    return d


FOLDED = "Lint guidelines.md"
FOLDED_INTRO = {"# Lint guidelines", "The lint rules every session's code must pass, in every task and repository. Each line ends in a `check:` tag, so it is",
                "checked by machine before each edit and again after each build step. An edit that breaks one is refused."}
CODE_INTRO = ("these lines. The machine-checked rules are in Lint guidelines.",
              "these lines. The machine-checked rules are in Lint rules (the Rules page) and in the lines below that end in a `check:` tag.")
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
    reads, wanted = CHECKERS[check][3], set(langs or LANGS)
    enforce = {lang: {"linter": LINTERS[lang], **make(args)} for lang, make in MOVES.get(check, {}).items() if LINT_LANGS[lang] & wanted}
    left = (JS | {"py"}) & wanted & (reads if reads is not None else set(LANGS)) - {e for lang in enforce for e in LINT_LANGS[lang]}
    return enforce, sorted(left)


def fold_lint_guidelines(d):
    old = d / FOLDED
    if not old.exists():
        return
    text, entries, kept = old.read_text(encoding="utf-8", errors="replace"), [], []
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
        data = json.loads(lint.read_text(encoding="utf-8")) if lint.exists() else {"version": 1, "rules": []}
        have = [r for r in data["rules"] if isinstance(r, dict)]
    except (OSError, ValueError, KeyError, TypeError):
        return
    shipped = {r["id"]: r for r in json.loads((TEMPLATES / LINT_FILE).read_text(encoding="utf-8"))["rules"]}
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
        was = (code.read_text(encoding="utf-8") if code.exists() else "# Code guidelines\n").replace(*CODE_INTRO)
        disk.save(code, was.rstrip("\n") + "\n\n## Moved from Lint guidelines\n\nLint guidelines is part of Lint rules now (the Rules page). These "
                  "lines have no\nlinter rule for the files their tag names, so they stay here and are still checked there by machine.\n\n" + body + "\n")
    old.rename(d / f"{FOLDED}.moved")


def notepads():
    found = [{"name": f.stem, "format": f.suffix[1:], "file": str(f)} for f in folder().iterdir()
             if f.is_file() and not f.name.startswith(".") and f.suffix[1:] in FORMATS]
    return sorted(found, key=lambda n: (n["name"].casefold(), n["name"]))


def text_of(pad):
    return Path(pad["file"]).read_text(encoding="utf-8", errors="replace")


def tagged(text, fmt):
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



class Change:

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
    try:
        tree = ast.parse("\n".join(lines))
    except (SyntaxError, ValueError):
        return {}
    return {n: lines[n - 1].strip() for x in ast.walk(tree) if isinstance(x, ast.Expr) and isinstance(x.value, ast.Constant)
            and isinstance(x.value.value, str) for n in range(x.lineno, x.end_lineno + 1)}


def runs(numbers):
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
            fix = f"make it {limit} line{'s' if limit > 1 else ''} or remove it" if limit else "remove it: names carry the meaning"
            out.append((a, b, "\n".join(c.new[a - 1:b]), f"a {size}-line comment; {fix}"))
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
WHEN = {"code": ["before each edit"], "plan": ["when a Code change approval card is issued"]}
LEVELS = ("block", "warn")


def tag_level(tag):
    return "block" if tag.split(maxsplit=1)[:1] == ["block"] else "warn"


def parse_tag(tag):
    try:
        words = shlex.split(tag)
    except ValueError:
        raise ValueError("its tag has a quote that never closes")
    if words[:1] and words[0] in LEVELS:
        words = words[1:]
    if not words or words[0] not in CHECKERS:
        raise ValueError(f'"{words[0] if words else ""}" is not a checker; the checkers are {", ".join(CHECKERS)}')
    name, rest = words[0], words[1:]
    target, takes, _, reads = CHECKERS[name]
    args = []
    if takes == "number":
        least = 0 if name == "comment-lines" else 1
        if not rest or not rest[0].isdigit() or int(rest[0]) < least:
            raise ValueError(f"{name} needs a whole number of {least} or more, as in `check: {name} 60`")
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
                              "target": CHECKERS[check][0], "when": WHEN[CHECKERS[check][0]], "level": tag_level(tag)})
    return rules, problems


def load():
    return parse([(p["name"], p["format"], text_of(p)) for p in notepads()])


def guidelines(step=None):
    return "\n\n".join(f"### {p['name']}\n{text_of(p)}" for p in for_step(step) if p["name"] != "Session rules")


MAP_SHAPE = {"type": "object", "required": ["version", "guidelines"], "properties": {
    "version": {"type": "integer", "enum": [1]},
    "guidelines": {"type": "object", "additionalProperties": {"type": "array", "items": {"type": "string"}, "minItems": 1}}}}


def map_file():
    return SET.notepads_dir() / "steps.json"


def step_map():
    if not map_file().exists():
        return {}, []
    got, why = steps.read(map_file())
    bad = [why] if why else steps.validate(MAP_SHAPE, got)
    return ({}, [f"steps.json in the guidelines folder: {x}" for x in bad]) if bad else (got["guidelines"], [])


def for_step(step=None):
    m = step_map()[0]
    return [p for p in notepads() if step is None or step in m.get(p["name"], [step])]


def change_map(edit):
    d = folder()
    with disk.locked(d / ".lock"):
        m, bad = step_map()
        out = {"version": 1, "guidelines": {k: v for k, v in edit(m).items() if v}}
        bad = bad or steps.validate(MAP_SHAPE, out)
        if not bad:
            disk.save(map_file(), json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    return bad


def map_steps(name, ids):
    return change_map(lambda m: {**m, name: list(dict.fromkeys(ids))})


def map_rename(name, to):
    return change_map(lambda m: {(to if k == name else k): v for k, v in m.items()})


def map_drop_step(sid):
    return change_map(lambda m: {k: [i for i in v if i != sid] for k, v in m.items()})



def reads(r, ext):
    files, langs = CHECKERS[r["check"]][3], r["langs"]
    return r["target"] == "code" and (files is None or ext in files) and (langs is None or ext in langs)


def code_findings(path, old, new, rules):
    if "\0" in new:
        return []
    path, out = system.shell_path(path), []
    c = Change(path, old, new)
    for r in rules:
        if reads(r, c.ext):
            out += [{"rule": r["id"], "words": r["words"], "notepad": r["notepad"], "path": path, "lines": [a, b], "text": text, "what": what,
                     "level": r["level"]} for a, b, text, what in CHECKERS[r["check"]][2](c, r)]
    return out


LINT_FILE = "Lint rules.json"
LINT_LANGS = {"javascript": JS, "python": {"py"}}
LINTERS = {"javascript": "eslint", "python": "ruff"}
REPO_ESLINT, REPO_RUFF = (".bin/eslint.cmd", ".venv/Scripts/ruff.exe") if system.WINDOWS else (".bin/eslint", ".venv/bin/ruff")
# Windows takes a command line of 32767 characters at most.
FILES_AT_ONCE = 50 if system.WINDOWS else 400
LINT_LEVELS = (*LEVELS, "off")
LINT_ID = re.compile(r"L\d+")
LINT_TIMEOUT = float(os.environ.get("SLOTH_LINT_TIMEOUT", "30"))
REPO_TIMEOUT = float(os.environ.get("SLOTH_LINT_REPO_TIMEOUT", "300"))
FRAMEWORKS = {"react": ("javascript", "react"), "vue": ("javascript", "vue"), "next": ("javascript", "next"),
              "django": ("python", "django"), "fastapi": ("python", "fastapi")}


def lint_problem(r):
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
    if r.get("level", "warn") not in LINT_LEVELS:
        return f"rule \"{r['words']}\": \"level\" is \"block\", \"warn\" or \"off\""
    scope = r.get("scope", "global")
    if scope != "global" and scope not in FRAMEWORKS:
        return f"rule \"{r['words']}\": \"scope\" is \"global\" or a framework: {', '.join(FRAMEWORKS)}"
    if scope != "global" and set(enforce) != {FRAMEWORKS[scope][0]}:
        return f"rule \"{r['words']}\": a {scope} rule is enforced for {FRAMEWORKS[scope][0]} only"
    return None


def lint_file():
    return folder() / LINT_FILE


def lint_rules():
    f = lint_file()
    if not f.exists():
        return [], []
    try:
        data = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [], [f"{LINT_FILE} could not be read: {e}"]
    out, problems = [], []
    for r in data.get("rules") or [] if isinstance(data, dict) else []:
        bad = lint_problem(r) or (None if isinstance(r.get("id"), str) and LINT_ID.fullmatch(r["id"]) else "a rule needs an \"id\" like L1")
        (problems.append(f"{LINT_FILE}: {bad}") if bad else out.append({**r, "scope": r.get("scope", "global"), "level": r.get("level", "warn")}))
    return out, problems


def add_lint_rules(entries, approved, f=None):
    f = f or lint_file()
    data = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {"version": 1, "rules": []}
    ids = [int(r["id"][1:]) for r in data["rules"] if isinstance(r, dict) and LINT_ID.fullmatch(str(r.get("id")))]
    out = []
    for n, e in enumerate(entries, max(ids, default=0) + 1):
        out.append(f"L{n}")
        data["rules"].append({"id": f"L{n}", "words": e["words"], "scope": e.get("scope", "global"), "approved": approved, "enforce": e["enforce"],
                              **({"level": e["level"]} if "level" in e else {})})
    disk.save(f, json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    return out


def add_lint_rule(entry, approved):
    return add_lint_rules([entry], approved)[0]


def change_lint_rule(rid: str, edit: Callable) -> dict | None:
    f = lint_file()
    with disk.locked(f.parent / ".lock"):
        data = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {"rules": []}
        at = next((i for i, r in enumerate(data.get("rules") or []) if isinstance(r, dict) and r.get("id") == rid), None)
        if at is None:
            return {"problems": [f"There is no lint rule {rid}."]}
        new = edit(data["rules"][at])
        data["rules"][at:at + 1] = [new] if new else []
        shutil.copy2(f, f"{f}.prev")
        disk.save(f, json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    return None


def frameworks(repo):
    root, deps = Path(repo), set()
    try:
        pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
        deps = {n for k in ("dependencies", "devDependencies", "peerDependencies") if isinstance(pkg.get(k), dict) for n in pkg[k]}
    except (OSError, ValueError, AttributeError):
        pass
    py = "\n".join(f.read_text(encoding="utf-8", errors="replace") for f in [root / "pyproject.toml", *sorted(root.glob("requirements*.txt"))] if f.is_file())
    named = lambda name: re.search(rf"(?im)(?:^\s*|[\"']){re.escape(name)}(?![\w.-])", py)
    return {fw for fw, (lang, name) in FRAMEWORKS.items() if (name in deps if lang == "javascript" else named(name))}


def lint_lang(path):
    ext = Path(path).suffix[1:].lower()
    return next((k for k, exts in LINT_LANGS.items() if ext in exts), None)


def typescript(repo, paths):
    return (Path(repo) / "tsconfig.json").is_file() or any(Path(p).suffix in (".ts", ".tsx") for p in paths)


def rules_for(repo, lang, ts=True):
    on = {"global", *frameworks(repo)}
    fits = lambda e: ts or not str(e.get("plugin") or "").startswith("@typescript-eslint/")
    return [r for r in lint_rules()[0] if r["level"] != "off" and lang in r["enforce"] and r["scope"] in on and fits(r["enforce"][lang])]


def rule_names(e):
    return e["rule"] if isinstance(e["rule"], list) else [e["rule"]]


def installed(repo, rel):
    for d in (Path(repo).resolve(), *Path(repo).resolve().parents):
        if (d / "node_modules" / rel).exists():
            return d / "node_modules" / rel
    return None


def eslint_config(repo, entries):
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


def not_installed(linters, repo, fully=False):
    one, names = len(linters) == 1, " and ".join([", ".join(linters[:-1]), linters[-1]] if len(linters) > 1 else linters)
    return (f"{names} {'isn' if one else 'aren'}'t installed, so {Path(repo).name} wasn't {'fully ' if fully else ''}checked. "
            f"Install {'it' if one else 'them'} to check this repository.")


def without_cmd(program: Path | str) -> list[str] | None:
    file = Path(program)
    if not system.WINDOWS or file.suffix.lower() not in (".cmd", ".bat"):
        return [str(program)]
    # cmd.exe runs what follows an & in a file name, so npm's .cmd is passed over for the JavaScript it starts.
    package = (file.parent.parent if file.parent.name == ".bin" else file.parent / "node_modules") / file.stem
    try:
        entry = json.loads((package / "package.json").read_text(encoding="utf-8")).get("bin")
    except (OSError, ValueError):
        return None
    entry = entry.get(file.stem) if isinstance(entry, dict) else entry
    node = shutil.which("node.exe", path=str(file.parent)) or shutil.which("node.exe")
    return [node, str(package / entry)] if node and entry else None


def only_cmd(linter: str, program: Path | str, repo: Path | str) -> str:
    return (f"{linter} is here only as {Path(program).name}, which can't be given file names safely, so {Path(repo).name} wasn't checked. "
            f"Install {linter} as a program of its own, or with npm and Node.js, to check this repository.")


def lint_command(repo, lang, rules, typescript):
    if lang == "python":
        exe = shutil.which("ruff") or next((str(p) for p in [Path(repo) / REPO_RUFF] if p.exists()), None)
        if not exe:
            return None, not_installed(["Ruff"], repo)
        start = without_cmd(exe)
        if not start:
            return None, only_cmd("Ruff", exe, repo)
        names = sorted({n for r in rules for n in rule_names(r["enforce"][lang])})
        return [*start, "check", "--isolated", "--output-format", "json", "--select", ",".join(names)], None
    exe = installed(repo, REPO_ESLINT) or shutil.which("eslint")
    need = [p for p in sorted({r["enforce"][lang].get("plugin") for r in rules} - {None}) if not installed(repo, p)]
    if typescript and not installed(repo, "@typescript-eslint/parser"):
        need.append("@typescript-eslint/parser")
    if not exe or need:
        return None, not_installed((["eslint"] if not exe else []) + need, repo, fully=bool(exe))
    start = without_cmd(exe)
    if not start:
        return None, only_cmd("eslint", exe, repo)
    return [*start, "--config", str(eslint_config(repo, [r["enforce"][lang] for r in rules])), "--format", "json"], None


def run_linter(linter, cmd, text, repo, timeout=LINT_TIMEOUT):
    try:
        r = subprocess.run(cmd, input=text, cwd=repo, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout)
        if r.returncode > 1:
            return [], f"{linter} failed: {(r.stderr.strip().splitlines() or ['no message'])[-1][:200]}"
        return json.loads(r.stdout or "[]"), None
    except subprocess.TimeoutExpired:
        return [], f"{linter} took over {timeout:.0f} s"
    except (OSError, ValueError) as e:
        return [], f"{linter} gave no readable answer ({str(e)[:120]})"


def hits(lang, out):
    if lang == "python":
        return [(x.get("filename"), x.get("code"), (x.get("location") or {}).get("row"), (x.get("end_location") or {}).get("row"), x.get("message", ""))
                for x in out if isinstance(x, dict)]
    return [(f.get("filePath"), m.get("ruleId"), m.get("line"), m.get("endLine"), m.get("message", ""))
            for f in out if isinstance(f, dict) for m in f.get("messages") or []]


def lint_finding(by, path, lines, code, a, b, what):
    r = by.get(code)
    if not r or not isinstance(a, int):
        return None
    b = b if isinstance(b, int) and b >= a else a
    return {"rule": r["id"], "words": r["words"], "notepad": LINT_FILE, "path": path, "lines": [a, b], "text": "\n".join(lines[a - 1:b]), "what": f"{code}: {what}",
            "level": r["level"]}


def by_name(rules, lang):
    return {n: r for r in rules for n in rule_names(r["enforce"][lang])}


def lint_findings(repo, path, old, new):
    path, lang = system.shell_path(path), lint_lang(path)
    rules = rules_for(repo, lang, typescript(repo, [path])) if lang and "\0" not in new else []
    if not rules:
        return [], []
    cmd, why = lint_command(repo, lang, rules, Path(path).suffix in (".ts", ".tsx"))
    if why:
        return [], [why]
    stdin = ["--stdin-filename", path, "-"] if lang == "python" else ["--stdin", "--stdin-filename", path]
    out, err = run_linter(LINTERS[lang], cmd + stdin, new, repo)
    c, by = Change(path, old, new), by_name(rules, lang)
    found = [lint_finding(by, path, c.new, code, a, b, what) for _, code, a, b, what in hits(lang, out) if a in c.added]
    return [f for f in found if f], [f"lint rules were not checked for {path}: {err}"] if err else []


def tracked(repo):
    done = subprocess.run(["git", "-C", str(repo), "ls-files", "-z", "--cached", "--others", "--exclude-standard"], capture_output=True, encoding="utf-8")
    return [p for p in done.stdout.split("\0") if p and (Path(repo) / p).is_file()]


def lint_repo(repo):
    repo, files, found, missing, ran = system.shell_path(Path(repo).resolve()), tracked(repo), [], [], []
    for lang, exts in LINT_LANGS.items():
        mine = [p for p in files if Path(p).suffix[1:].lower() in exts]
        rules = rules_for(repo, lang, typescript(repo, mine)) if mine else []
        if not rules:
            continue
        cmd, why = lint_command(repo, lang, rules, any(Path(p).suffix in (".ts", ".tsx") for p in mine))
        if why:
            missing.append(why)
            continue
        ran += [r["id"] for r in rules]
        by = by_name(rules, lang)
        for i in range(0, len(mine), FILES_AT_ONCE):
            out, err = run_linter(LINTERS[lang], cmd + mine[i:i + FILES_AT_ONCE], "", repo, REPO_TIMEOUT)
            if err:
                missing.append(f"lint rules were not checked for part of {Path(repo).name}: {err}")
            for file, code, a, b, what in hits(lang, out):
                path = system.shell_path(os.path.relpath(Path(repo, file or ""), repo))
                text = Path(repo, path).read_text(encoding="utf-8", errors="replace").splitlines() if (Path(repo) / path).is_file() else []
                f = lint_finding(by, path, text, code, a, b, what)
                found += [f] if f else []
    return {"repo": repo, "files": len(files), "rules": sorted(set(ran), key=lambda x: int(x[1:])), "findings": found, "missing": missing}


def repo_check(g, only=None):
    repos = [f for f in cards.folders(g) if (Path(f) / ".git").exists() and only in (None, "", Path(f).name)]
    out = {"at": cards.now(), "repos": [{**lint_repo(r), "folder": system.shell_path(os.path.relpath(r, cards.folders(g)[0]))} for r in repos]}
    if repos:
        disk.save(g / "lint-repo.json", json.dumps(out, ensure_ascii=False))
    return out


def lint_report(g):
    check = cards.load(g / "lint-repo.json", {})
    when = datetime.fromisoformat(check.get("at", disk.now()).replace("Z", "+00:00")).astimezone()

    def git(repo, *a):
        return subprocess.run(["git", "-C", repo, *a], capture_output=True, encoding="utf-8").stdout.strip()
    out = [f"# Lint check, {when:%Y-%m-%d %H:%M}", "", "## Checked", "", f"Ran {when:%Y-%m-%d at %H:%M}.", ""]
    for r in check.get("repos", []):
        repo, name = r["repo"], Path(r["repo"]).name
        last = git(repo, "log", "-1", "--format=%h %s (%cs)") or "no commit yet"
        dirty = ", plus uncommitted changes" if git(repo, "status", "--porcelain") else ""
        out.append(f"- **{name}** in `{r.get('folder') or repo}`: branch `{git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')}`, last commit {last}{dirty}")
    out += ["", "## Missing", ""]
    missing = [(Path(r["repo"]).name, m) for r in check.get("repos", []) for m in r["missing"]]
    for name, m in missing:
        out += [f"### {name}", "", m, ""]
    if not missing:
        out += ["Nothing: every linter and plugin the rules need is installed.", ""]
    out += ["## Findings", ""]
    for r in check.get("repos", []):
        out += [f"### {Path(r['repo']).name}", ""] + ([f"- `{f['path']}:{f['lines'][0]}` {f['rule']} {f['what']}" for f in r["findings"]] or ["No findings."]) + [""]
    return {"name": f"lint-check-repo-{when:%Y-%m-%d-%H%M}", "text": "\n".join(out)}



APP_LINT = Path(__file__).resolve().parents[1] / "app" / "lint.json"
FINDING_LINE = re.compile(r"\b(error|warning)\b", re.I)
LINE_COL = re.compile(r"\(?\b\d+[:,]\d+\b\)?")


def repo_lint_command(repo):
    try:
        pkg = json.loads((Path(repo) / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pkg = {}
    deps = {n for k in ("dependencies", "devDependencies", "peerDependencies") if isinstance(pkg.get(k), dict) for n in pkg[k]}
    scripts = pkg.get("scripts") if isinstance(pkg.get("scripts"), dict) else {}
    for fw in cards.load(APP_LINT, {}).get("frameworks") or []:
        d = fw.get("detect") or {}
        if (d.get("file") and not (Path(repo) / d["file"]).is_file()) or (d.get("dependency") and d["dependency"] not in deps) \
                or (d.get("script") and d["script"] not in scripts):
            continue
        return fw["command"]
    return None


def output_keys(text):
    keys, head = set(), ""
    for line in text.splitlines():
        if FINDING_LINE.search(line):
            plain = " ".join(LINE_COL.sub("", line).split())
            keys.add(f"{head} | {plain}" if line[:1].isspace() else plain)
        elif line.strip() and not line[:1].isspace():
            head = line.strip()
    return sorted(keys)


def build_state(g):
    out = {}
    for repo in [f for f in cards.folders(g) if (Path(f) / ".git").exists()]:
        got = lint_adapter.run_sets(Path(repo))
        out[repo] = {"lint": lint_adapter.keys_by_set(got), "missing": got["missing"]}
    return out


def baseline_lint(was: dict) -> dict:
    lint = was.get("lint")
    return lint if isinstance(lint, dict) else {}


def baseline(g):
    kept = cards.load(g / "build-baseline.json", {}).get("repos") or {}
    out = {"at": cards.now(), "repos": {**build_state(g), **kept}}
    disk.save(g / "build-baseline.json", json.dumps(out, ensure_ascii=False))
    return out


def strings(v, at):
    if isinstance(v, str):
        yield at, v
    elif isinstance(v, dict):
        for k, x in v.items():
            yield from strings(x, f"{at}.{k}")
    elif isinstance(v, list):
        for i, x in enumerate(v, 1):
            yield from strings(x, f"{at}[{i}]")


def plan_findings(spec):
    kind, e = spec.get("kind"), spec.get("exact") or {}
    if kind != "implement":
        return [], []
    found = [(r["level"], f'{r["id"]} "{r["words"]}" ({r["notepad"]}): "{at}" has "{m[0]}".') for r in load()[0] if r["check"] == "plan-pattern"
             for at, s in strings(e, "exact") for m in [re.search(r["args"][0], s)] if m]
    blocks = [t for level, t in found if level == "block"]
    return blocks + (["Fix it, or, when there is no way around it, tell the user in the chat: they can set the rule to Warns on the Rules page."]
                     if blocks else []), [t for level, t in found if level != "block"]


def prepared(name: str, text: str, fmt: str | None = None) -> dict:
    if not NAME.fullmatch(name or ""):
        return {"problems": ["A guideline's name is 1 to 80 letters, digits, spaces and . , ( ) ' & + -, starting with a letter or digit."]}
    pads = notepads()
    old = next((p for p in pads if p["name"] == name), None)
    fmt = fmt or (old["format"] if old else "md")
    if fmt not in FORMATS:
        return {"problems": [f"A guideline is md or html, not {fmt}."]}
    if old and old["format"] != fmt:
        return {"problems": [f"{name} is a .{old['format']} guideline; it stays one."]}
    others = [(p["name"], p["format"], text_of(p)) for p in pads if p["name"] != name]
    first = lambda t: [w[0] for w in (BULLET.sub("", line).split(maxsplit=1) for line in t.splitlines()) if w and RULE_ID.fullmatch(w[0])]
    used = [rid for _, _, t in others for rid in first(t)] + first(text)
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
    return {"problems": problems} if problems else {"text": text, "format": fmt, "added": added}


def save(name, text, fmt=None):
    new = prepared(name, text, fmt)
    if "problems" in new:
        return new
    f = folder() / f"{name}.{new['format']}"
    if f.exists():
        shutil.copy2(f, f"{f}.prev")
    disk.save(f, new["text"])
    return {"saved": name, "file": str(f), "added": new["added"]}


def table(rules):
    return [{k: r[k] for k in ("id", "notepad", "line", "words", "check", "args", "langs", "target", "when", "level")} for r in rules]


def set_level(rid, level):
    lint = LINT_ID.fullmatch(rid or "")
    if level not in (LINT_LEVELS if lint else LEVELS):
        return {"problems": [f"A rule's level is block or warn, and off for a lint rule, not {level}."]}
    if lint:
        return change_lint_rule(rid, lambda r: {**r, "level": level}) or {"saved": rid, "level": level}
    rule = next((r for r in load()[0] if r["id"] == rid), None)
    if rule is None:
        return {"problems": [f"There is no guideline rule {rid}."]}
    pad = next(p for p in notepads() if p["name"] == rule["notepad"])
    lines = text_of(pad).splitlines(keepends=True)
    tag = {"block": "check: block ", "warn": "check: "}[level]
    lines[rule["line"] - 1] = re.sub(r"check:\s*(?:(?:block|warn)\s+)?(?!.*check:)", tag, lines[rule["line"] - 1], count=1)
    out = save(pad["name"], "".join(lines), pad["format"])
    return {"saved": rid, "level": level} if "saved" in out else out


def counted_notepads() -> list[dict]:
    rules = load()[0]
    return [{**p, "rules": sum(r["notepad"] == p["name"] for r in rules)} for p in notepads()]


def shown() -> dict:
    rules, problems = load()
    lint, lint_bad = lint_rules()
    return {"folder": str(folder()), "rules": table(rules), "problems": problems,
            "checkers": [{"name": k, "target": t, "argument": a, "reads": sorted(f) if f is not None else "any file"} for k, (t, a, _, f) in CHECKERS.items()],
            "lint": {"file": str(lint_file()), "rules": lint, "problems": lint_bad}}


def main(argv):
    cmd = argv[0] if argv else ""
    if cmd == "notepads":
        out = counted_notepads()
    elif cmd == "names" and len(argv) <= 2:
        print(", ".join(p["name"] for p in for_step(argv[1] if len(argv) == 2 else None)) or "none")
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
        out = shown()
    elif cmd == "level" and len(argv) == 3:
        out = set_level(argv[1], argv[2])
    elif cmd == "lint-repo" and len(argv) in (2, 3):
        out = repo_check(Path(argv[1]).resolve(), argv[2] if len(argv) == 3 else None)
    elif cmd == "lint-report" and len(argv) == 2:
        out = lint_report(Path(argv[1]).resolve())
    elif cmd == "baseline" and len(argv) == 2:
        out = baseline(Path(argv[1]).resolve())
    elif cmd == "lint" and len(argv) == 3:
        found, missing = lint_findings(argv[1], argv[2], "", sys.stdin.read())
        out = {"findings": found, "missing": missing}
    else:
        print(HELP, file=sys.stderr)
        return 2
    print(json.dumps(out, ensure_ascii=False))
    return 1 if isinstance(out, dict) and out.get("problems") and cmd in ("save", "read", "level") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
