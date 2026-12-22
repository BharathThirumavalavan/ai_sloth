import re
from pathlib import Path

import disk
import task_docs
from task_record import TaskRecord, die
from text_checks import file_with_text, one_line, shell_text, size_of

CHECK = re.compile(r"- \[[ x]\] ")
NEEDS = ((r"\*\*By the end:\*\* .", 'a "**By the end:** <one sentence>" line'),
         (r"\*\*How we'll know:\*\*", 'a "**How we\'ll know:**" line'),
         (r"^- \[ \] .", 'a "- [ ] <check>" line per check'),
         (r"\*\*Not touching:\*\* .", 'a "**Not touching:** <what>" line'))


def ticked(lines: list[str], number: int, proof: str) -> tuple[list[str], str]:
    kept, checks, ticked_line, old_proof_next = [], 0, "", False
    for line in lines:
        if old_proof_next and re.match(r"[ \t]+Proof: ", line):
            old_proof_next = False
            continue
        old_proof_next = False
        is_check = bool(CHECK.match(line))
        checks += is_check
        if is_check and checks == number:
            ticked_line = re.sub(r"^- \[ \]", "- [x]", line)
            kept += [ticked_line, *([f"  Proof: {proof}"] if proof else [])]
            old_proof_next = bool(proof)
        else:
            kept.append(line)
    return kept, ticked_line


def tick(task: TaskRecord, who: str, goal: Path, args: list[str]) -> int:
    number, proof = (args + ["", ""])[:2]
    if not size_of(goal):
        die(f"goal: {who} has no goal yet; write it first")
    if not re.fullmatch(r"[1-9][0-9]*", number):
        die(f"goal: name the check by its number: group.sh goal {task.issue} {who} tick 2")
    lines = goal.read_text(encoding="utf-8").removesuffix("\n").split("\n")
    if sum(1 for line in lines if CHECK.match(line)) < int(number):
        die(f"goal: the goal has no check {number}")
    kept, line = ticked(lines, int(number), one_line(proof))
    disk.save(goal, "\n".join(kept) + "\n")
    print(f"check {number} ticked: {line[6:]}")
    return 0


def problems(text: str) -> list[str]:
    lines = text.split("\n")
    missing = [f"it needs {what}" for pattern, what in NEEDS if not any(re.search(pattern, line) for line in lines)]
    return missing + (["it must be ten lines at most"] if sum(1 for line in lines if line) > 10 else [])


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("goal: a session's goal is for tasks started with ai_sloth")
    who, source, *rest = [*args, "", ""][:max(2, len(args))]
    goal = task.folder / "docs/goals" / f"{who}.md"
    if not task.has_session(who):
        die(f"goal: {who} is not a session of this task")
    if source == "tick":
        return tick(task, who, goal, rest)
    proposed = source == "propose"
    path = file_with_text(task, "".join(rest[:1]) if proposed else source)
    if not path:
        die(f"goal: give the goal's file: group.sh goal {task.issue} {who} notes/goal-{who}.md")
    written = shell_text(path) if path.is_file() else ""
    text = "\n".join(line for line in written.split("\n") if not line.startswith("# ")).rstrip("\n")
    if found := problems(text):
        die(f"goal refused; the user has not seen it: {';'.join(found)}")
    if proposed:
        to = task.folder / "notes" / f"goal-proposed-{who}.md"
        to.parent.mkdir(parents=True, exist_ok=True)
        to.write_text(text + "\n", encoding="utf-8", newline="\n")
        print("goal proposed: the user sees it on the Goal card in the chat, edits it and sends it; wait for "
              "their message")
        return 0
    task_docs.goal(task.folder, who, text + "\n")
    print(f"goal saved as {goal}; the user sees it in Docs and edits it in Progress")
    return 0
