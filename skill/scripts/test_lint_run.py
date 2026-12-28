#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import activity
import db
import lint_adapter
import lint_run
import notepad_mcp
import rules
import settings
import step_files

T = Path(tempfile.mkdtemp())
lint_adapter.LINT_HOME = T / "lint"
CHECK = lint_adapter.CHECK
os.environ["SHARED_SPACE_ROOT"] = str(T)
settings.CONFIG = T / "config.json"
failed = []
passed = []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


def progress_call(role: str, items: list) -> str:
    return lint_run.after_slice(G, role, {"tool_name": "mcp__notepad__progress", "tool_input": {"items": items}})


def saved_runs() -> list:
    sql = ("SELECT r.step, r.command, count(f.id) AS n FROM lint_runs r "
           "LEFT JOIN lint_findings f ON f.run = r.id GROUP BY r.id ORDER BY r.id")
    return db.with_task(G, lambda c: db.rows(c, sql))


WORK = T / "work"
APP = WORK / "app"
APP.mkdir(parents=True)
LINT = "node -e \"console.log('a.js 1:1 error Unexpected var'); process.exit(1)\""
(APP / "package.json").write_text(json.dumps({"dependencies": {"react": "19"}, "scripts": {"lint": LINT}}))
git(APP, "init", "-q")
git(APP, "add", ".")
git(APP, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "start")
G = T / "group"
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK)},
                                          "agents": {"chat1": {"role": "helper", "helper": True}, "step2": {"role": "helper", "helper": True, "step": "implement"}}}))
APP_FINDINGS = [{"rule": "L1", "path": "a.js", "lines": [1, 1], "text": "var a", "what": "no-var: Unexpected var"}]
rules.lint_repo = lambda repo: {"findings": list(APP_FINDINGS), "missing": []}
WRITE_A = {"tool_name": "Write", "tool_input": {"file_path": str(APP / "a.js")}}
A_ROW = {"repository": "app", "path": "a.js"}

ok("R1 a session with no type records nothing", step_files.record(G, "chat1", WRITE_A) == 0)
(APP / "a.js").write_text("var a\n")
ok("R2 an edit by a typed session is saved in step_files with its repository",
   step_files.record(G, "step2", WRITE_A) == 1 and db.list_step_files(G, "step2") == [A_ROW])
(APP / "b.js").write_text("x\n")
step_files.record(G, "step2", {"tool_name": "Bash", "tool_input": {"command": "touch b.js"}})
ok("R3 terminal work is recorded from git, each file once",
   db.list_step_files(G, "step2") == [A_ROW, {"repository": "app", "path": "b.js"}])
ok("R4 the step instance is in steps",
   db.with_task(G, lambda c: db.rows(c, "SELECT id, step_id FROM steps")) == [{"id": "step2", "step_id": "implement"}])

good, said = lint_run.run(G, "step2", "nope")
ok("L1 an unknown repository is named back", not good and "nope" in said and "app" in said)
good, said = notepad_mcp.call("group.sh", "group", "step2", "lint_run", {})
runs = json.loads(said)["repos"][0]["runs"]
ok("L2 the lint_run tool: with no baseline the app check and npm run lint both report new findings",
   good and [r["command"] for r in runs] == [CHECK["built_in"], CHECK["repository"]] and runs[0]["new_total"] == 1
   and runs[1]["exit_code"] == 1 and any("Unexpected var" in f["message"] for f in runs[1]["new"]))
ok("L2b what could not be checked is kept per repository for the window",
   json.loads((G / lint_run.MISSING).read_text()) == {"app": json.loads(said)["repos"][0]["missing"]})
ok("L3 each run and its findings are saved in the task database under the step",
   [s["step"] for s in saved_runs()] == ["step2", "step2"] and all(s["n"] >= 1 for s in saved_runs()))

rules.baseline(G)
out = json.loads(lint_run.run(G, "step2")[1])
runs = out["repos"][0]["runs"]
ok("L4 findings in the baseline are saved but not answered",
   out["baseline"] and all(r["new_total"] == 0 for r in runs) and runs[0]["in_baseline"] == 1)
first = json.loads((G / "build-baseline.json").read_text())["repos"]
record = json.loads((G / "group.json").read_text())
OTHER = T / "other/lib"
OTHER.mkdir(parents=True)
git(OTHER, "init", "-q")
git(OTHER, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start")
(G / "group.json").write_text(json.dumps({**record, "cwd": {"coordinator": str(OTHER.parent)}}))
rules.baseline(G)
(G / "group.json").write_text(json.dumps(record))
moved = json.loads((G / "build-baseline.json").read_text())["repos"]
ok("L4b moving the task to another folder adds its repositories to the baseline and keeps the first ones as they were",
   len(moved) == len(first) + 1 and {name: moved[name] for name in first} == first)
APP_FINDINGS.append({"rule": "L2", "path": "b.js", "lines": [1, 1], "text": "x", "what": "semi: Missing semicolon"})
out = json.loads(lint_run.run(G, "step2")[1])
ok("L5 a finding new since the baseline is answered", [f["rule"] for f in out["repos"][0]["runs"][0]["new"]] == ["L2"])
(APP / "c.js").write_text("old()\nkeep()\nlast()\n")
git(APP, "add", "c.js")
git(APP, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "c")
(APP / "c.js").write_text("old()\nkeep()\nchanged()\n")
APP_FINDINGS.extend([{"rule": "L3", "path": "c.js", "lines": [1, 1], "text": "old()", "what": "x: in a line this step never touched"},
                     {"rule": "L4", "path": "c.js", "lines": [3, 3], "text": "changed()", "what": "y: in the changed line"}])
first = json.loads(lint_run.run(G, "step2")[1])["repos"][0]["runs"][0]
ok("L6 after a build step, a break in a line the change did not touch is not reported; one in the changed line is",
   [(f["rule"], f["path"]) for f in first["new"]] == [("L2", "b.js"), ("L4", "c.js")])
ok("L7 the run also says each rule once, with its count, places and level", [(g["rule"], g["count"], g["at"], g["level"]) for g in first["by_rule"]]
   == [("L2", 1, ["b.js:1"], "warn"), ("L4", 1, ["c.js:3"], "warn")])

ok("S1 a progress call with no slice done runs no lint",
   progress_call("step2", [{"kind": "case", "state": "done"}]) == "")
said = activity.after_tool(G, "step2", {"hook_event_name": "PostToolUse", "tool_name": "mcp__notepad__progress",
                                        "tool_input": {"items": [{"kind": "slice", "title": "Save", "state": "done"}]}})
ok("S2 a slice turning done in Implement runs lint and tells the session",
   said.startswith("A slice is done") and '"L2"' in said)
db.add_progress(G, id="p-1", kind="slice", title="Load", step="step2")
ok("S3 a slice named only by its id is found in the task database",
   lint_run.slice_done(G, [{"id": "p-1", "state": "done"}])
   and not lint_run.slice_done(G, [{"id": "p-9", "state": "done"}]))
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK)},
                                          "agents": {"step3": {"role": "helper", "helper": True, "step": "test"}}}))
ok("S4 outside Implement a done slice runs no lint", progress_call("step3", [{"kind": "slice", "state": "done"}]) == "")
ok("T1 lint_run is offered to sessions", any(t["name"] == "lint_run" for t in notepad_mcp.TOOLS))

print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
