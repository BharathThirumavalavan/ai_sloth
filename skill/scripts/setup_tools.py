import json
import re
import shutil
import tarfile
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import additions
import card_tools
import server_check
import server_launch
import skill_install
import skills
import steps

TEXT = {"type": "string"}
LEVELS = {1: "task", 2: "every"}
WHERE = {"task": "this task only", "every": "every task"}
SERVER_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
SERVER_KEYS = {"type", "command", "args", "env", "url", "headers"}
EVENTS = ("PreToolUse", "PostToolUse", "UserPromptSubmit", "SessionStart", "Stop", "SubagentStop", "Notification", "PreCompact")
FILES_SHOWN = 12
TOOLS = [
    {"name": "setup_list",
     "description": "What is set up for ai_sloth's sessions now: tool servers, skills, commands, instructions, hooks and never-allow rules, each for this task or "
                    "every task, on or off, with the secret names a server needs and whether each is saved. Never a value.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "setup_add",
     "description": "Propose one addition on a card that shows exactly what it is. The user picks this task, every task or not at all; only "
                    "their answer adds it. Write a secret as ${NAME}, never its value.",
     "inputSchema": {"type": "object", "required": ["kind", "why"], "properties": {
         "kind": {"type": "string", "enum": ["server", "skill", "hook"]},
         "name": {**TEXT, "description": "A server's short name, as linear"},
         "server": {"type": "object", "description": "For a server: {url, headers} for one on the web, or {command, args, env} for one on this "
                                                     "computer. Values that are secrets are written ${NAME}"},
         "skill": {**TEXT, "description": "For a skill: https://github.com/<owner>/<repo>/tree/<branch or commit>/<path>, or a local folder with a SKILL.md"},
         "hook": {"type": "object", "description": f"For a hook: {{event, matcher, command}}; event is one of {', '.join(EVENTS)}"},
         "types": {"type": "array", "items": TEXT, "description": "Session types it is for, by id, as implement; leave out for every type"},
         "why": {**TEXT, "description": "What the user wants it for, in one sentence"}}}},
    {"name": "setup_test",
     "description": "Test one added tool server by starting it: works, needs a sign-in, a secret is missing, its program is missing, or it "
                    "failed. Only for a server the user has added.",
     "inputSchema": {"type": "object", "required": ["name"], "properties": {"name": TEXT}}},
    {"name": "setup_remove",
     "description": "Ask the user on a card to remove one addition. Give kind, level and name as setup_list gives them.",
     "inputSchema": {"type": "object", "required": ["kind", "level", "name", "why"], "properties": {
         "kind": {"type": "string", "enum": ["servers", "skills", *additions.TEXTS, "hooks", "never"]},
         "level": {"type": "string", "enum": ["task", "every"]}, "name": TEXT, "why": TEXT}}},
]


def web_problem(url: str) -> str:
    site = urlsplit(url)
    local = site.hostname in ("localhost", "127.0.0.1", "::1")
    if not site.hostname or site.scheme != "https" and not (local and site.scheme == "http"):
        return "A web server's address starts with https:// (http:// only for this computer)."
    return "A web server's address cannot hold a ${NAME}; put the secret in a header." if server_launch.named(url) else ""


def server_problem(name: str, server: object) -> str:
    if not SERVER_NAME.fullmatch(name) or "__" in name or name == additions.RESERVED:
        return f"A server's name is 1 to 64 letters, digits, dashes and single underscores, and not {additions.RESERVED}."
    if not isinstance(server, dict) or bool(server.get("command")) == bool(server.get("url")):
        return "server is {url, headers} for one on the web, or {command, args, env} for one on this computer."
    if not isinstance(server.get("command") or server.get("url"), str):
        return "A server's command or url is one piece of text."
    if extra := set(server) - SERVER_KEYS:
        return f"server cannot have {', '.join(sorted(extra))}; it takes {', '.join(sorted(SERVER_KEYS))}."
    maps = [server.get(key) or {} for key in ("env", "headers")]
    if not isinstance(server.get("args") or [], list) or not all(isinstance(m, dict) for m in maps):
        return "args is a list; env and headers are objects of name -> value."
    if problem := server_launch.secret_problem(server):
        return problem
    return web_problem(str(server["url"])) if server.get("url") else ""


def ask(g: Path, role: str, title: str, body: dict, about: str, why: str) -> tuple[bool, str]:
    changes = ["Sessions of this task get it when they next start", "Sessions of every task get it when they next start", "Nothing is added"]
    return card_tools.card(g, role, "setup_add", title, body, ["For this task only", "For every task", "Do not add it"],
                           context={"about": about, "why": why, "changes": changes})


def for_types(types: list[str]) -> str:
    return f"\nSession types: {', '.join(types)}" if types else ""


def add_server(g: Path, role: str, a: dict, types: list[str]) -> tuple[bool, str]:
    name, server = str(a.get("name") or "").strip(), a.get("server")
    if problem := server_problem(name, server):
        return False, problem
    needs = [f"{one['name']} ({'saved' if one['set'] else 'not saved yet'})" for one in server_launch.secrets_of(server, g)]
    about = "\n".join([f"{'Connects to' if server.get('url') else 'Runs on this computer'}: {additions.server_about(server)}",
                       f"Secrets: {', '.join(needs) or 'none'}"])
    if server.get("url"):
        server = {"type": "http", **server}
    return ask(g, role, f"Add the tool server {name}?", {"kind": "server", "name": name, "server": server, "types": types},
               about + for_types(types), a["why"])


def incoming(g: Path, shown: str) -> Path:
    return additions.home(g) / "incoming" / shown


def add_skill(g: Path, role: str, a: dict, types: list[str]) -> tuple[bool, str]:
    source = str(a.get("skill") or "").strip()
    link, name = skill_install.LINK.fullmatch(source), skill_install.name_of(source) if source else ""
    if not link and not (Path(source).expanduser() / "SKILL.md").is_file():
        return False, "skill is a GitHub link to a skill's folder (https://github.com/<owner>/<repo>/tree/<branch or commit>/<path>) or a local folder with a SKILL.md."
    if not skills.NAME.fullmatch(name):
        return False, f"{name} is not a usable skill name (small letters, digits and dashes)."
    shown = uuid.uuid4().hex
    into = incoming(g, shown)
    try:
        into.parent.mkdir(parents=True, exist_ok=True)
        found = skill_install.from_github(source, into, urllib.request.urlopen) if link else skill_install.from_folder(Path(source).expanduser(), into)
    except (OSError, ValueError, KeyError, tarfile.TarError) as e:
        return False, f"The skill could not be fetched ({type(e).__name__}: {e})."
    if not (into / "SKILL.md").is_file():
        return False, "That folder has no SKILL.md, so it is not a skill."
    files = sorted(f.relative_to(into).as_posix() for f in into.rglob("*") if f.is_file())
    programs = [f for f in files if not f.endswith((".md", ".txt")) and f.rsplit("/", 1)[-1] not in skill_install.LICENCES]
    more = f" and {len(files) - FILES_SHOWN} more" if len(files) > FILES_SHOWN else ""
    alone = skills.runs_unasked((into / "SKILL.md").read_text(encoding="utf-8", errors="replace"))
    about = "\n".join([f"{skills.description_of(into / 'SKILL.md')}", *([f"By itself it {'; '.join(alone)}"] if alone else []), f"From: {source}{' at ' + found['commit'][:10] if found['commit'] else ''}",
                       f"Files: {', '.join(files[:FILES_SHOWN])}{more}",
                       f"Files a session could run: {', '.join(programs) or 'none'}", f"Licence: {found['license']}"])
    return ask(g, role, f"Add the skill {name}?", {"kind": "skill", "name": name, "files": shown, "types": types}, about + for_types(types), a["why"])


def add_hook(g: Path, role: str, a: dict, types: list[str]) -> tuple[bool, str]:
    given = a.get("hook") if isinstance(a.get("hook"), dict) else {}
    event, matcher, command = (str(given.get(key) or "").strip() for key in ("event", "matcher", "command"))
    if event not in EVENTS or not command:
        return False, f"hook is {{event, matcher, command}}; event is one of {', '.join(EVENTS)}."
    if types:
        return False, "A hook runs in every session type; leave types out."
    if server_launch.SECRET_VALUE.search(command):
        return False, "The command holds what looks like a secret; a hook cannot carry one."
    about = f"Runs this command on {event}{f' for {matcher}' if matcher else ''}, without asking each time:\n{command}"
    return ask(g, role, f"Add a hook on {event}?", {"kind": "hook", "event": event, "matcher": matcher, "command": command}, about, a["why"])


ADD = {"server": add_server, "skill": add_skill, "hook": add_hook}


def setup_add(g: Path, role: str, a: dict) -> tuple[bool, str]:
    why, types = str(a.get("why") or "").strip(), a.get("types") or []
    if a.get("kind") not in ADD or not why:
        return False, f"setup_add needs kind, one of {', '.join(ADD)}, and why."
    known = steps.load()[0]
    if not isinstance(types, list) or (unknown := [str(t) for t in types if t not in known]):
        return False, f"There is no session type {', '.join(unknown) if isinstance(types, list) else types}; they are {', '.join(known)}."
    return ADD[a["kind"]](g, role, {**a, "why": why}, types)


def answer_add(g: Path, b: dict, n: int, typed: str) -> tuple[bool, str]:
    if n not in LEVELS:
        if b["kind"] == "skill":
            shutil.rmtree(incoming(g, b["files"]), ignore_errors=True)
        return True, "The user does not want it; nothing was added."
    level = LEVELS[n]
    place = g if level == "task" else None
    if b["kind"] == "hook":
        additions.add_hook(place, b["event"], b["matcher"], {"type": "command", "command": b["command"]})
        return True, f"The hook is added for {WHERE[level]}. Sessions get it when they next start."
    if b["kind"] == "skill":
        if not incoming(g, b["files"]).is_dir():
            return False, f"The files of {b['name']} are gone; ask for the skill again."
        skills.put(additions.plugin_ready(place), b["name"], incoming(g, b["files"]))
        additions.change_record(place, "skills", b["name"], {"types": b["types"]})
        return True, f"The skill {b['name']} is added for {WHERE[level]}. Sessions get it when they next start."
    additions.save_server(place, b["name"], b["server"])
    additions.change_record(place, "servers", b["name"], {"types": b["types"]})
    lost = server_launch.missing(b["server"], g)
    then = f"Ask the user to save {', '.join(lost)} in Secrets, then run setup_test." if lost else "Run setup_test now."
    return True, f"The tool server {b['name']} is added for {WHERE[level]}. {then}"


def setup_list(g: Path, role: str, a: dict) -> tuple[bool, str]:
    return True, json.dumps(additions.rows(g), ensure_ascii=False)


def setup_test(g: Path, role: str, a: dict) -> tuple[bool, str]:
    name = str(a.get("name") or "")
    server = additions.server_named(g, name)
    if not server:
        return False, f"There is no added tool server called {name}; the user adds it on a setup_add card first."
    got = server_check.check(g, name, server)
    after = {"works": "Tell the user to restart the sessions that should have it.",
             "sign-in": f"Ask the user to press Sign in beside {name} in Settings, Connections, then test again.",
             "secret": "Ask the user to save it in Secrets, then test again."}
    return True, f"{got['said']} {after.get(got['state'], 'It stays added; fix the cause and test again, or ask to remove it.')}"


def setup_remove(g: Path, role: str, a: dict) -> tuple[bool, str]:
    kind, level, name, why = (str(a.get(key) or "").strip() for key in ("kind", "level", "name", "why"))
    row = additions.find(g, kind, level, name)
    if not row or not why:
        return False, "Give kind, level and name as setup_list gives them, and why."
    return card_tools.card(g, role, "setup_remove", f"Remove {name}?", {"kind": kind, "level": level, "name": name},
                           ["Remove it", "Keep it"], context={"about": f"{row['about']}\nSet up for {WHERE[level]}", "why": why, "changes": [
                               "Sessions no longer get it when they next start", "Nothing changes"]})


def answer_remove(g: Path, b: dict, n: int, typed: str) -> tuple[bool, str]:
    if n != 1:
        return True, f"The user keeps {b['name']}."
    problem = server_check.remove(g, b["kind"], b["level"], b["name"])
    return not problem, problem or f"{b['name']} is removed. Sessions lose it when they next start."


HANDLERS = {"setup_list": setup_list, "setup_add": setup_add, "setup_test": setup_test, "setup_remove": setup_remove}
ANSWERS = {"setup_add": answer_add, "setup_remove": answer_remove}
