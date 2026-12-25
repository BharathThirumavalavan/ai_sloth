import re
from pathlib import Path

import disk

LINE = re.compile(r"^- (\d{4}-\d{2}-\d{2}) · ([^:\n]+): (.+)$")
DONE = re.compile(r"^- ~~(\d{4}-\d{2}-\d{2}) · ([^:\n]+): (.+)~~ (.+)$")
DECIDED = {"drop": "dropped", "session": "a session was started for it", "task": "a new task was made for it"}


def parked_file(g: Path) -> Path:
    return Path(g) / "docs" / "parked.md"


def lines_of(g: Path) -> list:
    f = parked_file(g)
    return f.read_text(encoding="utf-8", errors="replace").splitlines() if f.is_file() else []


def undecided(g: Path) -> list:
    found = [(n, LINE.match(line)) for n, line in enumerate(lines_of(g), 1)]
    return [{"n": n, "at": m[1], "by": m[2], "text": m[3]} for n, m in found if m]


def decided(g: Path) -> list:
    found = [(n, DONE.match(line)) for n, line in enumerate(lines_of(g), 1)]
    return [{"n": n, "at": m[1], "by": m[2], "text": m[3], "outcome": m[4]} for n, m in found if m]


def relabel(g: Path, old: str, new: str) -> None:
    def moved(line: str) -> str:
        m = DONE.match(line) or LINE.match(line)
        return line.replace(f" · {old}: ", f" · {new}: ", 1) if m and m[2] == old else line
    with disk.locked(Path(g) / ".parked.lock"):
        lines = lines_of(g)
        kept = [moved(line) for line in lines]
        if kept != lines:
            disk.save(parked_file(g), "\n".join(kept) + "\n")


def decide(g: Path, n: int, text: str, how: str) -> tuple:
    if how not in DECIDED:
        return False, "Not saved: a parked item is dropped, or a session or a new task is made for it."
    with disk.locked(Path(g) / ".parked.lock"):
        lines = lines_of(g)
        m = LINE.match(lines[n - 1]) if isinstance(n, int) and 0 < n <= len(lines) else None
        if not m or m[3] != text:
            return False, "Not saved: this parked item was decided already, or the parked list changed."
        lines[n - 1] = f"- ~~{lines[n - 1][2:]}~~ {DECIDED[how]}"
        disk.save(parked_file(g), "\n".join(lines) + "\n")
    return True, f"Parked item {DECIDED[how]}: {text}"
