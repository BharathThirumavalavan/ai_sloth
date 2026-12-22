import json
import os
import tempfile
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

import system


def now(at: float | None = None) -> str:
    moment = datetime.now(UTC) if at is None else datetime.fromtimestamp(at, UTC)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def locked(path):
    fd = os.open(path, os.O_CREAT | os.O_RDWR | system.NO_FOLLOW, 0o600)
    try:
        with system.file_lock(fd):
            yield
    finally:
        os.close(fd)


def save(path, text):
    path = Path(path)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    system.replace_file(tmp, path)


def rows(path):
    try:
        lines = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if isinstance(r, dict):
            out.append(r)
    return out


def latest_rows(path, merge=lambda old, new: new):
    by = {}
    for r in rows(path):
        if isinstance(r.get("id"), str):
            by[r["id"]] = merge(by[r["id"]], r) if r["id"] in by else r
    return list(by.values())
