import re


def read_plan(path):
    try:
        head, _, body = path.read_text(encoding="utf-8").partition("\n---\n")
    except OSError:
        return None
    meta = dict(l.split(": ", 1) for l in head.splitlines() if ": " in l)
    return {"version": int(meta.get("version", 0)), "written": meta.get("written", ""), "body": body.strip()}


def plan_parts(body):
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
