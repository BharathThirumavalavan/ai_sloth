#!/usr/bin/env python3
"""The files of a task's folder for the window's Files part, read-only: one directory level at a time, and one file's
text. Nothing outside the folder is ever listed or read, and nothing that looks like a secret.

  filetree.py entries <folder> [sub]     the one level at folder/sub, as JSON
  filetree.py read <folder> <path>       one file, as JSON"""
import codecs
import fnmatch
import json
import os
import re
import sys
from pathlib import Path, PurePosixPath

LIMIT = 1024 * 1024  # a text file up to this many bytes is returned whole
MAX_LINES = 2000     # of a larger one, only this many first lines
LEFT_OUT = {".git", "node_modules"}
SECRET_FOLDERS = {"credentials", ".ssh", ".aws", ".gnupg"}
SECRET_NAMES = ("*.pem", "*.key", "id_rsa*", "id_dsa*", "id_ecdsa*", "id_ed25519*", "*.gpg", "*.p12", "*.pfx", "*.jks", "*.keystore",
                ".npmrc", ".netrc", ".pgpass", "*.tfvars", "kubeconfig", "*secret*", "*credential*",
                ".env*", "*.env", "env", "env.*")  # an environment file under any usual name
# A file that lists the names for others to fill in, without values: the marker ends the name, or only a settings
# format follows it (.env.example, env.example.yml). A name that merely holds the word (id_rsa.example.com) stays locked.
SHOWN_ANYWAY = re.compile(r"\.(?:example|sample|template)(?:\.(?:ya?ml|json|toml|ini|conf|cfg|txt))?$")
# A second guard, for a secret kept in a file with a harmless name: the value never leaves this file.
DOTS = "••••••••"
URL_PASSWORD = re.compile(r"(://[^/\s:@]+:)[^@\s/]{3,}(@)")
# A name says "secret" when one of these is a word of its own in it, however the name joins its words: api_key,
# API-KEY, apiKey, Authorization. A word inside another word (monkey, author, keyboard) does not count.
_WORDS = ("key", "apikey", "secret", "token", "password", "passwd", "passphrase", "pwd", "auth", "authorization", "credential")
SECRET_WORD = (rf"(?:(?<![A-Za-z])(?:{'|'.join(_WORDS)})s?(?![A-Za-z])"
               rf"|(?<![A-Za-z])(?:{'|'.join(_WORDS).upper()})S?(?![A-Za-z])"
               rf"|(?<![A-Z])(?:{'|'.join(w.title() for w in _WORDS)})s?(?![a-z]))")
# The value of such a name: all of a quoted one up to its closing quote, spaces too; of an unquoted one, everything up
# to the next space (a # or a comma is part of it). The scheme word of a sign-in header (Bearer) is not the value.
# Left as they are: a plain number, and a placeholder ($NAME, {{name}}, <your token>).
# shortcut: an unquoted value with spaces in it is masked up to its first space only; upgrade if a settings format
# that allows such values (properties files) must be covered.
SECRET_VALUE = re.compile(rf"""((?<![\w.-])["']?[\w.-]*?{SECRET_WORD}[\w.-]*["']?[ \t]*[:=][ \t]*["']?(?:(?i:bearer|basic|digest|token)[ \t]+)?)"""
                          rf"""(?!\d+\b)(?![${{<])(?:(?<=")[^"\n]{{8,}}(?=")|(?<=')[^'\n]{{8,}}(?=')|[^\s"']{{8,}})""")
# In code such a name is mostly a variable, so code keeps its values; every other kind of file is treated as settings.
CODE = {".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rs", ".java", ".kt", ".rb", ".php", ".c", ".h", ".cc", ".cpp",
        ".cs", ".swift", ".css", ".scss", ".html", ".vue", ".svelte", ".sql", ".lua", ".dart"}


class Locked(ValueError):
    """The path is there but looks like a secret: it may be named in a listing, and is never opened."""


def _why_hidden(name):
    """Why a file or folder of this name is never listed or read, in words for the user; '' when it may be shown."""
    low = name.lower()
    if low in LEFT_OUT:
        return f"{name} folders are left out"
    named = any(fnmatch.fnmatchcase(low, p) for p in SECRET_NAMES) and not SHOWN_ANYWAY.search(low)
    if low in SECRET_FOLDERS or named:
        return "it looks like a secret (an environment file, a key, or something in a credentials folder)"
    return ""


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


def masked(name, text):
    """The text with every value that looks like a secret replaced by dots, and how many were replaced: a password
    inside an address in any file, and outside code the value of a name that says key, secret, token or password."""
    text, n = URL_PASSWORD.subn(rf"\1{DOTS}\2", text)
    if PurePosixPath(name).suffix.lower() not in CODE:
        text, more = SECRET_VALUE.subn(lambda m: m[1] + DOTS, text)
        n += more
    return text, n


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


def read(folder, path):
    """One file: {"path", "name", "size", "binary", "truncated", "text", "lines", "hidden"}. "hidden" counts the values
    replaced by dots because they look like secrets (masked). A text file up to LIMIT bytes comes
    whole. A larger one comes as its first MAX_LINES lines, taken from its first LIMIT bytes, with truncated true. A
    file with a zero byte in what was read is binary: text "" and binary true. "lines" counts the lines of "text"."""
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
           "truncated": False, "text": "", "lines": 0, "hidden": 0}
    if out["binary"]:
        return out
    truncated = len(data) > LIMIT
    # final=False drops a character cut in half at the limit instead of showing a broken one
    text = codecs.getincrementaldecoder("utf-8")("replace").decode(data[:LIMIT], final=not truncated)
    if truncated:
        rows = text.split("\n")
        if len(rows) > MAX_LINES:
            text = "\n".join(rows[:MAX_LINES]) + "\n"
    lines = text.count("\n") + (1 if text and not text.endswith("\n") else 0)
    text, hidden = masked(shown.name, text)
    return {**out, "truncated": truncated, "text": text, "lines": lines, "hidden": hidden}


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
