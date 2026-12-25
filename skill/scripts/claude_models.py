import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path

import claude_folder
import disk
import settings
import system
from model_checks import check_command

FAMILIES = ("fable", "opus", "sonnet", "haiku")
FULL_NAME = re.compile(r"claude-[a-z0-9-]{1,60}(\[1m\])?")
ASK = json.dumps({"type": "control_request", "request_id": "models", "request": {"subtype": "initialize"}}) + "\n"
FRESH_SECONDS = 24 * 3600


def is_model(name: object) -> bool:
    return isinstance(name, str) and (name in FAMILIES or bool(FULL_NAME.fullmatch(name)))


def kept_file() -> Path:
    return settings.CONFIG.parent / "claude-models.json"


def program_mark() -> str:
    program = shutil.which("claude")
    return f"{program}|{Path(program).stat().st_mtime_ns}" if program else ""


def kept() -> dict:
    try:
        found = json.loads(kept_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        found = {}
    models = found.get("models") or []
    return {"models": models, "fresh": bool(models) and found.get("program") == program_mark() and time.time() - found.get("at", 0) < FRESH_SECONDS}


def models_in(said: str) -> list[dict]:
    for line in said.splitlines():
        try:
            listed = json.loads(line)["response"]["response"]["models"]
        except (ValueError, KeyError, TypeError):
            continue
        return [{"id": m["value"], "name": m.get("displayName") or m["value"], "older": bool(m.get("overflow"))}
                for m in listed if is_model(m.get("value"))]
    return []


def ask_claude(folder: Path | None) -> list[dict]:
    command = check_command()
    if not command:
        return []
    asked = [*command, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config",
             "--no-session-persistence", "--setting-sources", "", "--tools", ""]
    try:
        done = subprocess.run(asked, input=ASK, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8", errors="replace",
                              timeout=20, env={**os.environ, **claude_folder.environment(folder)}, check=False, **system.detached())
    except (OSError, subprocess.TimeoutExpired):
        return []
    return models_in(done.stdout)


def refresh(folder: Path | None) -> dict:
    models = ask_claude(folder)
    if not models:
        return kept()
    kept_file().parent.mkdir(parents=True, exist_ok=True)
    disk.save(kept_file(), json.dumps({"program": program_mark(), "at": time.time(), "models": models}, indent=2) + "\n")
    return {"models": models, "fresh": True}
