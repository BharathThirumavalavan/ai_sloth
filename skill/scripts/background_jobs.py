import re
from pathlib import Path

import disk
import group_read as R

OPEN_JOBS = "background-jobs.json"
TESTS = re.compile(r"(?<![a-z])(?:tests?(?![a-z])|pytest|unittest|jest|vitest|playwright|mocha|cypress|e2e)", re.IGNORECASE)
ENDED = re.compile(rb"<task-id>([\w-]+)</task-id>(?:(?!</task-notification>).)*?<status>(\w+)</status>")
STOP_TOOLS = ("TaskStop", "KillShell")


def locked(g: Path):
    return disk.locked(Path(g) / ".background-jobs.lock")


def started(event: dict) -> dict | None:
    # A helper agent's own commands belong to the agent, which has its own row.
    if event.get("hook_event_name") != "PostToolUse" or event.get("tool_name") != "Bash" or event.get("agent_id"):
        return None
    args, answer = event.get("tool_input") or {}, event.get("tool_response")
    if not isinstance(args, dict) or not isinstance(answer, dict) or not answer.get("backgroundTaskId"):
        return None
    command = " ".join(str(args.get("command") or "").split())
    what = " ".join(str(args.get("description") or command or "Background command").split())
    return {"id": str(answer["backgroundTaskId"]), "what": what[:200], "kind": "test" if TESTS.search(f"{what} {command}") else "script",
            "output": answer.get("backgroundOutputPath"), "started": R.now()}


def size_of(transcript: object) -> int:
    file = Path(str(transcript or ""))
    return file.stat().st_size if file.is_file() else 0


def ends_in(transcript: object, start: int) -> tuple[dict, int]:
    file = Path(str(transcript or ""))
    if not file.is_file():
        return {}, start
    with file.open("rb") as f:
        f.seek(start)
        data = f.read()
    whole = data[:data.rfind(b"\n") + 1]
    return {i.decode(): status.decode() for i, status in ENDED.findall(whole)}, start + len(whole)


def add(g: Path, role: str, job: dict, transcript: object) -> None:
    with locked(g):
        R.save_json(g / OPEN_JOBS, {**R.load(g / OPEN_JOBS, {}), job["id"]: {"role": role, "job": job, "read": size_of(transcript)}})


def take_ended(g: Path, role: str, event: dict) -> list[tuple[dict, str]]:
    if not (g / OPEN_JOBS).exists():
        return []
    args = event.get("tool_input") if event.get("tool_name") in STOP_TOOLS and event.get("hook_event_name") == "PostToolUse" else None
    ends = {str(args.get("task_id") or args.get("shell_id")): "killed"} if isinstance(args, dict) else {}
    with locked(g):
        jobs = R.load(g / OPEN_JOBS, {})
        mine = {i: x for i, x in jobs.items() if x["role"] == role}
        if not mine:
            return []
        said, read = ends_in(event.get("transcript_path"), min(x["read"] for x in mine.values()))
        ends = {**said, **ends}
        left = {i: {**x, "read": max(x["read"], read)} if i in mine else x for i, x in jobs.items() if i not in mine or i not in ends}
        if left != jobs:
            R.save_json(g / OPEN_JOBS, left)
    return [(x["job"], ends[i]) for i, x in mine.items() if i in ends]


def forget(g: Path, role: str) -> None:
    if (g / OPEN_JOBS).exists():
        with locked(g):
            R.save_json(g / OPEN_JOBS, {i: x for i, x in R.load(g / OPEN_JOBS, {}).items() if x["role"] != role})
