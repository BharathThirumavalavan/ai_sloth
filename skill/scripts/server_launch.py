import base64
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import secret_values
import system

HELP = """Starts one added tool server with its saved secrets, for that server only. Claude Code runs it; a session may not.

  server_launch.py run <task folder> <server>       start a server on this computer
  server_launch.py headers <task folder> <server>   print the headers of a web server
"""
NAMED = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}")
TOKEN = re.compile(r"\b(?:sk-[A-Za-z0-9]|[rs]k_(?:live|test)_|gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|lin_api_|AKIA)[-_A-Za-z0-9]{12,}|"
                   r"\beyJ[\w-]{16,}\.eyJ[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----")
SECRET_NAME = re.compile(r"key|token|secret|password|passwd|credential|cookie|auth(?!or)|(?:\b|_)pat\b", re.IGNORECASE)
SECRET_VALUE = re.compile(TOKEN.pattern + r"|(?i:[?&](?:key|token|api_key|apikey|secret|password)=(?!\$\{)[^&\s]+|://[^/\s:@]+:[^/\s@]+@|"
                          r"\bBearer\s+(?!\$\{)\S+)")


def packed(value: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode()


def unpacked(text: str) -> dict:
    return json.loads(base64.urlsafe_b64decode(text))


def needed(value: object) -> list[str]:
    return sorted({name for name, _ in NAMED.findall(json.dumps(value))})


def required(value: object) -> list[str]:
    return sorted({name for name, default in NAMED.findall(json.dumps(value)) if not default})


def named(value: object) -> bool:
    return bool(NAMED.search(json.dumps(value)))


def saved_names(group: Path) -> set[str]:
    return (secret_values.saved_names(secret_values.own_folder(group))
            | secret_values.saved_names(secret_values.shared_folder(group.resolve().parent)) | set(os.environ))


def missing(server: dict, group: Path) -> list[str]:
    saved = saved_names(group)
    return [name for name in required(server) if name not in saved]


def secrets_of(server: dict, group: Path) -> list[dict]:
    saved = saved_names(group)
    return [{"name": name, "set": name in saved} for name in needed(server)]


def secret_argument(words: list) -> str:
    for word, after in zip(words, [*words[1:], ""], strict=False):
        flag, equals, value = str(word).partition("=")
        value = value if equals else "" if str(after).startswith("-") else str(after)
        if flag.startswith("-") and not flag.startswith("--no-") and not re.search(r"(?:file|path|dir)$", flag) and SECRET_NAME.search(flag) and value:
            return flag
    return ""


def secret_problem(server: dict) -> str:
    words = server.get("args") or []
    shown = next((name for part in ("env", "headers") for name, value in (server.get(part) or {}).items()
                  if SECRET_NAME.search(name) and value and not named(value)), "")
    if named([server.get("command"), words]) or secret_argument(words):
        return ("A secret cannot be in the command or its arguments, where other programs can read it. Give it in env, as "
                "{NAME: ${NAME}}, or in a header; most servers read one of these.")
    if not shown and SECRET_VALUE.search(json.dumps(server)):
        shown = "A value in it"
    return (f"{shown} looks like a secret. Write it as ${{NAME}} and save NAME in Secrets. If its value was pasted into a chat, "
            "replace it with a new one, because the chat keeps it.") if shown else ""


def through_launcher(server: dict, group: Path) -> dict:
    script = Path(__file__).resolve()
    if server.get("command"):
        asked = {key: server[key] for key in ("command", "args", "env") if server.get(key)}
        if not named(asked):
            return server
        command, *words = system.script_command(script, "run", str(group), packed(asked))
        return {**{key: value for key, value in server.items() if key not in asked}, "command": command, "args": words}
    secret = {name: value for name, value in (server.get("headers") or {}).items() if named(value)}
    if not secret or server.get("headersHelper"):
        return server
    plain = {name: value for name, value in server["headers"].items() if name not in secret}
    helper = subprocess.list2cmdline if system.WINDOWS else system.shell_command
    return {**{key: value for key, value in server.items() if key != "headers"}, **({"headers": plain} if plain else {}),
            "headersHelper": helper(system.script_command(script, "headers", str(group), packed({"headers": secret})))}


def filled(value: object, values: dict[str, str]) -> object:
    if isinstance(value, str):
        return NAMED.sub(lambda found: values.get(found[1]) or found[2] or "", value)
    if isinstance(value, list):
        return [NAMED.sub(lambda found: values.get(found[1]) or found[2] or "", str(word)) for word in value]
    return value


def with_values(server: dict, group: Path) -> dict:
    values = secret_values.load_secrets(group, sorted({name for name, _ in NAMED.findall(json.dumps(server))}))
    lost = [name for name in required(server) if not values.get(name)]
    if lost:
        sys.exit(f"This tool server was not started: {', '.join(lost)} is not saved in Secrets.")
    maps = {key: {name: filled(value, values) for name, value in (server.get(key) or {}).items()}
            for key in ("env", "headers")}
    return {"command": filled(server.get("command") or "", values), "args": filled(server.get("args") or [], values), **maps}


def program_of(command: str) -> str | None:
    return shutil.which(command)


def run(server: dict) -> int:
    program = program_of(server["command"])
    if not program:
        sys.exit(f"This tool server was not started: the program {server['command']} is not on this computer.")
    words, environment = [program, *server["args"]], {**os.environ, **server["env"]}
    if not system.WINDOWS:
        os.execve(program, words, environment)
    return subprocess.run(words, env=environment, check=False).returncode


def main(words: list[str]) -> int:
    if len(words) != 3 or words[0] not in ("run", "headers"):
        print(HELP)
        return 0 if words[:1] in (["-h"], ["--help"]) else 2
    server = with_values(unpacked(words[2]), Path(words[1]))
    if words[0] == "run":
        return run(server)
    print(json.dumps(server["headers"]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
