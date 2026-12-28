import os
import re
import shutil
import subprocess
from pathlib import Path

import settings
import system
from task_record import die, stop_with

SETTING_LINE = re.compile(r"(?:export\s+)?([A-Z_][A-Z0-9_]*)=(.*)")
PROXY_SETTING = re.compile(r"ANTHROPIC_.*|DISABLE_.*|CLAUDE_CODE_USE_.*|API_TIMEOUT_MS")
SHIM_TARGET = re.compile(r'"%dp0%\\([^"]+)"\s+%\*')


def session_command() -> str:
    try:
        return settings.session_command(settings.config()["session_command"])
    except settings.Wrong as e:
        raise SystemExit(f"settings: {e}") from e


def shim_words(shim: Path) -> list[str]:
    # cmd.exe splits a session's arguments at quotes, bars and new lines, so npm's .cmd file is looked through.
    found = SHIM_TARGET.search(shim.read_text(encoding="utf-8", errors="replace"))
    if not found:
        return ["cmd", "/c", str(shim)]
    target = shim.parent / found[1].replace("\\", "/")
    return [shutil.which("node") or "node", str(target)] if target.suffix == ".js" else [str(target)]


def claude_words() -> list[str]:
    if not system.WINDOWS:
        return ["claude"]
    program = shutil.which("claude")
    if not program:
        die("Claude Code (the claude program) is not on PATH; nothing was started.")
    return shim_words(Path(program)) if program.lower().endswith((".cmd", ".bat")) else [program]


def version_of(program: Path) -> list[int]:
    return [int(n) for n in re.findall(r"\d+", program.parents[1].name)]


def find_ccs() -> str:
    if found := shutil.which("ccs"):
        return found
    installed = sorted((Path.home() / ".nvm/versions/node").glob("*/bin/ccs"), key=version_of)
    if not installed or not os.access(installed[-1], os.X_OK):
        die('"Sessions start with" (Settings, Tasks) is ccs claude, but ccs is not on PATH or in ~/.nvm; '
            "nothing was started.")
    return str(installed[-1])


def unquoted(value: str) -> str:
    return value[1:-1] if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'" else value


def uses_proxy() -> bool:
    return session_command() != "claude"


def proxy_settings() -> dict[str, str]:
    if not uses_proxy():
        return {}
    ccs = find_ccs()
    path = os.pathsep.join([str(Path(ccs).parent), os.environ["PATH"]])
    with stop_with('"Sessions start with" is ccs claude, but ccs could not be run; nothing was started.'):
        done = subprocess.run([ccs, "env", "claude", "--format", "raw", "--shell", "bash"], check=False,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8",
                              env={**os.environ, "PATH": path})
    if done.returncode:
        die('"Sessions start with" is ccs claude, but ccs could not give its proxy settings (ccs env claude); '
            "nothing was started.")
    lines = [m for line in done.stdout.splitlines() if (m := SETTING_LINE.fullmatch(line))]
    found = {m[1]: unquoted(m[2]) for m in lines if PROXY_SETTING.fullmatch(m[1])}
    if not found.get("ANTHROPIC_BASE_URL"):
        die('"Sessions start with" is ccs claude, but ccs gave no proxy address; nothing was started.')
    return found
