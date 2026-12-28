import json
import os
import subprocess
from pathlib import Path

import claude_folder
import claude_program
import settings
import system

TERMINAL = "run-claude-sign-in"


def account_get(task: str, g: Path) -> dict:
    folder = claude_folder.own_folder()
    answer = {"ok": True, "folder": settings.tilde(folder), "proxy": claude_program.uses_proxy()}
    if answer["proxy"]:
        return answer
    folder.mkdir(parents=True, exist_ok=True)
    try:
        return {**answer, **claude_folder.account(folder)}
    except (OSError, ValueError, SystemExit) as e:
        return {"ok": False, "status": f"The account could not be read: {e}"}


def in_terminal(task: str, folder: Path, words: list[str], tab: str) -> tuple[bool, str]:
    terminal, name = system.terminal_command(), f"{task}-{tab}"
    subprocess.run([*terminal, "rm", name], capture_output=True, check=False, timeout=30)
    done = subprocess.run([*terminal, "run", "--bg", "--no-parent", "--name", name, "--label", f"shell={task}",
                           "--cwd", str(folder), *words],
                          capture_output=True, encoding="utf-8", errors="replace", check=False, timeout=30,
                          env={**os.environ, **claude_folder.environment(folder)})
    return done.returncode == 0, (done.stderr or done.stdout).strip()


def sign_in(task: str) -> dict:
    folder = claude_folder.own_folder()
    folder.mkdir(parents=True, exist_ok=True)
    ok, said = in_terminal(task, folder, [*claude_program.claude_words(), *claude_folder.SIGN_IN], TERMINAL)
    return {"ok": ok, "terminal": TERMINAL, "status": "Finish signing in: your browser opens, and the terminal below shows the link."
            if ok else f"The sign-in did not open: {said}"}


def sign_out() -> dict:
    done = subprocess.run([*claude_program.claude_words(), *claude_folder.SIGN_OUT], capture_output=True,
                          encoding="utf-8", errors="replace", check=False, timeout=30, stdin=subprocess.DEVNULL,
                          env={**os.environ, **claude_folder.environment(claude_folder.own_folder())})
    if done.returncode:
        return {"ok": False, "status": f"Not signed out: {(done.stderr or done.stdout).strip()[:200]}"}
    return {"ok": True, "status": "Signed out of ai_sloth's account. The Claude you open yourself is still signed in."}


def trust(g: Path, folder: str) -> dict:
    record = json.loads((Path(g) / "group.json").read_text(encoding="utf-8"))
    working = folder or record["cwd"]["coordinator"]
    claude_folder.trust(claude_folder.folder_of(record) or claude_folder.own_folder(), Path(working))
    return {"ok": True, "status": f"Claude may work in {working}."}


def account_do(task: str, g: Path, action: str = "", folder: str = "") -> dict:
    if action not in ("sign_in", "sign_out", "trust"):
        return {"ok": False, "status": "The account can be signed in or signed out."}
    try:
        if action == "trust":
            return trust(g, folder)
        return sign_in(task) if action == "sign_in" else sign_out()
    except (OSError, ValueError, subprocess.TimeoutExpired, SystemExit) as e:
        return {"ok": False, "status": f"Claude Code did not answer: {e}"}


COMMANDS = {"account_get": account_get, "account_do": account_do}
