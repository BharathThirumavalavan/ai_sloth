import contextlib
import io
import json
import os
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).resolve().parent
T = Path(tempfile.mkdtemp())
os.environ |= {"SHARED_SPACE_ROOT": str(T / "spaces"), "CLAUDE_GROUP_CONFIG": str(T / "config.json"), "HOME": str(T),
               "USERPROFILE": str(T), "AI_SLOTH_APP_DB": str(T / "app.db"), "AI_SLOTH_BACKUPS": str(T / "backups"),
               "AI_SLOTH_DESKTOP": str(HERE.parents[1] / "desktop"), "CLAUDE_GROUP_CHECK_CMD": str(T / "no-model")}
sys.path.insert(0, str(HERE))
from task_record import TaskRecord

passed, failed = 0, []


def ok(name: str, cond: object) -> None:
    global passed
    passed += bool(cond)
    if not cond:
        failed.append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def make_task(issue: str, front: str = "ai_sloth") -> TaskRecord:
    task = TaskRecord(issue)
    (task.folder / "notes").mkdir(parents=True)
    work = T / "work" / issue
    work.mkdir(parents=True)
    agents = {"chat1": {"helper": True, "label": "Plan"}, "chat2": {"helper": True, "label": "Bäu"}}
    record = {"front": front, "agents": agents, "cwd": {"builder": str(work)}}
    task.file.write_text(json.dumps(record), encoding="utf-8")
    return task


def write(name: str, text: str) -> str:
    path = T / name
    path.write_text(text, encoding="utf-8", newline="\n")
    return str(path)


def run(command: Callable[[TaskRecord, list[str]], int], task: TaskRecord, *args: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            code = command(task, list(args))
        except SystemExit as e:
            code = int(e.code or 0)
    return code, out.getvalue(), err.getvalue()


def rows(task: TaskRecord, name: str) -> list[dict]:
    path = task.folder / name
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


def finish() -> None:
    print(f"\n{passed} passed, {len(failed)} failed")
    sys.exit(1 if failed else 0)
