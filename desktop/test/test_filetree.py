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


SECRET = "it looks like a secret (an environment file, a key, or something in a credentials folder)"
BIG_LINE = "line {:05d} " + "x" * 388 + "\n"  # 400 bytes
big = "".join(BIG_LINE.format(i) for i in range(3000))  # 1 200 000 bytes, over the limit

put(OUTSIDE / "private.txt", "not for the window\n")
for name, data in {
    "alpha.txt": "one\ntwo\n", "Zeta.txt": "z", "beta.md": "# Title\n", "data.bin": b"\x89PNG\x00\x01\x02", "big.log": big,
    "b_dir/inner.txt": "inner", "b_dir/deep/x.txt": "x", "A_dir/edge.txt": "x\n" * (filetree.LIMIT // 2),
    "A_dir/long.txt": "y" * 1_500_000, "A_dir/cut.txt": "é" * 600_000, ".git/HEAD": "ref", "node_modules/pkg/index.js": "1",
    "credentials/fake.txt": "FAKE", ".env": "FAKE=1", ".env.local": "FAKE=2", ".env.example": "NAME=\n",
    "server.pem": "FAKE", "site.key": "FAKE", "id_rsa.pub": "FAKE", "vault.gpg": "FAKE",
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
check("top level: a secret is named as locked, with nothing of it read; .git and node_modules are left out",
      ({".env", ".env.local", "credentials", "server.pem"} <= {e["name"] for e in LOCKED}, {e["size"] for e in LOCKED},
       [e["name"] for e in TOP if e["name"] in (".git", "node_modules")]), (True, {None}, []))
check("top level: folders first, names sorted without regard to case, outside links left out",
      [e for e in TOP if not e.get("locked")], [
          folder("A_dir"), folder("b_dir"), file(".env.example", 6), file("alpha.txt", 8), file("beta.md", 8),
          file("big.log", 1_200_000), file("data.bin", 7), file("in_link.txt", 8), file("Zeta.txt", 1)])
check("one level only: a sub-folder's own files are not in its parent's list",
      filetree.entries(ROOT, "b_dir"), [
          {"name": "deep", "path": "b_dir/deep", "dir": True, "size": None},
          {"name": "inner.txt", "path": "b_dir/inner.txt", "dir": False, "size": 5}])
check("a sub-folder two levels down", filetree.entries(ROOT, "b_dir/deep"),
      [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}])

check("a text file comes whole", filetree.read(ROOT, "alpha.txt"),
      {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "truncated": False, "text": "one\ntwo\n", "lines": 2, "hidden": 0})
check("a file in a sub-folder", filetree.read(ROOT, "b_dir/inner.txt"),
      {"path": "b_dir/inner.txt", "name": "inner.txt", "size": 5, "binary": False, "truncated": False, "text": "inner", "lines": 1, "hidden": 0})
check("a link that stays inside the folder is read", filetree.read(ROOT, "in_link.txt")["text"], "one\ntwo\n")
check(".env.example is allowed", filetree.read(ROOT, ".env.example")["text"], "NAME=\n")
check("a binary file", filetree.read(ROOT, "data.bin"),
      {"path": "data.bin", "name": "data.bin", "size": 7, "binary": True, "truncated": False, "text": "", "lines": 0, "hidden": 0})

got = filetree.read(ROOT, "big.log")
check("over the limit: the first 2000 lines", got["text"] == "".join(BIG_LINE.format(i) for i in range(2000)), True)
check("over the limit: the rest of the answer", {k: v for k, v in got.items() if k != "text"},
      {"path": "big.log", "name": "big.log", "size": 1_200_000, "binary": False, "truncated": True, "lines": 2000, "hidden": 0})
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
for name in (".env", ".env.local", "credentials/fake.txt", "server.pem", "site.key", "id_rsa.pub", "vault.gpg", "plain_name.txt"):
    refused(f"reading {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
refused("listing credentials", lambda: filetree.entries(ROOT, "credentials"), f"credentials is not shown: {SECRET}.")
refused("reading inside .git", lambda: filetree.read(ROOT, ".git/HEAD"), ".git/HEAD is not shown: .git folders are left out.")
refused("listing node_modules", lambda: filetree.entries(ROOT, "node_modules"),
        "node_modules is not shown: node_modules folders are left out.")
refused("a file that is not there", lambda: filetree.read(ROOT, "nope.txt"), "nope.txt does not exist.")
refused("a folder read as a file", lambda: filetree.read(ROOT, "b_dir"), "b_dir is not a file that can be shown.")
refused("a pipe is never opened", lambda: filetree.read(ROOT, "pipe"), "pipe is not a file that can be shown.")
refused("a file listed as a folder", lambda: filetree.entries(ROOT, "alpha.txt"), "alpha.txt is not a folder.")

HIDDEN = (".npmrc", "client_secret.json", "store.p12", "id_ed25519", "env.yml", "env.yaml", "env", "prod.env", ".envrc")
for name in HIDDEN:  # more names that hold keys, and an environment file under any usual name
    put(ROOT / name, "made-up\n")
    refused(f"reading {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
put(ROOT / "env.example.yml", "API_KEY:\n")
check("a file that only lists the names for others to fill in is shown", filetree.read(ROOT, "env.example.yml")["text"], "API_KEY:\n")
check("each of those names is listed as locked, never as a file that opens",
      sorted((e["name"], e.get("locked"), e["size"]) for e in filetree.entries(ROOT) if e["name"] in HIDDEN), sorted((n, True, None) for n in HIDDEN))
# a secret kept in a file with a harmless name: its value is replaced by dots before the text leaves filetree
put(ROOT / "settings.yml", 'api_key: "abcdef1234567890"\nMAIL_API_KEY: zz-1234567890abcdef\nCACHE_URL: redis://user:hunter2pass@cache.internal:6379/0\n'
    'max_tokens: 10000000\nkeyboard: mechanical-brown\ntoken_ref: ${API_TOKEN_VALUE}\nname: reminders\n')
got = filetree.read(ROOT, "settings.yml")
check("settings file: secret values become dots, everything else stays", (got["text"], got["hidden"], got["lines"]),
      ('api_key: "••••••••"\nMAIL_API_KEY: ••••••••\nCACHE_URL: redis://user:••••••••@cache.internal:6379/0\n'
       'max_tokens: 10000000\nkeyboard: mechanical-brown\ntoken_ref: ${API_TOKEN_VALUE}\nname: reminders\n', 3, 7))
put(ROOT / "one-line.json", '{"name": "reminders", "apiKey": "abcdef1234567890", "monkey": "bananas-and-more"}\n')
check("settings on one line", filetree.read(ROOT, "one-line.json")["text"], '{"name": "reminders", "apiKey": "••••••••", "monkey": "bananas-and-more"}\n')
put(ROOT / "ports.list", "PASSWORD=abcdef1234567890\nPORT=4145\n")
check("a kind of file nobody listed is treated as settings", filetree.read(ROOT, "ports.list")["text"], "PASSWORD=••••••••\nPORT=4145\n")
put(ROOT / "client.py", 'token = load_token_from_disk()\nurl = "https://user:hunter2pass@example.com/x"\n')
check("code keeps its own names; a password inside an address is still hidden", (lambda r: (r["text"], r["hidden"]))(filetree.read(ROOT, "client.py")),
      ('token = load_token_from_disk()\nurl = "https://user:••••••••@example.com/x"\n', 1))


def shown(name, text):
    put(ROOT / name, text)
    return filetree.read(ROOT, name)["text"]


# every shape a secret's value takes in a settings file: the whole value goes, whatever ends it and however its name is written
for name, line, want in (
        ("a # inside the value", "password: abcdefgh#TAIL", "password: ••••••••"),
        ("a comma inside the value", "password: abcdefgh,TAIL", "password: ••••••••"),
        ("apikey as one word", "apikey=abcdef1234567890", "apikey=••••••••"),
        ("APIKEY in capitals", "APIKEY=abcdef1234567890", "APIKEY=••••••••"),
        ("ApiKey with capitals inside", "ApiKey: abcdef1234567890", "ApiKey: ••••••••"),
        ("api_key", "api_key = abcdef1234567890", "api_key = ••••••••"),
        ("auth", "auth: abcdef1234567890", "auth: ••••••••"),
        ("AUTH in a longer name", "SMTP_AUTH=abcdef1234567890", "SMTP_AUTH=••••••••"),
        ("a sign-in header", "Authorization: Bearer abcdef1234567890", "Authorization: Bearer ••••••••"),
        ("a sign-in header in small letters", "authorization: bearer abcdef1234567890", "authorization: bearer ••••••••"),
        ("a sign-in header inside a quoted command", 'curl -H "Authorization: Bearer abcdef1234567890" x', 'curl -H "Authorization: Bearer ••••••••" x'),
        ("a quoted passphrase with spaces", 'passphrase: "correct horse battery"', 'passphrase: "••••••••"'),
        ("a single-quoted password with spaces", "password = 'two words here'  # prod", "password = '••••••••'  # prod"),
        ("a name that starts with a capital", "Password: Abcdefgh1", "Password: ••••••••"),
        ("a value on one line with others", "user=bob,password=abcdefgh1,port=1", "user=bob,password=••••••••")):
    check(f"masked: {name}", shown("shapes.conf", line + "\n"), want + "\n")
# and what must stay readable: ordinary words, numbers, placeholders, names that only hold such a word inside another
PLAIN = ("# Authentication\nThe author of the keyboard driver wrote this: monkeys are tokenized before lunch.\n"
         "See the tokens page for details: https://example.com/docs/tokens\n"
         "author: Someone-With-A-Long-Name\nmax_tokens: 10000000\nauth: true\nkey: <your key here>\ntoken: ${API_TOKEN_VALUE}\n"
         "keyboard_layout: mechanical-brown\npassword: short\nmonkey = bananas-and-more\n| Step | Who signs in | Notes about it |\n")
check("readable: prose, numbers, placeholders and look-alike names keep every word", shown("notes.md", PLAIN), PLAIN)
# a sample file is one whose name ends as a sample's does; a name that only holds the word is still a secret's name
for name in ("id_rsa.example.com", "api.example.com.key", "secret.sample.old", "server.template.pem"):
    put(ROOT / name, "made-up\n")
    refused(f"a name that only holds a sample's word stays locked: {name}", lambda: filetree.read(ROOT, name), f"{name} is not shown: {SECRET}.")
for name in ("secrets.sample", "credentials.template.json"):
    put(ROOT / name, "NAME=\n")
    check(f"a sample file is shown: {name}", filetree.read(ROOT, name)["text"], "NAME=\n")

run = lambda *args: subprocess.run([sys.executable, str(HERE.parent / "filetree.py"), *args], capture_output=True, text=True)  # noqa: E731
done = run("read", str(ROOT), "alpha.txt")
check("command line: read", (done.returncode, json.loads(done.stdout)),
      (0, {"path": "alpha.txt", "name": "alpha.txt", "size": 8, "binary": False, "truncated": False, "text": "one\ntwo\n", "lines": 2, "hidden": 0}))
done = run("entries", str(ROOT), "b_dir/deep")
check("command line: entries", (done.returncode, json.loads(done.stdout)),
      (0, [{"name": "x.txt", "path": "b_dir/deep/x.txt", "dir": False, "size": 1}]))
done = run("read", str(ROOT), ".env")
check("command line: a refusal", (done.returncode, json.loads(done.stdout)), (1, {"error": f".env is not shown: {SECRET}."}))
check("command line: wrong use", run("read", str(ROOT)).returncode, 2)

shutil.rmtree(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
