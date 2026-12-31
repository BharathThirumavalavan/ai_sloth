import json
import os
from pathlib import Path

import additions
import yaana_link
import claude_folder
import settings
import skills
import steps
import system
from task_record import TaskRecord, die, skill_folder, stop_with

TOOLS = ("Bash", "Read", "Glob", "Grep", "WebFetch", "WebSearch", "Skill", "Agent", "TodoWrite", "ToolSearch",
         "ListAgents", "SendMessage")
NEEDS_A_CARD = ("Bash(git commit*)", "Bash(git push*)")
REFUSED_WITHOUT_THE_GUARD = ("Bash(gh pr create*)", "Bash(gh pr merge*)")
SECRET_FILES = ("**/.env", "**/.env.*", "**/*.env", "**/env.yml", "**/env.yaml", "**/env.json", "**/env.toml",
                "**/env.ini", "**/credentials/**", "**/*.pem", "**/*.key", "**/id_rsa*", "**/id_dsa*",
                "**/id_ecdsa*", "**/id_ed25519*", "**/*.p12", "**/*.pfx", "**/*.jks", "**/*.keystore", "**/.npmrc",
                "**/.netrc", "**/.pgpass", "**/*.tfvars", "**/kubeconfig", "**/.ssh/**", "**/.aws/**", "**/.gnupg/**")
ANSWERS_IN_CHAT_ONLY = ("SendMessage", "AskUserQuestion")
GUARDED_TOOLS = ("Bash|Read|Grep|Edit|Write|MultiEdit|NotebookEdit|mcp__notepad__use_secret|"
                 "mcp__notepad__open_terminal|PowerShell")
ACTIVITY_EVENTS = ("PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "SubagentStop", "SessionEnd")


def may_change_code(task: TaskRecord, name: str) -> bool:
    session = task.session(name)
    chosen = session.get("code")
    return bool(steps.find(session.get("step")).get("may_change_code")) if chosen is None else chosen


def user_settings(name: str) -> dict:
    path = Path(os.environ.get("CLAUDE_USER_SETTINGS") or Path.home() / ".claude/settings.json")
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError as e:
        die(f"{path} is not valid JSON ({settings.mistake_at(e)}; a comma before ] or }} is a common cause), so its "
            f"hooks and deny rules cannot be carried into {name}'s settings; nothing was started for {name}")


def our_hook(script: str, *args: str, **more: object) -> list[dict]:
    command = system.shell_command(system.script_command(skill_folder() / "scripts" / script, *args))
    shell = {"shell": "bash"} if system.WINDOWS else {}
    return [{"type": "command", "command": command, **more, **shell}]


def our_hooks(task: TaskRecord, name: str) -> dict:
    if not task.is_ai_sloth():
        return {"PreToolUse": []}
    group = str(task.folder)
    activity = our_hook("activity.py", "hook", group, name)
    gate = our_hook("cards.py", "gate", group, task.issue, str(skill_folder() / "scripts/group.sh"),
                    "build" if may_change_code(task, name) else "view")
    return {"PreToolUse": [{"matcher": GUARDED_TOOLS, "hooks": gate}, {"hooks": activity}],
            **{event: [{"hooks": activity}] for event in ACTIVITY_EVENTS},
            "SessionStart": [{"matcher": "compact", "hooks": activity}],
            "PermissionRequest": [{"hooks": our_hook("cards.py", "permission", group, name, timeout=60)}]}


def yaana_tools(task: TaskRecord, name: str) -> list[str]:
    return [f"mcp__{server}" for server in yaana_link.servers(task.session_folder(name))] if task.is_ai_sloth() else []


def allowed(task: TaskRecord, name: str, parts: dict) -> list[str]:
    group = task.folder
    editable = [f"{task.session_folder('coordinator')}/**", f"{group}/docs/handoffs/{name}.md", f"{group}/reports/**",
                f"{group}/notes/**"]
    return [*TOOLS, *(f"mcp__{tool}" for tool in parts["connections"]["tools"]),
            *(["mcp__notepad"] if task.is_ai_sloth() else []),
            *yaana_tools(task, name),
            *(f"Edit({system.rule_path(path)})" for path in editable), *parts["allow"]]


def denied(task: TaskRecord, parts: dict, user: dict) -> list[str]:
    with stop_with("the rules under Never allow could not be read (said above); nothing was started"):
        never = additions.never(task.folder) if task.is_ai_sloth() else []
    secrets = [f"{tool}({path})" for path in SECRET_FILES for tool in ("Read", "Edit")] if task.is_ai_sloth() else []
    unguarded = () if task.is_ai_sloth() else REFUSED_WITHOUT_THE_GUARD
    return list(dict.fromkeys([*NEEDS_A_CARD, *unguarded, *secrets, *ANSWERS_IN_CHAT_ONLY, *never, *parts["deny"],
                               *((user.get("permissions") or {}).get("deny") or [])]))


def session_settings(task: TaskRecord, name: str, parts: dict) -> str:
    user, off = {}, {}
    own_folder = claude_folder.folder_of(task.read())
    if task.is_ai_sloth():
        user = {} if own_folder else user_settings(name)
        with stop_with(f"the skills to turn off for {name} could not be worked out (said above)"):
            off = skills.overrides(task.folder, name)
    hooks = our_hooks(task, name)
    for added in (parts["hooks"], user.get("hooks") or {}):
        for event, entries in added.items():
            hooks[event] = [*hooks.get(event, []), *entries]
    out = {"permissions": {"allow": allowed(task, name, parts), "deny": denied(task, parts, user),
                           "additionalDirectories": [str(task.folder)]},
           "hooks": hooks, **({"skillOverrides": off} if off else {}),
           **({"claudeMdExcludes": claude_folder.personal_instructions()} if own_folder else {})}
    return json.dumps(out, separators=(",", ":"), ensure_ascii=False)
