#!/usr/bin/env python3
import re
import subprocess
from pathlib import Path

import db
import lint_adapter
import task_docs

TEXT = {"type": "string"}
SHOWN = 4
TOOLS = [
    {"name": "cases_card",
     "description": "Show the cases on one card: the first 4, the rest behind Show N more; the user approves them or asks for changes. Approved cases become "
                    "progress items of kind case.",
     "inputSchema": {"type": "object", "required": ["cases", "about", "why"], "properties": {"cases": {"type": "array", "items": {
         "type": "object", "required": ["title", "input", "expected"], "properties": {"title": TEXT, "input": TEXT, "expected": TEXT}}},
         "about": {**TEXT, "description": 'What the question is about and where the user sees it, as "The 5 cases for the retry bug, listed on this card"'},
         "why": {**TEXT, "description": 'Why you ask it now, as "Testing checks only the cases you approve"'}}}},
    {"name": "plan_card",
     "description": "Show the plan on one card: the ways (as many as really differ, 4 at most), the files and the slices, "
                    "each list's first 4 shown, the rest behind Show N more. "
                    "The user picks a way; nothing is picked for them. The approved plan is saved as doc:plan, its slices as progress items.",
     "inputSchema": {"type": "object", "required": ["ways", "files", "slices", "about", "why"], "properties": {
         "about": {**TEXT, "description": 'What the question is about and where the user sees it, as "Two ways to retry the upload, listed on this card"'},
         "why": {**TEXT, "description": 'Why you ask it now, as "Building starts only on the way you pick"'},
         "ways": {"type": "array", "items": {"type": "object", "required": ["name", "how", "cost"], "properties": {"name": TEXT, "how": TEXT, "cost": TEXT}}},
         "recommended": {**TEXT, "description": "A way's name, only when you have a real recommendation"},
         "files": {"type": "array", "items": {"type": "object", "required": ["address", "why"], "properties": {"address": TEXT, "why": TEXT}}},
         "slices": {"type": "array", "items": {"type": "object", "required": ["title", "cases"], "properties": {
             "title": TEXT, "cases": {"type": "array", "items": TEXT}}}}}}},
    {"name": "request_throwaway",
     "description": "Ask the user on a card for a throwaway branch of a repository, to try something out. Only on their yes does the app "
                    "make it, as a folder of its own inside the task's folder; the answer names it.",
     "inputSchema": {"type": "object", "required": ["repository", "reason"], "properties": {
         "repository": {**TEXT, "description": "The repository's folder name in the task, as app"}, "reason": TEXT}}},
    {"name": "lint_cant_fix",
     "description": "Ask the user on a card about one lint finding you cannot fix, or whose fix goes against "
                    "the plan or changes something important. They pick: an ignore line for that rule on that line "
                    "(you add it), a fix they write, or leave it for the Publish card. "
                    "Never add an ignore line without this card.",
     "inputSchema": {"type": "object", "required": ["finding", "why"], "properties": {
         "finding": {**TEXT, "description": "The finding's id from lint_run, as lf-3"}, "why": TEXT}}},
]
NAMES = {t["name"] for t in TOOLS}
LINT_OPTIONS = ["Add an ignore line for this rule", "Fix it another way", "Leave it"]
LINT_SET = {check: lint_set for lint_set, check in lint_adapter.CHECK.items()}


def rows_problem(items: object, keys: tuple, what: str, empty_ok: bool = False) -> str:
    good = isinstance(items, list) and (items or empty_ok) and all(
        isinstance(x, dict) and all(isinstance(x.get(k), str) and x[k].strip() for k in keys) for x in items)
    return "" if good else f"{what} is a list of {{{', '.join(keys)}}}, each filled in."


def card(g: Path, role: str, kind: str, title: str, body: dict, options: list, recommended: str | None = None, context: dict | None = None) -> tuple:
    import notepad_mcp
    return notepad_mcp.put_card(g, role, kind, title, body, options, recommended, context=context)


def asked(a: dict, changes: list) -> dict:
    return {"about": a.get("about"), "why": a.get("why"), "changes": changes}


def cases_card(g: Path, role: str, a: dict) -> tuple:
    bad = rows_problem(a.get("cases"), ("title", "input", "expected"), "cases")
    if bad:
        return False, bad
    changes = ["The cases are saved as progress items of kind case; later steps check each one",
               "Nothing is saved; you say in the chat what to change"]
    n, about = len(a["cases"]), a.get("about")
    # The count the agent writes can drift from the cases it sends; the cases are the truth.
    about = re.sub(r"\b\d+ cases?\b", f"{n} case{'s' if n != 1 else ''}", about) if isinstance(about, str) else about
    return card(g, role, "cases", "Are these the cases?", {"cases": a["cases"], "show": SHOWN}, ["Approve the cases", "Change them"],
                context=asked({**a, "about": about}, changes))


def plan_problems(a: dict) -> list:
    ways = a.get("ways")
    bad = [x for x in (rows_problem(ways, ("name", "how", "cost"), "ways"), rows_problem(a.get("files"), ("address", "why"), "files", True)) if x]
    slices = a.get("slices")
    if not (isinstance(slices, list) and all(isinstance(s, dict) and str(s.get("title") or "").strip() and isinstance(s.get("cases"), list)
                                             for s in slices)):
        bad.append("slices is a list of {title, cases}; cases is a list of case titles or progress ids.")
    if not bad and len(ways) > SHOWN:
        bad.append(f"Each way is an answer, a card takes {SHOWN} answers at most; keep the ways that differ.")
    if not bad and a.get("recommended") not in (None, "", *[w["name"] for w in ways]):
        bad.append("recommended is one of the ways' names, or left out when there is none.")
    return bad


def plan_card(g: Path, role: str, a: dict) -> tuple:
    bad = plan_problems(a)
    if bad:
        return False, " ".join(bad)
    ways = a["ways"]
    options = [f"Go with {w['name']}" for w in ways] + (["Change it"] if len(ways) < SHOWN else [])
    body = {"ways": ways, "files": a["files"], "slices": a["slices"], "show": SHOWN}
    changes = [f"The plan is saved as doc:plan with {w['name']} ({w['cost']}); its slices become progress items" for w in ways]
    changes += ["Nothing is saved; you say in the chat what to change"] * (len(options) - len(ways))
    return card(g, role, "plan", "Which way do we build it?", body, options, f"Go with {a['recommended']}" if a.get("recommended") else None,
                asked(a, changes))


def answer_cases(g: Path, b: dict, n: int, typed: str) -> tuple:
    if n != 1:
        return True, f"The user asks for changes to the cases: {typed.strip() or 'they say what in the chat'}."
    made = [db.add_progress(g, kind="case", title=c["title"], note=f"{c['input']} -> {c['expected']}") for c in b["cases"]]
    for pid in made:
        db.add_change(g, "user", f"progress:{pid}", "create")
    return True, f"The cases are approved: {', '.join(f'progress:{p}' for p in made)}."


def plan_text(way: dict, files: list, slices: list) -> str:
    return "\n".join([f"# Plan\n\n## Way: {way['name']}\n\n{way['how']}\n\nCost: {way['cost']}\n\n## Files\n"]
                     + [f"- {f['address']}: {f['why']}" for f in files] + ["\n## Slices\n"]
                     + [f"- {s['title']}: {', '.join(s['cases']) or 'no cases named'}" for s in slices]) + "\n"


def answer_plan(g: Path, b: dict, n: int, typed: str) -> tuple:
    ways, files, slices = b["ways"], b["files"], b["slices"]
    if n > len(ways):
        return True, f"The user asks for changes to the plan: {typed.strip() or 'they say what in the chat'}."
    text = plan_text(ways[n - 1], files, slices)
    have = {e["slug"] for e in task_docs.index(g)}
    entry, why = task_docs.update(g, "user", "plan", text) if "plan" in have else task_docs.add(g, "user", "Plan", text, "", "plan")
    if why:
        return False, why
    made = [db.add_progress(g, kind="slice", title=s["title"], note=", ".join(s["cases"]) or None) for s in slices]
    for address in [f"doc:{entry['slug']}", *[f"progress:{p}" for p in made]]:
        db.add_change(g, "user", address, "update" if address == "doc:plan" and "plan" in have else "create")
    return True, f"The user chose {ways[n - 1]['name']}; the plan is doc:{entry['slug']}" + (f", its slices {', '.join(made)}." if made else ".")


def task_repositories(g: Path) -> dict:
    import cards
    return {Path(f).name: f for f in cards.folders(g)[1:] if (Path(f) / ".git").exists()}


def request_throwaway(g: Path, role: str, a: dict) -> tuple:
    repos, repo, why = task_repositories(g), str(a.get("repository") or ""), str(a.get("reason") or "").strip()
    if repo not in repos or not why:
        return False, f"request_throwaway needs reason and repository, one of: {', '.join(repos) or 'none (this task has no repositories)'}."
    context = {"about": f"A throwaway branch of {repo}, as a folder of its own inside the task's folder", "why": why,
               "changes": ["The app makes the branch and its folder; the task's own branch stays as it is", "Nothing is made"]}
    return card(g, role, "throwaway", f"Make a throwaway branch of {repo}?", {"repository": repo, "reason": why},
                ["Make the throwaway branch", "Do not make it"], context=context)


def answer_throwaway(g: Path, b: dict, n: int, typed: str) -> tuple:
    if n != 1:
        return True, f"The user said no to a throwaway branch of {b['repository']}."
    repo = task_repositories(g).get(b["repository"])
    if not repo:
        return False, f"{b['repository']} is no longer a repository of this task."
    parent = Path(repo).parent
    k = 1
    while (parent / f"{b['repository']}-throwaway{k}").exists():
        k += 1
    folder, branch = parent / f"{b['repository']}-throwaway{k}", f"throwaway/{b['repository']}-{k}"
    done = subprocess.run(["git", "-C", repo, "worktree", "add", "-b", branch, str(folder), "HEAD"], capture_output=True, text=True, timeout=120)
    if done.returncode:
        return False, f"The throwaway branch could not be made: {(done.stderr or done.stdout).strip()}"
    db.add_change(g, "user", f"file:{folder.name}", "create")
    return True, f"The throwaway branch {branch} is in {folder}; work there, the task's own branch stays as it is."


def lint_finding(g: Path, fid: str) -> dict | None:
    sql = ("SELECT f.id, f.rule, f.path, f.line, f.message, r.command, r.repository FROM lint_findings f "
           "JOIN lint_runs r ON f.run = r.id WHERE f.id = ?")
    found = db.with_task(g, lambda c: db.rows(c, sql, (fid,)))
    return found[0] if found else None


def lint_cant_fix(g: Path, role: str, a: dict) -> tuple:
    fid, why = str(a.get("finding") or "").strip(), str(a.get("why") or "").strip()
    f = lint_finding(g, fid) if fid else None
    if not f or not why:
        return False, "lint_cant_fix needs why and finding, a finding id from lint_run (as lf-3)."
    body = {"finding": f["id"], "rule": f["rule"], "path": f["path"], "line": f["line"], "message": f["message"],
            "set": LINT_SET.get(f["command"], "repository"), "repository": f["repository"], "why": why, "session": role}
    where = f"{f['path']}:{f['line']}" if f["line"] else f["path"] or f["repository"]
    context = {"about": f"Lint {f['rule']} at {where}: {f['message']}", "why": why,
               "changes": [f"An ignore line for {f['rule']} on that line only", "You write how to fix it; the session fixes it that way",
                           "The finding waits for the Publish card"]}
    return card(g, role, "lint", "Can't fix a lint finding", body, LINT_OPTIONS, context=context)


def answer_lint(g: Path, b: dict, n: int, typed: str) -> tuple:
    where = f"{b['path']}:{b['line']}" if b["line"] else b["path"] or b["repository"]
    if n == 2 and not typed.strip():
        return False, "Write how to fix it."
    own = n == 1 and b["set"] != "repository"
    repo = task_repositories(g).get(b["repository"]) if own else None
    if own and not (repo and lint_adapter.add_ignore(Path(repo), b)):
        return False, f"{where} has no line of code to ignore any more; pick another choice."
    what = f"Lint {b['rule']} at {where}"
    line = {"what": what, "answer": LINT_OPTIONS[n - 1], "points_to": f"lint:{b['finding']}"}
    db.add_activity(g, "question", b["session"], line)
    if own:
        return True, f"ai_sloth now ignores {b['rule']} on {where}; nothing is written in the repository. Go on."
    if n == 1:
        return True, f"The user chose an ignore line: add one for {b['rule']} on {where} only, then run lint_run again."
    if n == 2:
        return True, f"The user asks you to fix {b['rule']} at {where} another way: {typed.strip()}"
    return True, f"The user leaves {b['rule']} at {where} for the Publish card; go on with the next finding."


HANDLERS = {"cases_card": cases_card, "plan_card": plan_card, "request_throwaway": request_throwaway, "lint_cant_fix": lint_cant_fix}
ANSWERS = {"cases": answer_cases, "plan": answer_plan, "throwaway": answer_throwaway, "lint": answer_lint}
