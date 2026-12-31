import json
from pathlib import Path

import cards
import db
import park_item
import parked
import session_goal
from task_record import TaskRecord
from text_checks import one_line

SHOWN = 10
TOOLS = [
    {"name": "where_we_are",
     "description": "This session's goal with its numbered checks (done or not, with proof), every decision made in the task with its "
                    "reason, and what is parked. Read it before you act on a request that may touch one of them, and after a break.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "goal_tick",
     "description": "Tick one check of your goal, only when it passes, with the proof the user sees under it.",
     "inputSchema": {"type": "object", "required": ["check", "proof"], "properties": {
         "check": {"type": "integer", "description": "The check's number, from where_we_are"},
         "proof": {"type": "string", "description": "One line: what ran and what it showed"}}}},
    {"name": "park",
     "description": "Keep something off the goal for later instead of doing it. The user decides on it at the end.",
     "inputSchema": {"type": "object", "required": ["what"], "properties": {
         "what": {"type": "string", "description": "One line of 300 characters at most: what it is"}}}},
]


def decisions(g: Path) -> list[dict]:
    return db.list_decisions(g) if (g / "ai_sloth.db").exists() else []


def decided_in_other_tasks(g: Path) -> dict[str, list[dict]]:
    folder = cards.work(g)
    others = [record.parent for record in sorted(g.parent.glob("*/group.json")) if record.parent != g and cards.work(record.parent) == folder] if folder else []
    return {other.name: found for other in others if (found := db.decisions_of_other_task(other))}


def other_tasks_line(g: Path) -> list[str]:
    tasks = [f"{one_line(str(TaskRecord(name).read().get('task_title') or name))} (task {name}, {len(found)})"
             for name, found in decided_in_other_tasks(g).items()]
    return [f"- {'; '.join(tasks)}. Read them with the list tool, module \"decision\" and task \"<its id>\", before you plan or ask about "
            "something they may have settled."] if tasks else []


def numbered(goal: dict | None) -> dict | None:
    return goal and {**goal, "checks": [{"n": n, **check} for n, check in enumerate(goal["checks"], 1)]}


def read(g: Path, role: str, _: dict) -> tuple[bool, str]:
    return True, json.dumps({"goal": numbered(session_goal.parse(session_goal.goal_path(g, role))),
                             "decisions": [{k: d[k] for k in ("id", "what", "reason", "by", "at") if k in d} for d in decisions(g)],
                             "parked": parked.undecided(g), "parked_and_decided": parked.decided(g)}, ensure_ascii=False)


def goal_tick(g: Path, role: str, a: dict) -> tuple[bool, str]:
    number, proof = a.get("check"), str(a.get("proof") or "").strip()
    if type(number) is not int or not proof:
        return False, "goal_tick needs the check's number and its proof in one line."
    return session_goal.tick_check(g, role, number, proof)


def park(g: Path, role: str, a: dict) -> tuple[bool, str]:
    return park_item.add(TaskRecord(g.name), role, str(a.get("what") or ""))


def latest(lines: list[str]) -> list[str]:
    left_out = len(lines) - SHOWN
    return [*([f"- {left_out} older: call where_we_are"] if left_out > 0 else []), *lines[-SHOWN:]]


def for_prompt(g: Path, name: str) -> str:
    goal = numbered(session_goal.parse(session_goal.goal_path(g, name)))
    parts = [("Your goal", goal and [f"- By the end: {goal['by_end']}", *(f"- Check {c['n']}, {'done' if c['done'] else 'open'}: {c['text']}"
                                                                         for c in goal["checks"])]),
             ("Decisions", latest([f"- {one_line(d['what'])} (because {one_line(d['reason'])})" for d in decisions(g)])),
             ("Decided in other tasks on this folder", other_tasks_line(g)),
             ("Parked, not to be done now", latest([f"- {p['text']}" for p in parked.undecided(g)]))]
    told = [f"**{title}**\n" + "\n".join(lines) for title, lines in parts if lines]
    return "\n".join(["", "## Where we are", "", "As it stood when this session started; where_we_are gives it as it is now.", "",
                      "\n\n".join(told), ""]) if told else ""


HANDLERS = {"where_we_are": read, "goal_tick": goal_tick, "park": park}
