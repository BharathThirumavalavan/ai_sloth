"""The one reader of plan.md, the plan the coordinator writes with `group.sh plan`: its version, when it was written,
its table of changes and each row's detail line. Used by the talk app and the window (through group_read.py) and by
the note script (note_words.py)."""
import re


def read_plan(path):
    """plan.md is 'version: N', 'written: <time>', '---', then the coordinator's markdown. None when there is none."""
    try:
        head, _, body = path.read_text().partition("\n---\n")
    except OSError:
        return None
    meta = dict(l.split(": ", 1) for l in head.splitlines() if ": " in l)
    return {"version": int(meta.get("version", 0)), "written": meta.get("written", ""), "body": body.strip()}


def plan_parts(body):
    """The plan's lead lines, its table rows (cells) and each row's detail line ('n. <why> Touches: <files>')."""
    lead, rows, details, in_details = [], [], {}, False
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("|"):
            cells = [c.strip().replace("**", "") for c in s.strip("|").split("|")]
            if not set("".join(cells)) <= set("-: ") and cells[0].lower() != "what changes":
                rows.append(cells)
        elif s.startswith("**Row details:**"):
            in_details = True
        elif in_details and (m := re.match(r"(\d+)\.\s+(.*)", s)):
            details[int(m[1])] = m[2]
        elif s:
            lead.append(line)
    return "\n".join(lead), rows, details
