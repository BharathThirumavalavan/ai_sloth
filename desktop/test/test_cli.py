#!/usr/bin/env python3
"""The command's own reading of `start [id] [folder]`, with a stand-in for the session engine: no session is started.
Run:  python3 test/test_cli.py"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-cli-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def tool(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(0o755)


# ---- start [id] [folder]: the folder is the word in the folder's place ---------------------------------------------
SKILL, SPACES, HOME_DIR, OTHER = D / "skill", D / "spaces", D / "here", D / "other place"
for d in (SPACES, HOME_DIR / "frontend", OTHER):
    d.mkdir(parents=True)
# the engine's stand-in: `team <task> <folder>` makes the task's folder, as the real one does
tool(SKILL / "scripts" / "group.sh", '#!/bin/sh\n[ "$1" = team ] || exit 0\nmkdir -p "$SHARED_SPACE_ROOT/$2"\n'
     'jq -n --arg f "$3" \'{cwd: {coordinator: $f}}\' >"$SHARED_SPACE_ROOT/$2/group.json"\n')
(SKILL / "scripts" / "settings.py").write_text("")
tool(D / "hc", "#!/bin/sh\nexit 1\n")
ENV = {**os.environ, "CLAUDE_GROUP_SKILL": str(SKILL), "SHARED_SPACE_ROOT": str(SPACES), "HC": str(D / "hc"), "AI_SLOTH_NO_WINDOW": "1"}


def start(*args):
    """(exit code, what it said first, without the list of sessions)."""
    r = subprocess.run([str(HERE.parent / "ai_sloth"), "start", *args], cwd=HOME_DIR, env=ENV, capture_output=True, text=True)
    return r.returncode, ((r.stdout if r.returncode == 0 else r.stderr).strip().splitlines() or [""])[0].split(": coordinator")[0]


check("start <id> <folder>: the second word is the folder, also when the id is the name of a folder here",
      start("frontend", str(OTHER)), (0, f"started frontend in {OTHER}"))
check("start <folder>: one word that is a folder is the folder", start("frontend"), (0, f"started frontend-2 in {HOME_DIR / 'frontend'}"))
check("start .: the folder you are in, named after it", start("."), (0, f"started here in {HOME_DIR}"))
check("start <id>: one word that is no folder is the id", start("pla-7", "--low")[1].split(" in ")[0], "started pla-7")
check("start <id> <no such folder>: refused in words, nothing is started", (start("pla-8", "nowhere"), (SPACES / "sloth-pla-8").exists()),
      ((1, "ai_sloth: no such folder: nowhere (the id comes first, then the folder: ai_sloth start [id] [folder])"), False))
check("start with three words: refused", start("a", ".", "b"), (1, "ai_sloth: give one id and one folder at most (got: a . b)"))

shutil.rmtree(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
