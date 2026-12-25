#!/usr/bin/env python3
import importlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import portable

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-scm-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
portable.limit_run()
portable.leave_out_git_settings()
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D), CLAUDE_GROUP_CONFIG=str(D / "config.json"),
                  GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com", GIT_COMMITTER_NAME="t",
                  GIT_COMMITTER_EMAIL="t@example.com", GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="commit.gpgsign",
                  GIT_CONFIG_VALUE_0="false")
sys.path.insert(0, str(HERE.parent))
bridge = importlib.import_module("bridge")
results = Counter()


def check(name: str, got: object, want: object) -> None:
    results["passed" if got == want else "failed"] += 1
    print(f"ok   {name}" if got == want else f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def ggit(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()


def new_repo(name: str, files: dict) -> tuple[Path, Path]:
    repo, group = D / name / "repo", D / f"sloth-{name}"
    repo.mkdir(parents=True)
    group.mkdir()
    (group / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(repo)}}))
    ggit(repo, "init", "-q", "-b", "main")
    for path, text in files.items():
        (repo / path).write_text(text, newline="\n")
    if files:
        ggit(repo, "add", ".")
        ggit(repo, "commit", "-q", "-m", "start")
    return repo, group


def caller(repo: Path, group: Path) -> Callable[..., dict]:
    return lambda cmd, **a: bridge.call("g", group, cmd, {"repo": str(repo), **a})


def groups(group: Path) -> dict:
    view = bridge.scm("g", group)["repos"][0]
    return {k: [f["letter"] + " " + f["path"] for f in view[k]] for k in ("staged", "files")}


def team_counts(repo: Path) -> dict:
    rows = bridge.SCM.team_changes(bridge.slashed(repo), bridge.SCM.changes_of(bridge.slashed(repo)))
    return {row[0]: row[2] for row in rows if row[1] == "U"}


LOCK, LG = new_repo("lock", {"keep.txt": "k\n"})
lock = caller(LOCK, LG)
for n in range(6):
    (LOCK / f"f{n}.txt").write_text(f"{n}\n")
with ThreadPoolExecutor(6) as pool:
    staged = list(pool.map(lambda n: lock("scm_stage", paths=[f"f{n}.txt"]), range(6)))
check("six stage calls at once all succeed: git calls that write wait their turn per repository",
      ([s["ok"] for s in staged], groups(LG)["staged"]), ([True] * 6, [f"A f{n}.txt" for n in range(6)]))

KEYS, KG = new_repo("keys", {"a.txt": "a\n"})
keys = caller(KEYS, KG)
for path in (".npmrc", "server.pem", "prod.tfvars", "node_modules/dep.js"):
    (KEYS / path).parent.mkdir(exist_ok=True)
    (KEYS / path).write_bytes(b"token\n")
LISTED = ["U .npmrc", "U node_modules/dep.js", "U outside", "U prod.tfvars", "U server.pem"]
if not portable.link(D, KEYS / "outside"):
    LISTED.remove("U outside")
    portable.skip("Source Control lists a link leading outside", "this Windows account may not make links")
check("Source Control lists everything git status lists: key-like names, node_modules, a link leading outside",
      groups(KG)["files"], LISTED)
check("Commit All stops at server.pem, then takes them all after the user's yes",
      (keys("scm_commit", message="all")["paths"], keys("scm_commit", message="all", force=True)["ok"], ggit(KEYS, "status", "--porcelain")), (["server.pem"], True, ""))
shown = bridge.diff("g", KG, bridge.slashed(KEYS), ".npmrc", "A", commit=ggit(KEYS, "rev-parse", "HEAD"))
check("a key-like file's diff shows its content to the user, as on the file page", (shown.get("error"), shown.get("after")), (None, "token\n"))

CON, CG = new_repo("conflict", {"c1.txt": "base\n", "c2.txt": "base\n"})
con = caller(CON, CG)
ggit(CON, "checkout", "-q", "-b", "theirs")
for path in ("c1.txt", "c2.txt"):
    (CON / path).write_bytes(b"theirs\n")
ggit(CON, "commit", "-q", "-am", "theirs")
ggit(CON, "checkout", "-q", "main")
for path in ("c1.txt", "c2.txt"):
    (CON / path).write_bytes(b"ours\n")
ggit(CON, "commit", "-q", "-am", "ours")
subprocess.run(["git", "-C", str(CON), "merge", "-q", "theirs"], capture_output=True, check=False)
conflict_diff = bridge.diff("g", CG, bridge.slashed(CON), "c1.txt", "M", stage="changes")
check("a conflicted file is listed as C; its diff is the file with its markers against HEAD (ours), not all added",
      (groups(CG)["files"], conflict_diff["before"], "<<<<<<< HEAD" in conflict_diff["after"], conflict_diff["add"]),
      (["C c1.txt", "C c2.txt"], "ours\n", True, 4))
refused = con("scm_stage", paths=["c1.txt"])
check("staging a file that still holds conflict markers is refused in words, unless forced",
      (refused["ok"], refused.get("need"), "conflict markers" in refused["status"],
       con("scm_stage", paths=["c1.txt"], force=True)["ok"]),
      (False, "force", True, True))
check("discard on an unmerged file restores it from HEAD",
      (con("scm_discard", paths=["c2.txt"])["ok"], (CON / "c2.txt").read_text(), groups(CG)),
      (True, "ours\n", {"staged": ["M c1.txt"], "files": []}))
check("Abort Merge ends the merge; with none in progress it is refused",
      (con("scm_merge_abort")["ok"], bridge.scm("g", CG)["repos"][0]["state"], con("scm_merge_abort")["status"]),
      (True, "", "Not aborted: no merge is in progress."))

UNBORN, UG = new_repo("unborn", {})
(UNBORN / "first.txt").write_bytes(b"1\n")
unborn = caller(UNBORN, UG)
unborn("scm_stage", paths=["first.txt"])
check("unstage in a repository with no commits yet works (git rm --cached)",
      (unborn("scm_unstage", paths=["first.txt"])["ok"], groups(UG)),
      (True, {"staged": [], "files": ["U first.txt"]}))

CO, COG = new_repo("checkout", {"f.txt": "main\n", "g.txt": "g\n"})
co = caller(CO, COG)
ggit(CO, "checkout", "-q", "-b", "other")
(CO / "f.txt").write_bytes(b"other\n")
ggit(CO, "commit", "-q", "-am", "other")
ggit(CO, "checkout", "-q", "main")
(CO / "g.txt").write_bytes(b"g changed\n")
carried = co("scm_checkout", branch="other")
co("scm_checkout", branch="main")
(CO / "f.txt").write_bytes(b"main changed\n")
blocked = co("scm_checkout", branch="other")
check("checkout: git decides; a change it can carry goes along, one it would overwrite gets the Stash offer",
      (carried["ok"], (CO / "g.txt").read_text(), blocked["ok"], blocked.get("dirty"),
       "Stash them" in blocked["status"], ggit(CO, "branch", "--show-current")),
      (True, "g changed\n", False, True, True, "main"))

ODD, OG = new_repo("odd", {"a.txt": "a\n"})
odd = caller(ODD, OG)
latin, NAME_KIND = "latß.txt", "outside ASCII"
if sys.platform == "linux":
    latin, NAME_KIND = os.fsdecode(b"lat\xe9.txt"), "that is not UTF-8"
else:
    portable.skip("a file name that is not UTF-8", "Windows and macOS allow none; a name outside ASCII is checked instead")
(ODD / latin).write_bytes(b"x\n")
listed = groups(OG)["files"]
check(f"a file name {NAME_KIND} is listed by its own bytes, then staged and unstaged",
      (listed, odd("scm_stage", paths=[latin])["ok"], groups(OG)["staged"], odd("scm_unstage", paths=[latin])["ok"]),
      ([f"U {latin}"], True, [f"A {latin}"], True))
check("the same file is discarded, and the bridge's JSON carries its name both ways",
      (json.loads(json.dumps(latin)) == latin, odd("scm_discard", paths=[latin])["ok"], (ODD / latin).exists()),
      (True, True, False))
(ODD / "ro").mkdir()
(ODD / "ro" / "stuck.txt").write_bytes(b"s\n")
(ODD / "loose.txt").write_bytes(b"l\n")
(ODD / "ro").chmod(0o555)
# On Windows a file another program has open is the one that cannot be deleted, whatever its folder allows.
held = (ODD / "ro" / "stuck.txt").open()
try:
    partial = odd("scm_discard", paths=["ro/stuck.txt", "loose.txt"])
    check("discard of untracked files does all it can, then names the ones that failed",
          (partial["ok"], "ro/stuck.txt" in partial["status"], (ODD / "loose.txt").exists(),
           (ODD / "ro" / "stuck.txt").exists()),
          (False, True, False, True))
finally:
    held.close()
    (ODD / "ro").chmod(0o755)

(ODD / "bin.dat").write_bytes(b"\0" * 10)
(ODD / "big.txt").write_bytes(b"x\n" * 200_000)
(ODD / "small.txt").write_bytes(b"1\n2\n")
counts = team_counts(ODD)
check("team changes count lines of small untracked text files only; a binary or a big one is ?",
      (counts["small.txt"], counts["bin.dat"], counts["big.txt"]), ("2", "?", "?"))
COUNT, CTG = new_repo("count", {"a.txt": "one\n", "b.txt": "one\n"})
ran = Counter()
real_numstat = bridge.SCM.numstat


def counted_numstat(repo: str) -> dict:
    ran["numstat"] += 1
    return real_numstat(repo)


def tracked_counts() -> tuple[dict, int]:
    bridge.SCM.STATUS.clear()
    rows = bridge.SCM.team_changes(bridge.slashed(COUNT), bridge.SCM.changes_of(bridge.slashed(COUNT)))
    return {row[0]: row[2:4] for row in rows}, ran["numstat"]


bridge.SCM.numstat = counted_numstat
check("line counts: a clean repository needs no count", tracked_counts(), ({}, 0))
(COUNT / "a.txt").write_bytes(b"one\ntwo\n")
first = tracked_counts()
check("line counts: asked again with nothing changed, the first count is used again",
      (tracked_counts(), first[1]), (first, 1))
(COUNT / "a.txt").write_bytes(b"one\ntwo\nthree\n")
second = tracked_counts()
check("line counts: another edit to a file already changed is counted afresh",
      (second[1], second[0] != first[0]), (2, True))
ggit(COUNT, "commit", "-q", "-am", "more")
(COUNT / "a.txt").write_bytes(b"one\n")
third = tracked_counts()
check("line counts: after a commit the count is against the new commit", (third[1], third[0] != second[0]), (3, True))
bridge.SCM.COUNTS.clear()
bridge.SCM.numstat = lambda repo: {}
tracked_counts()
bridge.SCM.numstat = counted_numstat
check("line counts: a count that failed is not remembered", tracked_counts()[0], third[0])
bridge.SCM.numstat = real_numstat
TREE = D / "count" / "linked"
ggit(COUNT, "worktree", "add", "-q", "-b", "linked", str(TREE))
own, shared = bridge.SCM.git_folders(bridge.slashed(TREE), (TREE / ".git").resolve())
check("git folders: a worktree has its own folder and shares the main one",
      (own.name, shared.resolve(), bridge.SCM.git_folders(bridge.slashed(COUNT), (COUNT / ".git").resolve())),
      ("linked", (COUNT / ".git").resolve(), ((COUNT / ".git").resolve(), (COUNT / ".git").resolve())))

bridge.SCM.UNTRACKED_COUNTED = 0
check("team changes stop counting after the first untracked files, so thousands of them stay fast",
      set(team_counts(ODD).values()), {"?"})

EDITED, EG = new_repo("edited", {"a.txt": "a\n"})
(EDITED / "a.txt").write_text("changed\n")
before = bridge.scm("g", EG)["touched"]
time.sleep(0.05)
(EDITED / "a.txt").write_text("changed again\n")
check("a second edit to a changed file counts as newer, so Source Control's dot shows", bridge.scm("g", EG)["touched"] > before, True)


def first_answer(group: Path, request: dict) -> dict:
    window = subprocess.Popen(portable.system.script_command(HERE.parent / "bridge.py", "g", str(group)),
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8")
    too_long = threading.Timer(20, window.kill)
    too_long.start()
    window.stdin.write(json.dumps(request) + "\n")
    window.stdin.flush()
    said = window.stdout.readline()
    too_long.cancel()
    window.stdin.close()
    window.wait(20)
    return json.loads(said or "{}")


check("a request that runs git is answered while the window sends nothing more",
      [f["name"] for f in first_answer(EG, {"id": 1, "cmd": "files_list", "args": {}}).get("result", {}).get("entries", [])], ["a.txt"])

print(f"\n{results['passed']} passed, {results['failed']} failed")
sys.exit(1 if results["failed"] else 0)
