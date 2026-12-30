import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import activity
import additions
import yaana_link
import claude_folder
import server_launch
import settings
import skills
import steps
import system
import work_mode
from claude_program import claude_words, proxy_settings, uses_proxy
from session_permissions import may_change_code, session_settings
from session_prompt import build_prompt, first_message
from task_record import TaskRecord, die, skill_folder, stop_with

PARENT_SESSION = ("CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_ENTRYPOINT",
                  "CLAUDE_CODE_EXECPATH", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
                  "CLAUDE_CODE_SESSION_ATTENDED", "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_PID", "CLAUDE_EFFORT")
PARENT_ADDRESS = ("ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN")


def preset_parts(task: TaskRecord) -> dict:
    try:
        return settings.parts(task.folder)
    except settings.Wrong as e:
        print(f"settings: {e}", file=sys.stderr)
        die(f"the preset of {task.issue} cannot be used (said above); nothing was started")


def harness_tools(task: TaskRecord, name: str) -> str:
    with stop_with(f"the tools of {name}'s session type could not be read (said above); {name} was not started"):
        tools = steps.harness_tools(steps.find(task.session(name).get("step")))
        code = ("Edit", "Write") if may_change_code(task, name) else ()
        return ",".join([*tools, *(tool for tool in code if tool not in tools)])


def ai_sloth_words(task: TaskRecord, name: str) -> list[str]:
    if not task.is_ai_sloth():
        return []
    with stop_with(f"the skills folder could not be read (said above); {name} was not started"):
        folders = [*skills.plugins(), *additions.plugins(task.folder), skill_folder() / "plugin"]
    own = task.folder / "prompts" / f"user-skills-{name}"
    folders += [own] if own.is_dir() else []
    return ["--setting-sources", "project,local", *(word for f in folders for word in ("--plugin-dir", str(f))),
            "--chrome", "--tools", harness_tools(task, name)]


def keep_model(task: TaskRecord, name: str, model: str, effort: str) -> None:
    task.change(lambda record: record.setdefault("models", {}).update({name: {"model": model, "effort": effort}}))


def start_words(task: TaskRecord, name: str, session_id: str) -> list[str]:
    model, effort = (os.environ.get(f"CLAUDE_GROUP_{part}_{name.upper()}") for part in ("MODEL", "EFFORT"))
    if not has_history(task, session_id):
        session = task.session(name)
        model, effort = model or session.get("model") or "sonnet", effort or session.get("effort") or "medium"
        keep_model(task, name, model, effort)
        return ["--session-id", session_id, "--model", model, "--effort", effort]
    words = ["--resume", session_id]
    if model or effort:
        kept = (task.read().get("models") or {}).get(name) or {}
        model, effort = model or kept.get("model") or "", effort or kept.get("effort") or ""
        words += [*(["--model", model] if model else []), *(["--effort", effort] if effort else [])]
        keep_model(task, name, model, effort)
    return words


def has_history(task: TaskRecord, session_id: str) -> bool:
    projects = claude_folder.projects_folder(claude_folder.folder_of(task.read()))
    return any(projects.glob(f"*/{session_id}.jsonl"))


def check_signed_in(task: TaskRecord) -> None:
    folder = claude_folder.folder_of(task.read())
    if not folder or uses_proxy():
        return
    folder.mkdir(parents=True, exist_ok=True)
    with stop_with("ai_sloth's Claude account could not be checked (said above); nothing was started"):
        signed_in = claude_folder.account(folder)["signed_in"]
    if not signed_in:
        die(claude_folder.SIGNED_OUT)


def check_trusted(task: TaskRecord, working: str) -> None:
    folder = claude_folder.folder_of(task.read())
    if not folder or uses_proxy():
        return
    with stop_with("the folders Claude may work in could not be read (said above); nothing was started"):
        trusted = claude_folder.is_trusted(folder, Path(working))
    if not trusted:
        die(f"{claude_folder.UNTRUSTED}{working}")


def ready_own_folder(task: TaskRecord, name: str) -> None:
    folder = claude_folder.folder_of(task.read())
    if not folder:
        return
    with stop_with(f"ai_sloth's own Claude folder could not be made ready (said above); {name} was not started"):
        claude_folder.prepare(folder, task.session_folder(name))


def tool_server_words(task: TaskRecord, name: str, parts: dict) -> list[str]:
    with stop_with(f"the added tool servers could not be read (said above); {name} was not started"):
        added = additions.servers(task.folder, task.session(name).get("step"))
    servers = {**added, **(parts["mcp"].get("mcpServers") or {})}
    for key, server in servers.items():
        if lost := server_launch.missing(server, task.folder):
            print(f"{key} will not work in {name}: {', '.join(lost)} is not saved in Secrets", file=sys.stderr)
    if task.is_ai_sloth():
        scripts = skill_folder() / "scripts"
        args = [str(scripts / "notepad_mcp.py"), str(scripts / "group.sh"), task.issue, name]
        env = {"SHARED_SPACE_ROOT": str(task.folder.parent), **({"PYTHONUTF8": "1"} if system.WINDOWS else {})}
        servers = {key: server_launch.through_launcher(server, task.folder) for key, server in servers.items()}
        servers |= yaana_link.servers(task.session_folder(name))
        servers["notepad"] = {"command": os.environ["AI_SLOTH_PY"], "args": args, "env": env}
    if not servers:
        return []
    path = task.folder / "prompts" / f"mcp-{name}.json"
    path.write_text(json.dumps({"mcpServers": servers}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8",
                    newline="\n")
    return ["--mcp-config", str(path)]


def session_environment(task: TaskRecord, proxy: dict[str, str]) -> dict[str, str]:
    dropped = PARENT_SESSION + (PARENT_ADDRESS if os.environ.get("CLAUDECODE") else ())
    own = claude_folder.environment(claude_folder.folder_of(task.read()))
    env = {k: v for k, v in os.environ.items() if k not in dropped} | proxy | own
    if task.is_ai_sloth():
        env["MCP_TOOL_TIMEOUT"] = "86400000"
    if system.WINDOWS:
        # The guard reads bash commands only.
        env["CLAUDE_CODE_USE_POWERSHELL_TOOL"] = "0"
    return env


# A session that was killed, or lost with the computer, sends no SessionEnd: what it ran is closed here.
def close_background_work(task: TaskRecord, name: str) -> None:
    try:
        activity.close_agents(task.folder, name)
    except (OSError, ValueError, sqlite3.Error) as e:
        print(f"the background work of {name} could not be closed: {e}", file=sys.stderr)


def launch(task: TaskRecord, name: str, message: str) -> None:
    parts = preset_parts(task)
    session_id = (task.read().get("sessions") or {}).get(name)
    if not session_id:
        die(f"{name} has no session id in group.json; it was not started")
    proxy = proxy_settings()
    ready_own_folder(task, name)
    # The task's mode is settled before its session can change where the repository comes from.
    work_mode.overview(task.folder)
    words = [*claude_words(), "--name", f"{name}-{task.issue}",
             # Without snapshot off, a resumed session keeps the rules it first started with.
             "--append-system-prompt-file", str(build_prompt(task, name, parts)), "--system-prompt-snapshot", "off",
             *ai_sloth_words(task, name),
             *start_words(task, name, session_id), *tool_server_words(task, name, parts),
             "--permission-mode", "default", "--settings", session_settings(task, name, parts),
             message if has_history(task, session_id) else first_message(task, name)]
    where = ["--name", f"{task.issue}-{name}", "--label", f"group={task.issue}", "--label", f"role={name}",
             "--cwd", task.session_folder(name)]
    close_background_work(task, name)
    with stop_with(f"{name} could not be started."):
        done = subprocess.run([*system.terminal_command(), "run", "--bg", "--no-parent", *where, *words],
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, encoding="utf-8", errors="replace",
                              env=session_environment(task, proxy), check=False)
    if done.returncode:
        die(f"{name} could not be started. {' '.join(done.stderr.split())[-400:]}".strip())
