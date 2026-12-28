import itertools
import sqlite3
import sys
import uuid
from pathlib import Path

import activity
import disk
import steps
import system
import user_skills
from claude_models import is_model
from launch_session import check_signed_in, check_trusted, launch, preset_parts
from session_names import free_name, pick_name
from session_prompt import build_prompt
from session_terminal import end_terminal, remove_terminal, tell_terminal
from task_record import TaskRecord, die, skill_folder, stop_with

USE = ('group.sh helper <issue> new <fable|opus|sonnet|haiku, or a full model name> <low|medium|high|xhigh|max> <type: a step id> [<file to '
       'start from, or ""> [on|off|"": may change code [<the goal in one line>]]] | name <type> | ask <name> "<line>" '
       '| handoff <name> | give <name> <file> | label <name> "<title>" | end <name> [--handoff]')
EFFORTS = ("low", "medium", "high", "xhigh", "max")


def one_line(text: str) -> str:
    return " ".join(text.split())


def restart(task: TaskRecord, args: list[str]) -> int:
    name = "".join(args[:1])
    if not task.has_session(name):
        die(f"restart: this task has no session named '{name}'")
    check_signed_in(task)
    remove_terminal(f"{task.issue}-{name}")
    launch(task, name, f"You were restarted. Your folder (the code) is {system.shell_path(task.session_folder(name))}. "
                       f"Read {system.shell_path(task.folder)}/notes/{name}.md, then carry on.")
    print(f"started {task.issue}-{name}")
    return 0


def write_prompt(task: TaskRecord, args: list[str]) -> int:
    if not args:
        die("prompt: name the session")
    print(build_prompt(task, args[0], preset_parts(task)))
    return 0


def forget_session(task: TaskRecord, name: str, keep: bool) -> None:
    def edit(record: dict) -> None:
        if keep:
            record["agents"][name].pop("ending", None)
            record["agents"][name]["ended"] = disk.now()
        else:
            record["agents"].pop(name, None)
        for part in ("cwd", "sessions", "models"):
            record.get(part, {}).pop(name, None)

    task.change(edit)
    # A killed session sends no SessionEnd, so its background agents are closed here.
    try:
        activity.close_agents(task.folder, name)
    except (OSError, ValueError, sqlite3.Error) as e:
        print(f"the background agents of {name} could not be closed: {e}", file=sys.stderr)
    end_terminal(f"{task.issue}-{name}")


def called(task: TaskRecord, name: str) -> str:
    return task.session(name).get("label") or name


def tell_session(task: TaskRecord, name: str, line: str) -> None:
    if not tell_terminal("send", f"{task.issue}-{name}", line):
        die(f"helper: {called(task, name)} is not running")


def show_name(task: TaskRecord, step_id: str, _rest: list[str]) -> int:
    with stop_with(f"helper: there is no session type '{step_id}'"):
        steps.find(step_id)
    print(pick_name(task, "", step_id))
    return 0


def check_model(model: str, effort: str) -> None:
    if not is_model(model):
        die(f"helper: the model is fable, opus, sonnet, haiku or a full name such as claude-opus-5-6 (got '{model}')")
    if effort not in EFFORTS:
        die(f"helper: the effort is low, medium, high, xhigh or max (got '{effort}')")


def check_start(step_id: str, after: str, code: str, goal: str) -> None:
    if not step_id:
        die(f"helper: give the session's type: {USE}")
    if len(goal) > 300:
        die("helper: the goal is one line of 300 characters at most")
    with stop_with(f"helper: there is no session type '{step_id}'"):
        steps.find(step_id)
    if after and not Path(after).is_file():
        die(f"helper: the file to start from is not there: {after}")
    if code not in ("", "on", "off"):
        die(f"helper: may change code is on or off (got '{code}')")


def free_session(task: TaskRecord) -> str:
    agents = task.read().get("agents") or {}
    names = (f"chat{n}" for n in itertools.count(1))
    return next(n for n in names if n not in agents and not (task.folder / f"docs/handoffs/{n}.md").exists()
                and not (task.folder / f"prompts/{n}.md").exists())


def start_new(task: TaskRecord, model: str, rest: list[str]) -> int:
    effort, step_id, after, code, goal = (rest + [""] * 5)[:5]
    effort, goal = effort or "medium", one_line(goal)
    check_model(model, effort)
    check_start(step_id, after, code, goal)
    check_signed_in(task)
    check_trusted(task, task.session_folder("coordinator"))
    name = free_session(task)
    handoff = task.folder / f"docs/handoffs/{name}.md"
    handoff.parent.mkdir(parents=True, exist_ok=True)
    session = {"role": "helper", "helper": True, "model": model, "effort": effort,
               "label": pick_name(task, name, step_id), "handoff": str(handoff), "step": step_id,
               **({"after": after} if after else {}), **({"code": code == "on"} if code else {}),
               **({"goal": goal} if goal else {})}

    def add(record: dict) -> None:
        record.setdefault("agents", {})[name] = session
        record["cwd"][name] = record["cwd"]["coordinator"]
        record.setdefault("sessions", {})[name] = str(uuid.uuid4())

    task.change(add)
    try:
        said = user_skills.check(task.folder, name, step_id)
    except (OSError, ValueError) as e:
        print(e, file=sys.stderr)
        forget_session(task, name, keep=False)
        die(f"helper: the user skill check for {step_id} failed (said above)")
    print("".join(f"{line}\n" for line in said), end="", file=sys.stderr)
    try:
        launch(task, name, "")
    except SystemExit:
        forget_session(task, name, keep=False)
        raise
    print(name)
    return 0


def ask(task: TaskRecord, name: str, rest: list[str]) -> int:
    line = "".join(rest[:1])
    if not line.strip(" "):
        die(f"helper: {USE}")
    tell_session(task, name, line)
    print(f"sent to {called(task, name)}")
    return 0


def ask_handoff(task: TaskRecord, name: str, _rest: list[str]) -> int:
    tell_session(task, name, "[from the user] Hand off now: write your handoff file with handoff_write, every heading, "
                 "my own words quoted under Your words. Then carry on with what you were doing.")
    print(f"asked {called(task, name)} to write its handoff")
    return 0


def give_handoff(task: TaskRecord, name: str, rest: list[str]) -> int:
    path = "".join(rest[:1])
    if not Path(path).is_file():
        die(f"helper: the handoff file is not there: {path}")
    tell_session(task, name, f"[from the user] Read this handoff in full: {path}. Then tell me in a few lines what you "
                 "take from it and what you will do next.")
    print(f"gave {called(task, name)} the handoff {path}")
    return 0


def set_label(task: TaskRecord, name: str, rest: list[str]) -> int:
    wanted, was = one_line("".join(rest[:1])), called(task, name)
    title = free_name(task, name, wanted) if wanted else pick_name(task, name, task.session(name).get("step"))
    if len(title) > 60:
        die("helper: a title is 60 characters at most, on one line")
    task.change(lambda record: record["agents"][name].update(label=title))
    print(f"{was} is now called {title}")
    return 0


def end(task: TaskRecord, name: str, rest: list[str]) -> int:
    how, who = "".join(rest[:1]), called(task, name)
    if how not in ("", "--handoff"):
        die(f"helper: {USE}")
    if not how:
        forget_session(task, name, keep=True)
        print(f"ended {who}")
        return 0
    command = f"{system.shell_path(skill_folder())}/scripts/group.sh helper {task.issue} end {name}"
    if tell_terminal("send", f"{task.issue}-{name}", "[from the user] I am ending this chat. Write your handoff file "
                     f"with handoff_write now, every heading. Then run: {command}"):
        task.change(lambda record: record["agents"][name].update(ending=True))
        print(f"asked {who} to write its handoff; it ends itself after")
    else:
        forget_session(task, name, keep=True)
        print(f"ended {who}; it was not running, so no handoff was written")
    return 0


ACTIONS = {"name": show_name, "new": start_new, "ask": ask, "handoff": ask_handoff, "give": give_handoff,
           "label": set_label, "end": end}


def run(task: TaskRecord, args: list[str]) -> int:
    if not task.is_ai_sloth():
        die("helper: sessions are for tasks started with ai_sloth")
    action, name = (args + ["", ""])[:2]
    if action not in ("new", "name") and not task.has_session(name):
        die(f"helper: this task has no session named '{name}'")
    if action not in ACTIONS:
        die(f"helper: {USE}")
    return ACTIONS[action](task, name, args[2:])
