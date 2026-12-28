import itertools
import re

import steps
from task_record import TaskRecord, stop_with

PARKED_BY = re.compile(r"^- (?:~~)?\d{4}-\d{2}-\d{2} · ([^:]+): ", re.M)


def taken_names(task: TaskRecord, session: str) -> set[str]:
    agents = task.read().get("agents") or {}
    names = {a["label"] for key, a in agents.items() if key != session and a.get("label")}
    parked = task.folder / "docs/parked.md"
    return names | set(PARKED_BY.findall(parked.read_text(encoding="utf-8")) if parked.is_file() else [])


def pick_name(task: TaskRecord, session: str, step_id: str | None) -> str:
    with stop_with("no name could be picked (said above)"):
        steps.find(step_id)
        return steps.session_name(step_id, taken_names(task, session))


def free_name(task: TaskRecord, session: str, wanted: str) -> str:
    if wanted == task.session(session).get("label"):
        return wanted
    taken = taken_names(task, session)
    numbered = (f"{wanted} {n}" for n in itertools.count(2))
    return next(name for name in itertools.chain([wanted], numbered) if name not in taken)
