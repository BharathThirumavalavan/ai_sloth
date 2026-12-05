#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards
import purge

T = Path(tempfile.mkdtemp())
ROOT, TASKS = T / "spaces", T / "tasks"
passed, failed = 0, []


def ok(name, cond):
    global passed
    passed += bool(cond)
    (failed.append(name) if not cond else None)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def git(repo, *a):
    return subprocess.run(["git", "-C", str(repo), "-c", "user.email=t@t", "-c", "user.name=t", *a], check=True, capture_output=True, text=True).stdout


subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(T / "origin.git")], check=True)
MAIN = T / "main"
subprocess.run(["git", "clone", "-q", str(T / "origin.git"), str(MAIN)], check=True, capture_output=True)
(MAIN / "a.txt").write_text("a\n")
git(MAIN, "add", "-A")
git(MAIN, "commit", "-qm", "init")
git(MAIN, "push", "-q", "origin", "HEAD:main")


def task(name, days_ago, *, folder=None):
    if folder is None:
        folder = TASKS / name
        folder.mkdir(parents=True)
        git(MAIN, "worktree", "add", "-q", "-b", name, str(folder / "app"), "origin/main")
    (ROOT / name).mkdir(parents=True)
    at = (datetime.now(timezone.utc) - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%SZ") if days_ago is not None else None
    (ROOT / name / "group.json").write_text(json.dumps({"cwd": {"builder": str(folder), "conversation": str(folder)}, "archived_at": at}))
    return folder


clean = task("old-clean", 40)
dirty = task("old-dirty", 40)
(dirty / "app" / "new.txt").write_text("not committed\n")
ahead = task("old-unpushed", 40)
(ahead / "app" / "b.txt").write_text("b\n")
git(ahead / "app", "add", "-A")
git(ahead / "app", "commit", "-qm", "local only")
recent = task("recent", 5)
task("open", None, folder=TASKS / "recent")
task("old-main", 40, folder=MAIN)

dry = purge.purge(ROOT, dry=True)
why = {s["task"]: s["why"] for s in dry["skipped"]}
ok("P1 dry run names the old clean task and removes nothing", [p["task"] for p in dry["purged"]] == ["old-clean"] and (clean / "app").is_dir()
   and (ROOT / "old-clean").is_dir())
ok("P2 a dirty, an unpushed worktree and a main checkout are skipped with the reason",
   why == {"old-dirty": "it has uncommitted changes", "old-unpushed": "it has commits that are not pushed",
           "old-main": "it is a main checkout, not a worktree the task made"})

out = json.loads(subprocess.run([sys.executable, str(Path(purge.__file__)), "--root", str(ROOT)], capture_output=True, text=True, check=True).stdout)
ok("P3 the real run removes the old clean task's folder and group folder, and git forgets its worktree",
   out["purged"] == [{"task": "old-clean", "folders": [str(clean.resolve())], "group_removed": True}]
   and not clean.exists() and not (ROOT / "old-clean").exists() and str(clean) not in git(MAIN, "worktree", "list"))
ok("P4 the skipped tasks, the recent one, the open one and the main checkout are all still there",
   all(p.is_dir() for p in (dirty / "app", ahead / "app", recent / "app", MAIN, ROOT / "old-dirty", ROOT / "old-unpushed", ROOT / "recent", ROOT / "open"))
   and (dirty / "app" / "new.txt").exists() and "local only" in git(ahead / "app", "log", "--oneline"))
ok("P5 a second run changes nothing more", purge.purge(ROOT)["purged"] == [])
six = purge.purge(ROOT, days=3, dry=True)
ok("P6 --days 3 reaches the recent task, but an open task still uses its folder, so it stays",
   six["purged"] == [] and {"task": "recent", "folder": str(recent.resolve()), "repo": str(recent.resolve()), "why": "another task still uses it"} in six["skipped"])

A = T / "archive-spaces"
(A / "sloth-x").mkdir(parents=True)
(A / "sloth-x" / "group.json").write_text(json.dumps({"front": "ai_sloth"}))
HC = T / "hc"
HC.write_text(f'#!/bin/sh\necho "$@" >> {T / "hc.log"}\n')
HC.chmod(0o755)
env = {**os.environ, "SHARED_SPACE_ROOT": str(A), "HC": str(HC)}
sh = str(Path(__file__).resolve().parent / "group.sh")
said = subprocess.run([sh, "archive", "sloth-x"], env=env, capture_output=True, text=True)
at = purge.archived_at(A / "sloth-x")
undone = subprocess.run([sh, "archive", "sloth-x", "--undo"], env=env, capture_output=True, text=True)
ok("P7 group.sh archive stops the task's sessions and sets archived_at in UTC, which purge reads; --undo takes it away; an unknown task is refused",
   said.returncode == 0 and at is not None and "kill sloth-x-coordinator" in (T / "hc.log").read_text() and abs((datetime.now(timezone.utc) - at).total_seconds()) < 60
   and undone.returncode == 0 and purge.archived_at(A / "sloth-x") is None
   and subprocess.run([sh, "archive", "sloth-nope"], env=env, capture_output=True).returncode != 0)
ok("P8 a session cannot archive the task; that is the user's", "clicks in the window" in (cards.shell_refusal(f"{sh} archive sloth-x", "Bash", str(T), A / "sloth-x", "builder") or ""))

print(f"test_purge: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
