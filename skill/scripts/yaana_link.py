import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import disk
import settings
import system
from settings import Wrong

LONGEST_WAIT = 5
LONGEST_TEXT = 20_000
NOT_INSTALLED = "Yaana is not installed on this computer. Set it up, then turn it on here."
SHOW_ITS_USE = """
When one of the points learned about the user changes what you do, and they did not ask for it in this message, say so
in one line of your message: `Yaana: <what you do>, because <the point, in plain words>`. Name only points listed
above, only where they fit, and leave the line out otherwise.
"""


def home() -> Path:
    return Path(os.environ.get("YAANA_HOME") or Path.home() / ".yaana").expanduser()


def problem_file() -> Path:
    return settings.CONFIG.parent / "yaana-problem.txt"


def command() -> list[str]:
    try:
        said = json.loads((home() / "app.json").read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise Wrong(NOT_INSTALLED) from e
    except (OSError, ValueError, RecursionError) as e:
        raise Wrong("Yaana's app.json cannot be read. Run Yaana's setup again.") from e
    words = said.get("command") if isinstance(said, dict) else None
    if not isinstance(words, list) or not words or not all(isinstance(w, str) and w and "\0" not in w for w in words):
        raise Wrong("Yaana's app.json does not say how to start it. Run Yaana's setup again.")
    if not shutil.which(words[0]) or any(Path(w).is_absolute() and not Path(w).exists() for w in words[1:]):
        raise Wrong("Yaana is not where it was set up. Run Yaana's setup again.")
    return words


def program_file() -> Path | None:
    try:
        return next((Path(w).resolve() for w in reversed(command()) if Path(w).is_absolute()), None)
    except (Wrong, OSError):
        return None


def is_on() -> bool:
    return settings.config().get("yaana") is True


def last_problem() -> str | None:
    try:
        return problem_file().read_text(encoding="utf-8").strip() or None
    except FileNotFoundError:
        return None


def status() -> dict:
    out = {"found": False, "on": False, "problem": None}
    try:
        out["on"] = is_on()
        command()
        return {**out, "found": True, "problem": last_problem() if out["on"] else None}
    except (Wrong, OSError, ValueError, RecursionError) as e:
        return {**out, "problem": str(e)}


def ask_context(folder: str) -> str:
    with tempfile.TemporaryFile() as out:
        try:
            asked = subprocess.Popen([*command(), "context", "--folder", str(folder)], stdin=subprocess.DEVNULL,
                                     stdout=out, stderr=subprocess.DEVNULL, **system.detached())
        except OSError as e:
            raise Wrong(f"Yaana could not be started: {e}") from e
        try:
            code = asked.wait(LONGEST_WAIT)
        except subprocess.TimeoutExpired as e:
            system.stop_tree(asked)
            raise Wrong(f"Yaana did not answer within {LONGEST_WAIT} seconds.") from e
        if code:
            raise Wrong(f"Yaana stopped with an error (exit {code}).")
        out.seek(0)
        return read_context(out.read())


def read_context(answer: bytes) -> str:
    try:
        text = json.loads(answer.decode("utf-8"))["text"]
    except (ValueError, KeyError, TypeError, RecursionError) as e:
        raise Wrong("Yaana answered with something ai_sloth cannot read.") from e
    if not isinstance(text, str) or len(text) > LONGEST_TEXT:
        raise Wrong("Yaana answered with something ai_sloth cannot read.")
    return text.strip()


def keep_problem(problem: str) -> None:
    try:
        disk.save(problem_file(), problem)
    except OSError as e:
        print(f"Yaana's state could not be saved: {e}", file=sys.stderr)


def try_context(folder: str) -> tuple[str, str]:
    try:
        text, problem = ask_context(folder), ""
    except (Wrong, OSError) as e:
        text, problem = "", str(e)
    keep_problem(problem)
    return text, problem


def prompt_part(folder: str) -> str:
    if not status()["on"]:
        return ""
    text, problem = try_context(folder)
    if problem:
        print(f"{problem} The session starts without it.", file=sys.stderr)
    return f"\n{text}\n{SHOW_ITS_USE}" if text else ""


def servers(folder: str) -> dict[str, dict]:
    now = status()
    if not now["on"] or now["problem"]:
        return {}
    program, *words = command()
    env = {name: os.environ[name] for name in ("YAANA_HOME",) if os.environ.get(name)}
    return {"yaana": {"command": program, "args": [*words, "mcp", "--folder", str(folder), "--no-instructions"],
                      "env": {**env, **({"PYTHONUTF8": "1"} if system.WINDOWS else {})}}}


def switch(on: bool) -> str:
    if type(on) is not bool:
        raise Wrong("Yaana is turned on or off")
    if on:
        command()
    own = settings.own_file()
    own["yaana"] = on
    settings.write(own)
    problem = try_context(str(home()))[1] if on else ""
    if problem:
        return f"Yaana is on, but it does not work yet: {problem}"
    return "Yaana is on for sessions you start next." if on else "Yaana is off for sessions you start next."
