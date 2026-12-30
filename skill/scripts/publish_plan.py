import json
import re
import shutil

import cards
import disk
import message_blocks
import send_note
import text_checks
import window
from model_checks import PLAN_FORM, model_check
from plan import plan_parts, read_plan, split_pictures
from task_record import TaskRecord, die

ANY_CASE = re.IGNORECASE
BEHIND_A_YES = re.compile(r"(yes|approv|\bgo\b|permission)", ANY_CASE)
ROUTINE = re.compile(r"\b(start|stop|restart|run)[a-z]* (the |your |its |my |local |own )*(server|service|tests?)\b|"
                     r"\bstatus check", ANY_CASE)
REFUSED = "plan refused; the user has not seen it. Fix every point below and run the same plan command again:"
MOST_CHANGES = 10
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


def missing_parts(text: str) -> list[str]:
    _, changes, differs = plan_parts(text)
    problems = [] if changes else ["Start each change with a line '## <the issue as the user meets it, or what they will get>', "
                                   "and say under it what causes it and how you will fix it."]
    problems += [f"Change {n} has only a title: say under it what causes the issue and how you will fix it."
                 for n, change in enumerate(changes, 1) if not change["text"]]
    if not differs:
        problems.append("End with one line 'Differs from what was agreed: ' and who decided what, what this does instead and why; "
                        "or None, after checking. The user sees that line only when something differs.")
    if any(BEHIND_A_YES.search(line) and ROUTINE.search(line) for line in text.split("\n")):
        problems.append("It puts a routine action behind a yes. Starting or stopping local servers, status checks and "
                        "local test runs need no approval; only changing code, commits, pushes, posts and anything "
                        "outside this machine do.")
    if len(changes) > MOST_CHANGES:
        problems.append(f"The plan has {len(changes)} changes; keep {MOST_CHANGES} at most (split the work into plans of their own).")
    return problems


def read_trees(task: TaskRecord, pictures: list[tuple[int, str]], changes: int) -> tuple[dict[int, list], list[str]]:
    trees, problems = {}, []
    for number, written in pictures:
        said = [f"there is no such change; the plan has {changes}."] if not 1 <= number <= changes else []
        said += ["this change has two; put them in one list."] if number in trees else []
        try:
            tree = json.loads(written)
        except ValueError as e:
            tree, said = [], [*said, f"it is not JSON: {e}."]
        said = said or message_blocks.picture_problems(tree) or send_note.chart_problems(tree)
        if not said and (why := window.find_block_pictures(task.folder, tree)):
            said = [why]
        problems += [f"The blocks of change {number}: {line}" for line in said]
        trees[number] = tree
    return trees, problems


def written_trees(task: TaskRecord, trees: dict[int, list]) -> str:
    pictures = message_blocks.pictures([block for tree in trees.values() for block in tree])
    send_note.check_images([picture["path"] for picture in pictures], most=MOST_CHANGES)
    for picture in pictures:
        picture["path"] = send_note.keep_images(task, [picture["path"]])[0]["path"]
    return "".join(f"\n```blocks {number}\n{json.dumps(tree, ensure_ascii=False)}\n```" for number, tree in sorted(trees.items()))


def plan_problems(task: TaskRecord, text: str, shown: str) -> list[str]:
    def read(part: str) -> list[str]:
        return text_checks.readable(part, tables=True) + text_checks.asks_yes(task, part)

    problems = read(text) + missing_parts(text) + (read(shown) if shown else [])
    return problems or model_check(task, text, rules=PLAN_FORM)[1]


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
    written, pictures = split_pictures(text_checks.shell_text(path))
    text = written.rstrip("\n")
    trees, broken = read_trees(task, pictures, len(plan_parts(text)[1]))
    shown = "" if broken else "\n".join(message_blocks.plain(tree) for tree in trees.values())
    if problems := broken + plan_problems(task, text, shown):
        return text_checks.print_refusal(REFUSED, problems)
    version += 1
    save_plan(task, version, text + written_trees(task, trees), by)
    card = put_plan_card(task, by)
    cid = card["id"]
    task.append_line("inbox.jsonl", {"at": disk.now(), "from": by, "kind": "card", "card": cid,
                                     "version": card["version"]})
    print(f"plan version {version} is on the user's screen with its approval card {cid}. Do not write a note about it. "
          f"Wait for '[from the user, card {cid} ...] Approve', then run: {text_checks.group_script()} do {task.issue} "
          f"{cid}")
    return 0
