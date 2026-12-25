import base64
import binascii
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "skill/scripts"))
import additions
import disk
import settings

LONGEST_WORDS = 4000
MOST_PLACES = 40
TEXT_PARTS = ("kind", "page", "title", "verdict", "fault")
PICTURE = "data:image/png;base64,"


def folder() -> Path:
    if given := os.environ.get("AI_SLOTH_INSPECT_DIR"):
        return Path(given)
    settings.own_folder()
    return settings.CONFIG.parent.absolute() / "inspect"


def numbers() -> list[int]:
    return sorted(int(file.stem) for file in folder().glob("*.json") if re.fullmatch(r"[1-9][0-9]*", file.stem))


def note_file(number: int) -> Path:
    return folder() / f"{number}.json"


def picture_file(number: int) -> Path:
    return folder() / f"{number}.png"


def notes() -> list[dict]:
    return [json.loads(note_file(n).read_text(encoding="utf-8")) for n in numbers()]


def picture_bytes(picture: str) -> bytes:
    if not picture:
        return b""
    if not picture.startswith(PICTURE):
        raise ValueError("the picture is not a PNG")
    try:
        return base64.b64decode(picture.removeprefix(PICTURE), validate=True)
    except binascii.Error as e:
        raise ValueError(f"the picture could not be read: {e}") from e


def place_of(place: dict) -> dict:
    return {part: str(place.get(part) or "")[:400] for part in ("selector", "text", "how")}


def save(note: dict) -> dict:
    words, places = str(note.get("words") or "").strip()[:LONGEST_WORDS], [place_of(p) for p in (note.get("places") or [])[:MOST_PLACES]]
    picture = picture_bytes(note.get("picture") or "")
    kept = {part: str(note[part])[:400] for part in TEXT_PARTS if note.get(part)}
    folder().mkdir(parents=True, exist_ok=True)
    with disk.locked(folder() / ".notes.lock"):
        number = max(numbers(), default=0) + 1
        if picture:
            picture_file(number).write_bytes(picture)
        made = {"id": number, "at": datetime.now().astimezone().isoformat(timespec="seconds"), **kept, "words": words, "places": places,
                "picture": picture_file(number).as_posix() if picture else "", "done": bool(note.get("done"))}
        additions.write_json(note_file(number), made)
    return made


def mark_done(number: int) -> None:
    with disk.locked(folder() / ".notes.lock"):
        if number not in numbers():
            raise ValueError(f"there is no note {number}")
        additions.write_json(note_file(number), {**json.loads(note_file(number).read_text(encoding="utf-8")), "done": True})


def remove(number: int) -> None:
    with disk.locked(folder() / ".notes.lock"):
        if number not in numbers():
            raise ValueError(f"there is no note {number}")
        note_file(number).unlink()
        picture_file(number).unlink(missing_ok=True)


def lines_of(note: dict) -> list[str]:
    about = " · ".join(filter(None, [note.get("title"), note.get("page"), note.get("verdict")]))
    places = [f"   {place['how'] or 'at'}: {place['selector']}{' ' + json.dumps(place['text'], ensure_ascii=False) if place['text'] else ''}"
              for place in note["places"]]
    said = [f"   says: {line}" for line in note["words"].splitlines()]
    extra = [f"   {word}: {note[key]}" for key, word in (("fault", "did not play"), ("picture", "picture")) if note.get(key)]
    return [f"{note['id']}. [{'done' if note['done'] else 'open'}] {note['at'][:16].replace('T', ' ')} · {about}", *said, *places, *extra]


def listed(every: bool = False) -> str:
    shown = [note for note in notes() if every or not note["done"]]
    return "\n".join(line for note in shown for line in lines_of(note)) or "No open notes."


def answer_of(note: dict) -> str:
    return (note.get("verdict") or "note").capitalize()


def in_cell(text: str) -> str:
    return " ".join(text.split()).replace("|", "\\|") or "-"


def summary(shown: list[dict]) -> str:
    left = sum(not note["done"] and note.get("verdict") != "right" for note in shown)
    right = sum(note.get("verdict") == "right" for note in shown)
    comments = sum(not note["done"] and note.get("verdict") == "right" for note in shown)
    parts = sum(bool(note.get("verdict")) for note in shown)
    return ". ".join(filter(None, [f"{right} of {parts} parts right" if parts else "", f"{left} to change" if left else "Nothing to change",
                                   f"{comments} right with a comment" if comments else ""]))


def report_text(title: str, shown: list[dict]) -> str:
    rows = [f"| {n['id']} | {in_cell(n.get('title') or n.get('page') or '')} | {answer_of(n)} | {in_cell(n['words'])} |" for n in shown]
    details = [line for n in shown if not n["done"] for line in ("", "```text", *lines_of(n), "```", *([f"![Note {n['id']}](../{n['id']}.png)"] if n["picture"] else []))]
    when = datetime.now().astimezone().strftime("%d %b %Y, %H:%M")
    return "\n".join([f"# {title}", "", f"{summary(shown)}. Saved {when}.", "", "| Note | Where | Answer | What you said |", "|---|---|---|---|", *rows,
                      *(["", "## Details", *details] if details else []), ""])


def save_report(title: str, numbers_shown: list[int] | None = None) -> dict:
    shown = [n for n in notes() if (n["id"] in numbers_shown if numbers_shown is not None else not n["done"])]
    if not shown:
        raise ValueError("there are no notes to put in a report")
    name = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "review"
    file = folder() / "reports" / f"{datetime.now().astimezone():%Y-%m-%d-%H%M%S}-{name}.md"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(report_text(title, shown), encoding="utf-8", newline="\n")
    return {"file": file.as_posix(), "summary": summary(shown)}


ACTIONS = {"list": lambda asked: {}, "save": lambda asked: {"note": save(asked)}, "remove": lambda asked: remove(int(asked["number"])) or {},
           "report": lambda asked: {"report": save_report(str(asked.get("title") or "Review"), asked.get("numbers"))}}


def main() -> None:
    try:
        asked = json.loads(sys.stdin.read() or "{}")
        made = ACTIONS[sys.argv[1]](asked)
        answer = {"ok": True, **made, "folder": folder().as_posix(), "notes": [note for note in notes() if asked.get("every") or not note["done"]]}
    except (OSError, ValueError, KeyError) as e:
        answer = {"ok": False, "status": f"Not done: {e}"}
    print(json.dumps(answer))


if __name__ == "__main__":
    main()
