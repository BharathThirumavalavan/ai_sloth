import re
import time
from pathlib import Path

import filetree as FT
import group_read as R
import system

MOST = 200
COMMIT = re.compile(r"[0-9a-f]{40} \d+ (\d+)")
NOT_COMMITTED = "0" * 40


def repository_of(folder: str, path: str) -> tuple[str, str]:
    if FT.is_private(path):
        raise ValueError(f"{path} is private, so its history is not shown.")
    real = FT.locate(folder, path)
    homes = [r for r in R.repositories(folder, deep=True) if Path(r).resolve() in real.parents]
    if not homes:
        raise ValueError(f"{path} is not in a git repository, so it has no history.")
    home = max(homes, key=lambda r: len(Path(r).parts))
    return str(home), real.relative_to(Path(home).resolve()).as_posix()


def commit_row(text: str, path: str) -> dict:
    head, _, changed = text.partition("\n")
    commit, short, author, date, subject = head.split("\x1f", 4)
    letter, *paths = (changed.strip().splitlines() or [f"M\t{path}"])[0].split("\t")
    return {"commit": commit, "short": short, "author": author, "date": date, "subject": subject,
            "letter": letter[0], "path": paths[-1], "from": paths[0] if len(paths) > 1 else None}


def commits(folder: str, path: str) -> dict:
    repo, rel = repository_of(folder, path)
    out = R.git(repo, "-c", "core.quotePath=false", "log", "--follow", "-M", f"-n{MOST}", "--date=format:%d %b %Y",
                "--format=%x1e%H%x1f%h%x1f%an%x1f%ad%x1f%s", "--name-status", "--", rel) or ""
    rows, name = [], rel
    for text in out.split("\x1e")[1:]:
        rows.append(commit_row(text, name))
        name = rows[-1]["from"] or rows[-1]["path"]
    return {"ok": True, "repo": system.shell_path(repo), "commits": rows}


def last_changes(folder: str, path: str) -> dict:
    repo, rel = repository_of(folder, path)
    out = R.git(repo, "blame", "--line-porcelain", "--", rel)
    if out is None:
        raise ValueError(f"{path} is not in git yet, so no line has a commit.")
    lines, facts = [], {}
    for row in out.split("\n"):
        if COMMIT.match(row):
            facts = {"commit": row[:40]}
        elif row.startswith("\t"):
            lines.append(None if facts["commit"] == NOT_COMMITTED else
                         [facts["author"], time.strftime("%d %b %Y", time.localtime(int(facts["author-time"])))])
        else:
            key, _, value = row.partition(" ")
            facts[key] = value
    return {"ok": True, "lines": lines}
