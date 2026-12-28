import os
import re
import subprocess
from pathlib import Path

import additions
import yaana_link
import rules
import session_tools
import steps
import system
import where_we_are
import window
import work_mode
from session_permissions import may_change_code
from task_record import TaskRecord, die, skill_folder, stop_with


def role_text(name: str, **values: str) -> str:
    text = (skill_folder() / "roles" / name).read_text(encoding="utf-8")
    return re.sub(r"\{(\w+)\}", lambda m: values.get(m[1], m[0]), text)


def paths_in_prompt(task: TaskRecord, name: str) -> dict[str, str]:
    return {"session": name, "issue": task.issue, "group": system.shell_path(task.folder),
            "helper": system.shell_command([str(skill_folder() / "scripts/group.sh")]),
            "folder": system.shell_path(task.session_folder(name))}


def guideline_names(step_id: str) -> str:
    try:
        return ", ".join(p["name"] for p in rules.for_step(step_id)) or "none"
    except (OSError, ValueError):
        return "none (they could not be read)"


def environment(task: TaskRecord, name: str) -> str:
    return role_text("environment.md", **paths_in_prompt(task, name), sessions=", ".join(task.sessions()),
                     terminal=system.shell_command([os.environ["HC"]]),
                     guidelines=guideline_names(task.session(name)["step"])) + "\n"


def command_help() -> str:
    chosen = os.environ.get("AI_SLOTH_BIN")
    script = Path(os.environ["AI_SLOTH_DESKTOP"]) / "cli.py"
    try:
        return subprocess.run([*([chosen] if chosen else system.script_command(script)), "help"], capture_output=True,
                              encoding="utf-8", errors="replace", check=False).stdout
    except OSError as e:
        return f"(the list could not be read: {e})\n"


def window_part(task: TaskRecord, name: str) -> str:
    paths = paths_in_prompt(task, name)
    secrets = role_text("secrets.md", **paths, task=task.issue.removeprefix("sloth-"))
    return f"\n{window.guide(task.issue, name, paths['folder'])}\n{secrets}\n```\n{command_help()}```\n"


def session_rules() -> str:
    try:
        text = next((rules.text_of(p) for p in rules.notepads() if p["name"] == "Session rules"), "")
    except (OSError, ValueError):
        return ""
    body = re.sub(r"\A# .*", "", text).strip("\n")
    return ("\n## Session rules (the user's guideline of that name, in full; they bind you in every task)\n\n"
            f"{body}\n") if text else ""


def session_part(task: TaskRecord, name: str) -> str:
    text = "\n" + role_text("session.md", **paths_in_prompt(task, name), label=str(task.session(name).get("label")))
    if opening(task.session(name)):
        text = text.partition("\n## Your goal first")[0] + "\n- This type has no Goal card: what the user asks for in the chat is your goal.\n"
    if not may_change_code(task, name):
        return text + ("- You never change the project's code: the guard refuses it. What you find goes in documents, "
                       "notes and your handoff.\n")
    return f"{text}\n{role_text('solo.md')}" + (
        f"- Your plan draft is notes/plan-{name}.md, and you add by:{name} after it, so the card's answer comes back "
        f"to you:\n  `group.sh plan {task.issue} notes/plan-{name}.md by:{name}`.\n")


def build_prompt(task: TaskRecord, name: str, parts: dict) -> Path:
    step_id = task.session(name).get("step")
    if not step_id:
        die(f"{name} has no session type, so it cannot start; start a new session from + in Sessions")
    ours = task.is_ai_sloth()
    text = environment(task, name) if ours else ""
    with stop_with(f"session type {step_id} cannot be used (said above); {name} was not started"):
        text += steps.prompt(steps.find(step_id))
    with stop_with(f"the word list for {name} could not be read (said above); {name} was not started"):
        text += session_tools.words_for_prompt(task.folder, name)
    with stop_with(f"the goal, decisions and parked items for {name} could not be read (said above); {name} was not started"):
        text += where_we_are.for_prompt(task.folder, name) if ours else ""
    approvals = parts["roles"].get("approvals")
    text += "\n" + (Path(approvals).read_text(encoding="utf-8") if approvals else role_text("approvals.md"))
    text += "\n" + role_text("writing.md") + (window_part(task, name) if ours else "")
    text += "".join("\n" + Path(section).read_text(encoding="utf-8") for section in parts["sections"])
    with stop_with(f"the instructions you added could not be read (said above); {name} was not started"):
        text += session_rules() + additions.instructions(task.folder) if ours else ""
    with stop_with(f"the type of {name} cannot be read (said above); {name} was not started"):
        text += session_part(task, name)
    text += yaana_link.prompt_part(task.session_folder(name)) if ours else ""
    path = task.folder / "prompts" / f"{name}.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    return path


def opening(session: dict) -> str:
    return str(steps.find(session.get("step")).get("opens_with") or "")


def what_to_do_first(session: dict) -> str:
    if words := opening(session):
        brought = [f"Read this file in full first; the user brought it: {session['after']}"] if session.get("after") else []
        asked = [f"Then start on what the user started this session for: {session['goal']}"] if session.get("goal") else []
        return "\n".join([*brought, words, *asked])
    if session.get("after"):
        return (f"Read this file in full first; it is what the user brought into this session: {session['after']}\n"
                "Then propose the goal from it (see Your goal first).")
    if session.get("goal"):
        return (f"The user started this session for: {session['goal']}\n"
                "Propose the goal from it (see Your goal first).")
    return "Wait for the user's goal from the Goal card (see Your goal first)."


def first_message(task: TaskRecord, name: str) -> str:
    session, paths = task.session(name), paths_in_prompt(task, name)
    return (f"You are {name}, the {session.get('label')} session of task {task.issue}. Your type and how you work are "
            f"in your system prompt; follow them.\nGroup folder: {paths['group']}\nWorking folder: {paths['folder']}\n"
            f"Helper: {paths['helper']}\nYour handoff file: {system.shell_path(session['handoff'])}\n"
            f"{work_mode.message_line(task.folder)}\n\n"
            f"{what_to_do_first(session)}")
