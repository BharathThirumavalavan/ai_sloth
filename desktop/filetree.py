#!/usr/bin/env python3
"""The files of a task's folder for the window's Files part: one directory level at a time, one file's text, and the
user's own edits from the window (write, create). Nothing outside the folder is ever listed, read or written, and
nothing that looks like a key. Environment files, a credentials folder and files named for a secret or a credential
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
import sys
import tempfile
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



def entries(folder, sub=""):
    """The one directory level at folder/sub: [{"name", "path", "dir", "size"}], directories first, then files, each
    sorted by name without regard to case. "path" is relative to folder with "/" separators; "size" is bytes, None for
    a directory. Left out: what _why_hidden names, links that lead outside or nowhere, and anything that is neither a
    folder nor a plain file."""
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
    return sorted(out, key=lambda e: (not e["dir"], e["name"].casefold(), e["name"]))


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


def create(folder, path):
    """A new, empty file the user named in the window, never over one that is there. The name is a path inside the
    folder ("app/settings.yml") into a folder that exists: no "..", no full path, no key's name. An environment file
    is readable by its owner only. Returns read(raw=True) of it, for the editor."""
    name = str(path).strip()
    rel = PurePosixPath(name)
    if not name or rel.is_absolute() or any(p in (".", "..") for p in name.split("/")) or "\\" in name or "\0" in name or name.endswith("/"):
        raise ValueError("Name the file with a path inside this folder, like app/settings.yml.")
    parent = locate(folder, rel.parent.as_posix())
    if not parent.is_dir():
        raise ValueError(f"{rel.parent} is not a folder.")
    why = _why_hidden(rel.name)
    if why:
        raise ValueError(f"{rel} cannot be made here: {why}.")
    try:
        os.close(os.open(parent / rel.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600 if is_private(rel.as_posix()) else 0o644))
    except FileExistsError:
        raise ValueError(f"{rel} is already there.") from None
    except OSError as e:
        raise ValueError(f"{rel} could not be made: {e.strerror}.") from e
    return read(folder, rel.as_posix(), raw=True)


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
