import json
import os
import subprocess
import sys
from pathlib import Path

import settings
import skills
import steps
import system
from claude_program import claude_words, proxy_settings
from session_permissions import may_change_code, session_settings
from session_prompt import build_prompt, first_message
from task_record import TaskRecord, die, skill_folder, stop_with

PARENT_SESSION = ("CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_ENTRYPOINT",
                  "CLAUDE_CODE_EXECPATH", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
                  "CLAUDE_CODE_SESSION_ATTENDED", "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_PID", "CLAUDE_EFFORT")
PARENT_ADDRESS = ("ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN")


def preset_parts(task: TaskRecord) -> dict:
    try:
        return settings.with_imported(settings.parts(task.folder))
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
        folders = [*skills.plugins(), skill_folder() / "plugin"]
    own = task.folder / "prompts" / f"user-skills-{name}"
    folders += [own] if own.is_dir() else []
    return ["--setting-sources", "project,local", *(word for f in folders for word in ("--plugin-dir", str(f))),
            "--tools", harness_tools(task, name)]


def keep_model(task: TaskRecord, name: str, model: str, effort: str) -> None:
    task.change(lambda record: record.setdefault("models", {}).update({name: {"model": model, "effort": effort}}))


def start_words(task: TaskRecord, name: str, session_id: str) -> list[str]:
    model, effort = (os.environ.get(f"CLAUDE_GROUP_{part}_{name.upper()}") for part in ("MODEL", "EFFORT"))
    if not has_history(session_id):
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


def has_history(session_id: str) -> bool:
    projects = Path(os.environ.get("CLAUDE_PROJECTS") or Path.home() / ".claude/projects")
    return any(projects.glob(f"*/{session_id}.jsonl"))


def tool_server_words(task: TaskRecord, name: str, parts: dict) -> list[str]:
    servers = dict(parts["mcp"].get("mcpServers") or {})
    if task.is_ai_sloth():
        scripts = skill_folder() / "scripts"
        args = [str(scripts / "notepad_mcp.py"), str(scripts / "group.sh"), task.issue, name]
        env = {"SHARED_SPACE_ROOT": str(task.folder.parent), **({"PYTHONUTF8": "1"} if system.WINDOWS else {})}
        servers["notepad"] = {"command": os.environ["AI_SLOTH_PY"], "args": args, "env": env}
    if not servers:
        return []
    path = task.folder / "prompts" / f"mcp-{name}.json"
    path.write_text(json.dumps({"mcpServers": servers}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8",
                    newline="\n")
    return ["--mcp-config", str(path)]


def session_environment(task: TaskRecord, proxy: dict[str, str]) -> dict[str, str]:
    dropped = PARENT_SESSION + (PARENT_ADDRESS if os.environ.get("CLAUDECODE") else ())
    env = {k: v for k, v in os.environ.items() if k not in dropped} | proxy
    if task.is_ai_sloth():
        env["MCP_TOOL_TIMEOUT"] = "86400000"
    if system.WINDOWS:
        # The guard reads bash commands only.
        env["CLAUDE_CODE_USE_POWERSHELL_TOOL"] = "0"
    return env


def launch(task: TaskRecord, name: str, message: str) -> None:
    parts = preset_parts(task)
    session_id = (task.read().get("sessions") or {}).get(name)
    if not session_id:
        die(f"{name} has no session id in group.json; it was not started")
    proxy = proxy_settings()
    words = [*claude_words(), "--name", f"{name}-{task.issue}",
             "--append-system-prompt-file", str(build_prompt(task, name, parts)), *ai_sloth_words(task, name),
             *start_words(task, name, session_id), *tool_server_words(task, name, parts),
             "--permission-mode", "default", "--settings", session_settings(task, name, parts),
             message if has_history(session_id) else first_message(task, name)]
    where = ["--name", f"{task.issue}-{name}", "--label", f"group={task.issue}", "--label", f"role={name}",
             "--cwd", task.session_folder(name)]
    with stop_with(f"{name} could not be started."):
        done = subprocess.run([*system.terminal_command(), "run", "--bg", "--no-parent", *where, *words],
                              stdout=subprocess.DEVNULL, env=session_environment(task, proxy), check=False)
    if done.returncode:
        die(f"{name} could not be started.")
