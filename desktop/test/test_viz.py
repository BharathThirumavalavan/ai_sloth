#!/usr/bin/env python3
"""viz.py's rules: which flow specs may be drawn, and the one plain sentence given for each problem.
Run:  python3 test/test_viz.py"""
import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import viz  # noqa: E402

D = Path(tempfile.mkdtemp(prefix="sloth-viz-", dir=os.environ.get("SLOTH_TEST_TMP")))
passed = failed = 0

GOOD = {
    "type": "flow",
    "question": "Where does a reminder email get the technician name?",
    "title": "The name comes from the job, not the schedule",
    "summary": "The reminder job reads the job record, takes the first assigned technician and fills the email template. "
               "The schedule is never read.",
    "direction": "LR",
    "nodes": [
        {"id": "cron", "label": "Reminder job"},
        {"id": "job", "label": "Job record"},
        {"id": "tpl", "label": "Email template", "mark": "good"},
        {"id": "sched", "label": "Schedule", "mark": "bad"},
    ],
    "edges": [
        {"from": "cron", "to": "job", "label": "1 reads"},
        {"from": "job", "to": "tpl", "label": "2 first technician"},
        {"from": "sched", "to": "tpl", "label": "never used", "dashed": True},
    ],
}


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r:.600}\n     want {want!r:.600}")


def changed(change):
    """The problems of the good spec after one change to a copy of it."""
    spec = copy.deepcopy(GOOD)
    change(spec)
    return viz.check(spec)


def put(spec, key, value):
    spec[key] = value


check("the good spec has no problems", viz.check(GOOD), [])
check("direction may be left out", changed(lambda s: s.pop("direction")), [])
check("a step number in front of an arrow label is not a word",
      changed(lambda s: put(s["edges"][0], "label", "1 reads the job")), [])

check("a list is not a picture", viz.check([GOOD]), ["The picture must be one JSON object, not a list or a single value."])
check("a type that does not exist", changed(lambda s: put(s, "type", "pie")),
      ['"type" must be "flow" (boxes and arrows) or "chart" (bars or lines).'])
for key in ("url", "href", "config", "style", "transform", "$schema", "params"):
    check(f"the key {key} is refused", changed(lambda s: put(s, key, "x")),
          [f'"{key}" is not a field of a flow: use only type, question, title, summary, direction, nodes and edges.'])
for key in ("steps", "before", "after"):
    check(f"{key} is for later", changed(lambda s: put(s, key, [])), [f'"{key}" cannot be drawn yet: leave it out.'])

check("no question", changed(lambda s: s.pop("question")), ['"question" is missing or empty: write it as one line of text.'])
check("a question without its mark", changed(lambda s: put(s, "question", "Where the name comes from")),
      ['"question" must end with a question mark.'])
check("a question of 13 words", changed(lambda s: put(s, "question", "a b c d e f g h i j k l m?")),
      ['"question" has 13 words; the most is 12.'])
check("a title that is not text", changed(lambda s: put(s, "title", 7)), ['"title" is missing or empty: write it as one line of text.'])
check("a summary of 41 words", changed(lambda s: put(s, "summary", " ".join(["word"] * 41))),
      ['"summary" has 41 words; the most is 40.'])
check("a summary on two lines", changed(lambda s: put(s, "summary", "one\ntwo")),
      ['"summary" must be one line of plain text, without line breaks or tabs.'])
check("a direction that does not exist", changed(lambda s: put(s, "direction", "RL")),
      ['"direction" must be "TB" (top to bottom) or "LR" (left to right).'])

check("nine boxes", changed(lambda s: s["nodes"].extend({"id": f"n{i}", "label": "More"} for i in range(5)))[0],
      '"nodes" has 9 boxes; the most is 8.')
check("two boxes", changed(lambda s: (put(s, "nodes", s["nodes"][:2]), put(s, "edges", s["edges"][:1]))),
      ['"nodes" has 2 boxes; a flow needs at least 3, so say this in a sentence instead.',
       '"edges" has 1 arrow; a flow needs at least 2, so say this in a sentence instead.'])
check("eleven arrows", changed(lambda s: s["edges"].extend({"from": "job", "to": "cron"} for i in range(8)))[0],
      '"edges" has 11 arrows; the most is 10.')
check("a label of five words", changed(lambda s: put(s["nodes"][1], "label", "The very long job record")),
      ["box 2 (job): the label has 5 words; the most is 4."])
check("a label of 25 characters", changed(lambda s: put(s["nodes"][1], "label", "Extraordinarily longlabel")),
      ["box 2 (job): the label has 25 characters; the most is 24."])
check("a box without a label", changed(lambda s: s["nodes"][1].pop("label")),
      ["box 2 (job): the label is missing or empty: write it as one line of text."])
check("an id with capitals and a space", changed(lambda s: put(s["nodes"][3], "id", "DB 2")),
      ['box 4 needs an "id" of 1 to 16 characters from a-z, 0-9 and _.', "arrow 3 names box sched, which does not exist."])
check("the same id twice", changed(lambda s: put(s["nodes"][3], "id", "job")),
      ["box 4 uses the id job, which box 2 already has.", "arrow 3 names box sched, which does not exist."])
check("a mark that does not exist", changed(lambda s: put(s["nodes"][3], "mark", "warn")), ['box 4 (sched): "mark" must be "good" or "bad".'])
check("a key a box does not take", changed(lambda s: put(s["nodes"][0], "href", "https://x.test")),
      ['box 1: "href" is not allowed; a box takes only id, label and mark.'])

check("an arrow to a box that does not exist", changed(lambda s: put(s["edges"][2], "from", "db2")),
      ["arrow 3 names box db2, which does not exist.", "box sched has no arrow to or from it."])
check("an arrow without an end", changed(lambda s: s["edges"][0].pop("to")), ['arrow 1 has no "to": name the id of a box.'])
check("an arrow from a box to itself", changed(lambda s: put(s["edges"][0], "to", "cron")), ["arrow 1 goes from box cron to itself."])
check("the same arrow twice", changed(lambda s: s["edges"].append({"from": "cron", "to": "job"})), ["arrow 4 repeats arrow 1 (cron to job)."])
check("an arrow back the other way is fine", changed(lambda s: s["edges"].append({"from": "job", "to": "cron"})), [])
check("an arrow label of four words", changed(lambda s: put(s["edges"][1], "label", "2 the very first technician")),
      ["arrow 2: the label has 4 words; the most is 3.", "arrow 2: the label has 27 characters; the most is 24."])
check("dashed must be true or false", changed(lambda s: put(s["edges"][2], "dashed", "yes")), ['arrow 3: "dashed" must be true or false.'])
check("a key an arrow does not take", changed(lambda s: put(s["edges"][0], "style", "red")),
      ['arrow 1: "style" is not allowed; an arrow takes only from, to, label and dashed.'])
check("a box no arrow touches", changed(lambda s: s["nodes"].append({"id": "alone", "label": "Alone"})),
      ["box alone has no arrow to or from it."])
check("markup in a label is only text, so it is allowed", changed(lambda s: put(s["nodes"][0], "label", "<img src=x>")), [])

# Charts
LINE = {
    "type": "chart",
    "question": "Did the fix cut the steps a batch needs?",
    "title": "A 31-job batch now takes 22 steps, was cut off at 60",
    "summary": "Before the fix every batch size hit the 60-step limit. After it, 10 jobs take 9 steps, 20 take 15 and 31 take 22.",
    "tag": "measured", "source": "end-to-end run, 18 Nov, company 1",
    "mark": "line",
    "data": {"values": [
        {"jobs": 10, "steps": 60, "when": "Before"}, {"jobs": 10, "steps": 9, "when": "After"},
        {"jobs": 20, "steps": 60, "when": "Before"}, {"jobs": 20, "steps": 15, "when": "After"},
        {"jobs": 31, "steps": 60, "when": "Before"}, {"jobs": 31, "steps": 22, "when": "After"}]},
    "encoding": {
        "x": {"field": "jobs", "type": "quantitative", "title": "Jobs in the batch"},
        "y": {"field": "steps", "type": "quantitative", "title": "Steps"},
        "color": {"field": "when"}},
    "rule": {"y": 60, "label": "step limit 60"},
    "note": {"x": 31, "series": "After", "text": "22 steps"},
}
BAR = {
    "type": "chart", "question": "Which lookup is slowest?", "title": "Custom fields take most of the time",
    "summary": "Custom fields take 1,840 ms, far more than the other two lookups.", "tag": "illustrative", "mark": "bar",
    "data": {"values": [{"part": "Job", "ms": 120}, {"part": "Custom fields", "ms": 1840}, {"part": "Customer", "ms": 310}]},
    "encoding": {"x": {"field": "part", "type": "nominal", "title": "Lookup"}, "y": {"field": "ms", "type": "quantitative", "title": "Milliseconds"}},
    "note": {"x": "Custom fields", "text": "the slow one"},
}


def chart(base, change):
    spec = copy.deepcopy(base)
    change(spec)
    return viz.check(spec)


check("the good line chart has no problems", viz.check(LINE), [])
check("the good bar chart has no problems", viz.check(BAR), [])
check("chart: a flow field is refused", chart(BAR, lambda s: put(s, "nodes", [])),
      ['"nodes" is not a field of a chart: use only type, question, title, summary, tag, source, mark, data, encoding, rule and note.'])
check("chart: no tag", chart(BAR, lambda s: s.pop("tag")),
      ['"tag" must say where the numbers come from: "measured", "inferred" or "illustrative".'])
check("chart: measured needs a source", chart(LINE, lambda s: s.pop("source")), ['"source" is missing or empty: write it as one line of text.'])
check("chart: a pie is refused", chart(BAR, lambda s: put(s, "mark", "pie")), ['"mark" must be "bar" or "line".'])
check("chart: data from an address is refused", chart(BAR, lambda s: put(s["data"], "url", "https://x.test/d.json")),
      ['"data": "url" is not allowed; it takes only values.'])
check("chart: two bars", chart(BAR, lambda s: (s["data"]["values"].pop(), s.pop("note"))),
      ['"data.values" has 2 rows; a bar chart takes 3 to 12, so say this in a sentence instead.'])
check("chart: thirteen bars", chart(BAR, lambda s: s["data"]["values"].extend({"part": f"p{i}", "ms": i} for i in range(10))),
      ['"data.values" has 13 rows; a bar chart takes 3 to 12.'])
check("chart: bars need names on x", chart(BAR, lambda s: put(s["encoding"]["x"], "type", "quantitative"))[0],
      'A bar chart needs names on x: set "encoding.x.type" to "nominal", "ordinal" or "temporal".')
check("chart: colour is for lines only", chart(BAR, lambda s: put(s["encoding"], "color", {"field": "part"}))[0],
      '"encoding.color" is for line charts only: leave it out of a bar chart.')
check("chart: three lines", chart(LINE, lambda s: s["data"]["values"].extend({"jobs": j, "steps": 1, "when": "Later"} for j in (10, 20, 31))),
      ["The chart has 3 lines; the most is 2."])
check("chart: a line of two points", chart(LINE, lambda s: (put(s["data"], "values", s["data"]["values"][:4]), s.pop("note"))),
      ["The line Before has 2 points; a line takes 3 to 30.", "The line After has 2 points; a line takes 3 to 30."])
check("chart: a value that is not a number", chart(BAR, lambda s: put(s["data"]["values"][0], "ms", "120")), ['row 1: "ms" must be a number.'])
check("chart: true is not a number", chart(BAR, lambda s: put(s["data"]["values"][0], "ms", True)), ['row 1: "ms" must be a number.'])
check("chart: a row without its value", chart(BAR, lambda s: s["data"]["values"][1].pop("ms"))[0], 'row 2 has no "ms".')
check("chart: a key the chart does not use", chart(BAR, lambda s: put(s["data"]["values"][2], "href", "x")),
      ['row 3: "href" is not used by the chart: leave it out.'])
check("chart: the same name twice", chart(BAR, lambda s: put(s["data"]["values"][2], "part", "Job")),
      ['row 3 repeats the "part" value Job of an earlier row.'])
check("chart: a name of 17 characters", chart(BAR, lambda s: put(s["data"]["values"][0], "part", "Seventeen letters")),
      ['row 1: "part" has 17 characters; the most is 16.'])
check("chart: an axis title of six words", chart(BAR, lambda s: put(s["encoding"]["y"], "title", "one two three four five six")),
      ['"encoding.y.title" has 6 words; the most is 5.'])
check("chart: y must be a number axis", chart(BAR, lambda s: put(s["encoding"]["y"], "type", "nominal")),
      ['"encoding.y.type" must be "quantitative": y is always a number.'])
check("chart: a key encoding does not take", chart(BAR, lambda s: put(s["encoding"], "href", {})),
      ['"encoding": "href" is not allowed; it takes only x, y, color.'])
check("chart: a limit line without a number", chart(LINE, lambda s: put(s["rule"], "y", "60")),
      ['"rule.y" must be a number: the height of the limit line.'])
check("chart: a note on a point that is not there", chart(LINE, lambda s: put(s["note"], "x", 99)), ['"note.x" must be an x value that is in the rows.'])
check("chart: a note must say which line", chart(LINE, lambda s: s["note"].pop("series")),
      ['"note.series" must name one of the lines, so the note knows which point it marks.'])
check("chart: no encoding at all", chart(BAR, lambda s: (s.pop("encoding"), s.pop("note"))), ['"encoding" must be an object.'])


def saved(name, text):
    path = D / name
    path.write_bytes(text if isinstance(text, bytes) else text.encode())
    return str(path)


check("load: a good file", viz.load(saved("good.json", json.dumps(GOOD))), (GOOD, []))
try:  # each Python 3 version words this error its own way: expect this one's wording
    json.loads('{"type": "flow",}')
except json.JSONDecodeError as e:
    BAD = f"The file is not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}."
check("load: not JSON", viz.load(saved("bad.json", '{"type": "flow",}')), (None, [BAD]))
check("load: over 8 KB", viz.load(saved("big.json", json.dumps({**GOOD, "summary": "x" * 9000}))),
      (None, [f"The file is {len(json.dumps({**GOOD, 'summary': 'x' * 9000}))} bytes; the most is 8192 (8 KB)."]))
check("load: a list", viz.load(saved("list.json", "[1, 2]")), (None, ["The picture must be one JSON object, not a list or a single value."]))
check("load: not text", viz.load(saved("bin.json", b"\xff\xfe\x00")), (None, ["The file is not valid JSON."]))
check("load: no such file", viz.load(str(D / "nope.json")), (None, ["The file could not be read: No such file or directory."]))

run = lambda *args: subprocess.run([sys.executable, str(HERE.parent / "viz.py"), *args], capture_output=True, text=True)  # noqa: E731
done = run("check", str(D / "good.json"))
check("command line: a good file", (done.returncode, json.loads(done.stdout)), (0, {"ok": True, "type": "flow"}))
done = run("check", saved("nine.json", json.dumps({**GOOD, "edges": GOOD["edges"] + [{"from": "tpl", "to": "db2"}]})))
check("command line: a refusal", (done.returncode, json.loads(done.stdout)),
      (1, {"ok": False, "problems": ["arrow 4 names box db2, which does not exist."]}))
check("command line: wrong use", (run("check").returncode, run("draw", "x").returncode, run().returncode), (2, 2, 2))

shutil.rmtree(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
