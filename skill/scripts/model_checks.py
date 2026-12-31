#!/usr/bin/env python3
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import claude_folder
import note_words
import system
import terms
from claude_program import claude_words
from disk import now
from task_record import TaskRecord

USAGE = ("model_checks.py <issue> <session>    the detached check after a note: what it finds is added to the "
         "session's advice file; the note is on stdin as JSON {text, phrases} or {text, words, frame}")
CHECK_MODE = os.environ.get("CLAUDE_GROUP_CHECK_MODE") or "advise"
TERMS_PROMPT = (
    "A busy user reads the note below. They know the task ({title}), the product and everyday work words, but not "
    "the team's own names for things.\n"
    "From the list of phrases taken from the note, name only those a newcomer could not understand without an "
    "explanation: coined names, nicknames, internal labels, unexplained abbreviations or codes ('the work list', "
    "'scanner login', 'gate B', 'the v2 path').\n"
    "Plain English is fine even when the note does not define it ('the reminder email', 'a test run', 'the booked "
    "meeting'). When unsure, the phrase is plain.\n"
    'Answer with JSON only, no prose: {{"jargon": []}} with phrases copied exactly from the list.')
READER_PROMPT = (
    "You check one short note shown to a busy user. The user knows the task ({title}), the product and everyday work "
    "words, but has only this note in front of them: not the code, not other notes, not the plan, not the team's own "
    "labels.\n")
NOTE_RULES = (
    "The note is free-form: a 'Task:' line and, when the note answers them, 'You asked:' with their own words; then "
    "the note, whose first line is its answer and title. A last line 'Words:' gives the meaning of the team's own "
    "words.\n"
    "A term the note explains, in its 'Words:' line or in brackets right after the term, is known.\n"
    "List only terms a stranger could not look up or guess: coined labels, nicknames, internal names, unexplained "
    "abbreviations or codes. Plain English and the task's own words are fine, even if the note does not define them.\n"
    "Examples. Unknown: 'the TRX flow', 'the work list' (which list?), 'gate B', 'the v2 path', 'ABC-12' with no "
    "description. Known: 'reminder emails', 'customer', 'the booked meeting', 'text reminders', 'the shared code', "
    "'a test'.\n"
    "When unsure, the term is known: list only clear cases.\n"
    "stands_alone is false only if the user could not tell what happened or what is asked of them.\n"
    'Answer with JSON only, no prose: {"unknown_terms": [], "stands_alone": true, "missing": "what context is '
    'missing, or empty"}')
# A plan's prompt asks for no JSON, so the model seldom holds a plan back; the note's rules would change that.
PLAN_FORM = ("The text is a plan the user must agree to: a '## ' title for each change, which says the issue or what the user will get, "
             "and under it what causes the issue and how it will be fixed. A last line says how it differs from what was agreed.")


def compact(value: object) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def task_title(task: TaskRecord) -> str:
    return task.read().get("task_title") or "not named"


def json_in(said: str) -> dict:
    lines = said.split("\n")
    start = next((n for n, line in enumerate(lines) if "{" in line), len(lines))
    end = next((n for n, line in enumerate(lines) if n > start and "}" in line), len(lines))
    try:
        found = json.loads("\n".join(lines[start:end + 1]))
    except ValueError:
        return {}
    return found if isinstance(found, dict) else {}


def check_command() -> list[str]:
    if chosen := os.environ.get("CLAUDE_GROUP_CHECK_CMD"):
        return system.script_command(Path(chosen)) if chosen.endswith(".py") else [chosen]
    return claude_words() if shutil.which("claude") else []


def time_limit() -> str:
    return os.environ.get("CLAUDE_GROUP_CHECK_TIMEOUT") or "20"


def ask_model(task: TaskRecord, prompt: str, message: str) -> dict:
    command = check_command()
    if not command:
        return {}
    own = claude_folder.environment(claude_folder.folder_of(task.read()))
    asked = [*command, "-p", "--model", "haiku", "--tools", "", "--strict-mcp-config", "--no-session-persistence",
             "--setting-sources", "", "--system-prompt", prompt, message]
    try:
        model = subprocess.Popen(asked, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                 encoding="utf-8", errors="replace", env={**os.environ, **own}, **system.detached())
    except OSError:
        return {}
    with model:
        try:
            said = model.communicate(timeout=float(time_limit()))[0]
        except subprocess.TimeoutExpired:
            system.stop_tree(model)
            return {}
    return {} if model.returncode else json_in(said)


def write_log(task: TaskRecord, started: float, what: str) -> None:
    notes = task.folder / "notes"
    notes.mkdir(parents=True, exist_ok=True)
    with (notes / "model-check.log").open("a", encoding="utf-8", newline="\n") as log:
        log.write(f"{now()} {time.monotonic() - started:.1f}s {what}\n")


def not_checked() -> str:
    return f"not checked (the check failed or took over {time_limit()}s); let through"


def lowered(phrase: str) -> bytes:
    return phrase.encode().lower()


def term_check(task: TaskRecord, text: str, phrases: list[str]) -> list[str]:
    started = time.monotonic()
    message = f"Phrases: {''.join(f'{p}; ' for p in phrases)}\n\nThe note:\n{text}"
    found = ask_model(task, TERMS_PROMPT.format(title=task_title(task)), message)
    if not isinstance(found.get("jargon"), list):
        write_log(task, started, f"terms {not_checked()}")
        return []
    write_log(task, started, f"terms {compact(found)} of {len(phrases)} phrases")
    named = {lowered(word) for word in found["jargon"] if isinstance(word, str)}
    jargon = [p for p in phrases if lowered(p) in named]
    terms.keep_plain(task.folder, [p for p in phrases if lowered(p) not in named])
    listed = ",".join(jargon).replace(",", ", ")
    return [f"A newcomer would not know: {listed}. Cut the word or say it plainly; only when the word must stay, "
            "add its meaning with add_word."] if jargon else []


def words_for(task: TaskRecord, text: str, flagged: list[str] | None = None) -> dict:
    try:
        return note_words.words(text, task.folder, flagged or [])
    except (OSError, ValueError, sqlite3.Error) as e:
        print(f"the words of this note could not be looked up: {e}", file=sys.stderr)
        return {"line": "", "unresolved": []}


def model_check(task: TaskRecord, text: str, words: str = "", frame: str = "",
                rules: str = NOTE_RULES) -> tuple[str, list[str]]:
    started = time.monotonic()
    message = f"{frame}{text}" + (f"\n{words}" if words else "")
    found = ask_model(task, READER_PROMPT.format(title=task_title(task)) + rules, message)
    if "stands_alone" not in found:
        write_log(task, started, not_checked())
        return words, []
    write_log(task, started, compact(found))
    unknown = found.get("unknown_terms")
    flagged = [part for word in (unknown if isinstance(unknown, list) else []) if isinstance(word, str) and word
               for part in word.split("\n")]
    looked_up = words_for(task, text, flagged)
    problems = []
    if looked_up["unresolved"]:
        problems.append(f"A reader who saw nothing else would not know: {', '.join(looked_up['unresolved'])}. Keep "
                        "each real name and say what it is in brackets right after its first use, for example "
                        "'ABC-12 (the login timeout bug)', or put it on the word list with add_word (several at once). "
                        "Or leave it out.")
    if found["stands_alone"] is False:
        missing = found.get("missing")
        missing = "context" if missing in (None, False) else missing
        problems.append(f"It does not make sense on its own. Missing: {missing}")
    return looked_up["line"], problems


def advice_file(task: TaskRecord, session: str) -> Path:
    return task.folder / "notes" / f"advice-{session}.txt"


def add_advice(task: TaskRecord, session: str, advice: list[str]) -> None:
    if not advice:
        return
    path = advice_file(task, session)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", newline="\n") as fh:
        fh.writelines(f"{line}\n" for line in advice)


def check_later(task: TaskRecord, session: str, note: dict) -> None:
    command = system.script_command(Path(__file__).resolve(), task.issue, session)
    checker = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               encoding="utf-8", **system.detached())
    checker.stdin.write(json.dumps(note))
    checker.stdin.close()


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(USAGE, file=sys.stderr)
        return 2
    task, note = TaskRecord(argv[0]), json.load(sys.stdin)
    advice = (term_check(task, note["text"], note["phrases"]) if "phrases" in note
              else model_check(task, note["text"], note["words"], note["frame"])[1])
    add_advice(task, argv[1], advice)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
