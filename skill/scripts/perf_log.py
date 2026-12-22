import json
import os
import time
from collections import deque
from pathlib import Path

FILE = os.environ.get("AI_SLOTH_PERF_LOG")
_git = deque()


def record(metric, value, **extra):
    if not FILE:
        return
    try:
        target = Path(FILE)
        target.parent.mkdir(parents=True, exist_ok=True)
        row = {"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "metric": metric, "value": value, **extra}
        with target.open("a", encoding="utf-8", newline="\n") as out:
            out.write(json.dumps(row, separators=(",", ":")) + "\n")
    except OSError:
        pass


def git_run(duration_ms):
    now = time.monotonic()
    while _git and now - _git[0] >= 60:
        _git.popleft()
    _git.append(now)
    record("git_runs_per_minute", len(_git), duration_ms=round(duration_ms, 2))
