#!/usr/bin/env python3
import ast
import io
import json
import shutil
import subprocess
import sys
import tokenize
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASELINE = Path(__file__).with_name("code-rules.baseline.json")
SOURCES = ("skill/scripts/*.py", "desktop/*.py", "desktop/inspector/*.py", "desktop/test/*.py", "desktop/tools/*.py")
MAX_FUNCTION_LINES = 60
MAX_FILE_LINES = 1000
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


def comment_count(text: str) -> int:
    tokens = tokenize.generate_tokens(io.StringIO(text).readline)
    comments = [t for t in tokens if t.type == tokenize.COMMENT and not (t.start[0] == 1 and t.string.startswith("#!"))]
    rows = {t.start[0] for t in comments}
    one_line_why = [t for t in comments if t.line.lstrip().startswith("#") and not {t.start[0] - 1, t.start[0] + 1} & rows]
    return len(comments) - len(one_line_why)


def docstring_count(tree: ast.AST) -> int:
    owners = (ast.Module, ast.ClassDef, *FUNCTIONS)
    return sum(1 for node in ast.walk(tree) if isinstance(node, owners) and ast.get_docstring(node) is not None)


def called_name(call: ast.Call, is_method: bool) -> str:
    func = call.func
    if is_method:
        on_self = isinstance(func, ast.Attribute) and getattr(func.value, "id", None) in ("self", "cls")
        return func.attr if on_self else ""
    return func.id if isinstance(func, ast.Name) else ""


def calls_itself(function: ast.AST, is_method: bool) -> bool:
    return any(isinstance(n, ast.Call) and called_name(n, is_method) == function.name for n in ast.walk(function))


def calls_itself_count(tree: ast.AST) -> int:
    methods = {id(n) for c in ast.walk(tree) if isinstance(c, ast.ClassDef) for n in c.body if isinstance(n, FUNCTIONS)}
    functions = [n for n in ast.walk(tree) if isinstance(n, FUNCTIONS)]
    return sum(1 for f in functions if calls_itself(f, id(f) in methods))


def sleep_loop_count(tree: ast.AST) -> int:
    def is_sleep(n: ast.AST) -> bool:
        if not isinstance(n, ast.Call):
            return False
        return "sleep" in (getattr(n.func, "id", None), getattr(n.func, "attr", None))

    loops = [n for n in ast.walk(tree) if isinstance(n, (ast.While, ast.For, ast.AsyncFor))]
    return sum(1 for loop in loops if any(is_sleep(n) for n in ast.walk(loop)))


def long_function_count(tree: ast.AST) -> int:
    functions = [n for n in ast.walk(tree) if isinstance(n, FUNCTIONS)]
    return sum(1 for f in functions if f.end_lineno - f.lineno + 1 > MAX_FUNCTION_LINES)


def counts_for(text: str) -> dict:
    tree = ast.parse(text)
    found = {
        "comments": comment_count(text),
        "docstrings": docstring_count(tree),
        "calls-itself": calls_itself_count(tree),
        "sleep-loop": sleep_loop_count(tree),
        "long-function": long_function_count(tree),
        "long-file": int(len(text.splitlines()) > MAX_FILE_LINES),
    }
    return {rule: n for rule, n in found.items() if n}


def ruff_counts() -> dict:
    run = subprocess.run(["ruff", "check", "--output-format", "json", "--exit-zero", "."],
                         cwd=ROOT, capture_output=True, text=True, check=True)
    tally = Counter((Path(f["filename"]).relative_to(ROOT).as_posix(),f"ruff:{f['code']}") for f in json.loads(run.stdout))
    out: dict = {}
    for (file, rule), n in tally.items():
        out.setdefault(file, {})[rule] = n
    return out


def current_counts(ruff: bool) -> dict:
    out = ruff_counts() if ruff else {}
    for pattern in SOURCES:
        for path in sorted(ROOT.glob(pattern)):
            found = counts_for(path.read_text(encoding="utf-8"))
            if found:
                out.setdefault(path.relative_to(ROOT).as_posix(), {}).update(found)
    return out


def changes(now: dict, before: dict) -> tuple:
    pairs = [
        (file, rule, before.get(file, {}).get(rule, 0), now.get(file, {}).get(rule, 0))
        for file in now.keys() | before.keys()
        for rule in now.get(file, {}).keys() | before.get(file, {}).keys()
    ]
    grown = [f"{file}: {rule} {was} -> {is_}" for file, rule, was, is_ in sorted(pairs) if is_ > was]
    shrunk = [f"{file}: {rule} {was} -> {is_}" for file, rule, was, is_ in sorted(pairs) if is_ < was]
    return grown, shrunk


def check_samples() -> list:
    long_body = "".join(f"    x{i} = {i}\n" for i in range(MAX_FUNCTION_LINES))
    samples = [
        ("x = 1\n", {}),
        ("x = 1  # why\n# note\n", {"comments": 2}),
        ("x = 1\n# why: the server needs 30 s to restart\ny = 2\n", {}),
        ("# one\n# two\nx = 1\n", {"comments": 2}),
        ('"""Module."""\ndef f() -> None:\n    """Doc."""\n', {"docstrings": 2}),
        ("def walk(n):\n    for k in n:\n        walk(k)\n", {"calls-itself": 1}),
        ("class A:\n    def run(self):\n        self.run()\n", {"calls-itself": 1}),
        ("class A:\n    def open(self, p):\n        return open(p)\n", {}),
        ("def save():\n    store()\nsave()\n", {}),
        ("import time\nwhile True:\n    time.sleep(2)\n", {"sleep-loop": 1}),
        ("import time\nfor _ in range(9):\n    time.sleep(1)\n", {"sleep-loop": 1}),
        (f"def big():\n{long_body}", {"long-function": 1}),
        ("x = 1\n" * (MAX_FILE_LINES + 1), {"long-file": 1}),
    ]
    return [f"sample {i}: got {counts_for(text)}, expected {want}" for i, (text, want) in enumerate(samples)
            if counts_for(text) != want]


def main() -> int:
    ruff = bool(shutil.which("ruff"))
    if not ruff:
        print("Ruff isn't installed, so ai_sloth wasn't checked with Ruff's rules. Install it to check this repository.")
    before = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.exists() else {}
    if "--baseline" in sys.argv:
        now = current_counts(ruff)
        for file, rules in ({} if ruff else before).items():
            kept = {r: n for r, n in rules.items() if r.startswith("ruff:")}
            if kept and (ROOT / file).exists():
                now.setdefault(file, {}).update(kept)
        BASELINE.write_text(json.dumps(now, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
        return 0
    if not ruff:
        before = {f: {r: n for r, n in rules.items() if not r.startswith("ruff:")} for f, rules in before.items()}
    grown, shrunk = changes(current_counts(ruff), before)
    breaks = check_samples() + grown
    if shrunk:
        breaks += ["Fewer breaks than the baseline: run `python3 skill/scripts/test_code_rules.py --baseline`", *shrunk]
    print("\n".join(breaks) if breaks else "code rules: nothing new")
    return 1 if breaks else 0


if __name__ == "__main__":
    sys.exit(main())
