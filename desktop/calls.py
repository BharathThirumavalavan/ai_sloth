import errno
import json
import os
import re
import subprocess
from pathlib import Path

import cards
import db
import disk
import settings as SET
import note_words as NW
import notepad_mcp as NM
import task_docs

GROUP = Path(db.__file__).resolve().parent / "group.sh"
WORD = re.compile(r"[a-z][a-z0-9-]{0,40}")


def group_sh(issue: str, g: str | Path, args: list, timeout: int = 120) -> tuple:
    try:
        r = subprocess.run([str(GROUP), args[0], issue, *args[1:]], capture_output=True, text=True, timeout=timeout,
                           env={**os.environ, "SHARED_SPACE_ROOT": str(Path(g).parent), "AI_SLOTH_NO_WINDOW": "1"})
    except subprocess.TimeoutExpired:
        return 124, "", f"{args[0]} did not finish in {timeout} seconds."
    return r.returncode, r.stdout, r.stderr


def last_line(*texts):
    lines = [l.strip() for t in texts for l in t.splitlines() if l.strip()]
    return re.sub(r"^error: ", "", lines[-1]) if lines else ""


def step_call(issue: str, g: str | Path, args: list, done: str) -> dict:
    bad = [a for a in args if not isinstance(a, str) or not WORD.fullmatch(a)]
    if bad:
        return {"ok": False, "status": f"Not done: {bad[0]!r} is not a flow, size or step name."}
    code, out, err = group_sh(issue, g, args)
    if code == 0:
        return {"ok": True, "status": last_line(out) or done}
    return {"ok": False, "status": f"Not done: {last_line(err, out) or 'no reason given'}"}


def step_flow(issue, g, flow, size):
    return step_call(issue, g, ["flow", flow, size], "The flow is set and its first step started.")


def step_start(issue, g, step):
    return step_call(issue, g, ["step-start", step], f"Step {step} started.")


def step_back(issue, g, to, why=""):
    if to not in ("implement", "plan"):
        return {"ok": False, "status": "Not done: back goes to implement or plan."}
    if not isinstance(why, str) or not why.strip() or len(why) > 2000:
        return {"ok": False, "status": "Not done: say why it goes back, in 2000 characters at most."}
    code, out, err = group_sh(issue, g, ["back", to, why.strip()])
    if code == 0:
        return {"ok": True, "status": last_line(out)}
    return {"ok": False, "status": f"Not done: {last_line(err, out) or 'no reason given'}"}


def step_glance(issue, g):
    code, out, err = group_sh(issue, g, ["glance"], 30)
    return {"ok": True, "text": out} if code == 0 else {"ok": False, "status": last_line(err, out)}


def build_check(issue, g, run=False):
    if run:
        code, out, err = group_sh(issue, g, ["build-check"], 1800)
        if code > 1:
            return {"ok": False, "status": f"The build check could not run: {last_line(err, out) or 'no reason given'}"}
    try:
        return {"ok": True, "check": json.loads((Path(g) / "build-check.json").read_text())}
    except FileNotFoundError:
        return {"ok": True, "check": None}
    except ValueError:
        return {"ok": False, "status": "build-check.json is not valid JSON; run the build check again."}


def ask_card(f):
    try:
        return json.loads(f.read_text())
    except ValueError:
        return {"id": f.stem, "problem": f"{f.name} is not valid JSON."}


def ask_cards(issue, g):
    found = [f for f in (Path(g) / NM.ASKS).glob("a*.json") if re.fullmatch(r"a\d+", f.stem)]
    return {"ok": True, "cards": [ask_card(f) for f in sorted(found, key=lambda f: int(f.stem[1:]))]}


ADDRESS = re.compile(r"(decision|activity):([a-z]-\d+)")
CARD_OF = re.compile(r"card:(a\d+)|msg:n(\d+)")


def activity_card(g, row):
    m = CARD_OF.fullmatch(row["points_to"] or "")
    if not m:
        return None
    if m[1]:
        f = Path(g) / NM.ASKS / f"{m[1]}.json"
        return ask_card(f) if f.is_file() else None
    notes = disk.rows(Path(g) / "inbox.jsonl")
    return notes[int(m[2]) - 1] if 0 < int(m[2]) <= len(notes) else None


def address_read(issue, g, address):
    if str(address).startswith("doc:"):
        doc, why = task_docs.at_address(Path(g), address)
        return {"ok": True, "module": "doc", "doc": doc} if doc else {"ok": False, "status": f"Not opened: {why}"}
    m = ADDRESS.fullmatch(str(address))
    if not m:
        return {"ok": False, "status": "Not opened: this address is not decision:<id>, activity:<id> or doc:<slug>."}
    module, rid = m.groups()
    found = [r for r in (db.list_decisions(g) if module == "decision" else db.list_activity(g)) if r["id"] == rid] if has_words(g) else []
    if not found:
        return {"ok": False, "status": f"There is no {module} {rid} in this task."}
    return {"ok": True, "module": module, module: found[0], **({"card": activity_card(g, found[0])} if module == "activity" else {})}


def hand_over(g, card, line):
    pipe = Path(g) / NM.ASKS / f"{card}.wait"
    try:
        fd = os.open(pipe, os.O_WRONLY | os.O_NONBLOCK)
    except FileNotFoundError:
        return False
    except OSError as e:
        if e.errno != errno.ENXIO:
            raise
        pipe.unlink(missing_ok=True)
        return False
    with os.fdopen(fd, "w") as fh:
        fh.write(line)
    return True


def next_prompt(g, role, card, line):
    f = Path(g) / "comment-inbox" / f"{role}.jsonl"
    f.parent.mkdir(exist_ok=True)
    with disk.locked(f.parent / ".lock"), f.open("a") as fh:
        fh.write(json.dumps({"at": disk.now(), "card": card, "text": line}, ensure_ascii=False) + "\n")


def ask_answer(issue, g, card, option, typed=""):
    if not isinstance(option, int) or isinstance(option, bool) or not isinstance(card, str) or not isinstance(typed, str):
        return {"ok": False, "status": "Not answered: pick one of the card's options."}
    ok, said = NM.answer_card(Path(g), card, option, typed)
    if not ok:
        return {"ok": False, "status": f"Not answered: {said}"}
    by = str(json.loads((Path(g) / NM.ASKS / f"{card}.json").read_text()).get("by", ""))
    to, line = by.split(":", 1)[1] if by.startswith("agent:") else None, f"The user answered card {card}: {said}"
    if hand_over(g, card, line):
        told = f"The {to} was waiting for this answer and has it now."
    elif to:
        next_prompt(g, to, card, line)
        told = f"The {to} is no longer waiting; it gets the answer with its next prompt."
    else:
        told = "No session asked this card."
    return {"ok": True, "said": said, "to": to, "told": told}


def overview(g):
    out, saved = SET.overview(g), cards.secret_names(g)
    for v in out["outside_services"].values():
        v["on"] = v["chosen"] if v["chosen"] is not None else v["secret"] in saved
    return out


def has_words(g):
    return (Path(g) / "ai_sloth.db").exists()


def words_list(issue, g):
    return {"ok": True, "words": db.list_words(g) if has_words(g) else []}


def word_change(g, w, meaning):
    meaning = meaning.strip() if isinstance(meaning, str) else ""
    if not meaning or len(meaning) > 500:
        return {"ok": False, "status": "A word's meaning is 1 to 500 characters."}
    if not has_words(g) or not db.change_word(g, w, meaning):
        return {"ok": False, "status": f"{w} is not on the task's word list."}
    db.add_change(g, "user", f"word:{w}", "update")
    return {"ok": True, "status": f"{w} now means: {meaning}"}


def word_do(issue, g, word, action, meaning=None):
    w = str(word).strip().lower()
    if action == "change":
        return word_change(g, w, meaning)
    if action not in ("keep", "drop"):
        return {"ok": False, "status": "A waiting word is kept or dropped; any word's meaning can be changed."}
    if not has_words(g) or w not in {r["word"] for r in db.list_words(g, "new")}:
        return {"ok": False, "status": f"{w} is not waiting for your yes."}
    if action == "keep":
        db.set_word_status(g, w, "kept")
    else:
        db.drop_word(g, w)
    db.add_change(g, "user", f"word:{w}", "update" if action == "keep" else "delete")
    return {"ok": True, "status": f"{w} is on the task's word list." if action == "keep" else f"{w} is off the task's word list."}


def words_in(issue, g, text):
    waiting = db.list_words(g, "new") if has_words(g) else []
    return {"ok": True, "words": [{"word": r["word"], "meaning": r["meaning"]} for r in waiting if NW.used(r["word"], str(text)) >= 0]}


COMMANDS = {"step_flow": step_flow, "step_start": step_start, "step_back": step_back, "step_glance": step_glance, "build_check": build_check,
            "ask_cards": ask_cards, "ask_answer": ask_answer, "address_read": address_read, "words_list": words_list, "word_do": word_do, "words_in": words_in}
