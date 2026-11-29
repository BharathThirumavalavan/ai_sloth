#!/usr/bin/env python3
"""The files of a task's folder for the window's Files part: one directory level at a time, one file's text, and the
user's own edits, search and replace from the window. Nothing outside the folder
is ever listed, read or written, and nothing that looks like a key. Environment files, a credentials folder and files named for a secret or a credential
are the user's to read and edit here, as they are, marked "private" so the window never copies them to the notepad;
sessions never see them (the guard in skill/scripts/cards.py refuses them every way a session could reach one).

  filetree.py entries <folder> [sub]     the one level at folder/sub, as JSON
  filetree.py read <folder> <path>       one file, as JSON"""
import codecs
import fnmatch
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path, PurePosixPath

LIMIT = 1024 * 1024  # a text file up to this many bytes is returned whole
MAX_LINES = 2000     # of a larger one, only this many first lines
LEFT_OUT = {".git", "node_modules"}
SECRET_FOLDERS = {".ssh", ".aws", ".gnupg"}
SECRET_NAMES = ("*.pem", "*.key", "id_rsa*", "id_dsa*", "id_ecdsa*", "id_ed25519*", "*.gpg", "*.p12", "*.pfx", "*.jks", "*.keystore",
                ".npmrc", ".netrc", ".pgpass", "*.tfvars", "kubeconfig")
LOCKED_WHY = "it looks like a key (a key file, or something in .ssh, .aws or .gnupg)"
ENV_NAMES = (".env*", "*.env", "env", "env.*")  # an environment file under any usual name: open to the user, never to a session
PRIVATE_FOLDERS = {"credentials"}  # open to the user, never to a session, never copied to the notepad
PRIVATE_NAMES = ("*secret*", "*credential*")  # a data or settings file so named (DATA_EXT, or no extension); code so named is not
DATA_EXT = {"", ".json", ".yml", ".yaml", ".toml", ".ini", ".txt", ".conf", ".cfg", ".properties", ".xml", ".csv", ".env", ".key", ".pem",
            ".p12", ".pfx", ".jks", ".keystore", ".gpg", ".asc"}  # the same list as the session guard's (skill/scripts/cards.py)
# A file that lists the names for others to fill in, without values: the marker ends the name, or only a settings
# format follows it (.env.example, env.example.yml). A name that merely holds the word (id_rsa.example.com) stays locked.
SHOWN_ANYWAY = re.compile(r"\.(?:example|sample|template)(?:\.(?:ya?ml|json|toml|ini|conf|cfg|txt))?$")


class Locked(ValueError):
    """The path is there but looks like a secret: it may be named in a listing, and is never opened."""


def _why_hidden(name):
    """Why a file or folder of this name is never listed or read, in words for the user; '' when it may be shown."""
    low = name.lower()
    if low in LEFT_OUT:
        return f"{name} folders are left out"
    named = any(fnmatch.fnmatchcase(low, p) for p in SECRET_NAMES) and not SHOWN_ANYWAY.search(low)
    if low in SECRET_FOLDERS or named:
        return LOCKED_WHY
    return ""


def is_key(rel):
    """Does a part of the path look like a key (a key file, or something in .ssh, .aws or .gnupg), by its name alone?"""
    return any(_why_hidden(part) == LOCKED_WHY for part in PurePosixPath(rel).parts)


class Changed(ValueError):
    """The file on disk is not the one the user opened: a save would lose what changed there."""


def is_env(name):
    """An environment file's name (.env, .env.local, prod.env, env.yml), not a sample that only lists the names."""
    low = PurePosixPath(name).name.lower()
    return any(fnmatch.fnmatchcase(low, p) for p in ENV_NAMES) and not SHOWN_ANYWAY.search(low)


def is_private(*paths):
    """A file only the user sees: an environment file, one in a credentials folder, or a data or settings file named
    for a secret or a credential (not code, not a sample that only lists the names). Any of the paths given (as asked,
    and where it really leads)."""
    for p in paths:
        parts = [x.lower() for x in PurePosixPath(p).parts]
        low = parts[-1] if parts else ""
        named = any(fnmatch.fnmatchcase(low, n) for n in PRIVATE_NAMES) and PurePosixPath(low).suffix in DATA_EXT and not SHOWN_ANYWAY.search(low)
        if is_env(low) or PRIVATE_FOLDERS & set(parts[:-1]) or named:
            return True
    return False


def digest(data):
    return hashlib.sha256(data).hexdigest()


GIT_LETTER = {"M": "M", "T": "M", "A": "A", "C": "A", "D": "D", "R": "R"}  # the same letters as Source Control's (bridge.py)
CONFLICT = {"DD", "AU", "UD", "UA", "DU", "AA", "UU"}
STRONGEST = "CDMRAU"  # a folder's dot takes the colour of the strongest change it holds


def git_marks(real):
    """Git's word on each name of one listed folder, as VS Code's Explorer shows it: a file's letter (M, A, D, R,
    U untracked, C conflict), a folder's strongest letter among what it holds, "ignored" for what .gitignore leaves out.
    Returns (marks by name, the mark of every name when the folder itself is untracked or ignored); ({}, None) outside a
    repository."""
    def git(*args):
        try:
            r = subprocess.run(["git", "--no-optional-locks", "-C", str(real), *args], capture_output=True, timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            return None
        return r.stdout.decode("utf-8", "surrogateescape") if r.returncode == 0 else None
    prefix = git("rev-parse", "--show-prefix")
    raw = git("status", "--porcelain=v1", "-z", "--ignored", "-unormal", "--", ".") if prefix is not None else None
    marks, every, it = {}, None, iter((raw or "").split("\0"))
    prefix = (prefix or "").strip()
    for rec in it:
        xy, path = rec[:2], rec[3:]
        if "R" in xy or "C" in xy:
            next(it, "")  # -z: the old name follows a rename
        if len(rec) < 4:
            continue
        mark = "ignored" if xy == "!!" else "U" if xy == "??" else "C" if xy in CONFLICT else GIT_LETTER.get(xy[1] if xy[1] != " " else xy[0])
        if not mark:
            continue
        if path.endswith("/") and prefix.startswith(path):  # "newdir/" or ".venv/" when the folder listed is in there
            every = mark
            continue
        if not path.startswith(prefix):
            continue
        name, inside, rest = path[len(prefix):].partition("/")
        if mark == "ignored":
            if not rest:  # the name itself is ignored, not merely something under it
                marks[name] = mark
        elif not inside:
            marks[name] = mark
        elif name not in marks or STRONGEST.index(mark) < STRONGEST.find(marks[name]):
            marks[name] = mark
    return marks, every


def locate(folder, rel):
    """The real path of folder/rel. Raises ValueError, in a sentence the user can read, when that path leads outside
    the folder (through a symbolic link too) or may not be shown. Both the path asked for and the place it really
    leads to are checked, so a harmless name cannot point at a secret."""
    root = Path(folder).resolve()
    real = (root / rel).resolve()
    if real != root and root not in real.parents:
        raise ValueError(f"{rel} is outside this folder, so it is not shown.")
    asked = () if os.path.isabs(rel) else PurePosixPath(rel).parts
    for part in (*asked, *real.relative_to(root).parts):
        why = _why_hidden(part)
        if why:
            raise (ValueError if part.lower() in LEFT_OUT else Locked)(f"{rel} is not shown: {why}.")
    return real



def entries(folder, sub="", compact=False):
    """The one directory level at folder/sub: [{"name", "path", "dir", "size"}], directories first, then files, each
    sorted by name without regard to case. "path" is relative to folder with "/" separators; "size" is bytes, None for
    a directory; "git" is git_marks' word on it, only when it has one. Left out: what _why_hidden names, links that
    lead outside or nowhere, and anything that is neither a folder nor a plain file. compact: as VS Code's compact
    folders, a folder holding only one folder is one entry, named "a/b" with the inner one's path."""
    real, out = _level(folder, sub)
    marks, every = git_marks(real)
    for e in out:
        mark = None if e.get("locked") else marks.get(e["name"], every)
        if mark:
            e["git"] = mark
        while compact and e["dir"] and not e.get("locked"):
            try:
                inner = _level(folder, e["path"])[1]
            except ValueError:  # one it cannot list stays a folder of its own, which says why when opened
                break
            if len(inner) != 1 or not inner[0]["dir"] or inner[0].get("locked"):
                break
            e["name"], e["path"] = f"{e['name']}/{inner[0]['name']}", inner[0]["path"]
    return sorted(out, key=lambda e: (not e["dir"], e["name"].casefold(), e["name"]))


def _level(folder, sub):
    """The real folder at folder/sub and its entries as entries() lists them, without git's word or order."""
    real = locate(folder, sub)
    if not real.is_dir():
        raise ValueError(f"{sub} is not a folder.")
    out = []
    try:
        with os.scandir(real) as found:
            for entry in found:
                path = (PurePosixPath(sub) / entry.name).as_posix()
                try:
                    target = locate(folder, path)
                    is_dir = target.is_dir()
                    if not is_dir and not target.is_file():
                        continue
                    size = None if is_dir else target.stat().st_size
                except Locked:  # there, but closed: the user sees that it exists; nothing of it is read, not even its size
                    out.append({"name": entry.name, "path": path, "dir": entry.is_dir(follow_symlinks=False), "size": None, "locked": True})
                    continue
                except (ValueError, OSError):
                    continue
                out.append({"name": entry.name, "path": path, "dir": is_dir, "size": size})
    except OSError as e:
        raise ValueError(f"{sub or 'This folder'} could not be listed: {e.strerror}.") from e
    return real, out


def paths(folder, limit=20000):
    """Every file the Files tree shows unlocked, by its path from folder, for the window's Go to File (ctrl+p)."""
    root, out = Path(folder).resolve(), []
    for top, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not _why_hidden(d))
        for name in sorted(names):
            rel = (Path(top) / name).relative_to(root).as_posix()
            try:
                if locate(folder, rel).is_file():
                    out.append(rel)
            except ValueError:
                continue
            if len(out) >= limit:
                return out
    return out


def read(folder, path, raw=False):
    """One file, its text exactly as it is: {"path", "name", "size", "binary", "truncated", "text", "lines"}, "env": true
    for an environment file (by its own name) and "private": true for any file only the user sees (is_private). A text
    file up to LIMIT bytes comes whole. A larger one comes as its first MAX_LINES lines, taken from its first LIMIT bytes,
    with truncated true. A file with a zero byte in what was read is binary: text "" and binary true. "lines" counts
    the lines of "text". raw (for the editor): also "hash" of the file's bytes to hand back to write(); a file too big,
    binary or not UTF-8 is refused, so a save can never mangle it."""
    real = locate(folder, path)
    if not real.is_file():
        raise ValueError(f"{path} is not a file that can be shown." if real.exists() else f"{path} does not exist.")
    try:
        with open(real, "rb") as f:
            size = os.fstat(f.fileno()).st_size
            data = f.read(LIMIT + 1)
    except OSError as e:
        raise ValueError(f"{path} could not be read: {e.strerror}.") from e
    shown = PurePosixPath(path)
    out = {"path": shown.as_posix(), "name": shown.name, "size": size, "binary": b"\0" in data,
           "truncated": False, "text": "", "lines": 0, **({"env": True} if is_env(shown.name) else {}),
           **({"private": True} if is_private(shown.as_posix(), real.relative_to(Path(folder).resolve()).as_posix()) else {})}
    truncated = len(data) > LIMIT
    if raw:
        if out["binary"] or truncated:
            raise ValueError(f"{path} is {'a binary file' if out['binary'] else 'over 1 MB'}, so it cannot be edited here.")
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            raise ValueError(f"{path} is not UTF-8 text, so it cannot be edited here.") from None
        return {**out, "text": text, "lines": text.count("\n") + (1 if text and not text.endswith("\n") else 0), "hash": digest(data)}
    if out["binary"]:
        return out
    # final=False drops a character cut in half at the limit instead of showing a broken one
    text = codecs.getincrementaldecoder("utf-8")("replace").decode(data[:LIMIT], final=not truncated)
    if truncated:
        rows = text.split("\n")
        if len(rows) > MAX_LINES:
            text = "\n".join(rows[:MAX_LINES]) + "\n"
    lines = text.count("\n") + (1 if text and not text.endswith("\n") else 0)
    return {**out, "truncated": truncated, "text": text, "lines": lines}


def write(folder, path, text, hash, backups, force=False):
    """The user's save from the window's editor: path gets text, in place. Refused (Changed) when the file changed on
    disk since the user opened it (hash is what read(raw=True) gave), unless force. Before it is replaced, the old file
    is kept as the one backup at backups/<its path in the folder>, readable by its owner only (it may hold the same
    secrets as the file). Written to a temporary file beside it, then renamed over it, so a crash leaves the old file
    or the new one, never half of one. A file with Windows line ends keeps them. Returns {"ok", "path", "size", "hash"}."""
    real = locate(folder, path)
    if not real.is_file():
        raise ValueError(f"{path} is not a file that can be saved." if real.exists() else f"{path} does not exist.")
    old = real.read_bytes()
    binary = b"\0" in old
    if binary or len(old) > LIMIT:
        raise ValueError(f"{path} is {'a binary file' if binary else 'over 1 MB'}, so it cannot be edited here.")
    if not force and digest(old) != hash:
        raise Changed(f"{path} changed on disk since you opened it.")
    text = str(text).replace("\r\n", "\n")  # the editor gives "\n" line ends
    data = (text.replace("\n", "\r\n") if b"\r\n" in old else text).encode("utf-8")
    keep = Path(backups) / real.relative_to(Path(folder).resolve())
    keep.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(keep, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as f:
        os.fchmod(f.fileno(), 0o600)  # a backup made before keeps no wider mode
        f.write(old)
    fd, tmp = tempfile.mkstemp(dir=real.parent, prefix=f".{real.name}.", suffix=".saving")
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchmod(f.fileno(), real.stat().st_mode & 0o7777)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, real)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return {"ok": True, "path": PurePosixPath(path).as_posix(), "size": len(data), "hash": digest(data)}


def _new_place(folder, path, what="file"):
    name = str(path).strip()
    rel = PurePosixPath(name)
    if not name or rel.is_absolute() or any(p in (".", "..") for p in name.split("/")) or "\\" in name or "\0" in name or name.endswith("/"):
        raise ValueError(f"Name the {what} with a path inside this folder, like app/settings.yml.")
    parent = locate(folder, rel.parent.as_posix())
    if not parent.is_dir():
        raise ValueError(f"{rel.parent} is not a folder.")
    why = _why_hidden(rel.name)
    if why:
        raise ValueError(f"{rel} cannot be made here: {why}.")
    if os.path.lexists(parent / rel.name):
        raise ValueError(f"{rel} is already there.")
    return parent, rel


def create(folder, path, folder_too=False):
    parent, rel = _new_place(folder, path, "folder" if folder_too else "file")
    try:
        if folder_too:
            os.mkdir(parent / rel.name, 0o755)
            return {"ok": True, "path": rel.as_posix()}
        os.close(os.open(parent / rel.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600 if is_private(rel.as_posix()) else 0o644))
    except FileExistsError:
        raise ValueError(f"{rel} is already there.") from None
    except OSError as e:
        raise ValueError(f"{rel} could not be made: {e.strerror}.") from e
    return read(folder, rel.as_posix(), raw=True)


def _existing(folder, path):
    rel = PurePosixPath(str(path).strip())
    locate(folder, rel.as_posix())
    at = Path(folder).resolve() / rel
    if not rel.parts or rel.is_absolute() or ".." in rel.parts or at == Path(folder).resolve() or not os.path.lexists(at):
        raise ValueError(f"{rel} is not a file or folder in this folder.")
    return at, rel


def move(folder, path, to):
    at, rel = _existing(folder, path)
    parent, dest = _new_place(folder, to, "folder" if at.is_dir() else "file")
    inside = [p.relative_to(at) for p in at.rglob("*") if p.is_file()] if at.is_dir() and not at.is_symlink() else [PurePosixPath()]
    for sub in inside:
        if is_private((rel / sub).as_posix()) and not is_private((dest / sub).as_posix()):
            raise ValueError(f"{rel / sub} is private, so it is not moved where the team's sessions could read it.")
    try:
        os.rename(at, parent / dest.name)
    except OSError as e:
        raise ValueError(f"{rel} could not be moved: {e.strerror}.") from e
    return {"ok": True, "path": dest.as_posix()}


def delete(folder, path, backups):
    """Moved to backups, never erased, so a mistake can be undone by hand."""
    at, rel = _existing(folder, path)
    keep = Path(backups) / "deleted" / f"{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 10**9}" / rel
    keep.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        shutil.move(str(at), str(keep))
    except OSError as e:
        raise ValueError(f"{rel} could not be deleted: {e.strerror}.") from e
    return {"ok": True, "path": rel.as_posix(), "kept": str(keep)}


def searchable(folder, rel):
    """The real path of a file the Search view may open and Replace may change: one the Files tree shows unlocked,
    reached without a link, not private (sessions never see a private file, and a search's lines may reach the notepad).
    Raises ValueError in words otherwise."""
    real = locate(folder, rel)
    if real != Path(folder).resolve() / rel:
        raise ValueError(f"{rel} is reached through a link, so it is not searched.")
    if is_private(rel):
        raise ValueError(f"{rel} is private, so it is not searched.")
    if not real.is_file():
        raise ValueError(f"{rel} is not a file that can be searched.")
    return real


def _pattern(query, regex, case, word):
    """The search as VS Code's three switches read it: a regular expression or plain text, case, whole word."""
    try:
        p = str(query) if regex else re.escape(str(query))
        return re.compile(rf"(?<!\w)(?:{p})(?!\w)" if word else p, 0 if case else re.I)
    except re.error as e:
        raise ValueError(f"The search is not a valid regular expression: {e}.") from None


def _u16(text, i):
    """Python's index i in text as JavaScript counts it (UTF-16 code units), so the page cuts the line in the same place."""
    return len(text[:i].encode("utf-16-le")) // 2


def _globs(text):
    return [q for q in (p.strip().removeprefix("./").strip("/") for p in str(text or "").split(",")) if q]


def _matches(rel, globs):
    """VS Code's include and exclude: a glob matches at any depth, and a folder's name matches everything under it.
    shortcut: fnmatch's * also crosses folders (src/*.js matches src/a/b.js); upgrade to a real glob matcher if that misleads."""
    return any(fnmatch.fnmatchcase(rel, f) for g in globs for f in (g, f"{g}/*", f"*/{g}", f"*/{g}/*"))


SHOWN, BEFORE = 300, 40  # a long line is cut to SHOWN characters, BEFORE of them ahead of its first match


def _row(n, line, spans):
    cut = max(0, spans[0][0] - BEFORE) if len(line) > SHOWN else 0
    text = line[cut:cut + SHOWN]
    ranges = [[_u16(text, s - cut), _u16(text, min(e, cut + SHOWN) - cut)] for s, e in spans if s < cut + SHOWN]
    return {"line": n, "text": text, "start": _u16(line, cut), "ranges": ranges}


def search(folder, query, regex=False, case=False, word=False, include="", exclude="", limit=2000):
    """VS Code's Search over the folder, line by line: {"results": [{"path", "matches": [{"line" (1-based), "text",
    "start", "ranges"}]}], "count", "files", "truncated"}. "text" is the line, or SHOWN characters of a long one cut at
    "start"; "ranges" are [start, end] in "text". Offsets count as JavaScript does. Only files searchable() allows,
    never a binary one or one over LIMIT. include and exclude: comma-separated globs. Stops at limit matches (truncated)."""
    pat, inc, exc = _pattern(query, regex, case, word), _globs(include), _globs(exclude)
    results, count = [], 0
    root = Path(folder).resolve()
    if not str(query):
        return {"results": [], "count": 0, "files": 0, "truncated": False}
    for top, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not _why_hidden(d))
        for name in sorted(names):
            rel = (Path(top) / name).relative_to(root).as_posix()
            if (inc and not _matches(rel, inc)) or _matches(rel, exc):
                continue
            try:
                real = searchable(folder, rel)
                data = b"" if real.stat().st_size > LIMIT else real.read_bytes()
            except (ValueError, OSError):
                continue
            if b"\0" in data:
                continue
            found = []
            for n, line in enumerate(data.decode("utf-8", "replace").replace("\r\n", "\n").split("\n"), 1):
                spans = [m.span() for m in pat.finditer(line) if m.end() > m.start()][:limit - count]
                if spans:
                    count += len(spans)
                    found.append(_row(n, line, spans))
                if count >= limit:
                    break
            if found:
                results.append({"path": rel, "matches": found})
            if count >= limit:
                return {"results": results, "count": count, "files": len(results), "truncated": True}
    return {"results": results, "count": count, "files": len(results), "truncated": False}


def replace(folder, path, query, replacement, backups, regex=False, case=False, word=False, line=None, start=None):
    """The Search view's Replace in one file: every match search shows in it, or only the one at line (1-based) and
    start (its offset in that whole line, as search gave it). With regex the replacement may name groups (\\1).
    Saved as the editor saves (write): the backup and the changed-on-disk refusal hold. Returns {"ok", "path", "count"}."""
    searchable(folder, path)
    pat = _pattern(query, regex, case, word)
    raw = read(folder, path, raw=True)
    rows, count = raw["text"].replace("\r\n", "\n").split("\n"), 0

    def swap(m):
        nonlocal count
        if m.end() == m.start():
            return ""
        count += 1
        return m.expand(replacement) if regex else str(replacement)
    try:
        if line is None:
            rows = [pat.sub(swap, r) for r in rows]
        else:
            i = int(line) - 1
            m = next((m for m in pat.finditer(rows[i]) if m.end() > m.start() and _u16(rows[i], m.start()) == start), None) if 0 <= i < len(rows) else None
            if not m:
                raise ValueError(f"That match is no longer in {path}: search again.")
            rows[i] = rows[i][:m.start()] + swap(m) + rows[i][m.end():]
    except re.error as e:
        raise ValueError(f"The replacement is not valid: {e}.") from None
    if count:
        write(folder, path, "\n".join(rows), raw["hash"], backups)
    return {"ok": True, "path": PurePosixPath(path).as_posix(), "count": count}


def main(argv):
    try:
        if argv[:1] == ["entries"] and len(argv) in (2, 3):
            out = entries(*argv[1:])
        elif argv[:1] == ["read"] and len(argv) == 3:
            out = read(argv[1], argv[2])
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except ValueError as e:
        print(json.dumps({"error": str(e)}))
        return 1
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
