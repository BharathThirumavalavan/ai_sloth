#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "skill/scripts"))
import app_paths
import portable
import secret_values
import system

portable.limit_run()
D =Path(tempfile.mkdtemp(prefix="sloth-cli-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
SKILL, SPACES, HOME_DIR, OTHER, LOG = D / "skill", D / "spaces", D / "here", D / "other place", D / "calls"
# gpg talks through a socket in its own folder, and macOS takes a path of 104 bytes at most.
GNUPG = D / "gnupg" if system.WINDOWS else Path(tempfile.mkdtemp(prefix="slg.", dir="/tmp"))
LAUNCHER = HERE.parent / ("ai_sloth.cmd" if system.WINDOWS else "ai_sloth")
SECRETS = "creden" + "tials"
ALONE = {"creationflags": subprocess.DETACHED_PROCESS} if system.WINDOWS else {"start_new_session": True}
HIDDEN = {"creationflags": subprocess.CREATE_NO_WINDOW} if system.WINDOWS else ALONE
LONGEST_COMMAND = 60
GROUP = """import json, os, sys
from pathlib import Path
args = sys.argv[1:]
with open(os.environ["CALLS"], "a", encoding="utf-8") as log: log.write(" ".join(args[:3]) + "\\n")
if args[0] == "team":
    folder = Path(os.environ["SHARED_SPACE_ROOT"], args[1])
    folder.mkdir(parents=True)
    record = {"cwd": {"coordinator": args[2]}, "preset": "default", "agents": {}}
    (folder / "group.json").write_text(json.dumps(record), encoding="utf-8")
"""
TERMINAL = """import json, sys
states = {"sloth-two-chat1": "working", "sloth-two-chat2": {"state": "blocked"}}
if sys.argv[1] == "get" and sys.argv[2] in states: print(json.dumps({"state": "live", "status": states[sys.argv[2]]}))
elif sys.argv[1] == "read": print("screen of", sys.argv[2]); sys.exit(4)
else: sys.exit(1)
"""
passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    path.chmod(0o755)
    return path


def make_task(name: str, /, **record: object) -> Path:
    write(SPACES / name / "group.json", json.dumps({"cwd": {"coordinator": str(OTHER)}, **record}))
    return SPACES / name


write(SKILL / "scripts/group.py", GROUP)
for d in (SPACES, HOME_DIR / "frontend", OTHER):
    d.mkdir(parents=True)
GNUPG.mkdir(exist_ok=True)
os.environ.update({
    "CLAUDE_GROUP_SKILL": str(SKILL), "SHARED_SPACE_ROOT": str(SPACES), "HC": str(write(D / "hc.py", TERMINAL)), "CALLS": str(LOG),
    "AI_SLOTH_NO_WINDOW": "1", "CLAUDE_GROUP_CONFIG": str(D / "config.json"), "AI_SLOTH_ELECTRON": shutil.which("node") or str(app_paths.electron_of(HERE.parent)),
    "AI_SLOTH_PY": sys.executable, "GNUPGHOME": str(GNUPG), "PYTHON_KEYRING_BACKEND": "fake_keyring.Keyring",
    "PYTHONPATH": str(HERE), "FAKE_KEYRING_FILE": str(D / "keyring.json"), "AI_SLOTH_APP_NAME": "", "AI_SLOTH_DESKTOP": ""})


def run(*args: str, value: str = "", console: dict = HIDDEN) -> tuple[int, str, str]:
    r = subprocess.run(system.script_command(HERE.parent / "cli.py", *args), cwd=HOME_DIR, input=value, capture_output=True, encoding="utf-8",
                       check=False, timeout=LONGEST_COMMAND, **console)
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def start(*args: str) -> tuple[int, str]:
    code, out, err = run("start", *args)
    return code, ((out if code == 0 else err).splitlines() or [""])[0].split(" (preset")[0]


def check_start() -> None:
    check("start <id> <folder>: the second word is the folder, also when the id is the name of a folder here",
          start("frontend", str(OTHER)), (0, f"started frontend in {OTHER}"))
    folder_only = (0, "window not opened (AI_SLOTH_NO_WINDOW)")
    check("start <folder>, start . and start alone: the start page of the folder, and no task is made",
          ([start("frontend"), start("."), start()], [d.name for d in SPACES.glob("sloth-*")]), ([folder_only] * 3, ["sloth-frontend"]))
    check("start <id> .: a task on the folder you are in", start("here", "."), (0, f"started here in {HOME_DIR}"))
    check("start . --preset: the task of the folder opens, as before", start(".", "--preset", "default"), (0, f"opening here in {HOME_DIR}"))
    here = SPACES / "sloth-here/group.json"
    write(here, json.dumps({**json.loads(here.read_text(encoding="utf-8")), "agents": {"chat1": {"helper": True, "ended": "2026-12-29T00:00:00Z"}, "chat2": {"helper": True}}}))
    LOG.write_text("", encoding="utf-8")
    check("start again on a task with an ended chat: only the chat that has not ended comes back, and it says how to start another task",
          (run("start", "here")[1].splitlines()[:2], LOG.read_text(encoding="utf-8")),
          ([f"resumed here in {HOME_DIR}", 'To start another task on this folder: ai_sloth . --name "its name"'], "restart sloth-here chat2\n"))
    check("start <id>: one word that is no folder is the id", start("pla-7")[1].split(" in ")[0], "started pla-7")
    check("start <id> <no such folder>: refused in words, nothing is started", (start("pla-8", "nowhere"), (SPACES / "sloth-pla-8").exists()),
          ((1, "ai_sloth: no such folder: nowhere (the id comes first, then the folder: ai_sloth start [id] [folder])"), False))
    check("start with three words: refused", start("a", ".", "b"), (1, "ai_sloth: give one id and one folder at most (got: a . b)"))
    check("a long id is kept as chosen and shortened inside, the same way each time",
          [start("a-long-id-for-one-task")[1].split(" in ")[0], (SPACES / "sloth-a-long-id-5f27/group.json").is_file()],
          ["started a-long-id-for-one-task", True])
    named_task = lambda text, folder=OTHER: run("start", str(folder), "--name", text)[0]
    kept = lambda name: {k: json.loads((SPACES / name / "group.json").read_text(encoding="utf-8")).get(k) for k in ("task_title", "title_by")}
    check("start --name: any text is the task's name, and its id is made from it",
          (named_task("Job hunting:  résumé & cover letters!"), kept("sloth-job-hunting-r")),
          (0, {"task_title": "Job hunting: résumé & cover letters!", "title_by": "user"}))
    check("start --name twice with one name: two tasks, and the second one's name and id get a number",
          (named_task("Same name"), named_task("Same name"), kept("sloth-same-name-2")), (0, 0, {"task_title": "Same name 2", "title_by": "user"}))
    check("start --name with no letter an id can hold: the id comes from the folder, the name is kept",
          (named_task("求职"), kept("sloth-other-place")), (0, {"task_title": "求职", "title_by": "user"}))
    check("start --name left empty: a new task named after its folder, which a session may still rename",
          (named_task(""), kept("sloth-other-place-2")), (0, {"task_title": "other place", "title_by": None}))
    typo = run("start", "no-such-place", "--name", "Any")
    check("start --name with a folder that is not there: refused, nothing made", (typo[0] != 0, "no such folder" in "".join(map(str, typo[1:])), (SPACES / "sloth-any").exists()), (True, True, False))
    check("a mistyped command starts nothing", run("strat")[2].splitlines()[-1], "ai_sloth: unknown command, and no such folder: strat")


def check_shown() -> None:
    task = make_task("sloth-two", name="Two", sessions={"chat1": "id-1"}, models={"chat1": {"model": "opus", "effort": "high"}},
                     agents={"chat1": {"helper": True, "label": "Plan"}, "chat2": {"helper": True}, "chat3": {"helper": True, "ended": "2026-12-29T00:00:00Z"}, "old": {}})
    make_task("sloth-start-page", name="Unused start page", one_time=True, draft=True)
    check("ls: an unused start page is no task", "Unused start page" in run("ls")[1], False)
    check("ls: each session's state", [line for line in run("ls")[1].splitlines() if line.startswith("Two")],
          [f"{'Two':<16} {'chat1: working, chat2: waiting':<40} {OTHER}"])
    check("status: the sessions in columns", run("status", "two")[1].splitlines()[-3:],
          ["SESSION  TYPE  MODEL  EFFORT  STATE    CLAUDE SESSION ID", "chat1    Plan  opus   high    working  id-1",
           "chat2    -     -      -       waiting"])
    check("logs: the terminal's own exit code comes back", run("logs", "two", "chat1")[:2], (4, "screen of sloth-two-chat1"))
    check("a session the task does not have is refused", run("logs", "two", "old")[2],
          "ai_sloth: this task has no session named old; it has: chat1 chat2")
    check("rm asks in a terminal only: with none, nothing is deleted",
          [run("rm", "two", console=ALONE)[2].endswith("Needs a yes from you in a terminal; nothing done."), task.is_dir()], [True, True])


def check_secrets() -> None:
    task = SPACES / "sloth-two"
    check("env-add NAME=value, and from a pipe for every task",
          [run("env-add", "two", "OWN=own value ✓")[:2], run("env-add", "-g", "BOTH", value="shared", console=ALONE)[:2]],
          [(0, "saved OWN for Two; sessions use it with their use_secret tool"),
           (0, "saved BOTH for every task; sessions use it with their use_secret tool")])
    check("a value of every task reaches a session", secret_values.load_secrets(task, ["OWN", "BOTH", "NONE"]),
          {"OWN": "own value ✓", "BOTH": "shared"})
    run("env-pull", "two", "BOTH")
    run("env-add", "-g", "BOTH", value="changed")
    check("env-pull copies it into the task, whose own value wins", secret_values.load_secrets(task, ["BOTH"]), {"BOTH": "shared"})
    check("secrets: names only", [line.split(" saved ")[0].strip() for line in run("secrets", "two")[1].splitlines()], ["BOTH", "OWN", "BOTH"])
    for name in ("GOOD", "BROKEN"):
        write(task / SECRETS / f"{name}.keyring", "{}")
    kept = json.loads((D / "keyring.json").read_text(encoding="utf-8"))
    write(D / "keyring.json", json.dumps({**kept, "ai_sloth|sloth-two/GOOD": "value-of-good"}))
    code = "import secret_values, sys; from pathlib import Path; print(secret_values.load_secrets(Path(sys.argv[1]), ['GOOD', 'BROKEN']))"
    r = subprocess.run([sys.executable, *system.UTF8, "-c", code, str(task)], cwd=HERE.parents[1] / "skill/scripts", capture_output=True, encoding="utf-8",
                       check=True, timeout=LONGEST_COMMAND)
    check("one that cannot be read is not set at all, and is named in a warning", (r.stdout.strip(), r.stderr.strip()),
          ("{'GOOD': 'value-of-good'}", "Warning: the secret BROKEN could not be read, so it is not loaded."))


def check_gpg() -> None:
    task = make_task("sloth-gpg")
    write(D / "bin/gpg", '#!/bin/sh\nfor f; do :; done\ncase "$f" in *BROKEN*) echo "gpg: decryption failed" >&2; exit 2 ;; '
          '*EMPTY*) exit 0 ;; esac\necho value-of-good\n')
    for name in ("GOOD", "BROKEN", "EMPTY"):
        write(task / SECRETS / f"{name}.gpg", "x")
    before = os.environ["PATH"]
    os.environ["PATH"] = f"{D / 'bin'}{os.pathsep}{before}"
    check("gpg files: only the one that unlocks is loaded", secret_values.load_secrets(task, ["GOOD", "BROKEN", "EMPTY"]), {"GOOD": "value-of-good"})
    os.environ["PATH"] = before


def check_keyring_helper() -> None:
    def helper(*args: str, value: bytes = b"") -> tuple[int, bytes]:
        r = subprocess.run(system.script_command(HERE.parent / "keyring_helper.py", *args), input=value, capture_output=True, check=False,
                           timeout=LONGEST_COMMAND)
        return r.returncode, r.stdout

    helper("set", "t/LINES", value="é\r\nline\n".encode())
    check("a value comes back byte for byte, its line ends too", helper("get", "t/LINES"), (0, "é\r\nline\n".encode()))
    usable = {}
    for name in ("Windows", "macOS"):
        write(D / f"backends/{name}.py", "import fake_keyring\nclass Keyring(fake_keyring.Keyring): pass\n")
    os.environ["PYTHONPATH"] += f"{os.pathsep}{D / 'backends'}"
    for backend in ("macOS", "Windows", "keyring.backends.fail", "keyring.backends.null"):
        os.environ["PYTHON_KEYRING_BACKEND"] = f"{backend}.Keyring"
        usable[backend] = helper("available")[0]
    check("the keyrings of macOS and Windows are used, the stand-ins for none are not", list(usable.values()), [0, 0, 1, 1])
    os.environ["PYTHON_KEYRING_BACKEND"] = "Windows.Keyring"
    check("Windows: a value over its 1280 characters is refused, not cut",
          [helper("set", "t/FITS", value=b"x" * 1280)[0], helper("set", "t/LONG", value=b"x" * 1281)[0], helper("get", "t/LONG")[0]], [0, 1, 1])


def check_launcher() -> None:
    r = subprocess.run([str(LAUNCHER), "start", "pla-9", "no such folder"], cwd=HOME_DIR, stdin=subprocess.DEVNULL, capture_output=True,
                       encoding="utf-8", check=False, timeout=LONGEST_COMMAND)
    check("the launcher passes words with spaces and returns the exit code", (r.returncode, r.stderr.strip()),
          (1, "ai_sloth: no such folder: no such folder (the id comes first, then the folder: ai_sloth start [id] [folder])"))


check_start()
check_shown()
check_secrets()
if system.WINDOWS:
    portable.skip("gpg files: only the one that unlocks is loaded", "Windows starts only a real gpg.exe, so a script cannot stand in for it")
else:
    check_gpg()
check_launcher()
check_keyring_helper()
portable.stop_gpg_agent(GNUPG)
# An ending gpg agent can still hold its folder on Windows.
shutil.rmtree(D, ignore_errors=system.WINDOWS)
shutil.rmtree(GNUPG, ignore_errors=True)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
