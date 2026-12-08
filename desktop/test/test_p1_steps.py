#!/usr/bin/env python3
import json
import os
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-p1-steps-", dir=os.environ.get("SLOTH_TEST_TMP")))
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D),
                  CLAUDE_GROUP_CONFIG=str(D / "config" / "config.json"), AI_SLOTH_APP_DB=str(D / "app.db"))
sys.path.insert(0, str(HERE.parent))
import bridge

passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


G = D / "spaces" / "sloth-t"
G.mkdir(parents=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"]}))
call = lambda cmd, **a: bridge.call("sloth-t", G, cmd, a)

check("a plain chat has no steps", call("steps_list"), {"ok": True, "flow": "chat", "size": None, "steps": []})
preview = call("steps_list", flow="bug", size="journey")
check("the start screen previews a flow's steps, all waiting",
      ([s["id"] for s in preview["steps"]], {s["status"] for s in preview["steps"]}, preview["steps"][0]["index"], preview["steps"][0]["total"]),
      (["identify", "plan", "implement", "test", "review", "publish"], {"waiting"}, 1, 6))
check("an unknown flow is named back", call("steps_list", flow="nope", size="journey")["ok"], False)
check("task_start is not a second name for calls.step_flow", "task_start" in bridge.COMMANDS, False)
bridge.ST.start(G, "feature", "journey")
got = call("steps_list")
check("a task's steps: index, total, status and the step file's model",
      ([(s["index"], s["total"], s["status"]) for s in got["steps"][:2]], got["flow"], got["steps"][0]["model"] is not None),
      ([(1, 6, "running"), (2, 6, "waiting")], "feature", True))
G2 = D / "spaces" / "sloth-t2"
G2.mkdir()
(G2 / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"]}))
bridge.ST.start(G2, "feature", "journey")
bridge.DB.start_step(G2, "step1", "brainstorm", 1, "s-one", "builder")
listed = bridge.call("sloth-t2", G2, "steps_list", {})["steps"]
check("the window state's steps are steps_list's rows, with the step's instance and session from the task database",
      ((listed[0]["instance"], listed[0]["session"]), bridge.state("sloth-t2", G2)["steps"] == listed), (("step1", "s-one"), True))
s = json.loads((G / "stage.json").read_text())
(G / "stage.json").write_text(json.dumps({**s, "stage": 3, "skipped": [{"stage": 2}]}))
check("steps before the current one are done or skipped", [x["status"] for x in call("steps_list")["steps"][:4]],
      ["done", "skipped", "running", "waiting"])
(G / "stage.json").write_text("{")
check("a broken stage.json is said, not hidden", call("steps_list")["ok"], False)
(G / "stage.json").write_text(json.dumps({**s, "stage": 2}))
ids = lambda r: [x["id"] for x in r["steps"]]
got = call("step_edit", action="add", step="research", index=3)
check("a step is added after the stage the user picks", (got["ok"], ids(got)[2:5]), (True, ["implement", "research", "test"]))
check("a step is never added before the stage the task is at", call("step_edit", action="add", step="research", index=1)["ok"], False)
check("only a step file the user has is added", call("step_edit", action="add", step="nope", index=3)["ok"], False)
check("a started step is never removed", (call("step_edit", action="remove", index=2)["ok"], call("step_edit", action="remove", index=1)["ok"]),
      (False, False))
got = call("step_edit", action="remove", index=4)
check("a step not yet started is removed", (got["ok"], len(got["steps"]), "research" in ids(got)), (True, 6, False))
got = call("step_edit", action="model", index=3, model="claude-sonnet-5")
check("a later step's model is the user's pick, saved in stage.json",
      (got["steps"][2]["model"], json.loads((G / "stage.json").read_text())["models"]), ("claude-sonnet-5", {"implement": "claude-sonnet-5"}))
check("a model name that is not an id is refused", call("step_edit", action="model", index=3, model="--rm -rf")["ok"], False)
check("the running step's model stays",
      call("step_edit", action="model", index=2, model="claude-sonnet-5")["ok"], False)
got = call("step_edit", action="effort", index=3, effort="max")
check("a later step's effort is the user's pick, saved in stage.json",
      (got["steps"][2]["effort"], json.loads((G / "stage.json").read_text())["efforts"]), ("max", {"implement": "max"}))
check("an effort not in the list is refused", call("step_edit", action="effort", index=3, effort="huge")["ok"], False)
check("an unknown edit is refused", call("step_edit", action="swap", index=3)["ok"], False)
check("each edit is in the change log", bridge.TS.db.with_task(G, lambda c: c.execute("SELECT count(*) FROM changes").fetchone()[0]), 4)
(G / "stage.json").unlink()
check("a plain chat has no steps to edit", call("step_edit", action="remove", index=2)["ok"], False)

os.environ["SHARED_SPACE_ROOT"] = str(G.parent)
import notepad_mcp as NM
tool = lambda **a: NM.call("group.sh", "sloth-t", "step2", "progress", a)
check("the progress tool is offered to sessions", "progress" in {t["name"] for t in NM.TOOLS}, True)
check("an empty list is empty", call("progress_list"), {"ok": True, "items": [], "doing_now": None, "allowed": []})
check("a slice and a case are created", tool(items=[{"kind": "slice", "title": "Reminder sent"}]), (True, "Saved progress:p-1."))
check("a case points to its slice; assumed is a state",
      tool(items=[{"kind": "case", "title": "Text goes out a day before", "slice": "p-1", "state": "assumed", "note": "no word on time zones"}]),
      (True, "Saved progress:p-2."))
check("a bad item saves nothing and says which",
      (tool(items=[{"kind": "case", "title": "ok"}, {"kind": "case", "title": "x", "slice": "p-2"}]), len(call("progress_list")["items"])),
      ((False, "Nothing saved: item 2: p-2 is not a slice item."), 2))
check("a new item needs kind and title", tool(items=[{"title": "x"}])[0], False)
check("an unknown state is refused", tool(items=[{"id": "p-2", "state": "maybe"}])[0], False)
NM.progress_items.db.with_task(G, lambda c: c.execute("UPDATE progress SET seen = 1") and c.commit())
check("an update changes only the given fields and is unseen again",
      (tool(items=[{"id": "p-2", "state": "done"}]), {k: call("progress_list")["items"][1][k] for k in ("state", "note", "seen", "slice")}),
      ((True, "Saved progress:p-2."), {"state": "done", "note": "no word on time zones", "seen": 0, "slice": "p-1"}))
check("doing now with no running step says it is not saved", tool(doing_now="writing the reminder text"),
      (True, "No step is running in the task database, so the doing-now line is not saved."))
NM.progress_items.db.with_task(G, lambda c: c.execute("INSERT INTO steps (id, step_id, step_version, position, status) VALUES "
                                                      "('si-1', 'implement', 1, 3, 'running')") and c.commit())
NM.progress_items.db.add_evidence(G, progress="p-2", kind="log", path="run.log", passed=1, by="agent:step2")
tool(doing_now="writing the reminder text", items=[{"kind": "plan-item", "title": "Add the setting"}])
got = call("progress_list")
check("progress_list has the doing-now line, each item's evidence and the step it was made in",
      (got["doing_now"], [e["path"] for e in got["items"][1]["evidence"]], got["items"][2]["step"]), ("writing the reminder text", ["run.log"], "si-1"))
check("every save is in the change log by the session",
      NM.progress_items.db.with_task(G, lambda c: c.execute("SELECT count(*) FROM changes WHERE by = 'agent:step2'").fetchone()[0]), 4)

step_of = lambda: next({k: t[k] for k in ("step_index", "step_total", "step_name")} for t in call("tasks")["tasks"] if t["issue"] == "sloth-t")
check("a plain chat's task has no step index", step_of(), {"step_index": None, "step_total": None, "step_name": None})
(G / "stage.json").write_text(json.dumps({**s, "stage": 3}))
check("a task's step index and total come from its steps", step_of(), {"step_index": 3, "step_total": 6, "step_name": "Implement"})

C = bridge.C
npm = {"tool_name": "Bash", "tool_input": {"command": "npm install date-fns"}}
ask = lambda role, payload, wait=0.3: C.permission_ask(G, role, payload, wait, 0.02)


def answered(role, payload, choice, scope):
    with ThreadPoolExecutor(1) as pool:
        got = pool.submit(ask, role, payload, 5)
        while not any(p["state"] == "waiting" for p in C.permission_cards(G)):
            time.sleep(0.02)
        pid = next(p["id"] for p in C.permission_cards(G) if p["state"] == "waiting")
        return call("permission_answer", id=pid, choice=choice, scope=scope), got.result()


check("a permission card names the kind of action: the tool and the programs a command runs",
      answered("step2", npm, "allow", "once"), ({"ok": True, "status": "Allowed: the step2's Bash."}, "allow"))
check("allowed once: the same kind asks again", ask("step2", npm), None)
check("a deny is only for once", call("permission_answer", id=C.permission_cards(G)[-1]["id"], choice="deny", scope="task")["ok"], False)
check("an unknown duration is refused",
      call("permission_answer", id="p1", choice="allow", scope="forever")["ok"], False)
check("allowed for this step: the answer says what and for how long",
      answered("step2", npm, "allow", "step")[0]["status"], "Allowed: the step2's Bash. Allowed without asking for the rest of this step: Bash: npm.")
cards_before = len(C.permission_cards(G))
check("the same kind in the same step is allowed without a click and makes no chat card",
      (ask("step2", {**npm, "tool_input": {"command": "npm test"}}), len(C.permission_cards(G))),
      ("allow", cards_before))
check("it is logged in the step's activity on the Progress tab, with the grant it used",
      [{k: x[k] for k in ("role", "what", "kind", "scope")} | {"grant": x["grant"] is not None} for x in call("progress_list")["allowed"]],
      [{"role": "step2", "what": "npm test", "kind": "Bash: npm", "scope": "step", "grant": True}])
check("another kind of action still asks", ask("step2", {"tool_name": "Bash", "tool_input": {"command": "npm test && rm -r build"}}), None)
check("the next step's session asks again", ask("step3", npm), None)
answered("step3", {"tool_name": "WebFetch", "tool_input": {"url": "https://example.com"}}, "allow", "task")
check("allowed for this task: every session of the task, the same kind", ask("step4", {"tool_name": "WebFetch", "tool_input": {"url": "https://x.org"}}),
      "allow")
check("every answered permission is saved as activity; a call already allowed is saved too",
      [(r["kind"], r["session"], r["what"], r["answer"], r["points_to"]) for r in bridge.DB.list_activity(G)],
      [("permission", "step2", "Bash `npm install date-fns`", "Approved", None), ("permission", "step2", "Bash `npm install date-fns`", "Allowed for this step", None),
       ("permission", "step2", "Bash `npm test`", "Already allowed for this step", None),
       ("permission", "step3", "WebFetch `https://example.com`", "Allowed for this task", None),
       ("permission", "step4", "WebFetch `https://x.org`", "Already allowed for this task", None)])
check("the chat shows answered permissions and calls already allowed as plain lines, not cards",
      ([(i["line"], i["opens"]) for i in call("state")["items"] if i["type"] == "activity"],
       {p["state"] for p in C.permission_cards(G) if p["id"] in {i.get("id") for i in call("state")["items"] if i["type"] == "permission"}}),
      ([("Bash `npm install date-fns` requested: Approved", None), ("Bash `npm install date-fns` requested: Allowed for this step", None),
        ("Bash `npm test`: Allowed for this step", None), ("WebFetch `https://example.com` requested: Allowed for this task", None),
        ("WebFetch `https://x.org`: Allowed for this task", None)], {"timeout"}))

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
