"""The time every record carries, the lock around a read and rewrite, the save a reader never sees half of, and the
rows of a .jsonl record."""
import fcntl
import json
import os
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def locked(path):
    fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)  # never through a link
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def save(path, text):
    path = Path(path)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)  # a fresh name: nothing set up in advance is written through
    with os.fdopen(fd, "w") as fh:
        fh.write(text)
    os.replace(tmp, path)


def rows(path):
    """The object lines of a .jsonl file, oldest first; a cut-off line (a crash, a full disk) hides only itself."""
    try:
        lines = Path(path).read_text(errors="replace").splitlines()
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
    """One row per id, in the order the ids first came; a later row with the same id replaces it, or merges into it."""
    by = {}
    for r in rows(path):
        if isinstance(r.get("id"), str):
            by[r["id"]] = merge(by[r["id"]], r) if r["id"] in by else r
    return list(by.values())
