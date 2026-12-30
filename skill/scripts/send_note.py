import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

import ask_kind
import chat_line
import disk
import group_read
import message_blocks
import model_checks
import service_claims
import system
import task_pad
import text_checks
from task_record import TaskRecord, die

ANY_CASE = re.IGNORECASE
PICTURE_TYPES = (".png", ".jpg", ".jpeg", ".gif", ".webp")
PICTURE_BYTES = 10485760
FORMS = ("how", "fix", "again", "detail", "status", "plain")
PER_QUESTION = {"--question": "question", "--answer": "type", "--why": "why", "--changes": "changes",
                "--if-no-answer": "if_no_answer", "--default": "if_no_answer"}
SINGLE = {"--with": "picture", "--mermaid": "mermaid", "--blocks": "blocks"}
LISTS = {"--term": "terms", "--image": "images"}
INSIDE_IDS = re.compile(r"\b(card|msg|message|note|comment)s? [a-z][0-9]+\b|\bstep[0-9]+\b", ANY_CASE)
NEEDS_THE_USER = re.compile(
    r"\b(commit|commits|committed|committing|push|pushes|pushed|pushing|pull requests?|PR|merge|merges|merged)\b|"
    r"\b(past|around|despite|bypass|bypasses|bypassing) the guard\b", ANY_CASE)
WAITS = re.compile(r"\b(wait|waits|waiting|hold|holds|held|nothing|not|no|never|until|stays?)\b|n't", ANY_CASE)
QUESTION_END = re.compile(rf"\?(\**)({text_checks.SPACE}|$)")
QUOTE_OR_HEADING = re.compile(r"[ \t\v\f\r]*[>#]")
REFUSED = "note refused; the user has not seen it. Fix every point below and run the same note command again:"
HINT = 'Only these hold a message back; everything else the script finds comes back as a hint after "ok".\n'
QUESTION_ADVICE = ("It asked the user a question in the text. Next time put it on the question card (send_message with "
                   "ask [{question, choices}]), so it reaches the 'waiting for you' pin.")


@dataclass
class Question:
    question: str | None = None
    why: str | None = None
    changes: str | None = None
    if_no_answer: str | None = None
    type: str | None = None
    choices: list[str] = field(default_factory=list)


@dataclass
class Note:
    sender: str
    kind: str
    text: str
    report: str = ""
    answers: str = ""
    asked: str = ""
    form: str = ""
    form_why: str = ""
    picture: str = ""
    mermaid: str = ""
    blocks: str = ""
    terms: list[str] = field(default_factory=list)
    images: list[str] = field(default_factory=list)
    questions: list[Question] = field(default_factory=list)


def current_question(note: Note, flag: str) -> Question:
    if not note.questions or (flag == "--question" and note.questions[-1].question is not None):
        note.questions.append(Question())
    return note.questions[-1]


def read_note(args: list[str]) -> Note:
    note, left = Note(*(args + ["", "", ""])[:3]), args[3:]
    while left:
        flag, value = left[0], "".join(left[1:2])
        taken = 2
        if flag in PER_QUESTION:
            setattr(current_question(note, flag), PER_QUESTION[flag], value)
        elif flag == "--choice":
            current_question(note, flag).choices.append(value)
        elif flag in SINGLE:
            setattr(note, SINGLE[flag], value)
        elif flag in LISTS:
            getattr(note, LISTS[flag]).append(value)
        elif flag == "--form":
            note.form, note.form_why, taken = value, "".join(left[2:3]), 3
        elif message := re.fullmatch(r"re:([0-9]+)", flag):
            note.answers, taken = message[1], 1
        else:
            note.report, taken = flag, 1
        left = left[taken:]
    return note


def check_images(images: list[str], most: int = 4) -> None:
    if len(images) > most:
        die(f"note: {most} pictures at most with one note")
    for image in images:
        if not image or not Path(image).is_file():
            die(f"note: picture file {image} not found")
        if not image.lower().endswith(PICTURE_TYPES):
            die(f"note: --image takes a png, jpg, gif or webp file: {image}")
        if Path(image).stat().st_size > PICTURE_BYTES:
            die(f"note: {image} is larger than 10 MB")


def check_ai_sloth_only(note: Note) -> None:
    named = {"--term is": note.terms, "--with (a picture) is": note.picture, "--mermaid (a diagram) is": note.mermaid,
             "--blocks is": note.blocks, "--image is": note.images,
             "--answer and --choice are": any(q.type or q.choices for q in note.questions)}
    if flag := next((flag for flag, given in named.items() if given), None):
        die(f"note: {flag} for tasks started with ai_sloth")


def check_answers(note: Note) -> None:
    for question in (q for q in note.questions if q.type or q.choices):
        if note.kind != "question":
            die("note: --answer and --choice belong to a question note")
        way, choices = question.type or "one", question.choices
        if way == "text" and choices:
            die("note: --answer text takes no choices (the user types the answer)")
        if way in ("one", "many") and not 2 <= len(choices) <= 6:
            die(f"note: --answer {way} needs 2 to 6 --choice lines")
        if way not in ("text", "one", "many"):
            die("note: --answer is text (the user types), one (one choice) or many (any number of the choices)")
        if wrong := [c for c in choices if not c.strip(" ") or len(c.split()) > 12]:
            die(f"note: a choice is 1 to 12 words: {wrong[0]}")


def user_message(task: TaskRecord, position: int) -> str:
    path = task.folder / "talk-sent.jsonl"
    try:
        sent = [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n") if line.strip()]
        return str(sent[position].get("text") or "").rstrip("\n")
    except (OSError, ValueError, IndexError, AttributeError):
        return ""


def answer_form(task: TaskRecord, note: Note) -> str:
    number = int(note.answers)
    before = ask_kind.kind(user_message(task, number - 2)) if number > 1 else None
    form = ask_kind.kind(note.asked, before)
    if not note.form:
        return form
    task.append_line("notes/form-overrides.jsonl", {"at": disk.now(), "re": number, "rule": form, "form": note.form,
                                                    "why": note.form_why})
    return note.form


def read_reply(task: TaskRecord, note: Note) -> None:
    if note.answers:
        note.asked = user_message(task, int(note.answers) - 1)
        if not note.asked:
            die(f"note: there is no user message {note.answers} (the number comes from '[from the user, message N]')")
    ours = task.is_ai_sloth()
    if note.form:
        if not ours or not note.answers:
            die("note: --form goes with re:N, in a task started with ai_sloth")
        if note.form not in FORMS:
            die("note: --form is one of how, fix, again, detail, status, plain")
        if not note.form_why.strip(" "):
            die(f'note: --form {note.form} "<why>": say why the user\'s words call for this form')
    note.form = answer_form(task, note) if ours and note.answers else ""


def check_basics(task: TaskRecord, note: Note) -> None:
    if not task.has_session(note.sender):
        names = "".join(f"{name} " for name in task.sessions())
        die(f"note: who it is from must be one of this task's sessions: {names}")
    if not note.text:
        die("note: the text is missing (full plain sentences, in quotes)")
    if note.kind == "approve":
        die("note: an approval is asked with a card, not a note: "
            f"group.sh card {task.issue} <spec.json> by:{note.sender}")
    if note.kind not in ("info", "question"):
        die("note: the kind must be info (a result or progress) or question (a decision for the user)")
    if note.report and text_checks.size_of(note.report) is None:
        inside = f"{task.folder}/{note.report}"
        if text_checks.size_of(inside) is None:
            die(f"note refused: report file {note.report} not found")
        note.report = inside


def question_words(note: Note) -> str:
    asked = [getattr(q, part) for part in ("question", "why", "changes", "if_no_answer") for q in note.questions]
    choices = [choice for q in note.questions for choice in q.choices]
    return "\n".join([line for line in asked if line is not None] + choices).rstrip("\n")


def id_hints(text: str) -> list[str]:
    ids = text_checks.in_order(m[0] for m in INSIDE_IDS.finditer(text))
    return [f"Ids the user cannot read: {', '.join(ids)}. Name the thing in words ('the cases card', 'the Plan session'"
            "), or link it in words: [your question about staging](msg:u12)."] if ids else []


def question_problems(question: Question, name: str) -> list[str]:
    problems, outcome = [], question.if_no_answer or ""
    if not (question.question or "").strip(" "):
        problems.append(f'A question for the user goes on the question card: add --question "<the question>" for {name}'
                        " (send_message: ask [{question, ...}]). Nothing is lost: send the same text again with it.")
    if text_checks.has_line(NEEDS_THE_USER, outcome) and not text_checks.has_line(WAITS, outcome):
        problems.append(f"With no answer, {name} would commit, push, open a pull request or edit past the guard: "
                        f'"{outcome}". Only the user may approve those, so with no answer they wait. Say so in '
                        'if_no_answer (--if-no-answer), as "Nothing is pushed; it waits for your answer".')
    return problems


def card_question(q: Question) -> dict:
    asked = {"question": q.question or "", "why": q.why or "", "changes": q.changes or "",
             "if_no_answer": q.if_no_answer or ""}
    return {**asked, "answer": {"type": q.type or "one", "choices": q.choices}} if q.type or q.choices else asked


def question_card(note: Note) -> tuple[list[dict], list[str]]:
    questions, count = note.questions or [Question()], len(note.questions)
    problems = [f"One card holds 4 questions at most; this one has {count}. Send the first 3 or 4 and ask the rest "
                "after their answers."] if count > 4 else []
    for number, question in enumerate(questions, 1):
        problems += question_problems(question, f"question {number} on the card" if count > 1 else "the card")
    return [card_question(q) for q in questions], problems


def asks_in_text(text: str) -> bool:
    return any(QUESTION_END.search(line) for line in text_checks.outside_code_blocks(text, QUOTE_OR_HEADING))


def picture_problems(path: Path) -> list[str]:
    viz = os.environ.get("AI_SLOTH_VIZ") or f"{os.environ['AI_SLOTH_DESKTOP']}/viz.py"
    checked = subprocess.run(system.script_command(Path(viz), "check", str(path)), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, encoding="utf-8", check=False)
    try:
        found = json.loads(checked.stdout)
    except ValueError:
        found = {}
    if found.get("ok") is True:
        return []
    said = [line for problem in found.get("problems") or [] for line in problem.split("\n") if line]
    return [f"The picture ({path.name}): {line}" for line in said] or [
        f"The picture ({path.name}) could not be checked: give --with a JSON file."]


def read_picture(task: TaskRecord, name: str) -> tuple[object, list[str]]:
    if not name:
        return None, []
    inside = f"{task.folder}/{name}"
    path = Path(inside if text_checks.size_of(name) is None and text_checks.size_of(inside) is not None else name)
    if problems := picture_problems(path):
        return None, problems
    return json.loads(path.read_text(encoding="utf-8")), []


def read_diagram(path: str) -> tuple[str | None, list[str]]:
    if not path:
        return None, []
    try:
        diagram = Path(path).read_bytes().decode("utf-8", errors="replace")
    except OSError as e:
        die(f"note: the diagram file could not be read: {e}")
    return diagram, text_checks.diagram_problems("The diagram", diagram)


def chart_problems(tree: list) -> list[str]:
    said = []
    for place, block in message_blocks.of_kind(tree, "chart"):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "chart.json"
            path.write_text(json.dumps(block["picture"]), encoding="utf-8")
            said += [f"{place}: {line}" for line in picture_problems(path)]
    return said


def read_blocks(note: Note) -> tuple[dict, list[str]]:
    if not note.blocks:
        return {}, []
    try:
        tree = json.loads(Path(note.blocks).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        die(f"note: the blocks file could not be read: {e}")
    if problems := message_blocks.problems(tree) or chart_problems(tree):
        return {}, problems
    check_images([picture["path"] for picture in message_blocks.pictures(tree)])
    held: dict = {"blocks": {"tree": tree, "from": len(note.text)}}
    asked = message_blocks.questions(tree, group_read.note_title(note.text, None)[0])
    if asked and note.kind == "question":
        return {}, ["It asks twice: on the question card (ask) and with buttons in blocks. Keep one of them."]
    if asked:
        held["ask"] = asked
    note.text += f"\n\n{message_blocks.plain(tree)}"
    return held, []


def keep_images(task: TaskRecord, images: list[str]) -> list[dict]:
    kept = []
    for image in images:
        name, folder = Path(image).name, task.folder / "attachments"
        folder.mkdir(parents=True, exist_ok=True)
        safe = re.sub(rb"[^A-Za-z0-9._-]", b"_", name.encode() + b"\n").decode()
        to = folder / f"{time.time_ns()}-{safe}"
        shutil.copy(image, to)
        kept.append({"name": name, "path": str(to), "kind": "image"})
    return kept


def refuse(task: TaskRecord, note: Note, problems: list[str]) -> int:
    task.append_line("notes/refused.jsonl", {"at": disk.now(), "from": note.sender, "kind": note.kind,
                                             "text": note.text, "problems": problems})
    return text_checks.print_refusal(REFUSED, problems, HINT)


def keep_report(task: TaskRecord, note: Note) -> None:
    path = Path(note.report)
    if not note.report or not path.is_file() or not path.stat().st_size:
        return
    text, title = text_checks.shell_text(path), path.name
    try:
        same = next((e for e in task_pad.entries(task.folder) if e["title"] == title), None)
        if same:
            writer = "you" if same["by"] == "user" else same["by"].removeprefix("agent:")
            task_pad.change(task.folder, writer, ["edit", same["id"], "", text])
        else:
            task_pad.change(task.folder, note.sender, [title, text])
    except (OSError, ValueError, sqlite3.Error) as e:
        print(f"error: {e}", file=sys.stderr)


def show_last_advice(task: TaskRecord, sender: str) -> None:
    path = model_checks.advice_file(task, sender)
    if not text_checks.size_of(path):
        return
    print("About your previous note (the user already has it; do not send it again):")
    print("".join(f"- {line}\n" for line in path.read_text(encoding="utf-8").removesuffix("\n").split("\n")), end="")
    path.unlink()


def frame_of(task: TaskRecord, note: Note) -> str:
    title = task.read().get("task_title")
    return (f"Task: {title}\n" if title else "") + (f'You asked: "{note.asked}"\n' if note.asked else "")


def word_checks(task: TaskRecord, note: Note, hints: list[str]) -> tuple[dict, list[str], dict]:
    if task.is_ai_sloth():
        meanings, problems, phrases = text_checks.explained(task, note.text, note.terms)
        return {"terms": meanings}, hints + problems, {"text": note.text, "phrases": phrases} if phrases else {}
    words, frame = model_checks.words_for(task, note.text)["line"], frame_of(task, note)
    if model_checks.CHECK_MODE != "refuse":
        return {"words": words}, hints, {"text": note.text, "words": words, "frame": frame}
    if not hints:
        words, hints = model_checks.model_check(task, note.text, words, frame)
    return {"words": words}, hints, {}


def message_row(note: Note, extra: dict, words: str) -> dict:
    row = {"at": disk.now(), "from": note.sender, "kind": note.kind,
           "text": note.text + (f"\n{words}" if words else ""), "report": note.report or None}
    row |= {key: extra[key] for key in ("ask", "picture", "mermaid", "blocks") if extra.get(key) is not None}
    row |= {"form": note.form} if note.form and note.kind == "info" else {}
    row |= {"files": extra["files"]} if extra["files"] else {}
    row |= {"re": int(note.answers), "asked": note.asked} if note.asked else {}
    return row | ({"terms": extra["terms"]} if extra.get("terms") else {})


def deliver(task: TaskRecord, note: Note, extra: dict, hints: list[str]) -> None:
    extra["files"] = keep_images(task, note.images)
    for picture in message_blocks.pictures(extra.get("blocks", {}).get("tree")):
        picture["path"] = keep_images(task, [picture["path"]])[0]["path"]
    row = message_row(note, extra, extra.get("words", ""))
    task.append_line("inbox.jsonl", row)
    chat_line.tell_window(task.folder, row)
    if task.is_ai_sloth():
        # This check starts a program and only ever hints, so the user does not wait for it.
        hints = hints + text_checks.unexplained(f"{note.text}\n{question_words(note)}")
    print("ok", *(f"Hint: {hint}" for hint in hints), sep="\n")
    if task.is_ai_sloth():
        keep_report(task, note)
    show_last_advice(task, note.sender)
    if note.kind == "info" and asks_in_text(note.text):
        model_checks.add_advice(task, note.sender, [QUESTION_ADVICE])


def run(task: TaskRecord, args: list[str]) -> int:
    note = read_note(args)
    if not task.is_ai_sloth():
        check_ai_sloth_only(note)
    check_images(note.images)
    check_answers(note)
    read_reply(task, note)
    check_basics(task, note)
    asked = question_words(note)
    if note.kind != "question" and asked.strip():
        die("note: --question, --why, --changes and --if-no-answer belong to a question note")
    held, broken = read_blocks(note)
    everything = f"{note.text}\n{asked}"
    check = text_checks.wording if task.is_ai_sloth() else text_checks.readable
    extra, hints, check_after = word_checks(task, note, check(everything) + id_hints(everything))
    problems = broken + text_checks.asks_yes(task, note.text)
    if note.kind == "question":
        extra["ask"], found = question_card(note)
        problems += found
    problems += service_claims.problems(note.text)
    extra["picture"], found = read_picture(task, note.picture)
    problems += found
    extra["mermaid"], found = read_diagram(note.mermaid)
    problems += found
    if problems:
        return refuse(task, note, problems)
    extra |= held
    note.kind = "question" if "ask" in extra else note.kind
    deliver(task, note, extra, hints)
    if check_after:
        model_checks.check_later(task, note.sender, check_after)
    return 0
