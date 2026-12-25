from datetime import datetime

import disk
import parked
from task_record import TaskRecord, die
from text_checks import one_line, size_of

HEADER = "# Parked\n\nOff the goal, kept for later. The user decides at the end: drop, a new goal, or a new issue.\n\n"


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("park: the parked list is for tasks started with ai_sloth")
    who, words = (args + ["", ""])[:2]
    line = one_line(words)
    if not task.has_session(who):
        die(f"park: {who} is not a session of this task")
    if not line:
        die(f'park: say in one line what is parked: group.sh park {task.issue} {who} "<what it is>"')
    if len(line) > 300:
        die("park: one line of 300 characters at most; the details stay with you until the user asks")
    path = parked.parked_file(task.folder)
    path.parent.mkdir(parents=True, exist_ok=True)
    with disk.locked(task.folder / ".parked.lock"), path.open("a", encoding="utf-8", newline="\n") as items:
        items.write("" if size_of(path) else HEADER)
        items.write(f"- {datetime.now():%Y-%m-%d} · {task.session(who).get('label')}: {line}\n")
    print(f"parked: {line}")
    return 0
