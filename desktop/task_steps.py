from pathlib import Path

import cards as C
import progress_items as PI
import rules as RU
import steps as S


def progress_list(issue, g):
    return {"ok": True, **PI.listing(g), "allowed": C.granted_calls(Path(g))}


def refused(bad: list) -> dict | None:
    return {"ok": False, "status": " ".join(bad), "problems": bad} if bad else None


def steps_catalog(issue, g):
    m, bad = RU.step_map()
    cat = S.catalog()
    return {"ok": True, **cat, "problems": cat["problems"] + bad, "guidelines": [f"{p['name']}.{p['format']}" for p in RU.notepads()], "guideline_steps": m}


def step_save(issue, g, step, new=False):
    return refused(S.save(step, new is True)) or {"ok": True, "status": f"Saved the step {step['name']}; its next session uses it."}


def step_remove(issue, g, step):
    name, did = S.load()[0].get(step, {}).get("name", step), "Removed" if step in S.files(S.ROOT / "steps")[0] else "Deleted"
    return refused(S.remove(step)) or {"ok": True, "status": f"{did} the step {name}; tasks that have it keep it."}


def step_reset(issue, g, step):
    return refused(S.reset(step)) or {"ok": True, "status": f"{S.load()[0][step]['name']} is the shipped step again."}


COMMANDS = {"progress_list": progress_list, "steps_catalog": steps_catalog, "step_save": step_save, "step_remove": step_remove, "step_reset": step_reset}
