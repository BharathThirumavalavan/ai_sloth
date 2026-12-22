import re
import shutil

import cards
import disk
import text_checks
from model_checks import PLAN_FORM, model_check
from plan import read_plan
from task_record import TaskRecord, die

ANY_CASE = re.IGNORECASE
LINES = ("What I understood", "Main issue or side work", "Side effects", "Rules")
DETAILS = "**Row details:**"
BEHIND_A_YES = re.compile(r"(yes|approv|\bgo\b|permission)", ANY_CASE)
ROUTINE = re.compile(r"\b(start|stop|restart|run)[a-z]* (the |your |its |my |local |own )*(server|service|tests?)\b|"
                     r"\bstatus check", ANY_CASE)
TABLE = re.compile(r"\| *What changes *\| *Why *\| *Side effect *\|")
DETAIL = re.compile(r"([0-9]+)\. .+")
REFUSED = "plan refused; the user has not seen it. Fix every point below and run the same plan command again:"
STILL_OPEN = ("waiting", "approved", "change")


def current_version(task: TaskRecord) -> int:
    plan = read_plan(task.folder / "plan.md")
    return plan["version"] if plan else 0


def show_agreement(task: TaskRecord, version: int) -> int:
    if not version:
        die(f"no plan yet: write one and run group.sh plan {task.issue} <file> by:<your name>")
    agreed = [row for row in disk.rows(task.folder / "plan-approvals.jsonl") if row.get("version") == version]
    if not agreed:
        print(f"version {version} waits for the user's yes: do nothing it covers yet")
        return 1
    words = f'{agreed[-1].get("at")} "{agreed[-1].get("text")}"'
    print(f"version {version} agreed: {words.rpartition("\n")[2]}")
    return 0


def split_details(written: str) -> tuple[str, str]:
    lines = written.split("\n")
    start = next((n for n, line in enumerate(lines) if line.startswith(DETAILS)), len(lines))
    return "\n".join(lines[:start]).rstrip("\n"), "\n".join(lines[start + 1:]).rstrip("\n")


def count_rows(lines: list[str]) -> int:
    count, in_table = 0, False
    for line in lines:
        if re.match(r"\| *What changes", line):
            in_table = True
        else:
            in_table = in_table and line.startswith("|")
            count += in_table
    return count - 1


def table_problems(text: str) -> list[str]:
    lines = text.split("\n")
    problems = [f"Add the line '**{name}:**' followed by its answer." for name in LINES
                if not any(line.startswith(f"**{name}:**") for line in lines)]
    if any(BEHIND_A_YES.search(line) and ROUTINE.search(line) for line in lines):
        problems.append("It puts a routine action behind a yes. Starting or stopping local servers, status checks and "
                        "local test runs need no approval; only changing code, commits, pushes, posts and anything "
                        "outside this machine do.")
    if not any(TABLE.match(line) for line in lines):
        problems.append("Add the plan table: | What changes | Why | Side effect |, one row per change.")
    if (rows := count_rows(lines)) > 5:
        problems.append(f"The plan table has {rows} rows; keep 5 at most (split the work into plans of their own).")
    return problems


def detail_problems(details: str, rows: int) -> list[str]:
    problems = []
    for line in details.split("\n"):
        if not line.strip(" "):
            continue
        numbered = DETAIL.fullmatch(line)
        if not numbered:
            problems.append("Row details: each line is '<row number>. <why, longer> Touches: <files or areas>'; "
                            f"not: {line}")
            continue
        number = numbered[1]
        if not 1 <= int(number) <= rows:
            problems.append(f"Row details: row {number} does not exist; the table has {rows} rows.")
        if "Touches: " not in line:
            problems.append(f"Row details: row {number} needs 'Touches: <files or areas it changes>'.")
    return problems


def plan_problems(task: TaskRecord, text: str, details: str) -> list[str]:
    def read(part: str) -> list[str]:
        return text_checks.readable(part, tables=True) + text_checks.asks_yes(task, part)

    problems = read(text) + table_problems(text)
    if details.strip(" "):
        problems += read(details) + detail_problems(details, count_rows(text.split("\n")))
    if problems:
        return problems
    whole = text + (f"\nRow details:\n{details}" if details else "")
    return model_check(task, whole, rules=PLAN_FORM)[1]


def put_plan_card(task: TaskRecord, by: str) -> dict:
    replaced = next((c["id"] for c in cards.listing(task.folder)
                     if c.get("kind") == "implement" and c["newest"] and c["state"] in STILL_OPEN), None)
    card = cards.new(task.folder, cards.plan_spec(task.folder), replaced, by)
    if "problems" in card:
        die(f"the plan's approval card could not be made: {' '.join(card['problems'])}")
    return card


def save_plan(task: TaskRecord, version: int, text: str, by: str) -> None:
    kept = task.folder / "plans"
    kept.mkdir(parents=True, exist_ok=True)
    disk.save(task.folder / "plan.md", f"version: {version}\nwritten: {disk.now()}\n---\n{text}\n")
    shutil.copyfile(task.folder / "plan.md", kept / f"{version}.md")
    cards.append(task.folder / "decisions.md", f"- {disk.now()} [{by}] plan version {version} shown to the user, "
                                               "waiting for their yes")


def read_author(task: TaskRecord, arg: str) -> str:
    if arg and not re.fullmatch(r"by:.+", arg, re.DOTALL):
        die(f"plan: unknown argument {arg}")
    by = arg[3:]
    if by and not task.has_session(by):
        die(f"plan: {by} is not a session of this task")
    return by


def run(task: TaskRecord, args: list[str]) -> int:
    source, author = (args + ["", ""])[:2]
    version, by = current_version(task), read_author(task, author)
    if not source:
        return show_agreement(task, version)
    if not by:
        die(f"plan: say whose plan it is: group.sh plan {task.issue} {source} by:<your name>")
    path = text_checks.file_with_text(task, source)
    if not path:
        die(f"plan file {source} is missing or empty")
    text, details = split_details(text_checks.shell_text(path))
    if problems := plan_problems(task, text, details):
        return text_checks.print_refusal(REFUSED, problems)
    version += 1
    save_plan(task, version, text + (f"\n{DETAILS}\n{details}" if details.strip(" ") else ""), by)
    card = put_plan_card(task, by)
    cid = card["id"]
    task.append_line("inbox.jsonl", {"at": disk.now(), "from": by, "kind": "card", "card": cid,
                                     "version": card["version"]})
    print(f"plan version {version} is on the user's screen with its approval card {cid}. Do not write a note about it. "
          f"Wait for '[from the user, card {cid} ...] Approve', then run: {text_checks.group_script()} do {task.issue} "
          f"{cid}")
    return 0
