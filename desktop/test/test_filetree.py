#!/usr/bin/env python3
"""filetree.py's rules, on a throwaway folder this test builds: one level at a time, folders first, secrets and links
that lead outside never listed or read, binary and oversized files.
Run:  python3 test/test_filetree.py"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import filetree  # noqa: E402

D = Path(tempfile.mkdtemp(prefix="sloth-filetree-", dir=os.environ.get("SLOTH_TEST_TMP")))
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


SECRET = "it looks like a key (a key file, or something in .ssh, .aws or .gnupg)"
BIG_LINE = "line {:05d} " + "x" * 388 + "\n"  # 400 bytes
big = "".join(BIG_LINE.format(i) for i in range(3000))  # 1 200 000 bytes, over the limit

put(OUTSIDE / "private.txt", "not for the window\n")
for name, data in {
    "alpha.txt": "one\ntwo\n", "Zeta.txt": "z", "beta.md": "# Title\n", "data.bin": b"\x89PNG\x00\x01\x02", "big.log": big,
    "b_dir/inner.txt": "inner", "b_dir/deep/x.txt": "x", "A_dir/edge.txt": "x\n" * (filetree.LIMIT // 2),
    "A_dir/long.txt": "y" * 1_500_000, "A_dir/cut.txt": "é" * 600_000, ".git/HEAD": "ref", "node_modules/pkg/index.js": "1",
    "credentials/fake.txt": "FAKE", ".env": "FAKE=1", ".env.local": "FAKE=2", ".env.example": "NAME=\n",
    "server.pem": "FAKE", "site.key": "FAKE", ".ssh/config": "FAKE", "id_rsa.pub": "FAKE", "vault.gpg": "FAKE",
}.items():
    put(ROOT / name, data)
os.symlink(OUTSIDE / "private.txt", ROOT / "out_link.txt")
os.symlink(OUTSIDE, ROOT / "out_dir")
os.symlink(ROOT / ".env", ROOT / "plain_name.txt")
os.symlink(ROOT / "alpha.txt", ROOT / "in_link.txt")
os.symlink(ROOT / "nowhere", ROOT / "broken.txt")
os.mkfifo(ROOT / "pipe")

folder = lambda name: {"name": name, "path": name, "dir": True, "size": None}  # noqa: E731
file = lambda name, size: {"name": name, "path": name, "dir": False, "size": size}  # noqa: E731

TOP = filetree.entries(ROOT)
LOCKED = [e for e in TOP if e.get("locked")]
check("top level: a key file or .ssh is named as locked, with nothing of it read; .git and node_modules are left out",
      ({".ssh", "server.pem"} <= {e["name"] for e in LOCKED}, "credentials" in {e["name"] for e in LOCKED}, {e["size"] for e in LOCKED},
       [e["name"] for e in TOP if e["name"] in (".git", "node_modules")]), (True, False, {None}, []))
check("top level: folders first, names sorted without regard to case, outside links left out; environment files and credentials are the user's to open",
      [e for e in TOP if not e.get("locked")], [
          folder("A_dir"), folder("b_dir"), folder("credentials"), file(".env", 6), file(".env.example", 6), file(".env.local", 6), file("alpha.txt", 8),
          file("beta.md", 8), file("big.log", 1_200_000), file("data.bin", 7), file("in_link.txt", 8), file("plain_name.txt", 6), file("Zeta.txt", 1)])
check("one level only: a sub-folder's own files are not in its parent's list",
      filetree.entries(ROOT, "b_dir"), [
          {"name": "deep", "path": "b_dir/deep", "dir": True, "size": None},
          {"name": "inner.txt", "path": "b_dir/inner.txt", "dir": False, "size": 5}])
check("a sub-folder two levels down", filetree.entries(ROOT, "b_dir/deep"),
      [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}])

check("a text file comes whole", filetree.read(ROOT, "alpha.txt"),
      {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "truncated": False, "text": "one\ntwo\n", "lines": 2})
check("a file in a sub-folder", filetree.read(ROOT, "b_dir/inner.txt"),
      {"path": "b_dir/inner.txt", "name": "inner.txt", "size": 5, "binary": False, "truncated": False, "text": "inner", "lines": 1})
check("a link that stays inside the folder is read", filetree.read(ROOT, "in_link.txt")["text"], "one\ntwo\n")
check(".env.example is allowed", filetree.read(ROOT, ".env.example")["text"], "NAME=\n")
check("a binary file", filetree.read(ROOT, "data.bin"),
      {"path": "data.bin", "name": "data.bin", "size": 7, "binary": True, "truncated": False, "text": "", "lines": 0})

got = filetree.read(ROOT, "big.log")
check("over the limit: the first 2000 lines", got["text"] == "".join(BIG_LINE.format(i) for i in range(2000)), True)
check("over the limit: the rest of the answer", {k: v for k, v in got.items() if k != "text"},
      {"path": "big.log", "name": "big.log", "size": 1_200_000, "binary": False, "truncated": True, "lines": 2000})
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
refused("a read through a link leading out", lambda: filetree.read(ROOT, "out_link.txt"),
        "out_link.txt is outside this folder, so it is not shown.")
refused("a read through a linked folder leading out", lambda: filetree.read(ROOT, "out_dir/private.txt"),
        "out_dir/private.txt is outside this folder, so it is not shown.")
refused("a list outside the folder", lambda: filetree.entries(ROOT, ".."), ".. is outside this folder, so it is not shown.")
refused("a list through a link leading out", lambda: filetree.entries(ROOT, "out_dir"),
        "out_dir is outside this folder, so it is not shown.")
for name in ("server.pem", "site.key", "id_rsa.pub", "vault.gpg", ".ssh/config"):
    refused(f"reading {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
for name, text in ((".env", "FAKE=1"), (".env.local", "FAKE=2"), ("plain_name.txt", "FAKE=1")):
    got = filetree.read(ROOT, name)
    check(f"an environment file opens for the user: {name}, marked as one only by its own name", (got["text"], got.get("env")),
          (text, True if name.startswith(".env") else None))
check(".env.example is a sample, not an environment file", filetree.read(ROOT, ".env.example").get("env"), None)
check("environment files are private (never copied to the notepad); a sample and a plain file are not",
      [filetree.read(ROOT, n).get("private") for n in (".env", "plain_name.txt", ".env.example", "alpha.txt")], [True, True, None, None])
check("a credentials folder lists and opens for the user, as it is, marked private",
      (filetree.entries(ROOT, "credentials"), (lambda r: (r["text"], r.get("private"), r.get("env")))(filetree.read(ROOT, "credentials/fake.txt"))),
      ([{"name": "fake.txt", "path": "credentials/fake.txt", "dir": False, "size": 4}], ("FAKE", True, None)))
refused("listing .ssh", lambda: filetree.entries(ROOT, ".ssh"), f".ssh is not shown: {SECRET}.")
refused("reading inside .git", lambda: filetree.read(ROOT, ".git/HEAD"), ".git/HEAD is not shown: .git folders are left out.")
refused("listing node_modules", lambda: filetree.entries(ROOT, "node_modules"),
        "node_modules is not shown: node_modules folders are left out.")
refused("a file that is not there", lambda: filetree.read(ROOT, "nope.txt"), "nope.txt does not exist.")
refused("a folder read as a file", lambda: filetree.read(ROOT, "b_dir"), "b_dir is not a file that can be shown.")
refused("a pipe is never opened", lambda: filetree.read(ROOT, "pipe"), "pipe is not a file that can be shown.")
refused("a file listed as a folder", lambda: filetree.entries(ROOT, "alpha.txt"), "alpha.txt is not a folder.")

HIDDEN = (".npmrc", "store.p12", "id_ed25519")
for name in HIDDEN:  # more names that hold keys
    put(ROOT / name, "made-up\n")
    refused(f"reading {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
for name in ("env.yml", "env.yaml", "env", "prod.env", ".envrc"):  # an environment file under any usual name
    put(ROOT / name, "made-up\n")
    check(f"an environment file under another name opens, marked: {name}", (lambda r: (r["text"], r.get("env")))(filetree.read(ROOT, name)), ("made-up\n", True))
put(ROOT / "env.example.yml", "API_KEY:\n")
check("a file that only lists the names for others to fill in is shown", filetree.read(ROOT, "env.example.yml")["text"], "API_KEY:\n")
check("each of those names is listed as locked, never as a file that opens",
      sorted((e["name"], e.get("locked"), e["size"]) for e in filetree.entries(ROOT) if e["name"] in HIDDEN), sorted((n, True, None) for n in HIDDEN))
for name in ("client_secret.json", "db-credentials.yml"):  # named for a secret: the user's to open, marked private
    put(ROOT / name, "made-up\n")
    check(f"named for a secret, it opens for the user, private: {name}", (lambda r: (r["text"], r.get("private")))(filetree.read(ROOT, name)), ("made-up\n", True))
for name in ("credentials.service.ts", "SecretService.py"):  # code named so is ordinary code
    put(ROOT / name, "made-up\n")
    check(f"code named for a secret is not private: {name}", filetree.read(ROOT, name).get("private"), None)
# no dots: a file shows exactly as it is, secret-looking values too (only the user sees the Files page)
SETTINGS = ('api_key: "abcdef1234567890"\nMAIL_API_KEY: zz-1234567890abcdef\nCACHE_URL: redis://user:hunter2pass@cache.internal:6379/0\n'
            'max_tokens: 10000000\nname: reminders\n')
put(ROOT / "settings.yml", SETTINGS)
got = filetree.read(ROOT, "settings.yml")
check("no masking: the text as it is, no hidden count, not private", (got["text"], "hidden" in got, got["lines"], got.get("private")), (SETTINGS, False, 5, None))
# a sample file is one whose name ends as a sample's does; a name that only holds the word is still a key's name
for name in ("id_rsa.example.com", "api.example.com.key", "server.template.pem"):
    put(ROOT / name, "made-up\n")
    refused(f"a name that only holds a sample's word stays locked: {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
for name in ("secrets.sample", "credentials.template.json"):
    put(ROOT / name, "NAME=\n")
    check(f"a sample file is shown: {name}", filetree.read(ROOT, name)["text"], "NAME=\n")

run = lambda *args: subprocess.run([sys.executable, str(HERE.parent / "filetree.py"), *args], capture_output=True, text=True)  # noqa: E731
done = run("read", str(ROOT), "alpha.txt")
check("command line: read", (done.returncode, json.loads(done.stdout)),
      (0, {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "truncated": False, "text": "one\ntwo\n", "lines": 2}))
done = run("entries", str(ROOT), "b_dir/deep")
check("command line: entries", (done.returncode, json.loads(done.stdout)),
      (0, [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}]))
done = run("read", str(ROOT), "server.pem")
check("command line: a refusal", (done.returncode, json.loads(done.stdout)), (1, {"error": f"server.pem is not shown: {SECRET}."}))

# ---- the user's edits from the window: raw read with a hash, write over the very file read, create ----
BACKUPS = D / "backups"
raw = filetree.read(ROOT, "settings.yml", raw=True)
check("raw: the text as it is on disk, nothing masked, with the hash of its bytes",
      (raw["text"].startswith('api_key: "abcdef1234567890"'), "hidden" in raw, raw["hash"] == filetree.digest((ROOT / "settings.yml").read_bytes())), (True, False, True))
for name, why in (("data.bin", "a binary file"), ("big.log", "over 1 MB")):
    refused(f"raw: {why} is not opened for editing", lambda: filetree.read(ROOT, name, raw=True), f"{name} is {why}, so it cannot be edited here.")
put(ROOT / "latin.txt", b"caf\xe9\n")
refused("raw: a file that is not UTF-8 is not opened for editing", lambda: filetree.read(ROOT, "latin.txt", raw=True), "latin.txt is not UTF-8 text, so it cannot be edited here.")

env = filetree.read(ROOT, ".env", raw=True)
os.chmod(ROOT / ".env", 0o640)
done = filetree.write(ROOT, ".env", "FAKE=1\nADDED=yes\n", env["hash"], BACKUPS)
check("write: the file changes in place, keeps its mode, and answers its new hash",
      ((ROOT / ".env").read_text(), oct((ROOT / ".env").stat().st_mode & 0o777), done["hash"] == filetree.digest(b"FAKE=1\nADDED=yes\n"), done["ok"]),
      ("FAKE=1\nADDED=yes\n", "0o640", True, True))
check("write: one backup of the old file, outside the folder, readable by its owner only",
      ((BACKUPS / ".env").read_text(), oct((BACKUPS / ".env").stat().st_mode & 0o777), sorted(p.name for p in ROOT.iterdir() if p.name.endswith(".saving"))),
      ("FAKE=1", "0o600", []))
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
filetree.write(ROOT, "in_link.txt", "one\ntwo\nthree\n", filetree.read(ROOT, "in_link.txt", raw=True)["hash"], BACKUPS)
check("write: through a link that stays inside, the file it leads to changes and the link stays a link",
      ((ROOT / "alpha.txt").read_text(), (ROOT / "in_link.txt").is_symlink()), ("one\ntwo\nthree\n", True))
for name, why in (("out_link.txt", "out_link.txt is outside this folder, so it is not shown."),
                  ("../outside/private.txt", "../outside/private.txt is outside this folder, so it is not shown."),
                  ("server.pem", f"server.pem is not shown: {SECRET}."), (".git/HEAD", ".git/HEAD is not shown: .git folders are left out."),
                  ("nope.txt", "nope.txt does not exist."), ("b_dir", "b_dir is not a file that can be saved.")):
    refused(f"write refused: {name}", lambda: filetree.write(ROOT, name, "x", None, BACKUPS, force=True), why)
check("write: nothing outside the folder was touched", (OUTSIDE / "private.txt").read_text(), "not for the window\n")

made = filetree.create(ROOT, "b_dir/.env.staging")
check("create: a new, empty file, opened raw for the editor; an environment file is its owner's only",
      (made["path"], made["text"], made["hash"] == filetree.digest(b""), made.get("env"), oct((ROOT / "b_dir/.env.staging").stat().st_mode & 0o777)),
      ("b_dir/.env.staging", "", True, True, "0o600"))
check("create: a plain file at the top", filetree.create(ROOT, " notes.txt ")["path"], "notes.txt")
made = filetree.create(ROOT, "credentials/new.txt")
check("create: in a credentials folder, private and its owner's only", (made["path"], made.get("private"), oct((ROOT / "credentials/new.txt").stat().st_mode & 0o777)),
      ("credentials/new.txt", True, "0o600"))
for name, why in (("b_dir/.env.staging", "b_dir/.env.staging is already there."), ("alpha.txt", "alpha.txt is already there."),
                  ("in_link.txt", "in_link.txt is already there."),
                  ("../escape.txt", "Name the file with a path inside this folder, like app/settings.yml."),
                  (str(OUTSIDE / "x.txt"), "Name the file with a path inside this folder, like app/settings.yml."),
                  ("a/./b.txt", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("b_dir/", "Name the file with a path inside this folder, like app/settings.yml."),
                  ("out_dir/new.txt", "out_dir is outside this folder, so it is not shown."),
                  ("no_dir/new.txt", "no_dir is not a folder."),
                  ("deploy.pem", f"deploy.pem cannot be made here: {SECRET}."),
                  (".ssh/new", f".ssh is not shown: {SECRET}."),
                  (".git/new", ".git is not shown: .git folders are left out.")):
    refused(f"create refused: {name!r}", lambda: filetree.create(ROOT, name), why)
check("create: nothing was made outside the folder", (D / "escape.txt").exists() or (OUTSIDE / "x.txt").exists() or (OUTSIDE / "new.txt").exists(), False)
check("command line: wrong use", run("read", str(ROOT)).returncode, 2)

shutil.rmtree(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
