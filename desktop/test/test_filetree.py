#!/usr/bin/env python3
import errno
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import filetree
import portable
from portable import mode, mode_of, system

D = Path(tempfile.mkdtemp(prefix="sloth-filetree-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
portable.limit_run()
portable.leave_out_git_settings()
ROOT, OUTSIDE = D / "task", D / "outside"
passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r:.400}\n     want {want!r:.400}")


def refused(name, call, want):
    try:
        got = f"returned {call()!r:.200}"
    except ValueError as e:
        got = str(e)
    check(name, got, want)


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data, bytes) else data.encode())


REAL_LIMIT, filetree.LIMIT = filetree.LIMIT, filetree.PREVIEW
BIG_LINE = "line {:05d} " + "x" * 388 + "\n"
big = "".join(BIG_LINE.format(i) for i in range(3000))

put(OUTSIDE / "private.txt", "not for the window\n")
for name, data in {
    "alpha.txt": "one\ntwo\n", "Zeta.txt": "z", "beta.md": "# Title\n", "data.bin": b"\x89PNG\x00\x01\x02", "big.log": big,
    "b_dir/inner.txt": "inner", "b_dir/deep/x.txt": "x", "A_dir/edge.txt": "x\n" * (filetree.LIMIT // 2),
    "A_dir/long.txt": "y" * 1_500_000, "A_dir/cut.txt": "é" * 600_000, ".git/HEAD": "ref", "node_modules/pkg/index.js": "1",
    "credentials/fake.txt": "FAKE", ".env": "FAKE=1", ".env.local": "FAKE=2", ".env.example": "NAME=\n",
    "server.pem": "FAKE", "site.key": "FAKE", ".ssh/config": "FAKE", "id_rsa.pub": "FAKE", "vault.gpg": "FAKE",
}.items():
    put(ROOT / name, data)
system.link_folder(OUTSIDE, ROOT / "out_dir")
FILE_LINKS = {"out_link.txt": OUTSIDE / "private.txt", "plain_name.txt": ROOT / ".env", "in_link.txt": ROOT / "alpha.txt", "broken.txt": ROOT / "nowhere"}
LINKED = {name for name, target in FILE_LINKS.items() if portable.link(target, ROOT / name)}
NO_LINK = {*FILE_LINKS, "link.txt"} if not LINKED else set()
if NO_LINK:
    portable.skip(f"every row and case about a link to a file: {', '.join(sorted(NO_LINK))}", "this Windows account may not make links to files")
if not system.WINDOWS:
    os.mkfifo(ROOT / "pipe")


def there(rows: list) -> list:
    return [row for row in rows if (row["name"] if isinstance(row, dict) else row if isinstance(row, str) else row[0]) not in NO_LINK]


folder = lambda name: {"name": name, "path": name, "dir": True, "size": None}
file = lambda name, size: {"name": name, "path": name, "dir": False, "size": size}

TOP = filetree.entries(ROOT)
check("top level: key files, .ssh, credentials and environment files are listed like any file, marked private; .git left out, node_modules listed",
      (sorted(e["name"] for e in TOP if e.get("private")), [e["name"] for e in TOP if e["name"] in (".git", "node_modules")]),
      (sorted(there([".ssh", "credentials", ".env", ".env.local", "plain_name.txt", "server.pem", "site.key", "id_rsa.pub", "vault.gpg"])), ["node_modules"]))
private = lambda e: {**e, "private": True}
check("top level: folders first, sorted without regard to case; node_modules dimmed, links leading out marked outside",
      TOP, there([
          private(folder(".ssh")), folder("A_dir"), folder("b_dir"), private(folder("credentials")), {**folder("node_modules"), "git": "ignored"},
          {**folder("out_dir"), "outside": True}, private(file(".env", 6)), file(".env.example", 6), private(file(".env.local", 6)),
          file("alpha.txt", 8), file("beta.md", 8), file("big.log", 1_200_000), file("data.bin", 7), private(file("id_rsa.pub", 4)), file("in_link.txt", 8),
          {**file("out_link.txt", None), "outside": True}, private(file("plain_name.txt", 6)), private(file("server.pem", 4)), private(file("site.key", 4)),
          private(file("vault.gpg", 4)), file("Zeta.txt", 1)]))
check("one level only: a sub-folder's own files are not in its parent's list",
      filetree.entries(ROOT, "b_dir"), [
          {"name": "deep", "path": "b_dir/deep", "dir": True, "size": None},
          {"name": "inner.txt", "path": "b_dir/inner.txt", "dir": False, "size": 5}])
check("a sub-folder two levels down", filetree.entries(ROOT, "b_dir/deep"),
      [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}])

check("a text file comes whole", filetree.read(ROOT, "alpha.txt"),
      {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "encoding": "utf-8", "truncated": False, "text": "one\ntwo\n", "lines": 2, "eol": "LF"})
check("a file in a sub-folder", filetree.read(ROOT, "b_dir/inner.txt"),
      {"path": "b_dir/inner.txt", "name": "inner.txt", "size": 5, "binary": False, "encoding": "utf-8", "truncated": False, "text": "inner", "lines": 1, "eol": "LF"})
if LINKED:
    check("a link that stays inside the folder is read", filetree.read(ROOT, "in_link.txt")["text"], "one\ntwo\n")
check(".env.example is allowed", filetree.read(ROOT, ".env.example")["text"], "NAME=\n")
check("a binary file", filetree.read(ROOT, "data.bin"),
      {"path": "data.bin", "name": "data.bin", "size": 7, "binary": True, "encoding": "", "truncated": False, "text": "", "lines": 0})

got = filetree.read(ROOT, "big.log")
check("over the limit: the first 2000 lines", got["text"] == "".join(BIG_LINE.format(i) for i in range(2000)), True)
check("over the limit: the rest of the answer", {k: v for k, v in got.items() if k != "text"},
      {"path": "big.log", "name": "big.log", "size": 1_200_000, "binary": False, "encoding": "utf-8", "truncated": True, "lines": 2000, "eol": "LF"})
got = filetree.read(ROOT, "A_dir/edge.txt")
check("exactly at the limit: whole", (got["size"], got["truncated"], got["lines"], len(got["text"])),
      (1_048_576, False, 524_288, 1_048_576))
got = filetree.read(ROOT, "A_dir/long.txt")
check("over the limit in one line: only the first megabyte", (got["truncated"], got["lines"], got["text"] == "y" * 1_048_576),
      (True, 1, True))
got = filetree.read(ROOT, "A_dir/cut.txt")
check("a character cut in half at the limit is dropped, not shown broken", (got["truncated"], got["text"] == "é" * 524_288),
      (True, True))

refused("a read outside the folder", lambda: filetree.read(ROOT, "../outside/private.txt"),
        "../outside/private.txt is outside this folder, so it is not shown.")
refused("a read outside the folder by its full path", lambda: filetree.read(ROOT, str(OUTSIDE / "private.txt")),
        f"{OUTSIDE / 'private.txt'} is outside this folder, so it is not shown.")
if LINKED:
    refused("a read through a link leading out", lambda: filetree.read(ROOT, "out_link.txt"),
            "out_link.txt is outside this folder, so it is not shown.")
refused("a read through a linked folder leading out", lambda: filetree.read(ROOT, "out_dir/private.txt"),
        "out_dir/private.txt is outside this folder, so it is not shown.")
refused("a list outside the folder", lambda: filetree.entries(ROOT, ".."), ".. is outside this folder, so it is not shown.")
refused("a list through a link leading out", lambda: filetree.entries(ROOT, "out_dir"),
        "out_dir is outside this folder, so it is not shown.")
for name in ("server.pem", "site.key", "id_rsa.pub", "vault.gpg", ".ssh/config"):
    check(f"a key file opens for the user, private: {name}", (lambda r: (r["text"], r.get("private")))(filetree.read(ROOT, name)), ("FAKE", True))
for name, text in there([(".env", "FAKE=1"), (".env.local", "FAKE=2"), ("plain_name.txt", "FAKE=1")]):
    got = filetree.read(ROOT, name)
    check(f"an environment file opens for the user: {name}, marked as one only by its own name", (got["text"], got.get("env")),
          (text, True if name.startswith(".env") else None))
check(".env.example is a sample, not an environment file", filetree.read(ROOT, ".env.example").get("env"), None)
check("environment files are private (never copied to the notepad); a sample and a plain file are not",
      {n: filetree.read(ROOT, n).get("private") for n in there([".env", "plain_name.txt", ".env.example", "alpha.txt"])},
      dict(there([(".env", True), ("plain_name.txt", True), (".env.example", None), ("alpha.txt", None)])))
check("a credentials folder lists and opens for the user, as it is, marked private",
      (filetree.entries(ROOT, "credentials"), (lambda r: (r["text"], r.get("private"), r.get("env")))(filetree.read(ROOT, "credentials/fake.txt"))),
      ([{"name": "fake.txt", "path": "credentials/fake.txt", "dir": False, "size": 4, "private": True}], ("FAKE", True, None)))
check(".ssh lists for the user, everything in it private", filetree.entries(ROOT, ".ssh"),
      [{"name": "config", "path": ".ssh/config", "dir": False, "size": 4, "private": True}])
refused("reading inside .git", lambda: filetree.read(ROOT, ".git/HEAD"), ".git/HEAD is not shown: .git folders are left out.")
check("node_modules lists when it is opened", filetree.entries(ROOT, "node_modules"),
      [{"name": "pkg", "path": "node_modules/pkg", "dir": True, "size": None}])
check("compact folders never reach into node_modules",
      [e["name"] for e in filetree.entries(ROOT, compact=True) if e["name"].startswith("node")], ["node_modules"])
refused("a file that is not there", lambda: filetree.read(ROOT, "nope.txt"), "nope.txt does not exist.")
refused("a folder read as a file", lambda: filetree.read(ROOT, "b_dir"), "b_dir is not a file that can be shown.")
if system.WINDOWS:
    portable.skip("a pipe is never opened", "Windows folders hold no pipes")
else:
    refused("a pipe is never opened", lambda: filetree.read(ROOT, "pipe"), "pipe is not a file that can be shown.")
refused("a file listed as a folder", lambda: filetree.entries(ROOT, "alpha.txt"), "alpha.txt is not a folder.")

HIDDEN = (".npmrc", "store.p12", "id_ed25519")
for name in HIDDEN:
    put(ROOT / name, "made-up\n")
    check(f"a key file under another name opens, private: {name}", (lambda r: (r["text"], r.get("private")))(filetree.read(ROOT, name)), ("made-up\n", True))
for name in ("env.yml", "env.yaml", "env", "prod.env", ".envrc"):
    put(ROOT / name, "made-up\n")
    check(f"an environment file under another name opens, marked: {name}", (lambda r: (r["text"], r.get("env")))(filetree.read(ROOT, name)), ("made-up\n", True))
put(ROOT / "env.example.yml", "API_KEY:\n")
check("a file that only lists the names for others to fill in is shown", filetree.read(ROOT, "env.example.yml")["text"], "API_KEY:\n")
check("each of those names is listed as a private file",
      sorted((e["name"], e.get("private"), e["size"]) for e in filetree.entries(ROOT) if e["name"] in HIDDEN), sorted((n, True, 8) for n in HIDDEN))
for name in ("client_secret.json", "db-credentials.yml"):
    put(ROOT / name, "made-up\n")
    check(f"named for a secret, it opens for the user, private: {name}", (lambda r: (r["text"], r.get("private")))(filetree.read(ROOT, name)), ("made-up\n", True))
for name in ("credentials.service.ts", "SecretService.py"):
    put(ROOT / name, "made-up\n")
    check(f"code named for a secret is not private: {name}", filetree.read(ROOT, name).get("private"), None)
SETTINGS = ('api_key: "abcdef1234567890"\nMAIL_API_KEY: zz-1234567890abcdef\nCACHE_URL: redis://user:hunter2pass@cache.internal:6379/0\n'
            'max_tokens: 10000000\nname: reminders\n')
put(ROOT / "settings.yml", SETTINGS)
got = filetree.read(ROOT, "settings.yml")
check("no masking: the text as it is, no hidden count, not private", (got["text"], "hidden" in got, got["lines"], got.get("private")), (SETTINGS, False, 5, None))
for name in ("id_rsa.example.com", "api.example.com.key", "server.template.pem"):
    put(ROOT / name, "made-up\n")
    check(f"a name that only holds a sample's word stays private: {name}", filetree.read(ROOT, name).get("private"), True)
for name in ("secrets.sample", "credentials.template.json"):
    put(ROOT / name, "NAME=\n")
    check(f"a sample file is shown: {name}", filetree.read(ROOT, name)["text"], "NAME=\n")

run = lambda *args: subprocess.run(system.script_command(HERE.parent / "filetree.py", *args), capture_output=True, encoding="utf-8", timeout=60)
done = run("read", str(ROOT), "alpha.txt")
check("command line: read", (done.returncode, json.loads(done.stdout)),
      (0, {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "encoding": "utf-8", "truncated": False, "text": "one\ntwo\n", "lines": 2, "eol": "LF"}))
done = run("entries", str(ROOT), "b_dir/deep")
check("command line: entries", (done.returncode, json.loads(done.stdout)),
      (0, [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}]))
done = run("read", str(ROOT), ".git/HEAD")
check("command line: a refusal", (done.returncode, json.loads(done.stdout)), (1, {"error": ".git/HEAD is not shown: .git folders are left out."}))

BACKUPS = D / "backups"
raw = filetree.read(ROOT, "settings.yml", raw=True)
check("raw: the text as it is on disk, nothing masked, with the hash of its bytes",
      (raw["text"].startswith('api_key: "abcdef1234567890"'), "hidden" in raw, raw["hash"] == filetree.digest((ROOT / "settings.yml").read_bytes())), (True, False, True))
for name, why in (("data.bin", "a binary file"), ("big.log", "over 1 MB")):
    refused(f"raw: {why} is not opened for editing", lambda: filetree.read(ROOT, name, raw=True), f"{name} is {why}, so it cannot be edited here.")
put(ROOT / "latin.txt", b"caf\xe9\r\nna\xefve\r\n")
latin = filetree.read(ROOT, "latin.txt", raw=True)
filetree.write(ROOT, "latin.txt", latin["text"].replace("caf\xe9", "th\xe9"), latin["hash"], D / "backups-enc")
check("raw: text that is not UTF-8 opens editable as cp1252 and saves back in it, its line ends kept",
      ((latin["text"], latin["encoding"], latin["eol"]), (ROOT / "latin.txt").read_bytes()),
      (("caf\xe9\r\nna\xefve\r\n", "cp1252", "CRLF"), b"th\xe9\r\nna\xefve\r\n"))
latin_hash = filetree.read(ROOT, "latin.txt", raw=True)["hash"]
refused("write: a character the file's encoding cannot hold is refused, the file kept",
        lambda: filetree.write(ROOT, "latin.txt", "中\n", latin_hash, D / "backups-enc"),
        "latin.txt is cp1252 text, which cannot hold '中', so it was not saved.")
for name, encoding in (("bom8.txt", "utf-8"), ("le16.txt", "utf-16-le"), ("be16.txt", "utf-16-be")):
    put(ROOT / name, "﻿hi\n".encode(encoding))
    got = filetree.read(ROOT, name, raw=True)
    filetree.write(ROOT, name, "hi there\n", got["hash"], D / "backups-enc")
    check(f"a byte order mark is read, not binary, and written back with the text: {encoding}",
          (got["binary"], got["encoding"].removesuffix("-sig"), got["text"], (ROOT / name).read_bytes()),
          (False, encoding, "hi\n", "﻿hi there\n".encode(encoding)))
put(ROOT / "mixed.txt", b"a\nb\nc\r\n")
mixed = filetree.read(ROOT, "mixed.txt", raw=True)
filetree.write(ROOT, "mixed.txt", "a\nb\nc\nd\n", mixed["hash"], D / "backups-enc")
check("line ends: a mixed file says so, and saves with its main ending, not all CRLF",
      (mixed["eol"], (ROOT / "mixed.txt").read_bytes()), ("mixed", b"a\nb\nc\nd\n"))

env = filetree.read(ROOT, ".env", raw=True)
os.chmod(ROOT / ".env", 0o640)
done = filetree.write(ROOT, ".env", "FAKE=1\nADDED=yes\n", env["hash"], BACKUPS)
check("write: the file changes in place, keeps its mode, and answers its new hash",
      ((ROOT / ".env").read_text(), mode_of(ROOT / ".env"), done["hash"] == filetree.digest(b"FAKE=1\nADDED=yes\n"), done["ok"]),
      ("FAKE=1\nADDED=yes\n", mode("0o640"), True, True))
check("write: one backup of the old file, outside the folder, readable by its owner only",
      ((BACKUPS / ".env").read_text(), mode_of(BACKUPS / ".env"), sorted(p.name for p in ROOT.iterdir() if p.name.endswith(".saving"))),
      ("FAKE=1", mode("0o600"), []))
refused("write: a file changed on disk since it was opened is not saved over",
        lambda: filetree.write(ROOT, ".env", "FAKE=mine\n", env["hash"], BACKUPS), ".env changed on disk since you opened it.")
try:
    filetree.write(ROOT, ".env", "x", "an old hash", BACKUPS)
    kind = "saved"
except ValueError as e:
    kind = type(e).__name__
check("write: the refusal is a Changed (the window offers Reload or Keep mine) and the file is as it was",
      (kind, (ROOT / ".env").read_text()), ("Changed", "FAKE=1\nADDED=yes\n"))
filetree.write(ROOT, ".env", "FAKE=mine\n", env["hash"], BACKUPS, force=True)
check("write: Keep mine (force) saves over it; the backup is the file just replaced",
      ((ROOT / ".env").read_text(), (BACKUPS / ".env").read_text()), ("FAKE=mine\n", "FAKE=1\nADDED=yes\n"))
put(ROOT / "b_dir/win.ini", b"a=1\r\nb=2\r\n")
filetree.write(ROOT, "b_dir/win.ini", "a=1\nb=3\nc=4\n", filetree.read(ROOT, "b_dir/win.ini", raw=True)["hash"], BACKUPS)
check("write: a file with Windows line ends keeps them; its backup sits under its own path",
      ((ROOT / "b_dir/win.ini").read_bytes(), (BACKUPS / "b_dir/win.ini").read_bytes()), (b"a=1\r\nb=3\r\nc=4\r\n", b"a=1\r\nb=2\r\n"))
if LINKED:
    filetree.write(ROOT, "in_link.txt", "one\ntwo\nthree\n", filetree.read(ROOT, "in_link.txt", raw=True)["hash"], BACKUPS)
    check("write: through a link that stays inside, the file it leads to changes and the link stays a link",
          ((ROOT / "alpha.txt").read_text(), (ROOT / "in_link.txt").is_symlink()), ("one\ntwo\nthree\n", True))
    (D / "backups-linked").mkdir()
    portable.link(OUTSIDE / "private.txt", D / "backups-linked/alpha.txt")
    try:
        filetree.write(ROOT, "alpha.txt", "four\n", None, D / "backups-linked", force=True)
        stopped = None
    except OSError as e:
        stopped = e.errno
    check("write: a backup that is a link is not written through, and nothing is saved",
          (stopped, (OUTSIDE / "private.txt").read_text(), (ROOT / "alpha.txt").read_text()), (errno.ELOOP, "not for the window\n", "one\ntwo\nthree\n"))
for name, why in there([("out_link.txt", "out_link.txt is outside this folder, so it is not shown."),
                        ("../outside/private.txt", "../outside/private.txt is outside this folder, so it is not shown."),
                        (".git/HEAD", ".git/HEAD is not shown: .git folders are left out."),
                        ("nope.txt", "nope.txt does not exist."), ("b_dir", "b_dir is not a file that can be saved.")]):
    refused(f"write refused: {name}", lambda: filetree.write(ROOT, name, "x", None, BACKUPS, force=True), why)
check("write: nothing outside the folder was touched", (OUTSIDE / "private.txt").read_text(), "not for the window\n")

made = filetree.create(ROOT, "b_dir/.env.staging")
check("create: a new, empty file, opened raw for the editor; an environment file is its owner's only",
      (made["path"], made["text"], made["hash"] == filetree.digest(b""), made.get("env"), mode_of(ROOT / "b_dir/.env.staging")),
      ("b_dir/.env.staging", "", True, True, mode("0o600")))
check("create: a plain file at the top", filetree.create(ROOT, " notes.txt ")["path"], "notes.txt")
made = filetree.create(ROOT, "credentials/new.txt")
check("create: in a credentials folder, private and its owner's only", (made["path"], made.get("private"), mode_of(ROOT / "credentials/new.txt")),
      ("credentials/new.txt", True, mode("0o600")))
for name, why in there([("b_dir/.env.staging", "b_dir/.env.staging is already there."), ("alpha.txt", "alpha.txt is already there."),
                  ("in_link.txt", "in_link.txt is already there."),
                  ("../escape.txt", "Name the file with a path inside this folder, like app/settings.yml."),
                  (str(OUTSIDE / "x.txt"), "Name the file with a path inside this folder, like app/settings.yml."),
                  ("a/./b.txt", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("b_dir/", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("out_dir/new.txt", "out_dir is outside this folder, so it is not shown."),
                  ("no_dir/new.txt", "no_dir is not a folder."),
                  (".git/new", ".git is not shown: .git folders are left out.")]):
    refused(f"create refused: {name!r}", lambda: filetree.create(ROOT, name), why)
made = filetree.create(ROOT, "b_dir/deploy.pem")
check("create: a key file is made, private and its owner's only", (made.get("private"), mode_of(ROOT / "b_dir/deploy.pem")), (True, mode("0o600")))
check("create: nothing was made outside the folder", (D / "escape.txt").exists() or (OUTSIDE / "x.txt").exists() or (OUTSIDE / "new.txt").exists(), False)
check("command line: wrong use", run("read", str(ROOT)).returncode, 2)

M = D / "moves"
for name, data in {"src/retry.ts": "r", "tests/a.test.ts": "t", "credentials/token.txt": "FAKE", ".env": "FAKE=1", "keep.txt": "k"}.items():
    put(M / name, data)
system.link_folder(OUTSIDE, M / "out_dir")
check("New Folder: an empty folder", (filetree.create(M, "scripts", folder_too=True), (M / "scripts").is_dir()), ({"ok": True, "path": "scripts"}, True))
for name, why in (("scripts", "scripts is already there."), ("../up", "Name the folder with a path inside this folder, like app/settings.yml."),
                  ("out_dir/new", "out_dir is outside this folder, so it is not shown."), (".git", ".git cannot be made here: .git folders are left out.")):
    refused(f"New Folder refused: {name!r}", lambda: filetree.create(M, name, folder_too=True), why)
check("move: a file dropped on a folder", (filetree.move(M, "src/retry.ts", "tests/retry.ts"), (M / "tests/retry.ts").read_text(), (M / "src/retry.ts").exists()),
      ({"ok": True, "path": "tests/retry.ts"}, "r", False))
check("rename: a folder and what it holds", (filetree.move(M, "tests", "specs"), sorted(p.name for p in (M / "specs").iterdir())), ({"ok": True, "path": "specs"}, ["a.test.ts", "retry.ts"]))
check("move: an environment file stays private wherever it goes", filetree.move(M, ".env", "specs/.env")["path"], "specs/.env")
INTO_ITSELF = "Invalid argument"
if system.WINDOWS:
    try:
        (M / "specs").rename(M / "specs/inner")
    except OSError as e:
        INTO_ITSELF = e.strerror
for (name, to), why in ((("keep.txt", "specs/a.test.ts"), "specs/a.test.ts is already there."),
                        (("keep.txt", "out_dir/keep.txt"), "out_dir is outside this folder, so it is not shown."),
                        (("../outside/private.txt", "stolen.txt"), "../outside/private.txt is outside this folder, so it is not shown."),
                        (("credentials/token.txt", "token.txt"), "credentials/token.txt is private, so it is not moved where the team's sessions could read it."),
                        (("credentials", "creds"), "credentials/token.txt is private, so it is not moved where the team's sessions could read it."),
                        (("specs", "specs/inner"), f"specs could not be moved: {INTO_ITSELF}."),
                        (("nope.txt", "here.txt"), "nope.txt is not a file or folder in this folder.")):
    refused(f"move refused: {name!r} to {to!r}", lambda: filetree.move(M, name, to), why)
gone = filetree.delete(M, "specs", BACKUPS)
check("Delete: out of the folder, kept whole in the backups, never erased",
      (gone["path"], (M / "specs").exists(), (Path(gone["kept"]) / "a.test.ts").read_text(), Path(gone["kept"]).parent.parent == BACKUPS / "deleted"), ("specs", False, "t", True))
refused("Delete refused: outside the folder", lambda: filetree.delete(M, "out_dir/private.txt", BACKUPS), "out_dir/private.txt is outside this folder, so it is not shown.")
check("Delete and move: nothing outside the folder was touched", (OUTSIDE / "private.txt").read_text(), "not for the window\n")

S = D / "search"
for name, data in {
    "a.txt": "Hello world\nhello World again\nworldwide\n", "src/app.js": "const world = 1; // world\n", "src/deep/x.js": "world\n",
    "emoji.txt": "😀 world\n", "long.txt": "x" * 500 + "world" + "y" * 500 + "\n", "win.txt": b"a world\r\nb\r\n",
    ".env": "world=1\n", "credentials/c.txt": "world\n", "client_secret.json": "world\n", "server.pem": "world\n", ".ssh/config": "world\n",
    ".git/HEAD": "world\n", "node_modules/m.js": "world\n", "bin.dat": b"world\0", "big.txt": "world\n" + "x" * filetree.LIMIT,
}.items():
    put(S / name, data)
portable.link(S / "a.txt", S / "link.txt")
system.link_folder(S / "src", S / "src_link")
found = lambda **kw: (lambda r: (r["count"], r["files"], r["truncated"], [f["path"] for f in r["results"]]))(filetree.search(S, **kw))
check("search: every text file the tree shows unlocked, not private, not through a link; no binary or oversized one",
      found(query="world"), (9, 6, False, ["a.txt", "emoji.txt", "long.txt", "win.txt", "src/app.js", "src/deep/x.js"]))
check("search: each line once, with the place of each match in it",
      filetree.search(S, "world")["results"][0]["matches"],
      [{"line": 1, "text": "Hello world", "start": 0, "ranges": [[6, 11]]}, {"line": 2, "text": "hello World again", "start": 0, "ranges": [[6, 11]]},
       {"line": 3, "text": "worldwide", "start": 0, "ranges": [[0, 5]]}])
check("search: two matches on one line", filetree.search(S, "world", include="app.js")["results"][0]["matches"],
      [{"line": 1, "text": "const world = 1; // world", "start": 0, "ranges": [[6, 11], [20, 25]]}])
check("search: case", found(query="World", case=True), (1, 1, False, ["a.txt"]))
check("search: whole word", found(query="world", word=True), (7, 5, False, ["a.txt", "emoji.txt", "win.txt", "src/app.js", "src/deep/x.js"]))
check("search: a regular expression", found(query="wor+ld$", regex=True), (5, 5, False, ["a.txt", "emoji.txt", "win.txt", "src/app.js", "src/deep/x.js"]))
refused("search: a bad regular expression is refused in words", lambda: filetree.search(S, "(", regex=True),
        "The search is not a valid regular expression: missing ), unterminated subpattern at position 0.")
check("Go to File: every file the tree shows, private ones and keys too; no left-out folder, nothing through a linked folder",
      filetree.paths(S), there([".env", "a.txt", "big.txt", "bin.dat", "client_secret.json", "emoji.txt", "link.txt", "long.txt", "server.pem", "win.txt",
                                "credentials/c.txt", "src/app.js", "src/deep/x.js", ".ssh/config"]))
check("Go to File: stops at the limit", filetree.paths(S, limit=2), [".env", "a.txt"])
check("search: include by extension, at any depth", found(query="world", include="*.js")[3], ["src/app.js", "src/deep/x.js"])
check("search: include a folder by its bare name, at any depth", (found(query="world", include="src")[3], found(query="world", include="deep")[3]),
      (["src/app.js", "src/deep/x.js"], ["src/deep/x.js"]))
check("search: exclude, comma-separated", found(query="world", exclude="src/**, long.txt,win.txt")[3], ["a.txt", "emoji.txt"])
check("search: offsets count as JavaScript does (an emoji is two)", filetree.search(S, "world", include="emoji.txt")["results"][0]["matches"],
      [{"line": 1, "text": "😀 world", "start": 0, "ranges": [[3, 8]]}])
got = filetree.search(S, "world", include="long.txt")["results"][0]["matches"][0]
check("search: a long line is cut around its match; start says where", (got["start"], len(got["text"]), got["ranges"], got["text"][40:45]),
      (460, 300, [[40, 45]], "world"))
check("search: stops at the limit", found(query="world", limit=2), (2, 1, True, ["a.txt"]))
check("search: nothing to look for", found(query=""), (0, 0, False, []))
check("search: by file name, the part that matches marked; no private file, folder name or text",
      [(f["path"], f["matches"][0]["ranges"]) for f in filetree.search(S, "app", names=True)["results"]], [("src/app.js", [[0, 3]])])
check("search: by file name, private files stay out", [found(query=q, names=True)[0] for q in ("secret", "env", "c.txt", "server", "world")], [0] * 5)
check("search: by file name, an expression inside a folder", found(query=r"\.js$", regex=True, include="deep", names=True)[3], ["src/deep/x.js"])
check("search: by file name, stops at the limit", found(query="t", names=True, limit=2), (2, 2, True, ["a.txt", "big.txt"]))
put(S / ".cache/c.txt", "world\n")
check("search: a .cache folder is skipped", found(query="world", include="c.txt")[0], 0)
put(S / "app/kept.txt", "heron\n")
put(S / "app/new.txt", "heron\n")
put(S / "app/dist/built.js", "heron\n")
put(S / "app/.gitignore", "dist/\n")
put(S / "app/inside/own.txt", "heron\n")
put(S / "loose/dist/mine.txt", "heron\n")
for made in (S / "app", S / "app/inside"):
    subprocess.run(["git", "init", "-q", str(made)], check=True)
subprocess.run(["git", "-C", str(S / "app"), "add", "kept.txt"], check=True)
HERONS = ["app/inside/own.txt", "app/kept.txt", "app/new.txt", "loose/dist/mine.txt"]
check("search: what git ignores is skipped; a new file, a repository inside another and a folder with no repository are searched",
      found(query="heron")[3], HERONS)
check("search: from inside a repository too", [f["path"] for f in filetree.search(S / "app/inside", "heron")["results"]], ["own.txt"])
chunks, at = [], 0
while at is not None:
    chunks.append(filetree.search(S, "heron", skip=at, seconds=1e-9))
    at = chunks[-1].get("next")
check("search: in chunks, each one goes on where the last one stopped, and together they are the whole search",
      (len(chunks) > 3, [f["path"] for c in chunks for f in c["results"]]), (True, HERONS))
newest = filetree.Newest()
first, second = newest.start(), newest.start()
check("search: a new one stops the one before it, which says it did not finish",
      [filetree.search(S, "world", over=over)["unfinished"] for over in (first, second)], [True, False])
newer, older = newest.start(8), newest.start(7)
check("search: one that was asked earlier but starts later does not stop the newer one; its next chunk goes on",
      (newer(), older(), newest.start(8)()), (False, True, False))
filetree.SEARCH_SECONDS = 0
check("search: out of time, it answers and says so", filetree.search(S, "world", over=newest.start())["unfinished"], True)
filetree.SEARCH_SECONDS = 10

BACKUPS_S = D / "backups-search"
check("replace: only the match at that line and offset", (filetree.replace(S, "a.txt", "world", "earth", BACKUPS_S, line=2, start=6),
      (S / "a.txt").read_text(), (BACKUPS_S / "a.txt").read_text()),
      ({"ok": True, "path": "a.txt", "count": 1}, "Hello world\nhello earth again\nworldwide\n", "Hello world\nhello World again\nworldwide\n"))
check("replace: every match in the file", (filetree.replace(S, "src/app.js", "world", "earth", BACKUPS_S)["count"], (S / "src/app.js").read_text()),
      (2, "const earth = 1; // earth\n"))
check("replace: a regular expression with groups, after an emoji (offsets as search gave them)",
      (filetree.replace(S, "emoji.txt", "(w)(orld)", r"\2-\1", BACKUPS_S, regex=True, line=1, start=3)["count"], (S / "emoji.txt").read_text()),
      (1, "😀 orld-w\n"))
check("replace: a file with Windows line ends keeps them", (filetree.replace(S, "win.txt", "world", "earth", BACKUPS_S)["count"], (S / "win.txt").read_bytes()),
      (1, b"a earth\r\nb\r\n"))
refused("replace: a match that is no longer there", lambda: filetree.replace(S, "a.txt", "world", "earth", BACKUPS_S, line=2, start=6),
        "That match is no longer in a.txt: search again.")
for name, why in there([(".env", ".env is private, so it is not searched."), ("credentials/c.txt", "credentials/c.txt is private, so it is not searched."),
                  ("server.pem", "server.pem is private, so it is not searched."), ("link.txt", "link.txt is reached through a link, so it is not searched."),
                  ("src_link/deep/x.js", "src_link/deep/x.js is reached through a link, so it is not searched."),
                  ("bin.dat", "bin.dat is a binary file, so it cannot be edited here."), ("big.txt", "big.txt is over 1 MB, so it cannot be edited here.")]):
    refused(f"replace refused: {name}", lambda: filetree.replace(S, name, "world", "earth", BACKUPS_S), why)
check("replace: what search skips is never changed", ((S / ".env").read_text(), (S / "server.pem").read_text()), ("world=1\n", "world\n"))
real_read = filetree.read


def changing(folder, path, raw=False):
    out = real_read(folder, path, raw)
    put(Path(folder) / path, "changed meanwhile: world\n")
    return out


filetree.read = changing
refused("replace: a file changed on disk between its read and the save is not saved over",
        lambda: filetree.replace(S, "src/deep/x.js", "world", "earth", BACKUPS_S), "src/deep/x.js changed on disk since you opened it.")
filetree.read = real_read
check("replace: the change made meanwhile is kept", (S / "src/deep/x.js").read_text(), "changed meanwhile: world\n")

G = D / "git"
git = lambda *a: subprocess.run(["git", "-C", str(G), "-c", "user.name=t", "-c", "user.email=t@e", "-c", "commit.gpgsign=false", *a], check=True, capture_output=True)
for name, data in {".gitignore": ".venv/\n*.log\n", "src/kept.txt": "a", "src/deep/edit.txt": "b", "gone.txt": "c", "same.txt": "d"}.items():
    put(G / name, data)
git("init", "-q")
git("add", ".")
git("commit", "-qm", "start")
for name, data in {"src/deep/edit.txt": "changed", "src/new.txt": "n", "staged.txt": "s", ".venv/lib/x.py": "x", "src/run.log": "l", "fresh/one.txt": "1"}.items():
    put(G / name, data)
git("add", "staged.txt")
(G / "gone.txt").unlink()
marks = lambda sub="": {e["name"]: e.get("git") for e in filetree.entries(G, sub)}
check("git: untracked U, staged A, folders take their strongest change, ignored, unchanged has none",
      marks(), {".venv": "ignored", "fresh": "U", "src": "M", ".gitignore": None, "same.txt": None, "staged.txt": "A"})
check("git: one level down, the letters of its own names", marks("src"), {"deep": "M", "kept.txt": None, "new.txt": "U", "run.log": "ignored"})
check("git: inside an ignored folder everything is ignored; inside an untracked one, untracked",
      (marks(".venv"), marks(".venv/lib"), marks("fresh")), ({"lib": "ignored"}, {"x.py": "ignored"}, {"one.txt": "U"}))
check("git: a folder below the repository's top is asked for by its path from there",
      (filetree.prefix_in_repository(G), filetree.prefix_in_repository(G / "src" / "deep")), ("", "src/deep/"))
check("git: outside a repository, no word at all but node_modules dimmed",
      [e["name"] for e in filetree.entries(ROOT) if "git" in e], ["node_modules"])
filetree.LIMIT = REAL_LIMIT
check("a file of a few megabytes opens editable in full; the limit is 50 MB",
      (filetree.read(ROOT, "big.log", raw=True)["lines"], REAL_LIMIT), (3000, 50 * 1024 * 1024))

LONG = D / "long"
(LONG / "zeta" / "only").mkdir(parents=True)
for i in range(120):
    put(LONG / f"row{i:03}.txt", "1\n")
START = filetree.first_entries(LONG, compact=True)
check("a long folder starts with its first rows, folders first, and says how many it holds",
      (START["total"], len(START["entries"]), START["entries"][0]["name"], START["entries"][1]["name"]), (121, 50, "zeta/only", "row000.txt"))
check("the first rows are the full list's first rows", START["entries"], filetree.entries(LONG, compact=True)[:50])
check("a short folder comes whole, with no count", filetree.first_entries(ROOT), {"entries": filetree.entries(ROOT)})
refused("the first rows of a folder outside", lambda: filetree.first_entries(ROOT, ".."), ".. is outside this folder, so it is not shown.")

IN, FROM, KEPT = D / "copy-in", D / "from", D / "copy-backups"
for path, data in ((IN / "docs" / "note.md", "old\n"), (FROM / "note.md", "new\n"), (FROM / "set" / "deep" / "one.txt", "1\n"), (FROM / "id_rsa", "FAKE")):
    put(path, data)
check("a dropped file and a dropped folder are copied into the folder they were dropped on, and stay where they were",
      (filetree.copy_in(IN, FROM / "note.md", "", KEPT)["path"], filetree.copy_in(IN, FROM / "set", "docs", KEPT)["path"],
       (IN / "note.md").read_text(), (IN / "docs/set/deep/one.txt").read_text(), (FROM / "note.md").is_file()), ("note.md", "docs/set", "new\n", "1\n", True))
refused("a file of the same name is not replaced unasked", lambda: filetree.copy_in(IN, FROM / "note.md", "docs", KEPT), "docs/note.md is already there.")
check("and is still the old one", (IN / "docs/note.md").read_text(), "old\n")
filetree.copy_in(IN, FROM / "note.md", "docs", KEPT, replace=True)
check("replaced when asked, the old one kept in the backups, nothing half-made left behind",
      ((IN / "docs/note.md").read_text(), [p.read_text() for p in KEPT.rglob("note.md")], [p.name for p in IN.rglob(".copying-*")]), ("new\n", ["old\n"], []))
refused("a folder is never replaced", lambda: filetree.copy_in(IN, FROM / "set", "docs", KEPT, replace=True), "docs/set is already there.")
refused("a folder does not go into itself", lambda: filetree.copy_in(FROM, FROM / "set", "set/deep", KEPT), "set cannot be copied into itself.")
refused("a file dropped on its own folder is left alone", lambda: filetree.copy_in(FROM, FROM / "note.md", "", KEPT, replace=True), "note.md is already there.")
refused("nothing is copied outside the task's folder", lambda: filetree.copy_in(IN, FROM / "note.md", "..", KEPT), ".. is outside this folder, so it is not shown.")

portable.remove(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
