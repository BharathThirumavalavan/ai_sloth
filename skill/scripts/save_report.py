import re
from pathlib import Path

import task_docs
import text_checks
from model_checks import term_check
from task_record import TaskRecord, die

REFUSED = "report refused; the user has not seen it. Fix every point below and write it again:"


def split_diagrams(text: str) -> tuple[str, list[str]]:
    prose, diagrams, in_diagram = [], [], False
    for line in text.split("\n"):
        if line.startswith("```mermaid"):
            in_diagram = True
            diagrams.append([])
        elif not in_diagram:
            prose.append(line)
        elif line.startswith("```"):
            in_diagram = False
        else:
            diagrams[-1].append(line)
    return "\n".join(prose).rstrip("\n"), ["\n".join(lines) + "\n" for lines in diagrams]


def without_tags(text: str) -> str:
    return "\n".join(re.sub(r"<[^>]*>", "", line) for line in text.split("\n")).rstrip("\n")


def first_words(prose: str) -> str:
    line = next((line for line in prose.split("\n") if re.search(f"[^{text_checks.SPACES}]", line)), None)
    if line is None:
        die("report: it has no words, only a diagram or nothing; add a line that says what it shows")
    return re.sub(rf"^#+{text_checks.SPACE}*", "", line)


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("report: reports are for tasks started with ai_sloth")
    by, kind, title, name, summary, folder, form = (args + [""] * 7)[:7]
    if kind not in ("report", "plan", "doc"):
        die("report: the kind is report, plan or doc")
    if not name or not Path(name).is_file():
        die("report: give the markdown in a file")
    text = text_checks.shell_text(Path(name))
    prose, diagrams = split_diagrams(text)
    if form == "html":
        prose = without_tags(text)
    summary = summary or first_words(prose)
    _, unknown, phrases = text_checks.explained(task, prose)
    problems = text_checks.readable(prose, tables=True) + text_checks.filler(prose) + unknown
    if phrases and not problems:
        problems = term_check(task, prose, phrases)
    problems += [p for diagram in diagrams for p in text_checks.diagram_problems("A diagram", diagram)]
    if problems:
        return text_checks.print_refusal(REFUSED, problems)
    where = [folder, "html"] if form == "html" else [folder] if folder else []
    return task_docs.main(["add", str(task.folder), by, title, text, summary, kind, *where])
