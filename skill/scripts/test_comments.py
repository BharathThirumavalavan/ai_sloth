#!/usr/bin/env python3
import importlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import comments as C

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


W, G = T / "w", T / "sloth-c"
REPO = W / "app"
(REPO / "src").mkdir(parents=True)
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W), "builder": str(W)}}))
(REPO / "src" / "a.ts").write_text("const a = 1;\nconst userName = 2;\nexport { a };\n")
git = lambda *a: subprocess.run(["git", "-C", str(REPO), *a], check=True, capture_output=True, text=True).stdout.strip()
git("init", "-q")
git("add", "-A")
git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init")
SHA = git("rev-parse", "HEAD")
(REPO / "src" / "a.ts").write_text("const a = 1;\nconst userName = 2;\nexport { a };\nconst extra = 3;\n")

r, why = C.add(G, "reviewer:thermos", "app/src/a.ts", 2, "userName breaks the naming rule", severity="major")
ok("K1 a comment on a real line keeps its text, is open, and a major finding blocks", r and r["id"] == "k1" and r["text"] == "const userName = 2;"
   and (r["status"], r["blocking"], r["commit"], r["assignee"], r["replies"]) == ("open", True, None, None, []))
ok("K2 a line past the end of the file is refused, naming its length", C.add(G, "lint", "app/src/a.ts", 9, "x")[1] == "app/src/a.ts has 4 lines; there is no line 9.")
ok("K3 a line in the working tree but not in the commit is refused at that commit", "no line 4" in C.add(G, "lint", "app/src/a.ts", 4, "x", commit=SHA)[1]
   and C.add(G, "agent:builder", "app/src/a.ts", 4, "a note on the new line", kind="info", severity="info")[0]["blocking"] is False)
ok("K4 a path outside the task, an unknown file, a bad kind and an empty body are refused", all(C.add(G, "lint", *a)[0] is None for a in (
    ("../x.ts", 1, "b"), ("app/src/none.ts", 1, "b"), ("app/src/a.ts", 1, "   "))) and C.add(G, "lint", "app/src/a.ts", 1, "b", kind="bug")[0] is None)
ok("K5 an earlier commit's lines are read from git", C.add(G, "reviewer:thermos", "app/src/a.ts", 1, "old line", commit=SHA)[0]["text"] == "const a = 1;")
C.reply(G, "k1", "agent:builder", "Renamed it to user_name.")
ok("K6 a reply is kept on the comment, which stays open", [x["body"] for x in C.records(G)[0]["replies"]] == ["Renamed it to user_name."]
   and C.records(G)[0]["status"] == "open")
ok("K7 an agent may not resolve, close or reopen", all(C.set_status(G, "k1", "agent:builder", s, "done")[0] is None for s in ("resolved", "closed", "open")))
ok("K8 an agent's resolved_by_ai needs a reply saying what changed", C.set_status(G, "k1", "agent:builder", "resolved_by_ai")[0] is None
   and C.set_status(G, "k1", "agent:builder", "resolved_by_ai", "Renamed and tested.")[0]["status"] == "resolved_by_ai")
ok("K9 resolved_by_ai waits for the user to accept it", C.records(G)[0]["status"] == "resolved_by_ai")
C.set_status(G, "k1", "user", "resolved")
ok("K10 the user accepts it: resolved, and a session cannot set it back", C.records(G)[0]["status"] == "resolved"
   and C.set_status(G, "k1", "agent:builder", "resolved_by_ai", "again")[0] is None)
rec, line = C.assign(G, "k2", "builder")
ok("K11 assigning names the comment and its lines in the message for the coordinator", rec["assignee"] == "builder"
   and line == "[from the user] fix review comment k2 on app/src/a.ts:4: a note on the new line")
ok("K12 the latest line per id wins; the store keeps every change", len(C.records(G)) == 3 and len((G / "comments.jsonl").read_text().splitlines()) > 3)
ok("K13 list filters by file, status and blocking", [x["id"] for x in C.listing(G, status="resolved")] == ["k1"]
   and [x["id"] for x in C.listing(G, blocking=False)] == ["k2", "k3"] and len(C.listing(G, file="app/src/a.ts")) == 3)
lint = C.from_lint(G, [{"rule": "L1", "words": "No camelCase variables", "path": "src/a.ts", "lines": [2, 2], "text": "const userName = 2;",
                        "what": "@typescript-eslint/naming-convention: Variable name userName must match snake_case"}], REPO)
ok("K14 a lint finding becomes a lint comment on the task's path that never holds Review", (lint[0]["kind"], lint[0]["file"], lint[0]["rule"], lint[0]["blocking"], lint[0]["by"])
   == ("lint", "app/src/a.ts", "L1", False, "lint"))
major = C.add(G, "reviewer:thermos", "app/src/a.ts", 2, "Remove this unused variable", severity="major")[0]
minor = C.add(G, "reviewer:thermos", "app/src/a.ts", 3, "Prefer named exports", severity="minor")[0]
ok("K15 a major finding blocks and a minor one does not", (major["blocking"], minor["blocking"]) == (True, False))
cli = subprocess.run([sys.executable, str(HERE / "comments.py"), "list", str(G), "--blocking"], capture_output=True, text=True)
ok("K16 comments.py list --blocking answers in JSON", [x["id"] for x in json.loads(cli.stdout)] == ["k1", "k5"])

r, _ = C.add(G, "reviewer:thermos", "app/src/a.ts", 1, "a remark that needs no fix", kind="info", severity="major")
ok("K17 an info comment never blocks, whatever its severity, and takes no status", r["blocking"] is False
   and "info comment" in C.set_status(G, r["id"], "user", "resolved")[1])
ok("K18 only the user or its writer deletes an info comment; a review comment is never deleted", C.delete(G, r["id"], "agent:builder")[0] is None
   and "review comment" in C.delete(G, "k1", "user")[1] and C.delete(G, r["id"], "reviewer:thermos")[0]["status"] == "deleted")
ok("K19 a deleted comment leaves the list but its history stays in the store", r["id"] not in [x["id"] for x in C.listing(G)]
   and any(json.loads(l)["status"] == "deleted" and json.loads(l)["replies"][-1]["by"] == "reviewer:thermos" for l in (G / "comments.jsonl").read_text().splitlines()))
C.set_status(G, "k4", "user", "cancelled")
ok("K20 the user may cancel a review comment; cancelled is an end state", C.records(G)[3]["status"] == "cancelled"
   and C.set_status(G, "k4", "agent:builder", "resolved_by_ai", "x")[0] is None)

ok("K21 a commit that is not a hash is refused before git sees it", "commit hash" in C.add(G, "x", "app/src/a.ts", 1, "x", commit=f"--output={T}/pwn")[1]
   and not list(T.glob("pwn*")))
with open(G / "comments.jsonl", "a") as fh:
    fh.write('{"id": "k99", "cut off')
r, _ = C.add(G, "lint", "app/src/a.ts", 1, "after a cut-off line")
ok("K22 a cut-off line hides only itself: every comment is still there, and the next one is whole on its own line",
   "k1" in [x["id"] for x in C.records(G)] and r["id"] == "k8" and C.records(G)[-1]["body"] == "after a cut-off line")
(G / ".comments.lock").unlink()
(G / ".comments.lock").symlink_to(REPO / "src" / "a.ts")
before = (REPO / "src" / "a.ts").read_text()
try:
    C.add(G, "lint", "app/src/a.ts", 1, "x")
    followed = True
except OSError:
    followed = False
ok("K23 the lock never follows a link: the linked file is left as it was", not followed and (REPO / "src" / "a.ts").read_text() == before)
(G / ".comments.lock").unlink()
kept = (G / "comments.jsonl").replace(G / "kept.jsonl")
(G / "comments.jsonl").symlink_to(REPO / "src" / "a.ts")
try:
    C.add(G, "lint", "app/src/a.ts", 1, "x")
    followed = True
except OSError:
    followed = False
ok("K23b nor does the store: nothing is written into the linked file", not followed and (REPO / "src" / "a.ts").read_text() == before)
kept.replace(G / "comments.jsonl")
ok("K24 a body that reads like an option is the body, and a stray option word is refused in words, not a crash",
   C.add(G, "lint", "app/src/a.ts", 1, "--severity")[0]["body"] == "--severity"
   and subprocess.run([sys.executable, str(HERE / "comments.py"), "add", str(G), "x", "app/src/a.ts", "1", "b", "--kind"], capture_output=True, text=True).returncode == 1
   and "not an option" in subprocess.run([sys.executable, str(HERE / "comments.py"), "list", str(G), "stray"], capture_output=True, text=True).stdout)

os.environ["AI_SLOTH_BACKUPS"] = str(T / "backups")
docs_of = importlib.import_module("task_docs")
G2 = T / "sloth-notes"
G2.mkdir()
(G2 / "group.json").write_text((G / "group.json").read_text())
OLD = ({"id": "n1", "at": "2026-12-01T00:00:00Z", "by": "agent:builder", "body": "Check this name", "status": "open",
        "file": "app/src/a.ts", "line": 2},
       {"id": "n2", "at": "2026-12-01T00:01:00Z", "by": "user", "body": "Whole task", "status": "open"})
(G2 / "notes.jsonl").write_text("".join(json.dumps(r) + "\n" for r in OLD))
docs = docs_of.index(G2)
moved = [(r["kind"], r["blocking"], r["line"], r["by"], r["body"])
         for r in C.records(G2) if r["file"] == "app/src/a.ts"]
ok("K25 an old note on a real line becomes an info comment by its author that never blocks; one on no line a document",
   moved == [("info", False, 2, "agent:builder", "Check this name")] and [d["slug"] for d in docs] == ["whole-task"])
mine, _ = docs_of.add(G2, "user", "My own notes", "one\ntwo\n")
on_doc, why = C.add(G2, "user", f"doc:{mine['slug']}", 2, "about two", kind="info")
ok("K26 a document the user made takes a comment on its line",
   why is None and on_doc["file"] == "doc:my-own-notes" and on_doc["line"] == 2)

print(f"test_comments: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
