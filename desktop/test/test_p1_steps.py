#!/usr/bin/env python3
import json
import os
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import portable

portable.limit_run()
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
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {"chat1": {"role": "helper", "helper": True, "step": "implement"},
                                                                          "chat2": {"role": "helper", "helper": True}}}))
call = lambda cmd, **a: bridge.call("sloth-t", G, cmd, a)
check("the step chain's commands are gone; the Steps settings page and the Progress tab keep theirs",
      ([c for c in ("steps_list", "step_edit", "flows_save", "flows_reset", "step_flow", "step_next", "step_back", "step_glance", "build_check") if c in bridge.COMMANDS],
       [c for c in ("steps_catalog", "step_save", "step_remove", "step_reset", "progress_list", "address_read") if c not in bridge.COMMANDS]), ([], []))

os.environ["SHARED_SPACE_ROOT"] = str(G.parent)
import notepad_mcp as NM
tool = lambda role="chat1", **a: NM.call("group.sh", "sloth-t", role, "progress", a)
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
check("an update changes only the given fields",
      (tool(items=[{"id": "p-2", "state": "done"}]), {k: call("progress_list")["items"][1][k] for k in ("state", "note", "slice")}),
      ((True, "Saved progress:p-2."), {"state": "done", "note": "no word on time zones", "slice": "p-1"}))
check("doing now from a session with no type says it is not saved", tool("chat2", doing_now="writing the reminder text"),
      (True, "This session has no type, so the doing-now line is not saved."))
NM.progress_items.db.add_evidence(G, progress="p-2", kind="log", path="run.log", passed=1, by="agent:chat1")
tool(doing_now="writing the reminder text", items=[{"kind": "plan-item", "title": "Add the setting"}])
got = call("progress_list")
check("progress_list has the doing-now line, each item's evidence and the typed session it was made in",
      (got["doing_now"], [e["path"] for e in got["items"][1]["evidence"]], got["items"][2]["step"]), ("writing the reminder text", ["run.log"], "chat1"))
tool("chat2", items=[{"kind": "case", "title": "Reminder in the right zone"}])
tool("chat1", items=[{"id": "p-4", "state": "done"}])
check("each item keeps the session that wrote it, a session with no type too, and an update by another session does not change it",
      [(x["id"], x["session"], x["step"]) for x in call("progress_list")["items"]],
      [("p-1", "chat1", "chat1"), ("p-2", "chat1", "chat1"), ("p-3", "chat1", "chat1"), ("p-4", "chat2", None)])
check("every save is in the change log by the session",
      NM.progress_items.db.with_task(G, lambda c: c.execute("SELECT count(*) FROM changes WHERE by = 'agent:chat1'").fetchone()[0]), 5)

C = bridge.C
npm = {"tool_name": "Bash", "tool_input": {"command": "npm install date-fns"}}
ask = lambda role, payload, wait=0.3: C.permission_ask(G, role, payload, wait, 0.02)


def answered(role, payload, choice, scope):
    with ThreadPoolExecutor(1) as pool:
        got, latest = pool.submit(ask, role, payload, 5), time.monotonic() + 5
        while not any(p["state"] == "waiting" for p in C.permission_cards(G)) and time.monotonic() < latest:
            time.sleep(0.02)
        pid = next(p["id"] for p in C.permission_cards(G) if p["state"] == "waiting")
        return call("permission_answer", id=pid, choice=choice, scope=scope), got.result()


check("a permission card names the kind of action: the tool and the programs a command runs",
      answered("chat2", npm, "allow", "once"), ({"ok": True, "status": "Allowed: the chat2's Bash."}, "allow"))
check("allowed once: the same kind asks again", ask("chat2", npm), None)
check("a deny is only for once", call("permission_answer", id=C.permission_cards(G)[-1]["id"], choice="deny", scope="task")["ok"], False)
check("an unknown duration is refused",
      call("permission_answer", id="p1", choice="allow", scope="forever")["ok"], False)
check("allowed for this step: the answer says what and for how long",
      answered("chat2", npm, "allow", "step")[0]["status"], "Allowed: the chat2's Bash. Allowed without asking for the rest of this step: Bash: npm.")
cards_before = len(C.permission_cards(G))
check("the same kind in the same session is allowed without a click and makes no chat card",
      (ask("chat2", {**npm, "tool_input": {"command": "npm test"}}), len(C.permission_cards(G))),
      ("allow", cards_before))
check("it is logged in the session's activity on the Progress tab, with the grant it used",
      [{k: x[k] for k in ("role", "what", "kind", "scope")} | {"grant": x["grant"] is not None} for x in call("progress_list")["allowed"]],
      [{"role": "chat2", "what": "npm test", "kind": "Bash: npm", "scope": "step", "grant": True}])
check("another kind of action still asks", ask("chat2", {"tool_name": "Bash", "tool_input": {"command": "npm test && rm -r build"}}), None)
check("another session asks again", ask("chat3", npm), None)
answered("chat3", {"tool_name": "WebFetch", "tool_input": {"url": "https://example.com"}}, "allow", "task")
check("allowed for this task: every session of the task, the same kind", ask("chat4", {"tool_name": "WebFetch", "tool_input": {"url": "https://x.org"}}),
      "allow")
check("every answered permission is saved as activity; a call already allowed is saved too",
      [(r["kind"], r["session"], r["what"], r["answer"], r["points_to"]) for r in bridge.DB.list_activity(G)],
      [("permission", "chat2", "Bash `npm install date-fns`", "Approved", None), ("permission", "chat2", "Bash `npm install date-fns`", "Allowed for this step", None),
       ("permission", "chat2", "Bash `npm test`", "Already allowed for this step", None),
       ("permission", "chat3", "WebFetch `https://example.com`", "Allowed for this task", None),
       ("permission", "chat4", "WebFetch `https://x.org`", "Already allowed for this task", None)])
shown = call("state")["items"]
lines = [i for item in shown for i in item.get("calls", [item]) if i["type"] == "activity"]
check("the chat shows answered permissions and calls already allowed as plain lines, not cards",
      ([(i["line"], i["opens"]) for i in lines],
       {p["state"] for p in C.permission_cards(G) if p["id"] in {i.get("id") for i in shown if i["type"] == "permission"}}),
      ([("Bash `npm install date-fns` requested: Approved", None), ("Bash `npm install date-fns` requested: Allowed for this step", None),
        ("Bash `npm test`: Allowed for this step", None), ("WebFetch `https://example.com` requested: Allowed for this task", None),
        ("WebFetch `https://x.org`: Allowed for this task", None)], {"timeout"}))


def act(n, session, answer="Allowed for this task", kind="permission"):
    return {"type": "activity", "at": f"2026-12-29T05:00:0{n}Z", "id": f"a-{n}", "kind": kind, "from": session, "line": f"Read `{n}`: {answer}"}


def folded(*items):
    return [[c["id"] for c in i["calls"]] if i["type"] == "calls" else i.get("id", i["type"]) for i in bridge.fold_calls(items)]


check("allowed calls in a row become one item, another session's calls between them do not split it, and a lone call stays a line",
      folded(act(1, "chat1"), act(2, "chat2"), act(3, "chat1")), [["a-1", "a-3"], "a-2"])
check("a denied call keeps its own line and splits the calls around it",
      folded(act(1, "chat1"), act(2, "chat1"), act(3, "chat1", "Denied"), act(4, "chat1")), [["a-1", "a-2"], "a-3", "a-4"])
check("a message of the user's splits the calls around it, and an approved plan is not a tool call",
      folded(act(1, "chat1"), {"type": "you", "to": "chat1"}, act(2, "chat1"), act(3, "chat1", "Approved", "plan")), ["a-1", "you", "a-2", "a-3"])

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
