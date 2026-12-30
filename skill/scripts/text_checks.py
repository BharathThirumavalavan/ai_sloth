import os
import re
import subprocess
import sys
import tempfile
from collections.abc import Iterable
from pathlib import Path

import settings
import system
import terms
import window
from task_record import TaskRecord

ANY_CASE = re.IGNORECASE
SPACES = r" \t\v\f\r\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000"
SPACE = f"[{SPACES}]"
FENCE = re.compile(r"[ \t\v\f\r]*```")
# Lengths in this check count bytes, as awk on Linux counts them.
ONE_SHAPE = re.compile(rb"\s*[-*] [^:|]{1,40}: ")
POINTS_BACK = re.compile(r"(see|as) above|as (discussed|mentioned|before)|mentioned earlier|"
                         r"(earlier|last|previous) note", ANY_CASE)
LABEL = re.compile(r"(?:(?<![Ii]n )\b(?:[Tt]est )?[Cc]ases? [0-9]+|\bTC-?[0-9]+|\b[Oo]ption [A-Z0-9]|"
                   r"\b[Ii]tems? [0-9]+|\b[Tt]he (?:first|second|third|fourth|fifth|last) "
                   r"(?:issue|option|case|item|question|finding|one))\b(?!\s*[(:—–])")
ICON_ALONE = re.compile(rf"\|{SPACE}*(✅|❌|⏳|➖|⚠️){SPACE}*\|")
MESSAGE_LINK = re.compile(r"(^|\W)msg:[a-z][0-9]+", re.MULTILINE)
CARD_WORD = re.compile(r"\bcards?\b", ANY_CASE)
NEEDS_A_YES = r"(commit|push|post|build|start|go ahead)\b"
SENTENCE_START = r"(?:^\s*|[^\w\s\"'“‘`]\s*)"
ASKS_YES = re.compile(
    rf"\b(say|type|reply|answer){SPACE}+(go|yes|ok|approve)\b|"
    r"\b(need|needs|want|await|awaiting|waiting for|give me|send me|on) your (go|yes|ok|approval)\b|"
    r"\b(ok|okay) to (commit|push|post|build|start)\b|"
    rf"\b(shall|should|can|may) I {NEEDS_A_YES}|"
    rf"(?:\b(?:do|would) you (?:still |also )?|{SENTENCE_START})want me to {NEEDS_A_YES}[^?]*\?|"
    rf"{SENTENCE_START}approve(?: (?:this|that|it|these|them|to|and I|so I|the (?:plan|changes?|fix|commit|push|pull request))\b|\s*\?)|"
    r"\bplease approve\b|\b(?:can|could|will|would|do|need|want|waiting for) you (?:please |to )?approve\b|"
    rf"\b(?:if|once|when|after) you approve\b.*\bI(?:'ll| will)? {NEEDS_A_YES}", ANY_CASE)
FILLER = re.compile("great question|i hope this helps|let me know if|feel free to|happy to help|certainly!", ANY_CASE)


def has_line(pattern: re.Pattern, text: str) -> bool:
    return any(pattern.search(line) for line in text.split("\n"))


def in_order(found: Iterable[str]) -> list[str]:
    return sorted(set(found), key=lambda label: (re.sub(r"[\W_]", "", label).casefold(), label.swapcase()))


def outside_code_blocks(text: str, left_out: re.Pattern) -> list[str]:
    kept, in_code = [], False
    for line in text.split("\n"):
        if FENCE.match(line):
            in_code = not in_code
        elif not in_code and not left_out.match(line):
            kept.append(line)
    return kept


def one_shape_bullets(text: str) -> list[str]:
    run = 0
    for line in text.split("\n"):
        run = run + 1 if ONE_SHAPE.match(line.encode()) else 0
        if run == 3:
            return ["Three or more bullets share one shape ('X: Y'). Put them in a small table, one row each."]
    return []


def labels_back(text: str) -> list[str]:
    lines = outside_code_blocks(text, re.compile(r"[ \t\v\f\r]*\|"))
    found = in_order(m[0] for line in lines for m in LABEL.finditer(line))
    return [f"{', '.join(found)} may point back to something the user cannot see here. Often it reads better said in "
            "full ('the case where a reminder goes to the wrong person') or spelled out beside the label: "
            "'case 5 (a reminder goes to the wrong person)'."] if found else []


def unexplained(text: str) -> list[str]:
    readable = Path(os.environ.get("READABLE_PY") or settings.CONFIG.parent / "readable/readable.py")
    if not readable.is_file():
        return []
    with tempfile.TemporaryDirectory() as folder:
        note = Path(folder) / "note"
        note.write_text(MESSAGE_LINK.sub(r"\1", text) + "\n", encoding="utf-8", newline="\n")
        done = subprocess.run(system.script_command(readable, "lint", str(note)), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, encoding="utf-8", errors="replace", check=False)
    said = done.stdout.rstrip("\n").removeprefix("labels a reader cannot look up: ")
    return [f"Unexplained terms: {said}. Say what each is where it first appears, for example "
            "'ABC-12 (the login timeout bug)', or leave it out."] if done.returncode else []


def asks_yes(task: TaskRecord, text: str) -> list[str]:
    lines = [line for line in text.split("\n") if not CARD_WORD.search(line)]
    if not any(ASKS_YES.search(line) for line in lines) or not task.is_ai_sloth():
        return []
    return ["It asks for a yes in words. An approval is asked only with an approval card: "
            f"group.sh card {task.issue} <spec.json> by:<your name>. Take the request out of this text."]


def wording(text: str, *, tables: bool = False) -> list[str]:
    problems = one_shape_bullets(text) if tables else []
    if has_line(POINTS_BACK, text):
        problems.append("It points to something the user may not have seen ('above', 'as discussed', 'the earlier "
                        "note'). Say that part again in a few words.")
    problems += labels_back(text)
    if has_line(ICON_ALONE, text):
        problems.append("A table cell holds a status icon alone. Give every status an icon plus a word: "
                        "✅ passed, ❌ failed.")
    return problems


def readable(text: str, *, tables: bool = False) -> list[str]:
    return wording(text, tables=tables) + unexplained(text)


def filler(text: str) -> list[str]:
    return ["It has filler ('Great question', 'I hope this helps', 'Let me know if', 'Feel free to', 'Happy to help', "
            "'Certainly!'). Take it out; say only what the user needs."] if has_line(FILLER, text) else []


def explained(task: TaskRecord, text: str, meanings: Iterable[str] = ()) -> tuple[dict, list[str], list[str]]:
    given = dict(m.split("=", 1) for m in meanings if "=" in m)
    found = terms.resolve(task.folder, text, {name.strip(): meaning.strip() for name, meaning in given.items()})
    problems = [line for problem in found["problems"] for line in problem.split("\n") if line]
    return found["terms"], problems, [phrase for c in found["candidates"] for phrase in c.split("\n")]


def diagram_problems(label: str, diagram: str) -> list[str]:
    return [f"{label}: {problem}" for problem in window.mermaid_problems(diagram)] if diagram.strip() else []


def print_refusal(first_line: str, problems: list[str], last_line: str = "") -> int:
    print(first_line, *(f"- {problem}" for problem in problems), sep="\n", file=sys.stderr)
    print(last_line, end="", file=sys.stderr)
    return 1


def one_line(text: str) -> str:
    return re.sub(r"[ \t\n\v\f\r]+", " ", text).strip(" ")


def size_of(path: str | Path) -> int | None:
    try:
        return Path(path).stat().st_size if str(path) else None
    except (OSError, ValueError):
        return None


def file_with_text(task: TaskRecord, name: str) -> Path | None:
    return next((Path(p) for p in (name, f"{task.folder}/{name}") if size_of(p)), None)


def shell_text(path: Path) -> str:
    return path.read_bytes().decode("utf-8", errors="replace").rstrip("\n")


def group_script() -> str:
    return system.shell_path(Path(__file__).resolve().parent / "group.sh")
