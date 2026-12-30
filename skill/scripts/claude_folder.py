import json
import os
import subprocess
from pathlib import Path

import claude_program
import disk
import settings
import skills

RECORD_KEY = "claude_folder"
WELCOME_SCREENS = ("hasCompletedOnboarding", "hasCompletedClaudeInChromeOnboarding")
SIGN_IN = ("auth", "login")
SIGN_OUT = ("auth", "logout")
SIGNED_OUT = ("ai_sloth is not signed in to Claude, so no session was started. ai_sloth has its own account, separate "
              "from the Claude you open yourself: sign in once under Settings, Connections.")


UNTRUSTED = "Claude has not had your yes to work in this folder, so no session was started: "


def own_folder() -> Path:
    settings.own_folder()
    return settings.CONFIG.parent.absolute() / "claude"


def folder_of(record: dict) -> Path | None:
    return Path(record[RECORD_KEY]) if record.get(RECORD_KEY) else None


def environment(folder: Path | None) -> dict[str, str]:
    return {"CLAUDE_CONFIG_DIR": str(folder), "ENABLE_CLAUDEAI_MCP_SERVERS": "false"} if folder else {}


def projects_folder(folder: Path | None) -> Path:
    if folder:
        return folder / "projects"
    return Path(os.environ.get("CLAUDE_PROJECTS") or Path.home() / ".claude/projects")


def personal_instructions() -> list[str]:
    return [(Path.home() / ".claude" / name).as_posix() for name in ("CLAUDE.md", "rules/**")]


def read_state(state_file: Path) -> dict:
    return json.loads(state_file.read_text(encoding="utf-8")) if state_file.is_file() else {}


def trusted_in(state_file: Path, working_folder: Path) -> bool:
    projects = read_state(state_file).get("projects") or {}
    return any((projects.get(folder.as_posix()) or {}).get("hasTrustDialogAccepted") is True
               for folder in (working_folder, *working_folder.parents))


def is_trusted(folder: Path, working_folder: Path) -> bool:
    return trusted_in(folder / ".claude.json", working_folder) or trusted_in(skills.claude_state_file(), working_folder)


def trust(folder: Path, working_folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    state_file = folder / ".claude.json"
    with disk.locked(folder / ".ai_sloth.lock"):
        state = read_state(state_file)
        state.setdefault("projects", {}).setdefault(working_folder.as_posix(), {})["hasTrustDialogAccepted"] = True
        disk.save(state_file, json.dumps(state, indent=2, ensure_ascii=False) + "\n")


def prepare(folder: Path, working_folder: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    state_file = folder / ".claude.json"
    trusted = trusted_in(skills.claude_state_file(), Path(working_folder))
    with disk.locked(folder / ".ai_sloth.lock"):
        state = read_state(state_file)
        projects = state.get("projects") or {}
        project = projects.get(Path(working_folder).as_posix()) or {}
        # A session can add these with "claude mcp add"; only what the user added in ai_sloth may load.
        unasked = [known.pop("mcpServers") for known in projects.values() if known.get("mcpServers")]
        welcomed = all(state.get(screen) for screen in WELCOME_SCREENS)
        if welcomed and (project.get("hasTrustDialogAccepted") or not trusted) and not unasked:
            return
        state.update(dict.fromkeys(WELCOME_SCREENS, True))
        if trusted:
            state.setdefault("projects", {})[Path(working_folder).as_posix()] = {**project, "hasTrustDialogAccepted": True}
        disk.save(state_file, json.dumps(state, indent=2, ensure_ascii=False) + "\n")


def account(folder: Path) -> dict:
    try:
        asked = subprocess.run([*claude_program.claude_words(), "auth", "status"], capture_output=True,
                               encoding="utf-8", errors="replace", check=False, timeout=30, stdin=subprocess.DEVNULL,
                               env={**os.environ, **environment(folder)})
    except subprocess.TimeoutExpired as e:
        raise ValueError("Claude Code did not say who is signed in within 30 seconds.") from e
    try:
        said = json.loads(asked.stdout)
    except ValueError as e:
        raise ValueError(f"Claude Code did not say who is signed in: {(asked.stderr or asked.stdout).strip()[:200]}") from e
    return {"signed_in": said.get("loggedIn") is True, "email": said.get("email") or "",
            "plan": said.get("subscriptionType") or ""}
