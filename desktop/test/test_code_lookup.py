#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

import portable

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-lookup-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
portable.limit_run()
portable.leave_out_git_settings()
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D), CLAUDE_GROUP_CONFIG=str(D / "config.json"))
sys.path.insert(0, str(HERE.parent))
import bridge

results = Counter()
REPO, G = D / "work" / "app", D / "sloth-t"
REPO.mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(REPO.parent)}}))


def check(name: str, got: object, want: object) -> None:
    results["passed" if got == want else "failed"] += 1
    print(f"ok   {name}" if got == want else f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def commit(who: str, day: str, subject: str) -> None:
    env = {**os.environ, "GIT_AUTHOR_NAME": who, "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_AUTHOR_DATE": f"2026-{day}T12:00:00",
           "GIT_COMMITTER_NAME": who, "GIT_COMMITTER_EMAIL": "t@example.com"}
    for args in (["add", "-A"], ["-c", "commit.gpgsign=false", "commit", "-qm", subject]):
        subprocess.run(["git", "-C", str(REPO), *args], check=True, env=env)


def ask(command: str, **what: str) -> dict:
    return bridge.call("sloth-t", G, command, what)


subprocess.run(["git", "init", "-q", "-b", "main", str(REPO)], check=True)
(REPO / "old name.py").write_text("def greet(name):\n    return name\n\n\ngreet('a')\n")
commit("Ada", "12-01", "Add greet")
subprocess.run(["git", "-C", str(REPO), "mv", "old name.py", "café.py"], check=True)
commit("Grace", "12-02", "Rename it")
(REPO / "café.py").write_text("def greet(name):\n    return f'hi {name}'\n\n\ngreet('a')\n")
commit("Grace", "12-03", "Say hi | and more")

r = ask("file_commits", path="app/café.py")
check("a file's commits, the newest first, across its rename", [[c["subject"], c["author"], c["date"], c["letter"], c["path"], c["from"]] for c in r["commits"]],
      [["Say hi | and more", "Grace", "03 Dec 2026", "M", "café.py", None], ["Rename it", "Grace", "02 Dec 2026", "R", "café.py", "old name.py"],
       ["Add greet", "Ada", "01 Dec 2026", "A", "old name.py", None]])
shown = bridge.diff("sloth-t", G, r["repo"], "café.py", "M", commit=r["commits"][0]["commit"])
check("one of them opens as a diff", (shown.get("add"), shown.get("rem")), (1, 1))
(REPO / "café.py").write_text("def greet(name):\n    return f'hi {name}'\n\n\ngreet('b')\n")
check("who changed each line, and a line not committed", ask("file_last_changes", path="app/café.py")["lines"],
      [["Ada", "01 Dec 2026"], ["Grace", "03 Dec 2026"], ["Ada", "01 Dec 2026"], ["Ada", "01 Dec 2026"], None])
(REPO / "new.py").write_text("x = 1\n")
check("a file never committed has no commits", ask("file_commits", path="app/new.py")["commits"], [])
check("and says so for its lines", "not in git yet" in ask("file_last_changes", path="app/new.py")["error"], True)
(REPO.parent / "loose.txt").write_text("a\n")
check("a file outside git says so", "not in a git repository" in ask("file_commits", path="loose.txt")["error"], True)
check("a file outside the folder is refused", "error" in ask("file_commits", path="../../etc/passwd"), True)
(REPO / ".env").write_text("greet = 1\n")
check("a private file shows no history", "private" in ask("file_commits", path="app/.env")["error"], True)

SAMPLES = {
    "a.js": "import { load } from './b';\nload();\nconst other = load(1);\n",
    "b.js": "export async function load(x) {\n  return x;\n}\nconst $el = 1;\nclass Box {\n  open(at) {\n    this.open(at);\n  }\n}\nBox.shut = () => 1;\n",
    "c.go": "func (b *Box) Lift(n int) int {\n\treturn n\n}\n",
    "d.ts": "export interface Row { id: string }\nexport type Row2 = Row;\n",
    "e.py": "LIMIT = 5\nif LIMIT == 5:\n    pass\n",
    "notes.md": "def load(): in prose\n",
    "node_modules/x/index.js": "function load() {}\n",
}
for name, text in SAMPLES.items():
    (REPO / name).parent.mkdir(parents=True, exist_ok=True)
    (REPO / name).write_text(text)


def places(name: str) -> list[str]:
    return [f"{d['path'].removeprefix('app/')}:{d['line']}" for d in ask("definitions_find", name=name)["found"]]


for name, want in (("load", ["b.js:1"]), ("open", ["b.js:6"]), ("shut", ["b.js:10"]), ("$el", ["b.js:4"]), ("Lift", ["c.go:1"]), ("Row", ["d.ts:1"]),
                   ("LIMIT", ["e.py:1"]), ("greet", ["café.py:1"]), ("missing", []), ("a b", []), (".*", [])):
    check(f"where {name} is defined", places(name), want)

print(f"\n{results['passed']} passed, {results['failed']} failed")
sys.exit(bool(results["failed"]))
