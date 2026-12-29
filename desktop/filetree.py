#!/usr/bin/env python3
HELP = """The files of a task's folder for the window's Files part: one directory level at a time, one file's text, and the
user's own edits, search and replace from the window. Nothing outside the folder
is ever listed, read or written, and nothing that looks like a key. Environment files, a credentials folder and files named for a secret or a credential
are the user's to read and edit here, as they are, marked "private" so the window never copies them to the notepad;
sessions never see them (the guard in skill/scripts/cards.py refuses them every way a session could reach one).

  filetree.py entries <folder> [sub]     the one level at folder/sub, as JSON
  filetree.py read <folder> <path>       one file, as JSON"""
import codecs
import fnmatch
import hashlib
import itertools
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path, PurePosixPath

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "skill/scripts"))
import disk
import group_read
import system

LIMIT = 50 * 1024 * 1024
PREVIEW = 1024 * 1024
MAX_LINES = 2000
FIRST_ROWS = 50
LEFT_OUT = {".git"}
NOT_WALKED = {"node_modules"}
NOT_SEARCHED = {".cache"}
SEARCH_SECONDS = 10
BOMS = ((codecs.BOM_UTF8, "utf-8-sig"), (codecs.BOM_UTF16_LE, "utf-16-le"), (codecs.BOM_UTF16_BE, "utf-16-be"))
UTF16_BOMS = {name: bom for bom, name in BOMS[1:]}
SECRET_FOLDERS = {".ssh", ".aws", ".gnupg"}
SECRET_NAMES = ("*.pem", "*.key", "id_rsa*", "id_dsa*", "id_ecdsa*", "id_ed25519*", "*.gpg", "*.p12", "*.pfx", "*.jks", "*.keystore",
                ".npmrc", ".netrc", ".pgpass", "*.tfvars", "kubeconfig")
ENV_NAMES = (".env*", "*.env", "env", "env.*")
PRIVATE_FOLDERS = {"credentials"}
PRIVATE_NAMES = ("*secret*", "*credential*")
DATA_EXT = {"", ".json", ".yml", ".yaml", ".toml", ".ini", ".txt", ".conf", ".cfg", ".properties", ".xml", ".csv", ".env", ".key", ".pem",
            ".p12", ".pfx", ".jks", ".keystore", ".gpg", ".asc"}
SHOWN_ANYWAY = re.compile(r"\.(?:example|sample|template)(?:\.(?:ya?ml|json|toml|ini|conf|cfg|txt))?$")


class OutsideError(ValueError):
    pass


def _why_hidden(name):
    return f"{name} folders are left out" if name.lower() in LEFT_OUT else ""


class Changed(ValueError):
    pass


class Taken(ValueError):
    pass


def is_env(name):
    low = PurePosixPath(name).name.lower()
    return any(fnmatch.fnmatchcase(low, p) for p in ENV_NAMES) and not SHOWN_ANYWAY.search(low)


def is_private(*paths):
    for p in paths:
        parts = [x.lower() for x in PurePosixPath(p).parts]
        low = parts[-1] if parts else ""
        sample = SHOWN_ANYWAY.search(low)
        named = any(fnmatch.fnmatchcase(low, n) for n in PRIVATE_NAMES) and PurePosixPath(low).suffix in DATA_EXT and not sample
        key = any(fnmatch.fnmatchcase(low, n) for n in SECRET_NAMES) and not sample
        if is_env(low) or (PRIVATE_FOLDERS | SECRET_FOLDERS) & set(parts) or named or key:
            return True
    return False


def set_mode(fd: int, mode: int) -> None:
    if not system.WINDOWS:
        os.fchmod(fd, mode)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encoding_of(data: bytes, final: bool = True) -> str:
    for bom, name in BOMS:
        if data.startswith(bom):
            return name
    if b"\0" in data:
        return ""
    for name in ("utf-8", "cp1252"):
        try:
            codecs.getincrementaldecoder(name)().decode(data, final=final)
            return name
        except UnicodeDecodeError:
            continue
    return "latin-1"


def decoded(data: bytes, encoding: str, final: bool = True, errors: str = "strict") -> str:
    return codecs.getincrementaldecoder(encoding)(errors).decode(data[len(UTF16_BOMS.get(encoding, b"")):], final=final)


def not_editable(path: str, binary: bool) -> ValueError:
    return ValueError(f"{path} is {'a binary file' if binary else f'over {LIMIT >> 20} MB'}, so it cannot be edited here.")


def line_ends(text: str) -> tuple[int, int]:
    crlf = text.count("\r\n")
    return crlf, text.count("\n") - crlf


def eol_of(text: str) -> str:
    crlf, lf = line_ends(text)
    return "mixed" if crlf and lf else "CRLF" if crlf else "LF"


GIT_LETTER = {"M": "M", "T": "M", "A": "A", "C": "A", "D": "D", "R": "R"}
CONFLICT = {"DD", "AU", "UD", "UA", "DU", "AA", "UU"}
STRONGEST = "CDMRAU"


def prefix_in_repository(real: Path) -> str | None:
    top = next((p for p in (real, *real.parents) if (p / ".git").exists()), None)
    if top is None:
        return None
    return "" if top == real else f"{real.relative_to(top).as_posix()}/"


def git_marks(real):
    prefix = prefix_in_repository(real)
    status = ("status", "--porcelain=v1", "-z", "--ignored=matching", "-unormal", "--", ".")
    raw = "" if prefix is None else group_read.git(real, *status) or ""
    marks, every, it = {}, None, iter(raw.split("\0"))
    for rec in it:
        xy, path = rec[:2], rec[3:]
        if "R" in xy or "C" in xy:
            next(it, "")
        if len(rec) < 4:
            continue
        mark = "ignored" if xy == "!!" else "U" if xy == "??" else "C" if xy in CONFLICT else GIT_LETTER.get(xy[1] if xy[1] != " " else xy[0])
        if not mark:
            continue
        if path.endswith("/") and prefix.startswith(path):
            every = mark
            continue
        if not path.startswith(prefix):
            continue
        name, inside, rest = path[len(prefix):].partition("/")
        if mark == "ignored":
            if not rest:
                marks[name] = mark
        elif not inside:
            marks[name] = mark
        elif name not in marks or STRONGEST.index(mark) < STRONGEST.find(marks[name]):
            marks[name] = mark
    return marks, every


def locate(folder, rel):
    root = Path(folder).resolve()
    real = (root / rel).resolve()
    if real != root and root not in real.parents:
        raise OutsideError(f"{rel} is outside this folder, so it is not shown.")
    asked = () if os.path.isabs(rel) else PurePosixPath(system.shell_path(rel)).parts
    for part in (*asked, *real.relative_to(root).parts):
        why = _why_hidden(part)
        if why:
            raise ValueError(f"{rel} is not shown: {why}.")
    return real



def locate_listed(folder: str | Path, rel: str, entry: os.DirEntry, parent: Path) -> Path:
    if system.is_folder_link(entry):
        return locate(folder, rel)
    if why := _why_hidden(entry.name):
        raise ValueError(f"{rel} is not shown: {why}.")
    return parent / entry.name


def _closed(entry: dict) -> bool:
    return bool(entry.get("private") or entry.get("outside")) or entry["name"].lower() in NOT_WALKED


def _walked(name: str) -> bool:
    return not _why_hidden(name) and name.lower() not in NOT_WALKED


def _shown_order(is_dir: bool, name: str) -> tuple[bool, str, str]:
    return not is_dir, name.casefold(), name


def _in_order(found) -> list[os.DirEntry]:
    return sorted(found, key=lambda e: _shown_order(e.is_dir(), e.name))


def _compacted(folder, e):
    while e["dir"] and not _closed(e):
        try:
            inner = list(itertools.islice(_level(folder, e["path"])[1], 2))
        except ValueError:
            break
        if len(inner) != 1 or not inner[0]["dir"] or _closed(inner[0]):
            break
        e["name"], e["path"] = f"{e['name']}/{inner[0]['name']}", inner[0]["path"]
    return e


def entries(folder, sub="", compact=False):
    real, listed = _level(folder, system.shell_path(sub))
    out = list(listed)
    marks, every = git_marks(real)
    for e in out:
        mark = marks.get(e["name"], every) or (None if _walked(e["name"]) else "ignored")
        if mark:
            e["git"] = mark
        if compact:
            _compacted(folder, e)
    return sorted(out, key=lambda e: _shown_order(e["dir"], e["name"]))


def first_entries(folder, sub="", compact=False):
    real, listed = _level(folder, system.shell_path(sub), _in_order)
    out = list(itertools.islice(listed, FIRST_ROWS))
    total = len(os.listdir(real))
    if total <= 2 * FIRST_ROWS:
        return {"entries": entries(folder, sub, compact)}
    return {"entries": [_compacted(folder, e) for e in out] if compact else out, "total": total}


def _level(folder, sub, order=iter):
    real = locate(folder, sub)
    if not real.is_dir():
        raise ValueError(f"{sub} is not a folder.")
    return real, _listed(folder, sub, real, order)


def _child(parent: str, name: str) -> str:
    return name if parent in ("", ".") else f"{parent}/{name}"


def _listed(folder, sub, real, order):
    root = Path(folder).resolve()
    shown, inside = PurePosixPath(sub).as_posix(), real.relative_to(root).as_posix()
    try:
        with os.scandir(real) as found:
            for entry in order(found):
                path = _child(shown, entry.name)
                try:
                    link = system.is_folder_link(entry)
                    target = locate_listed(folder, path, entry, real)
                    is_dir = target.is_dir() if link else entry.is_dir()
                    if not is_dir and not (target.is_file() if link else entry.is_file()):
                        continue
                    size = None if is_dir else target.stat().st_size
                except OutsideError:
                    yield {"name": entry.name, "path": path, "dir": entry.is_dir(), "size": None, "outside": True}
                    continue
                except (ValueError, OSError):
                    continue
                names = {path, target.relative_to(root).as_posix() if link else _child(inside, entry.name)}
                yield {"name": entry.name, "path": path, "dir": is_dir, "size": size, **({"private": True} if is_private(*names) else {})}
    except OSError as e:
        raise ValueError(f"{sub or 'This folder'} could not be listed: {e.strerror}.") from e


def _folders_to_walk(top: str, dirs: list[str]) -> list[str]:
    # os.walk leaves out linked folders itself, but not the junctions Windows links folders with.
    kept = (d for d in dirs if _walked(d) and d not in NOT_SEARCHED and not system.is_folder_link(Path(top, d)))
    return sorted(kept, key=lambda d: (d.startswith("."), d))


class Newest:
    def __init__(self) -> None:
        self.asked: object = None
        self.turn = 0
        self.lock = threading.Lock()

    def start(self, turn: int | None = None) -> Callable[[], bool]:
        mine, until = object(), time.monotonic() + SEARCH_SECONDS
        with self.lock:
            if turn is not None and turn < self.turn:
                return lambda: True
            self.asked, self.turn = mine, turn or self.turn
        return lambda: self.asked is not mine or time.monotonic() > until


def never() -> bool:
    return False


def _files(root: Path, over: Callable[[], bool]) -> Iterator[str]:
    for top, dirs, names in os.walk(root):
        if over():
            return
        dirs[:] = _folders_to_walk(top, dirs)
        inside = Path(top).relative_to(root).as_posix()
        for name in sorted(names):
            if over():
                return
            yield _child(inside, name)


def _reading_order(rel: str) -> list[tuple[bool, bool, str]]:
    *folders, name = rel.split("/")
    return [*((True, f.startswith("."), f) for f in folders), (False, False, name)]


def _kept_by_git(root: Path, inside: str) -> list[str]:
    here = root / inside
    in_repository = (here / ".git").exists() if inside else prefix_in_repository(here) is not None
    listed = group_read.git(here, "ls-files", "-z", "--cached", "--others", "--exclude-standard") if in_repository else None
    names = {n.rstrip("/") for n in (listed or "").split("\0") if n}
    return sorted((n for n in names if not (NOT_WALKED | NOT_SEARCHED) & set(n.split("/"))), key=_reading_order)


def _files_to_search(root: Path, over: Callable[[], bool], inside: str = "") -> Iterator[str]:
    here, kept = root / inside, _kept_by_git(root, inside)
    if not kept:
        try:
            level = list(os.scandir(here))
        except OSError:
            return
        folders = [e.name for e in level if e.is_dir(follow_symlinks=False)]
        kept = [*sorted(e.name for e in level if e.name not in folders), *_folders_to_walk(str(here), folders)]
    for name in kept:
        if over():
            return
        rel, at = _child(inside, name), here / name
        if at.is_dir() and not at.is_symlink():
            yield from _files_to_search(root, over, rel)
        else:
            yield rel


def paths(folder: str | Path, limit: int = 20000, over: Callable[[], bool] = never) -> list[str]:
    root, out = Path(folder).resolve(), []
    for rel in _files(root, over):
        try:
            file = root / rel
            if (locate(folder, rel) if file.is_symlink() or _why_hidden(file.name) else file).is_file():
                out.append(rel)
        except ValueError:
            continue
        if len(out) >= limit:
            return out
    return out


def read(folder, path, raw=False):
    real = locate(folder, path)
    if not real.is_file():
        raise ValueError(f"{path} is not a file that can be shown." if real.exists() else f"{path} does not exist.")
    try:
        with open(real, "rb") as f:
            size = os.fstat(f.fileno()).st_size
            data = f.read(LIMIT if size <= LIMIT else PREVIEW)
    except OSError as e:
        raise ValueError(f"{path} could not be read: {e.strerror}.") from e
    shown, truncated = PurePosixPath(system.shell_path(path)), size > LIMIT
    encoding = encoding_of(data, final=not truncated)
    out = {"path": shown.as_posix(), "name": shown.name, "size": size, "binary": not encoding, "encoding": encoding,
           "truncated": False, "text": "", "lines": 0, **({"env": True} if is_env(shown.name) else {}),
           **({"private": True} if is_private(shown.as_posix(), real.relative_to(Path(folder).resolve()).as_posix()) else {})}
    if raw:
        if out["binary"] or truncated:
            raise not_editable(path, out["binary"])
        try:
            text = decoded(data, encoding)
        except UnicodeDecodeError:
            raise ValueError(f"{path} is not valid {encoding} text, so it cannot be edited here.") from None
        lines = text.count("\n") + (1 if text and not text.endswith("\n") else 0)
        return {**out, "text": text, "lines": lines, "eol": eol_of(text), "hash": digest(data)}
    if out["binary"]:
        return out
    text = decoded(data, encoding, final=not truncated, errors="replace")
    if truncated:
        rows = text.split("\n")
        if len(rows) > MAX_LINES:
            text = "\n".join(rows[:MAX_LINES]) + "\n"
    lines = text.count("\n") + (1 if text and not text.endswith("\n") else 0)
    return {**out, "truncated": truncated, "text": text, "lines": lines, "eol": eol_of(text)}


def write(folder, path, text, hash, backups, force=False):
    real = locate(folder, path)
    if not real.is_file():
        raise ValueError(f"{path} is not a file that can be saved." if real.exists() else f"{path} does not exist.")
    old = real.read_bytes()
    encoding = encoding_of(old)
    if not encoding or len(old) > LIMIT:
        raise not_editable(path, not encoding)
    if not force and digest(old) != hash:
        raise Changed(f"{path} changed on disk since you opened it.")
    text = str(text).replace("\r\n", "\n")
    crlf, lf = line_ends(decoded(old, encoding, errors="replace"))
    try:
        data = UTF16_BOMS.get(encoding, b"") + (text.replace("\n", "\r\n") if crlf > lf else text).encode(encoding)
    except UnicodeEncodeError as e:
        held = e.object[e.start:e.end]
        raise ValueError(f"{path} is {encoding} text, which cannot hold {held!r}, so it was not saved.") from None
    keep = Path(backups) / real.relative_to(Path(folder).resolve())
    keep.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = disk.open_unlinked(keep, os.O_WRONLY | os.O_CREAT | os.O_TRUNC)
    with os.fdopen(fd, "wb") as f:
        set_mode(f.fileno(), 0o600)
        f.write(old)
    fd, tmp = tempfile.mkstemp(dir=real.parent, prefix=f".{real.name}.", suffix=".saving")
    try:
        with os.fdopen(fd, "wb") as f:
            set_mode(f.fileno(), real.stat().st_mode & 0o7777)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        system.replace_file(tmp, real)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return {"ok": True, "path": PurePosixPath(system.shell_path(path)).as_posix(), "size": len(data), "hash": digest(data)}


def _new_place(folder, path, what="file"):
    name = system.shell_path(path).strip()
    rel = PurePosixPath(name)
    # On Windows a colon names a drive or a hidden stream of a file, never part of a name.
    if not name or rel.is_absolute() or (system.WINDOWS and ":" in name) or any(p in (".", "..") for p in name.split("/")) or "\\" in name or "\0" in name or name.endswith("/"):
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
        os.close(os.open(parent / rel.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | system.NO_FOLLOW, 0o600 if is_private(rel.as_posix()) else 0o644))
    except FileExistsError:
        raise ValueError(f"{rel} is already there.") from None
    except OSError as e:
        raise ValueError(f"{rel} could not be made: {e.strerror}.") from e
    return read(folder, rel.as_posix(), raw=True)


def _existing(folder, path):
    rel = PurePosixPath(system.shell_path(path).strip())
    locate(folder, rel.as_posix())
    at = Path(folder).resolve() / rel
    if not rel.parts or rel.is_absolute() or Path(rel).drive or ".." in rel.parts or at == Path(folder).resolve() or not os.path.lexists(at):
        raise ValueError(f"{rel} is not a file or folder in this folder.")
    return at, rel


def _stay_private(at: Path, rel: PurePosixPath, dest: PurePosixPath, done: str) -> None:
    inside = [p.relative_to(at) for p in at.rglob("*") if p.is_file()] if at.is_dir() and not at.is_symlink() else [PurePosixPath()]
    for sub in inside:
        if is_private((rel / sub).as_posix()) and not is_private((dest / sub).as_posix()):
            raise ValueError(f"{rel / sub} is private, so it is not {done} where the team's sessions could read it.")


def copy_in(folder: str | Path, source: str | Path, into: str, backups: str | Path, replace: bool = False) -> dict:
    source = Path(source)
    rel = PurePosixPath(system.shell_path(into or ".")) / source.name
    place = locate(folder, rel.parent.as_posix()) / source.name
    taken = os.path.lexists(place)
    if source.is_dir() and source.resolve() in place.resolve().parents:
        raise ValueError(f"{source.name} cannot be copied into itself.")
    if taken and (place.is_dir() or source.is_dir() or place.samefile(source)):
        raise ValueError(f"{rel} is already there.")
    if taken and not replace:
        raise Taken(f"{rel} is already there.")
    if not taken:
        _new_place(folder, rel.as_posix())
    _stay_private(source, PurePosixPath(source.as_posix()), rel, "copied")
    try:
        # Copied whole beside its place first, so a copy that fails leaves the old file as it was.
        with tempfile.TemporaryDirectory(dir=place.parent, prefix=".copying-") as beside:
            made = Path(beside) / source.name
            if source.is_dir():
                shutil.copytree(source, made, symlinks=True)
            else:
                shutil.copy2(source, made)
            if taken:
                delete(folder, rel.as_posix(), backups)
            os.rename(made, place)
    except (OSError, shutil.Error) as e:
        raise ValueError(f"{source.name} could not be copied: {getattr(e, 'strerror', None) or e}.") from e
    return {"ok": True, "path": rel.as_posix()}


def move(folder, path, to):
    at, rel = _existing(folder, path)
    parent, dest = _new_place(folder, to, "folder" if at.is_dir() else "file")
    _stay_private(at, rel, dest, "moved")
    try:
        os.rename(at, parent / dest.name)
    except OSError as e:
        raise ValueError(f"{rel} could not be moved: {e.strerror}.") from e
    return {"ok": True, "path": dest.as_posix()}


def delete(folder, path, backups):
    at, rel = _existing(folder, path)
    keep = Path(backups) / "deleted" / f"{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 10**9}" / rel
    keep.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        shutil.move(str(at), str(keep))
    except OSError as e:
        raise ValueError(f"{rel} could not be deleted: {e.strerror}.") from e
    return {"ok": True, "path": rel.as_posix(), "kept": system.shell_path(keep)}


def searchable(folder, rel):
    real = locate(folder, rel)
    if real != Path(folder).resolve() / rel:
        raise ValueError(f"{rel} is reached through a link, so it is not searched.")
    if is_private(rel):
        raise ValueError(f"{rel} is private, so it is not searched.")
    if not real.is_file():
        raise ValueError(f"{rel} is not a file that can be searched.")
    return real


def _pattern(query, regex, case, word):
    try:
        p = str(query) if regex else re.escape(str(query))
        return re.compile(rf"(?<!\w)(?:{p})(?!\w)" if word else p, 0 if case else re.I)
    except re.error as e:
        raise ValueError(f"The search is not a valid regular expression: {e}.") from None


def _u16(text, i):
    return len(text[:i].encode("utf-16-le")) // 2


def _globs(text):
    return [q for q in (p.strip().removeprefix("./").strip("/") for p in str(text or "").split(",")) if q]


def _matches(rel, globs):
    return any(fnmatch.fnmatchcase(rel, f) for g in globs for f in (g, f"{g}/*", f"*/{g}", f"*/{g}/*"))


SHOWN, BEFORE = 300, 40


def _row(n, line, spans):
    cut = max(0, spans[0][0] - BEFORE) if len(line) > SHOWN else 0
    text = line[cut:cut + SHOWN]
    ranges = [[_u16(text, s - cut), _u16(text, min(e, cut + SHOWN) - cut)] for s, e in spans if s < cut + SHOWN]
    return {"line": n, "text": text, "start": _u16(line, cut), "ranges": ranges}


def _spans(pat: re.Pattern[str], text: str) -> list[tuple[int, int]]:
    return [m.span() for m in pat.finditer(text) if m.end() > m.start()]


def line_finder(query: str, regex: bool, case: bool, word: bool) -> Callable[[str], list[dict]]:
    pat = _pattern(query, regex, case, word)
    return lambda text: [_row(n, line, spans) for n, line in enumerate(text.replace("\r\n", "\n").split("\n"), 1) if (spans := _spans(pat, line))]


def _name_found(folder: str | Path, rel: str, pat: re.Pattern[str]) -> tuple[list[dict], int]:
    name = PurePosixPath(rel).name
    spans = _spans(pat, name)
    if not spans:
        return [], 0
    searchable(folder, rel)
    return [_row(1, name, spans)], 1


def _lines_found(folder: str | Path, rel: str, pat: re.Pattern[str], literal: bool, most: int, over: Callable[[], bool]) -> tuple[list[dict], int]:
    real = searchable(folder, rel)
    data = b"" if real.stat().st_size > LIMIT else real.read_bytes()
    found, count = [], 0
    if b"\0" in data:
        return found, count
    text = data.decode("utf-8", "replace")
    if literal and not pat.search(text):
        return found, count
    for n, line in enumerate(text.replace("\r\n", "\n").split("\n"), 1):
        spans = _spans(pat, line)[:most - count]
        if spans:
            count += len(spans)
            found.append(_row(n, line, spans))
        if count >= most or over():
            break
    return found, count


def search(folder: str | Path, query: str, regex: bool = False, case: bool = False, word: bool = False, include: str = "", exclude: str = "",
           limit: int = 2000, names: bool = False, over: Callable[[], bool] = never, skip: int = 0, seconds: float | None = None) -> dict:
    pat, inc, exc = _pattern(query, regex, case, word), _globs(include), _globs(exclude)
    results, count, until = [], 0, None
    for n, rel in enumerate(_files_to_search(Path(folder).resolve(), over) if str(query) else ()):
        if n < skip:
            continue
        until = until or (seconds and time.monotonic() + seconds)
        if until and n > skip and time.monotonic() > until:
            return {"results": results, "count": count, "files": len(results), "truncated": False, "unfinished": False, "next": n}
        if (inc and not _matches(rel, inc)) or _matches(rel, exc):
            continue
        try:
            found, more = _name_found(folder, rel, pat) if names else _lines_found(folder, rel, pat, not regex, limit - count, over)
        except (ValueError, OSError):
            continue
        if found:
            results.append({"path": rel, "matches": found})
            count += more
        if count >= limit:
            return {"results": results, "count": count, "files": len(results), "truncated": True, "unfinished": False}
    return {"results": results, "count": count, "files": len(results), "truncated": False, "unfinished": over()}


def replace(folder, path, query, replacement, backups, regex=False, case=False, word=False, line=None, start=None):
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
    return {"ok": True, "path": PurePosixPath(system.shell_path(path)).as_posix(), "count": count}


def main(argv):
    try:
        if argv[:1] == ["entries"] and len(argv) in (2, 3):
            out = entries(*argv[1:])
        elif argv[:1] == ["read"] and len(argv) == 3:
            out = read(argv[1], argv[2])
        else:
            print(HELP, file=sys.stderr)
            return 2
    except ValueError as e:
        print(json.dumps({"error": str(e)}))
        return 1
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
