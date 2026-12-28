import re
from contextlib import AbstractContextManager
from pathlib import Path

import disk
import task_docs
from task_record import TaskRecord, die
from text_checks import file_with_text, shell_text, size_of

BY_END = re.compile(r"^\*\*By the end:\*\*\s*(.+)$", re.M)
CHECK_LINE = re.compile(r"^- \[([ x])\] (.+)$")
PROOF = re.compile(r"^\s+Proof: (.+)$")
NOT_TOUCHING = re.compile(r"^\*\*Not touching:\*\*\s*(.+)$", re.M)
NEEDS = ((r"\*\*By the end:\*\* .", 'a "**By the end:** <one sentence>" line'),
         (r"\*\*How we'll know:\*\*", 'a "**How we\'ll know:**" line'),
         (r"^- \[ \] .", 'a "- [ ] <check>" line per check'),
         (r"\*\*Not touching:\*\* .", 'a "**Not touching:** <what>" line'))


def goal_path(g: Path, name: str) -> Path:
    return g / "docs" / "goals" / f"{name}.md"


def locked(g: Path) -> AbstractContextManager:
    return disk.locked(g / ".goals.lock")


def checks_in(text: str) -> list[dict]:
    checks = []
    for line in text.splitlines():
        if m := CHECK_LINE.match(line):
            checks.append({"text": m[2].strip(), "done": m[1] == "x", "proof": None})
        elif (m := PROOF.match(line)) and checks:
            checks[-1]["proof"] = m[1].strip()
    return checks


def parse(f: Path) -> dict | None:
    text = f.read_text(encoding="utf-8", errors="replace") if f.is_file() else ""
    end, apart = BY_END.search(text), NOT_TOUCHING.search(text)
    return {"by_end": end[1].strip(), "checks": checks_in(text), "not_touching": apart[1].strip() if apart else None} if end else None


def ticked(lines: list[str], number: int, proof: str) -> tuple[list[str], str]:
    kept, checks, ticked_line, old_proof_next = [], 0, "", False
    for line in lines:
        if old_proof_next and re.match(r"[ \t]+Proof: ", line):
            old_proof_next = False
            continue
        old_proof_next = False
        is_check = bool(CHECK_LINE.match(line))
        checks += is_check
        if is_check and checks == number:
            ticked_line = re.sub(r"^- \[ \]", "- [x]", line)
            kept += [ticked_line, *([f"  Proof: {proof}"] if proof else [])]
            old_proof_next = bool(proof)
        else:
            kept.append(line)
    return kept, ticked_line


def tick_check(g: Path, who: str, number: int, proof: str) -> tuple[bool, str]:
    goal = goal_path(g, who)
    if not size_of(goal):
        return False, f"{who} has no goal yet; write it first"
    with locked(g):
        lines = goal.read_text(encoding="utf-8").removesuffix("\n").split("\n")
        if not 0 < number <= sum(1 for line in lines if CHECK_LINE.match(line)):
            return False, f"the goal has no check {number}"
        kept, line = ticked(lines, number, " ".join(proof.split()))
        disk.save(goal, "\n".join(kept) + "\n")
    return True, f"check {number} ticked: {line[6:]}"


def tick(task: TaskRecord, who: str, args: list[str]) -> int:
    number, proof = (args + ["", ""])[:2]
    if not re.fullmatch(r"[1-9][0-9]*", number):
        die(f"goal: name the check by its number: group.sh goal {task.issue} {who} tick 2")
    done, said = tick_check(task.folder, who, int(number), proof)
    if not done:
        die(f"goal: {said}")
    print(said)
    return 0


def problems(text: str) -> list[str]:
    lines = text.split("\n")
    missing = [f"it needs {what}" for pattern, what in NEEDS if not any(re.search(pattern, line) for line in lines)]
    return missing + (["it must be ten lines at most"] if sum(1 for line in lines if line) > 10 else [])


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("goal: a session's goal is for tasks started with ai_sloth")
    who, source, *rest = [*args, "", ""][:max(2, len(args))]
    goal = goal_path(task.folder, who)
    if not task.has_session(who):
        die(f"goal: {who} is not a session of this task")
    if source == "tick":
        return tick(task, who, rest)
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
    with locked(task.folder):
        task_docs.goal(task.folder, who, text + "\n")
    print(f"goal saved as {goal}; the user sees it in Docs and edits it in Progress")
    return 0
