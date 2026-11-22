#!/usr/bin/env python3
"""Checks one picture spec (a small JSON file a session writes) before the window draws it. Two kinds can be drawn: "flow" (boxes and
arrows) and "chart" (bars or lines). Every problem comes back as one plain sentence the writer can act on.

Use:  viz.py check <spec.json>
      prints {"ok": true, "type": "flow"} and exits 0, or {"ok": false, "problems": [...]} and exits 1.
      Wrong use exits 2.
In Python:  problems = viz.check(spec)        # spec is the parsed JSON; an empty list means it can be drawn
            spec, problems = viz.load(path)   # reads, parses and checks a file; spec is None when it is not an object"""
import json
import math
import re
import sys
from pathlib import Path

MAX_BYTES = 8192
TOP = ("type", "question", "title", "summary", "direction", "nodes", "edges")
CHART_TOP = ("type", "question", "title", "summary", "tag", "source", "mark", "data", "encoding", "rule", "note")
LATER = ("steps", "before", "after")
ID = re.compile(r"[a-z0-9_]{1,16}")
STEP_NUMBER = re.compile(r"\d+[.)]?")


def plural(n, one, many):
    return f"{n} {one if n == 1 else many}"


def line(where, value, most_words, most_chars=None, numbered=False):
    """Problems with one piece of text. numbered: a step number in front ("2 reads") is not counted as a word."""
    if not isinstance(value, str) or not value.strip():
        return [f"{where} is missing or empty: write it as one line of text."]
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        return [f"{where} must be one line of plain text, without line breaks or tabs."]
    out = []
    words = value.split()
    if numbered and STEP_NUMBER.fullmatch(words[0]):
        words = words[1:]
    if len(words) > most_words:
        out.append(f"{where} has {len(words)} words; the most is {most_words}.")
    if most_chars and len(value) > most_chars:
        out.append(f"{where} has {len(value)} characters; the most is {most_chars}.")
    return out


def check(spec):
    """Every problem with a parsed spec, each as one sentence. An empty list means the window can draw it."""
    if not isinstance(spec, dict):
        return ["The picture must be one JSON object, not a list or a single value."]
    kind = spec.get("type")
    if kind not in ("flow", "chart"):
        return ['"type" must be "flow" (boxes and arrows) or "chart" (bars or lines).']
    out, top = [], TOP if kind == "flow" else CHART_TOP
    for key in spec:
        if kind == "flow" and key in LATER:
            out.append(f'"{key}" cannot be drawn yet: leave it out.')
        elif key not in top:
            out.append(f'"{key:.40}" is not a field of a {kind}: use only {", ".join(top[:-1])} and {top[-1]}.')
    out += line('"question"', spec.get("question"), 12)
    if isinstance(spec.get("question"), str) and spec["question"].strip() and not spec["question"].rstrip().endswith("?"):
        out.append('"question" must end with a question mark.')
    out += line('"title"', spec.get("title"), 12)
    out += line('"summary"', spec.get("summary"), 40)
    return out + (check_flow(spec) if kind == "flow" else check_chart(spec))


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def only(where, value, keys):
    """Problems when value is not an object holding nothing but these keys."""
    if not isinstance(value, dict):
        return [f'{where} must be an object with {" and ".join(keys)}.' if len(keys) < 3 else f'{where} must be an object.']
    return [f'{where}: "{key:.40}" is not allowed; it takes only {", ".join(keys)}.' for key in value if key not in keys]


def check_chart(spec):
    out = []
    tag = spec.get("tag")
    if tag not in ("measured", "inferred", "illustrative"):
        out.append('"tag" must say where the numbers come from: "measured", "inferred" or "illustrative".')
    if tag == "measured" or "source" in spec:
        out += line('"source"', spec.get("source"), 12)
    mark = spec.get("mark")
    if mark not in ("bar", "line"):
        out.append('"mark" must be "bar" or "line".')

    enc = spec.get("encoding")
    out += only('"encoding"', enc, ("x", "y", "color"))
    enc = enc if isinstance(enc, dict) else {}
    fields = {}
    for axis in ("x", "y") if enc else ():
        part = enc.get(axis)
        out += only(f'"encoding.{axis}"', part, ("field", "type", "title"))
        if not isinstance(part, dict):
            continue
        if not isinstance(part.get("field"), str) or not part["field"]:
            out.append(f'"encoding.{axis}" has no "field": name the key of the rows it shows.')
        else:
            fields[axis] = part["field"]
        out += line(f'"encoding.{axis}.title"', part.get("title"), 5)
    x_type = enc["x"].get("type") if isinstance(enc.get("x"), dict) else None
    if isinstance(enc.get("x"), dict) and x_type not in ("nominal", "ordinal", "temporal", "quantitative"):
        out.append('"encoding.x.type" must be "nominal", "ordinal", "temporal" or "quantitative".')
    elif mark == "bar" and x_type == "quantitative":
        out.append('A bar chart needs names on x: set "encoding.x.type" to "nominal", "ordinal" or "temporal".')
    if isinstance(enc.get("y"), dict) and enc["y"].get("type") != "quantitative":
        out.append('"encoding.y.type" must be "quantitative": y is always a number.')
    if "color" in enc:
        out += only('"encoding.color"', enc["color"], ("field",))
        if mark == "bar":
            out.append('"encoding.color" is for line charts only: leave it out of a bar chart.')
        elif isinstance(enc["color"], dict) and isinstance(enc["color"].get("field"), str) and enc["color"]["field"]:
            fields["color"] = enc["color"]["field"]
        elif isinstance(enc["color"], dict):
            out.append('"encoding.color" has no "field": name the key that tells the two lines apart.')

    data = spec.get("data")
    out += only('"data"', data, ("values",))
    rows = data.get("values") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        out.append('"data.values" is missing: list the rows of the chart there.')
        rows = []
    series = {}  # name of a line (None without color) → its x values
    for i, row in enumerate(rows, 1):
        if not isinstance(row, dict):
            out.append(f"row {i} must be an object.")
            continue
        if len(fields) < (3 if "color" in enc else 2):  # the fields are not known, so the rows cannot be judged
            continue
        out += [f'row {i}: "{key:.40}" is not used by the chart: leave it out.' for key in row if key not in fields.values()]
        missing = [f for f in fields.values() if f not in row]
        if missing:
            out += [f'row {i} has no "{f}".' for f in missing]
            continue
        x, y, name = row[fields["x"]], row[fields["y"]], row[fields["color"]] if "color" in fields else None
        if not number(y):
            out.append(f'row {i}: "{fields["y"]}" must be a number.')
        if x_type == "quantitative" and not number(x):
            out.append(f'row {i}: "{fields["x"]}" must be a number, because "encoding.x.type" is "quantitative".')
        elif not number(x):
            out += line(f'row {i}: "{fields["x"]}"', x, 4, 16)
        if "color" in fields:
            out += line(f'row {i}: "{fields["color"]}"', name, 3, 16)
        if isinstance(x, (str, int, float)) and isinstance(name, (str, type(None))):
            if x in series.setdefault(name, []):
                out.append(f'row {i} repeats the "{fields["x"]}" value {x} of an earlier row.')
            series[name].append(x)
    if len(series) > 2:
        out.append(f"The chart has {len(series)} lines; the most is 2.")
    if mark == "bar" and rows and not 3 <= len(rows) <= 12:
        out.append(f'"data.values" has {plural(len(rows), "row", "rows")}; a bar chart takes 3 to 12'
                   + ("." if len(rows) > 12 else ", so say this in a sentence instead."))
    if mark == "line":
        for name, xs in series.items():
            if not 3 <= len(xs) <= 30:
                out.append(f'{"The line" if name is None else f"The line {name}"} has {plural(len(xs), "point", "points")}; a line takes 3 to 30.')

    if "rule" in spec:
        rule = spec["rule"]
        out += only('"rule"', rule, ("y", "label"))
        if isinstance(rule, dict):
            if not number(rule.get("y")):
                out.append('"rule.y" must be a number: the height of the limit line.')
            out += line('"rule.label"', rule.get("label"), 4, 24)
    if "note" in spec:
        note = spec["note"]
        out += only('"note"', note, ("x", "text", "series"))
        if isinstance(note, dict):
            out += line('"note.text"', note.get("text"), 4, 24)
            name = note.get("series")
            if "color" in fields and name not in series:
                out.append('"note.series" must name one of the lines, so the note knows which point it marks.')
            elif "color" not in fields and "series" in note:
                out.append('"note.series" is only for a chart with two lines: leave it out.')
            elif series and note.get("x") not in series.get(name, []):
                out.append('"note.x" must be an x value that is in the rows.')
    return out


def check_flow(spec):
    out = []
    if "direction" in spec and spec["direction"] not in ("TB", "LR"):
        out.append('"direction" must be "TB" (top to bottom) or "LR" (left to right).')

    ids = {}  # id → the number of the box that has it
    nodes = spec.get("nodes")
    if not isinstance(nodes, list):
        out.append('"nodes" is missing: list the boxes, 3 to 8 of them.')
    else:
        if len(nodes) < 3:
            out.append(f'"nodes" has {plural(len(nodes), "box", "boxes")}; a flow needs at least 3, so say this in a sentence instead.')
        if len(nodes) > 8:
            out.append(f'"nodes" has {len(nodes)} boxes; the most is 8.')
        for i, node in enumerate(nodes, 1):
            if not isinstance(node, dict):
                out.append(f'box {i} must be an object with "id" and "label".')
                continue
            out += [f'box {i}: "{key:.40}" is not allowed; a box takes only id, label and mark.'
                    for key in node if key not in ("id", "label", "mark")]
            name, box_id = f"box {i}", node.get("id")
            if not isinstance(box_id, str) or not ID.fullmatch(box_id):
                out.append(f'box {i} needs an "id" of 1 to 16 characters from a-z, 0-9 and _.')
            elif box_id in ids:
                out.append(f"box {i} uses the id {box_id}, which box {ids[box_id]} already has.")
            else:
                ids[box_id] = i
                name = f"box {i} ({box_id})"
            out += line(f"{name}: the label", node.get("label"), 4, 24)
            if "mark" in node and node["mark"] not in ("good", "bad"):
                out.append(f'{name}: "mark" must be "good" or "bad".')

    edges = spec.get("edges")
    if not isinstance(edges, list):
        out.append('"edges" is missing: list the arrows, 2 to 10 of them.')
        return out
    if len(edges) < 2:
        out.append(f'"edges" has {plural(len(edges), "arrow", "arrows")}; a flow needs at least 2, so say this in a sentence instead.')
    if len(edges) > 10:
        out.append(f'"edges" has {len(edges)} arrows; the most is 10.')
    seen, used = {}, set()  # (from, to) → the number of the arrow that joins them; ids some arrow touches
    for i, edge in enumerate(edges, 1):
        if not isinstance(edge, dict):
            out.append(f'arrow {i} must be an object with "from" and "to".')
            continue
        out += [f'arrow {i}: "{key:.40}" is not allowed; an arrow takes only from, to, label and dashed.'
                for key in edge if key not in ("from", "to", "label", "dashed")]
        ends = [edge.get("from"), edge.get("to")]
        for end, box_id in zip(("from", "to"), ends):
            if not isinstance(box_id, str) or not box_id:
                out.append(f'arrow {i} has no "{end}": name the id of a box.')
            elif box_id not in ids:
                out.append(f"arrow {i} names box {box_id:.40}, which does not exist.")
            else:
                used.add(box_id)
        if all(isinstance(e, str) and e in ids for e in ends):
            if ends[0] == ends[1]:
                out.append(f"arrow {i} goes from box {ends[0]} to itself.")
            elif tuple(ends) in seen:
                out.append(f"arrow {i} repeats arrow {seen[tuple(ends)]} ({ends[0]} to {ends[1]}).")
            else:
                seen[tuple(ends)] = i
        if "label" in edge:
            out += line(f"arrow {i}: the label", edge["label"], 3, 24, numbered=True)
        if "dashed" in edge and not isinstance(edge["dashed"], bool):
            out.append(f'arrow {i}: "dashed" must be true or false.')
    out += [f"box {box_id} has no arrow to or from it." for box_id in ids if box_id not in used]
    return out


def load(path):
    """(spec, problems) for a file. spec is None when the file does not hold one JSON object."""
    try:
        raw = Path(path).read_bytes()
    except OSError as e:
        return None, [f"The file could not be read: {e.strerror}."]
    if len(raw) > MAX_BYTES:
        return None, [f"The file is {len(raw)} bytes; the most is {MAX_BYTES} (8 KB)."]
    try:
        spec = json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as e:
        return None, [f"The file is not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}."]
    except (ValueError, RecursionError):
        return None, ["The file is not valid JSON."]
    return (spec if isinstance(spec, dict) else None), check(spec)


def main(argv):
    if len(argv) != 2 or argv[0] != "check":
        print(__doc__, file=sys.stderr)
        return 2
    spec, problems = load(argv[1])
    print(json.dumps({"ok": False, "problems": problems} if problems else {"ok": True, "type": spec["type"]}, indent=2))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
