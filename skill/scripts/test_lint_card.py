#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import card_tools
import db
import notepad_mcp
import settings

T = Path(tempfile.mkdtemp())
os.environ["SHARED_SPACE_ROOT"] = str(T)
settings.CONFIG = T / "config.json"
db.APP_DB = T / "data" / "app.db"
card_tools.lint_adapter.LINT_HOME = T / "lint"
APP = T / "work" / "app"
SOURCE = APP / "src" / "reminder.ts"
SOURCE.parent.mkdir(parents=True)
SOURCE.write_text("".join(f"const line{i} = {i};\n" for i in range(1, 50)) + "export const r: any = load();\n")
subprocess.run(["git", "init", "-q", str(APP)], check=True)
G = T / "group"
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(T / "work")}}))
passed, failed = [], []


def tree_print() -> str:
    return "".join(f"{p}:{p.read_text()}" for p in sorted(APP.rglob("*")) if p.is_file() and ".git" not in p.parts)


def still_found(line: int, lint_set: str = "yours") -> bool:
    f = {"set": lint_set, "path": "src/reminder.ts", "line": line, "rule": "no-explicit-any", "message": "m"}
    return card_tools.lint_adapter.not_ignored(APP, [f]) == [f]


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def raised(args: dict) -> tuple:
    return card_tools.HANDLERS["lint_cant_fix"](G, "step2", args)


def card_of(cid: str) -> dict:
    return json.loads((G / notepad_mcp.ASKS / f"{cid}.json").read_text())


def answer(cid: str, n: int, typed: str = "") -> tuple:
    return notepad_mcp.answer_card(G, cid, n, typed)


RUN = {"repository": "app", "command": "your lint rules", "exit_code": 1}
SHOWN = {"rule": "no-explicit-any", "path": "src/reminder.ts", "line": 42, "message": "Unexpected any."}
FINDING = {**SHOWN, "baseline": 0}
db.add_lint_run(G, None, RUN, [FINDING, {**FINDING, "line": 50}, {**FINDING, "line": None, "path": ""}])
db.add_lint_run(G, None, {**RUN, "command": "the repository's lint command"}, [{**FINDING, "line": 50}])
ids = [r["id"] for r in db.with_task(G, lambda c: db.rows(c, "SELECT id FROM lint_findings ORDER BY rowid"))]

ok("C1 an unknown finding or no reason is refused in words, and no card is made",
   all(not raised(a)[0] and "lf-3" in raised(a)[1] for a in ({"finding": "lf-99", "why": "x"}, {"finding": ids[0]}))
   and not list((G / notepad_mcp.ASKS).glob("a*.json")))
good, said = raised({"finding": ids[0], "why": "Fixing this changes the reminder API other screens call."})
c = card_of("a1")
ok("C2 the card carries the finding (rule, file, line, message, set) and why, with the three choices",
   good and c["kind"] == "lint" and c["title"] == "Can't fix a lint finding"
   and {k: c["body"][k] for k in ("finding", "rule", "path", "line", "message", "set")}
   == {"finding": ids[0], **SHOWN, "set": "yours"}
   and c["options"] == ["Add an ignore line for this rule", "Fix it another way", "Leave it"]
   and "recommended" not in c)

ok("C3 Fix it another way with nothing written is refused; the card stays open",
   not answer("a1", 2)[0] and card_of("a1")["answer"] is None)
good, said = answer("a1", 2, "Write a small type for the three fields we use")
line = db.list_activity(G)[-1]
ok("C4 a written fix goes back to the session and is one activity line pointing at the finding",
   good and said.endswith("Write a small type for the three fields we use")
   and (line["kind"], line["what"], line["answer"], line["points_to"])
   == ("question", "Lint no-explicit-any at src/reminder.ts:42", "Fix it another way", f"lint:{ids[0]}")
   and db.chat_line(line) == "Lint no-explicit-any at src/reminder.ts:42: Fix it another way")

before = tree_print()
raised({"finding": ids[1], "why": "It goes against the plan."})
good, said = answer("a2", 1)
saved = json.loads((T / "lint" / "ignores.json").read_text())
ok("C5 an ignore line for ai_sloth's own rule is saved by ai_sloth, not written in the repository",
   good and "nothing is written in the repository" in said and tree_print() == before
   and [(e["path"], e["rule"], e["code"], e["repository"]) for e in saved]
   == [("src/reminder.ts", "no-explicit-any", "export const r: any = load();", str(APP.resolve()))]
   and db.list_activity(G)[-1]["answer"] == "Add an ignore line for this rule")
ok("C5b the ignored finding is dropped on every run; the same rule in the repository's set is not touched",
   not still_found(50) and still_found(50, "repository"))
SOURCE.write_text("// moved\n" + SOURCE.read_text())
ok("C5d when the line only moves, the finding stays ignored", not still_found(51))
SOURCE.write_text(SOURCE.read_text().replace("r: any = load()", "r: any = loadAll()"))
ok("C5c once the line's code changes, the finding is back", still_found(51))
raised({"finding": ids[3], "why": "The repository's own rule."})
good, said = answer("a3", 1)
ok("C6 for the repository's own lint the pick goes back to the session, which adds the usual ignore comment",
   good and "add one for no-explicit-any on src/reminder.ts:50 only" in said and len(saved) == 1)
raised({"finding": ids[2], "why": "No file to fix."})
ok("C6b an ignore line for a finding with no line is refused; the card stays open",
   not answer("a4", 1)[0] and card_of("a4")["answer"] is None)
good, said = answer("a4", 3)
ok("C6c Leave it is kept for the Publish card; a finding with no file is named by its repository",
   good and "Publish card" in said and db.list_activity(G)[-1]["what"] == "Lint no-explicit-any at app")
ok("C7 the tool is offered in Implement and listed in the tools spec",
   "lint_cant_fix" in json.loads((Path(card_tools.__file__).resolve().parents[1] / "steps" / "implement.json").read_text())["app_tools"]
   and any(t["name"] == "lint_cant_fix" for t in notepad_mcp.TOOLS))

print(f"test_lint_card: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
