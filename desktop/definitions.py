import re
from collections.abc import Callable
from pathlib import Path

import filetree as FT

MOST = 50
LONGEST_FILE = 2 * 1024 * 1024
LONGEST_LINE = 1000
NAME = re.compile(r"[^\W\d][\w$]*|\$[\w$]+")
PROSE = {".md", ".txt", ".json", ".lock", ".csv", ".svg", ".log"}
DECLARED = (r"\b(?:def|class|function\*?|func|fn|const|let|var|val|type|interface|enum|struct|trait|module|object|record|namespace|macro_rules!)\s+NAME(?![\w$])"
            r"|\bfunc\s+\([^)]*\)\s*NAME\s*\(")
ASSIGNED = (r"^\s*(?:export\s+|(?:[\w$]+\.)+)?NAME\s*(?::[^=]+)?=(?![=>])"
            r"|^\s*(?:(?:async|static|public|private|protected|override|get|set)\s+)*NAME\s*\([^)]*\)\s*(?::[^{]+)?\{"
            r"|^\s*['\"]?NAME['\"]?\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|\w+\s*=>)")


def lines_of(file: Path, name: str) -> list[str]:
    if file.suffix.lower() in PROSE or file.stat().st_size > LONGEST_FILE:
        return []
    data = file.read_bytes()
    if b"\0" in data or name.encode() not in data:
        return []
    return data.decode("utf-8", "replace").splitlines()


def find(folder: str, name: str, over: Callable[[], bool] = FT.never) -> dict:
    if not NAME.fullmatch(name):
        return {"ok": True, "found": []}
    declared, assigned = (re.compile(p.replace("NAME", rf"(?<![\w$]){re.escape(name)}")) for p in (DECLARED, ASSIGNED))
    sure, likely = [], []
    for path in FT.paths(folder, over=over):
        if over():
            break
        if FT.is_private(path):
            continue
        try:
            lines = lines_of(Path(folder, path), name)
        except OSError:
            continue
        for n, line in enumerate(lines, 1):
            if name not in line or len(line) > LONGEST_LINE:
                continue
            rows = sure if declared.search(line) else likely if assigned.search(line) else None
            if rows is not None:
                rows.append({"path": path, "line": n, "text": line.strip()})
    return {"ok": True, "found": (sure or likely)[:MOST]}
