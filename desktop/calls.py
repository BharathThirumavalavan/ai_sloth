import errno
import json
import os
import re
import subprocess
from collections.abc import Callable
from pathlib import Path

import cards
import claude_folder
import db
import definitions
import disk
import file_history
import filetree as FT
import group_read as R
import ids
import parked
import search_places
import settings as SET
import notepad_mcp as NM
import system
import task_docs
from run_group import run_group


def group_sh(issue: str, g: str | Path, args: list, timeout: int = 120) -> tuple:
    try:
        r = run_group(args[0], issue, *args[1:], timeout=timeout,
                      env={**os.environ, "SHARED_SPACE_ROOT": str(Path(g).parent), "AI_SLOTH_NO_WINDOW": "1"})
    except subprocess.TimeoutExpired:
        return 124, "", f"{args[0]} did not finish in {timeout} seconds."
    return r.returncode, r.stdout, r.stderr


def last_line(*texts):
    lines = [l.strip() for t in texts for l in t.splitlines() if l.strip()]
    return re.sub(r"^error: ", "", lines[-1]) if lines else ""


def ask_card(f):
    try:
        return json.loads(f.read_text(encoding="utf-8"))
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


ENTITY = re.compile(r"(chat|terminal|review|comment|message|error|user|app|session|step_run):([\w.-]{1,80})")
DIFF = re.compile(r"diff:([\w.-]+)/([^#@\s]+)(?:#([0-9a-f]{7,40}(?:\.\.[0-9a-f]{7,40})?))?(?:@(?:L(\d+)|h(\d+)))?")


def diff_at(g, address):
    m = DIFF.fullmatch(str(address))
    repo = next((r for r in cards.folders(g) if m and Path(r).name == m[1]), None)
    if not repo or ".." in m[2].split("/"):
        return {"ok": False, "status": "Not opened: a diff address is diff:<repository>/<path> of this task, then optionally #<commit> or "
                                       "#<from>..<to>, then optionally @L<line> or @h<hunk number>."}
    return {"ok": True, "module": "diff", "diff": {"repo": system.shell_path(repo), "path": m[2], "range": m[3],
                                                   "line": int(m[4]) if m[4] else None, "hunk": int(m[5]) if m[5] else None}}


def entity_at(g, kind, key):
    def read(c):
        found = ids.read(c, kind, key)
        if found:
            e = ids.find(c, kind, key)["id"]
            found["events"] = db.rows(c, "SELECT type, at, data FROM events WHERE entity = ? ORDER BY id", (e,))
            found["findings"] = [r["handle"] for r in c.execute("SELECT handle FROM comments JOIN entities USING (id) WHERE review = ?", (e,))]
        return found
    found = db.with_task(g, read) if has_words(g) else None
    if not found:
        return {"ok": False, "status": f"There is no {kind} {key} in this task."}
    if kind in ("comment", "review"):
        import comments
        records = {r["id"]: r for r in comments.records(g)}
        found["record"], found["findings"] = records.get(found["handle"]), [records[h] for h in found["findings"] if h in records]
    return {"ok": True, "module": kind, kind: found}


def address_read(issue, g, address):
    if str(address).startswith("doc:"):
        doc, why = task_docs.at_address(Path(g), address)
        return {"ok": True, "module": "doc", "doc": doc} if doc else {"ok": False, "status": f"Not opened: {why}"}
    if str(address).startswith("diff:"):
        return diff_at(g, address)
    if m := ENTITY.fullmatch(str(address)):
        return entity_at(g, *m.groups())
    m = ADDRESS.fullmatch(str(address))
    if not m:
        return {"ok": False, "status": "Not opened: this address is not doc:, diff:, decision:, activity:, comment:, review:, chat:, terminal:, "
                                       "message:, error:, user: or app: followed by its id."}
    module, rid = m.groups()
    found = [r for r in (db.list_decisions(g) if module == "decision" else db.list_activity(g)) if r["id"] == rid] if has_words(g) else []
    if not found:
        return {"ok": False, "status": f"There is no {module} {rid} in this task."}
    return {"ok": True, "module": module, module: found[0], **({"card": activity_card(g, found[0])} if module == "activity" else {})}


def hand_over_on_windows(g: str | Path, card: str) -> bool:
    try:
        system.connect(NM.answer_address(Path(g), card)).close()
    except FileNotFoundError:
        return False
    return True


def hand_over(g, card):
    if system.WINDOWS:
        return hand_over_on_windows(g, card)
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
    os.close(fd)
    return True


def next_prompt(g, role, card, line):
    f = Path(g) / "comment-inbox" / f"{role}.jsonl"
    f.parent.mkdir(exist_ok=True)
    with disk.locked(f.parent / ".lock"), f.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps({"at": disk.now(), "card": card, "text": line}, ensure_ascii=False) + "\n")


def ask_answer(issue, g, card, option, typed=""):
    if not isinstance(option, int) or isinstance(option, bool) or not isinstance(card, str) or not isinstance(typed, str):
        return {"ok": False, "status": "Not answered: pick one of the card's options."}
    ok, said = NM.answer_card(Path(g), card, option, typed)
    if not ok:
        return {"ok": False, "status": f"Not answered: {said}"}
    by = str(json.loads((Path(g) / NM.ASKS / f"{card}.json").read_text(encoding="utf-8")).get("by", ""))
    to, line = by.split(":", 1)[1] if by.startswith("agent:") else None, f"The user answered card {card}: {said}"
    if hand_over(g, card):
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


ONE_WORD = re.compile(r"[^\n\r]{1,60}")


def word_add(g, w, meaning):
    meaning = meaning.strip() if isinstance(meaning, str) else ""
    if not ONE_WORD.fullmatch(w) or not meaning or len(meaning) > 500:
        return {"ok": False, "status": "A word is 1 to 60 characters on one line; its meaning 1 to 500 characters."}
    if any(x["word"] == w for x in db.list_words(g)):
        return {"ok": False, "status": f"{w} is on the word list already; open it to change its meaning."}
    db.add_word(g, word=w, meaning=meaning, by="user", state="kept")
    db.add_change(g, "user", f"word:{w}", "create")
    return {"ok": True, "status": f"{w} is on the word list: {meaning}"}


def word_remove(g, w):
    if not has_words(g) or not db.remove_word(g, w):
        return {"ok": False, "status": f"{w} is not on the task's word list."}
    db.add_change(g, "user", f"word:{w}", "delete")
    return {"ok": True, "status": f"{w} is off the word list."}


def word_do(issue, g, word, action, meaning=None):
    w = str(word).strip().lower()
    if action == "add":
        return word_add(g, w, meaning)
    if action == "change":
        return word_change(g, w, meaning)
    if action == "delete":
        return word_remove(g, w)
    return {"ok": False, "status": "A word can be added, its meaning changed, or deleted."}


def parked_list(issue, g):
    return {"ok": True, "items": parked.undecided(g), "decided": parked.decided(g)}


def parked_decide(issue, g, n, text, how):
    ok, said = parked.decide(g, n, text, how)
    return {"ok": ok, "status": said}


def folder_change(issue: str, g: str | Path, folder: str) -> dict:
    code, out, err = group_sh(issue, g, ["folder", folder])
    if code:
        return {"ok": False, "status": f"The folder did not change: {last_line(err, out)}",
                "untrusted": err.partition(claude_folder.UNTRUSTED)[2].strip()}
    return {"ok": True}


def in_folder(g: str | Path, look: Callable[[str, str], dict], words: str) -> dict:
    folder = R.session_dir(R.load(Path(g) / "group.json", {}))
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return look(folder, words)
    except ValueError as e:
        return {"error": str(e)}


def file_commits(issue: str, g: str | Path, path: str) -> dict:
    return in_folder(g, file_history.commits, path)


def file_last_changes(issue: str, g: str | Path, path: str) -> dict:
    return in_folder(g, file_history.last_changes, path)


def definitions_find(issue: str, g: str | Path, name: str) -> dict:
    over = LOOKUPS.start()
    return in_folder(g, lambda folder, wanted: definitions.find(folder, wanted, over), name)


SEARCHES, LOOKUPS = FT.Newest(), FT.Newest()


def search(issue: str, g: str | Path, query: str, regex: bool = False, case: bool = False, word: bool = False, include: str = "",
           exclude: str = "", limit: int = 2000, names: bool = False, skip: int = 0, seconds: float | None = None,
           turn: int | None = None) -> dict:
    over = SEARCHES.start(turn)
    return in_folder(g, lambda folder, wanted: FT.search(folder, wanted, bool(regex), bool(case), bool(word), include, exclude,
                                                         max(1, min(int(limit), 10000)), bool(names), over, int(skip), seconds), query)


def places_search(issue: str, g: str | Path, query: str, places: list[str], regex: bool = False, case: bool = False, word: bool = False) -> dict:
    try:
        return {"found": search_places.search(Path(g), query, places, bool(regex), bool(case), bool(word))}
    except ValueError as e:
        return {"error": str(e)}


COMMANDS = {"search": search, "places_search": places_search, "file_commits": file_commits, "file_last_changes": file_last_changes, "definitions_find": definitions_find, "folder_change": folder_change, "ask_cards": ask_cards, "ask_answer": ask_answer, "address_read": address_read, "words_list": words_list, "word_do": word_do,
            "parked_list": parked_list, "parked_decide": parked_decide}
