import json
import re
from pathlib import Path
from urllib.parse import urlsplit

import disk
import group_read as R

FILE, READ_TO, LOCK = "steps.jsonl", "steps-read.json", ".steps.lock"
LONGEST = 200
INTENT = re.compile(r"^(?:\*\*)?Now(?::\*\*|\*\*:|:)\s+(.+)$", re.M)
IN_THE_CHAT = {"send_message", "send_diagram", "ask_approval", "push_back", "cases_card", "plan_card", "request_throwaway", "lint_cant_fix", "skill_request",
               "progress_update", "progress_board", "progress", "list_messages", "guidelines", "where_we_are", "set_reminder", "show_file"}
OWN_TOOLS = {"browser": ("web", "Used the browser", ""), "run_checks": ("command", "Ran the checks", ""), "open_terminal": ("command", "Opened a terminal", ""),
             "use_secret": ("command", "Ran a command with a saved token", ""),
             **{name: ("command", "Checked the code style", "") for name in ("run_lint", "lint_repo", "lint_run")}}
SILENT = {"ToolSearch", "TodoWrite", "ListMcpResourcesTool"}
FILES = {"Read": ("read", "Read"), "Edit": ("edit", "Edited"), "MultiEdit": ("edit", "Edited"), "Write": ("edit", "Wrote"), "NotebookEdit": ("edit", "Edited")}


def plain(text: object) -> str:
    line = " ".join(str(text or "").split())
    return line if len(line) <= LONGEST else f"{line[:LONGEST - 1]}…"


def words(name: str) -> str:
    return " ".join(re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", name).replace("_", " ").replace("-", " ").split()).lower()


def connected(tool: str) -> tuple | None:
    server, _, name = tool.removeprefix("mcp__").partition("__")
    if server == "notepad":
        return None if name in IN_THE_CHAT else OWN_TOOLS.get(name, ("note", "Task notes", words(name)))
    label = words(server.removeprefix("claude_ai_").removeprefix("plugin_"))
    return "tool", label[:1].upper() + label[1:], words(name)


def label(tool: str, args: dict) -> tuple | None:
    if tool in SILENT:
        return None
    if tool.startswith("mcp__"):
        return connected(tool)
    if tool in FILES:
        kind, what = FILES[tool]
        return kind, what, re.split(r"[\\/]", str(args.get("file_path") or args.get("notebook_path") or "a file"))[-1]
    said = {"Bash": ("command", args.get("description") or "Ran a command", ""),
            "PowerShell": ("command", args.get("description") or "Ran a command", ""),
            "Grep": ("search", "Searched the files for", args.get("pattern")), "Glob": ("search", "Looked for files named", args.get("pattern")),
            "WebSearch": ("web", "Searched the web for", args.get("query")), "WebFetch": ("web", "Opened", urlsplit(str(args.get("url") or "")).hostname),
            "Skill": ("skill", "Loaded the skill", str(args.get("skill") or "").split(":")[-1]),
            "Agent": ("helper", "Started a helper", args.get("description")), "Task": ("helper", "Started a helper", args.get("description"))}
    kind, what, detail = said.get(tool, ("tool", words(tool).capitalize(), ""))
    return kind, plain(what), plain(detail)


def in_seconds(at: object) -> str:
    seconds = R.epoch(at)
    return R.utc(seconds) if seconds else R.now()


def said_in(line: bytes, role: str, answer: str) -> list[dict]:
    try:
        entry = json.loads(line)
    except ValueError:
        return []
    if not isinstance(entry, dict) or entry.get("isSidechain"):
        return []
    parts, at = (entry.get("message") or {}).get("content"), in_seconds(entry.get("timestamp"))
    out = []
    for n, part in enumerate(parts if isinstance(parts, list) else []):
        if entry.get("type") == "assistant" and part.get("type") == "text" and part["text"].strip() not in ("", answer):
            out.append({"role": role, "at": at, "id": f"{entry.get('uuid')}/{n}", "kind": "said", "what": plain(part["text"]), "state": "done"})
        if part.get("type") == "tool_result" and part.get("is_error"):
            out.append({"role": role, "at": at, "id": part.get("tool_use_id"), "state": "failed"})
    return out


def new_words(g: Path, role: str, event: dict) -> list[dict]:
    transcript = Path(str(event.get("transcript_path") or ""))
    if not transcript.is_file():
        return []
    read_to = R.load(g / READ_TO, {})
    start = transcript.stat().st_size if event["hook_event_name"] == "UserPromptSubmit" else read_to.get(str(transcript))
    if start is None:
        start = transcript.stat().st_size
    with transcript.open("rb") as fh:
        fh.seek(start)
        data = fh.read()
    whole = data[:data.rfind(b"\n") + 1]
    (g / READ_TO).write_text(json.dumps({**read_to, str(transcript): start + len(whole)}), encoding="utf-8")
    answer = str(event.get("last_assistant_message") or "").strip()
    return [row for line in whole.splitlines() for row in said_in(line, role, answer)]


def of_event(role: str, event: dict) -> list[dict]:
    kind, base = event["hook_event_name"], {"role": role, "at": R.now()}
    if kind == "UserPromptSubmit":
        return [{**base, "turn": "start"}]
    if kind in ("Stop", "SessionEnd"):
        return [{**base, "turn": "end"}]
    args = event.get("tool_input")
    named = label(str(event.get("tool_name") or ""), args if isinstance(args, dict) else {})
    if not named or not event.get("tool_use_id"):
        return []
    state = {"PreToolUse": "running", "PostToolUse": "done"}.get(kind, "failed")
    return [{**base, "id": event["tool_use_id"], "kind": named[0], "what": named[1], "detail": named[2], "state": state}]


def record(g: Path, role: str, event: dict) -> None:
    if event.get("agent_id") or event.get("hook_event_name") not in ("UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop", "SessionEnd"):
        return
    with disk.locked(g / LOCK):
        for row in [*new_words(g, role, event), *of_event(role, event)]:
            R.record(g, FILE, row)


def opened(role: str, row: dict, start: str, after: str | None) -> dict:
    return {"type": "steps", "from": role, "at": start, "id": f"{role}|{row['id']}", "live": True, "until": None, "after": after, "answer": None, "last": row["at"], "steps": []}


def close_at_answer(open_list: dict, answers: list, upto: str | None) -> bool:
    found = next((n for n, (at, _msg) in enumerate(answers) if at >= open_list["last"] and (upto is None or at < upto)), None)
    if found is None:
        return False
    open_list.update(live=False, until=answers[found][0], answer=answers[found][1])
    del answers[:found + 1]
    return True


def of_session(role: str, rows: list[dict], answers: list) -> list[dict]:
    out, by_id, current, start, after = [], {}, None, None, None
    for row in rows:
        if row.get("turn"):
            if current and not close_at_answer(current, answers, None if row["turn"] == "end" else row["at"]):
                current.update(live=False, until=current["last"] if row["turn"] == "start" else row["at"])
            current, start, after = None, row["at"], None
        elif row["id"] in by_id:
            by_id[row["id"]]["state"] = row["state"]
        elif row.get("kind"):
            if current and close_at_answer(current, answers, row["at"]):
                current, start, after = None, current["until"], current["answer"]
            if not current:
                current = opened(role, row, start or row["at"], after)
                out.append(current)
            by_id[row["id"]] = {k: row.get(k) or "" for k in ("kind", "what", "detail", "state")}
            current["steps"].append(by_id[row["id"]])
            current["last"] = row["at"]
    if current:
        close_at_answer(current, answers, None)
    return out


def together(steps: list[dict]) -> list[dict]:
    out = []
    for step in steps:
        same = out and step["detail"] and (out[-1]["kind"], out[-1]["what"]) == (step["kind"], step["what"])
        if not same:
            out.append({"kind": step["kind"], "what": step["what"], "details": [], "states": []})
        if step["detail"] and step["detail"] not in out[-1]["details"]:
            out[-1]["details"].append(step["detail"])
        out[-1]["states"].append(step["state"])
    return [{**{k: line[k] for k in ("kind", "what", "details")}, "count": len(line["states"]),
             "state": next((s for s in ("running", "failed") if s in line["states"]), "done")} for line in out]


def counted(n: int, one: str, many: str) -> str:
    return one if n == 1 else many.format(n)


def title(steps: list[dict]) -> str:
    of = lambda kind: [s for s in steps if s["kind"] == kind]
    files = lambda kind: len({s["detail"] for s in of(kind)})
    parts = [files("read") and counted(files("read"), "read 1 file", "read {} files"), files("edit") and counted(files("edit"), "changed 1 file", "changed {} files"),
             of("search") and "searched the files", of("command") and counted(len(of("command")), "ran 1 command", "ran {} commands"),
             of("web") and "looked online", of("tool") and f"used {', '.join(dict.fromkeys(s['what'] for s in of('tool')))}",
             of("skill") and "loaded a skill", of("helper") and counted(len(of("helper")), "started a helper", "started {} helpers"), of("note") and "updated the task notes"]
    said = ", ".join(p for p in parts if p) or "thought it through"
    return said[:1].upper() + said[1:]


def intent(notes: list[dict], role: str, start: str) -> str:
    said = [m[1] for n in notes if n.get("from") == role and n["at"] >= start and (m := INTENT.search(str(n.get("text") or "")))]
    return plain(re.sub(r"[*`]", "", re.split(r"(?<=[.!?])\s", said[-1])[0]).rstrip(".")) if said else ""


def latest_step(steps: list[dict]) -> str:
    own = [s for s in steps if s["kind"] != "said"]
    step = next((s for s in reversed(own) if s["state"] == "running"), own[-1] if own else None)
    return f"{step['what']} {step['detail']}".strip() if step else ""


def lists(rows: list[dict], notes: list[dict]) -> list[dict]:
    out = []
    for role in dict.fromkeys(r["role"] for r in rows):
        answers = [(n["at"], f"n{k}") for k, n in enumerate(notes, 1) if n.get("from") == role and R.is_answer(n)]
        out += of_session(role, [r for r in rows if r["role"] == role], answers)
    out = [{**x, "intent": intent(notes, x["from"], x["at"]) if x["live"] else ""} for x in out]
    return [{**x, "title": title(x["steps"]), "doing": (x["intent"] or latest_step(x["steps"])) if x["live"] else "",
             "failed": sum(s["state"] == "failed" for s in x["steps"]), "steps": together(x["steps"])} for x in out]


def covers(shown: dict, item: dict) -> bool:
    return shown["from"] == item.get("from") and shown["at"] <= item["at"] and (shown["until"] is None or item["at"] <= shown["until"])


def comes_before(item: dict, x: dict) -> bool:
    if x["after"]:
        return item.get("msg") == x["after"]
    return item["at"] < x["at"] or (item["at"] == x["at"] and item["type"] == "you")


def place(items: list[dict], shown: list[dict]) -> list[dict]:
    out = list(items)
    for x in shown:
        out.insert(max((i for i, item in enumerate(out) if comes_before(item, x)), default=-1) + 1, x)
    return out
