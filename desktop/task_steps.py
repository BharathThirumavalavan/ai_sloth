from pathlib import Path

import cards as C
import db
import progress_items as PI
import stages as ST
import steps as S


def status(s, n):
    if n > s["stage"]:
        return "waiting"
    if n == s["stage"]:
        return "running"
    return "skipped" if n in {x.get("stage") for x in s.get("skipped") or []} else "done"


def rows(s, files, ran=()):
    order, models, efforts, ran = ST.ids(s), s.get("models") or {}, s.get("efforts") or {}, {r["step"]: r for r in ran}
    return [{"index": n, "total": len(order), "id": i, "name": (files.get(i) or {}).get("name") or i, "status": status(s, n),
             "model": models.get(i) or (files.get(i) or {}).get("model"), "effort": efforts.get(i) or (files.get(i) or {}).get("effort"),
             "instance": (ran.get(i) or {}).get("id"), "session": (ran.get(i) or {}).get("session")}
            for n, i in enumerate(order, 1)]


def steps_list(issue, g, flow=None, size=None):
    files = S.load()[0]
    if flow is not None or size is not None:
        got, why = S.flow_steps(str(flow), str(size))
        if why:
            return {"ok": False, "status": why}
        return {"ok": True, "flow": flow, "size": size, "steps": rows({"steps": got, "stage": 0}, files)}
    s = ST.load(g)
    if s is ST.BROKEN:
        return {"ok": False, "status": "The task's stage.json cannot be read."}
    if s is None:
        return {"ok": True, "flow": "chat", "size": None, "steps": []}
    return {"ok": True, "flow": s.get("flow"), "size": s.get("size"), "steps": rows(s, files, db.steps(Path(g)))}


def step_edit(issue, g, action, index=None, step=None, model=None, effort=None):
    if action == "add":
        ok, said = ST.add_step(g, step, index)
    elif action == "remove":
        ok, said = ST.remove_step(g, index)
    elif action == "model":
        ok, said = ST.set_model(g, index, model)
    elif action == "effort":
        ok, said = ST.set_effort(g, index, effort)
    else:
        return {"ok": False, "status": "Not changed: a step is added, removed or given another model or effort."}
    if not ok:
        return {"ok": False, "status": f"Not changed: {said}"}
    db.add_change(g, "user", f"task:{Path(g).name}", "update")
    return {**steps_list(issue, g), "status": said}


def progress_list(issue, g):
    return {"ok": True, **PI.listing(g), "allowed": C.granted_calls(Path(g))}


COMMANDS = {"steps_list": steps_list, "step_edit": step_edit, "progress_list": progress_list}
