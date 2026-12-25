import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from cli_start import HERE, need_window, sandbox_flags, start
from cli_tasks import ME, die, word
from inspector import notes

PLAYER = HERE / "inspector/tour/play.js"


def show_notes(words: list[str]) -> None:
    print(notes.listed("--all" in words))


def finish_notes(words: list[str]) -> None:
    if not words or not all(one.isdecimal() for one in words):
        die(f"give the numbers of the notes that are fixed: {ME} --inspect done 3 4")
    try:
        for one in words:
            notes.mark_done(int(one))
    except (OSError, ValueError) as e:
        die(str(e))
    print(f"done: {', '.join(words)}")


def remove_sample(folder: Path) -> None:
    sys.path.insert(0, str(HERE / "test"))
    import portable

    for keys in folder.glob("*/gnupg"):
        portable.stop_gpg_agent(keys)
    shutil.rmtree(folder, ignore_errors=True)


def play_tour(words: list[str]) -> None:
    tour = Path(word(words, 0) or HERE / "inspector/tour/own-setup.js").absolute()
    if not PLAYER.is_file():
        die("a tour plays from a source copy of ai_sloth; this installed copy has the marking mode only")
    if not tour.is_file():
        die(f"no such tour: {tour}")
    need_window()
    sample = Path(tempfile.mkdtemp(prefix="sloth-tour-"))
    answer, said = sample / "report", sample / "said"
    env = {**os.environ, **dict.fromkeys(("TEMP", "TMP", "TMPDIR"), str(sample)), "AI_SLOTH_INSPECT_DIR": str(notes.folder()), "AI_SLOTH_TOUR": str(tour),
           "AI_SLOTH_TOUR_PARTS": ",".join(words[1:]), "AI_SLOTH_TOUR_REPORT": str(answer)}
    # A file, not a pipe: the sample's key agent outlives the window and would hold a pipe open.
    with said.open("w", encoding="utf-8") as log:
        code = subprocess.run([os.environ["AI_SLOTH_ELECTRON"], *sandbox_flags(), str(PLAYER)], env=env, check=False, stdout=log, stderr=log).returncode
    report = answer.read_text(encoding="utf-8") if answer.is_file() else ""
    problem = said.read_text(encoding="utf-8", errors="replace")[-2000:] if code else ""
    remove_sample(sample)
    print(f"{Path(report).read_text(encoding='utf-8')}\nThe report is saved: {report}" if report else "No answers were given, so there is no report.")
    if code and report:
        print(f"The window closed with code {code} after the report was saved.")
    elif code:
        die(f"the tour ended early (code {code}):\n{problem}")


WAYS = {"list": show_notes, "done": finish_notes, "tour": play_tour}


def inspect(words: list[str]) -> None:
    way = WAYS.get(word(words, 0))
    if way:
        way(words[1:])
    else:
        start(words, inspecting=True)
