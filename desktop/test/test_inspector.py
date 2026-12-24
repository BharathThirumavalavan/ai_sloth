#!/usr/bin/env python3
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp(prefix="sloth-inspector-"))
HERE = Path(__file__).resolve().parent
os.environ.update(AI_SLOTH_INSPECT_DIR=str(T / "inspect"), CLAUDE_GROUP_CONFIG=str(T / "config.json"), AI_SLOTH_NO_WINDOW="1", PYTHONUTF8="1", SHARED_SPACE_ROOT=str(T / "tasks"))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parents[1] / "skill/scripts"))
import system
from inspector import notes

PNG = base64.b64encode(b"\x89PNG sample").decode()
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def refused(name: str, run: object) -> None:
    try:
        run()
        ok(name, False)
    except ValueError:
        ok(name, True)


def program(file: str, *words: str, given: str = "") -> tuple[int, str]:
    r = subprocess.run(system.script_command(HERE.parent / file, *words), input=given, capture_output=True, encoding="utf-8", check=False, timeout=60, cwd=T)
    return r.returncode, r.stdout + r.stderr


def check_notes() -> None:
    refused("a report of no notes is refused", lambda: notes.save_report("Empty"))
    first = notes.save({"kind": "inspect", "page": "Build", "words": "Too | small", "places": [{"selector": "#add", "text": "Add", "how": "at"}], "picture": notes.PICTURE + PNG})
    ok("a note keeps its words, place and picture", first["id"] == 1 and first["places"][0]["selector"] == "#add" and Path(first["picture"]).read_bytes() == b"\x89PNG sample")
    refused("a picture that is no PNG is refused", lambda: notes.save({"words": "x", "picture": "file:///secret"}))
    refused("a broken picture is refused", lambda: notes.save({"words": "x", "picture": notes.PICTURE + "%%"}))
    notes.save({"kind": "tour", "title": "Part one", "verdict": "right", "done": True})
    ok("the list has the open notes only, and --all has every one", "Part one" not in notes.listed() and "Part one" in notes.listed(True))
    refused("a note that is not there cannot be done", lambda: notes.mark_done(9))


def check_report() -> None:
    report = notes.save_report("Tour: of/this!")
    text = Path(report["file"]).read_text(encoding="utf-8")
    ok("the report's file is in the reports folder, with a safe name", Path(report["file"]).parent == T / "inspect/reports" and report["file"].endswith("-tour-of-this.md"))
    ok("the report has the words, the place and the picture", all(x in text for x in ("Too \\| small", "#add", "![Note 1](../1.png)")))
    comment = notes.save({"kind": "tour", "title": "Part two", "verdict": "right", "words": "Nice"})
    ok("a comment on a Right answer is not counted as a change", notes.save_report("Two", [comment["id"]])["summary"] == "1 of 1 parts right. Nothing to change. 1 right with a comment")
    notes.mark_done(comment["id"])
    ok("chosen notes only: the finished part counts as right", notes.save_report("One", [2])["summary"] == "1 of 1 parts right. Nothing to change")


def check_window_answers() -> None:
    code, said = program("inspector/notes.py", "save", given=json.dumps({"words": "Größer"}))
    answer = json.loads(said)
    ok("the window saves a note through the same store", code == 0 and answer["ok"] and answer["note"]["words"] == "Größer" and len(answer["notes"]) == 2)
    ok("a wrong request is answered in words", not json.loads(program("inspector/notes.py", "remove", given='{"number": 99}')[1])["ok"])


def check_commands() -> None:
    ok("--inspect list prints the notes", "says: Too | small" in program("cli.py", "--inspect", "list")[1])
    ok("--inspect done marks a note", program("cli.py", "--inspect", "done", "1")[0] == 0 and "Too | small" not in program("cli.py", "--inspect", "list")[1])
    ok("--inspect done with no number is refused", program("cli.py", "--inspect", "done")[0] == 1)
    ok("a tour that is not there is refused", "no such tour" in program("cli.py", "--inspect", "tour", "nowhere.js")[1])


check_notes()
check_report()
check_window_answers()
check_commands()
shutil.rmtree(T, ignore_errors=system.WINDOWS)
print(f"{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
