import json
import re

import cards
import text_checks
from disk import now
from task_record import TaskRecord, die

LISTS = ("what_will_happen", "what_else_changes", "after_approve_you_will_be_asked")
REFUSED = "card refused; the user has not seen it. Fix every point below and run the same card command again:"


def read_options(args: list[str]) -> dict:
    options, left = {"re": "", "by": "", "replaces": None}, list(args)
    while left:
        arg = left.pop(0)
        if re.fullmatch(r"re:[0-9]+", arg):
            options["re"] = arg[3:]
        elif re.fullmatch(r"by:.+", arg, re.DOTALL):
            options["by"] = arg[3:]
        elif arg == "--replaces":
            value = left.pop(0) if left else ""
            options["replaces"] = value if options["replaces"] is None else options["replaces"]
        else:
            die(f"card: unknown argument {arg}")
    return options


def words_shown(spec: object) -> str | None:
    if not isinstance(spec, dict):
        return None
    lists = [spec.get(key) or [] for key in LISTS]
    if not all(isinstance(lines, list) for lines in lists):
        return None
    shown = [spec.get("title"), spec.get("why"), *(line for lines in lists for line in lines)]
    return "\n".join(line for line in shown if isinstance(line, str)).rstrip("\n")


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("card: approval cards are for tasks started with ai_sloth")
    path = text_checks.file_with_text(task, "".join(args[:1]))
    if not path:
        die("card: give the card's JSON file (see 'Approval cards' in your prompt)")
    options = read_options(args[1:])
    by = options["by"]
    if not by:
        die(f"card: say whose card it is: group.sh card {task.issue} <file> by:<your name>")
    try:
        spec = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        spec = None
    words = words_shown(spec)
    if words is None:
        die(f"card: {path} is not JSON")
    card, problems = {}, text_checks.readable(words, tables=True)
    if not problems:
        card = cards.new(task.folder, spec, options["replaces"], by)
        problems = [line for problem in card.get("problems", []) for line in problem.split("\n")]
    if problems:
        return text_checks.print_refusal(REFUSED, problems)
    cid, version = card["id"], card["version"]
    task.append_line("inbox.jsonl", {"at": now(), "from": by, "kind": "card", "card": cid, "version": version,
                                     **({"re": int(options["re"])} if options["re"] else {})})
    cards.append(task.folder / "decisions.md", f"- {now()} [{by}] card {cid} version {version} ({card['kind']}) shown "
                                               "to the user, waiting for their answer")
    print(f"card {cid} version {version} is on the user's screen. Do not write a note about it. Wait for '[from the "
          f"user, card {cid} ...]': Approve → {text_checks.group_script()} do {task.issue} {cid}; Change → a new "
          f"version with --replaces {cid}; Reject → do not do it.")
    return 0
