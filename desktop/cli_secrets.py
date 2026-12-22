import getpass
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import secret_values
import system
from cli_tasks import ME, SPACES, ask, at_a_terminal, by_locale, confirm, die, find_task, named, word

HERE = Path(__file__).resolve().parent
SECRET_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
SHARED = secret_values.shared_folder(SPACES)


def folder_for(group: Path | None) -> Path:
    return secret_values.own_folder(group) if group else SHARED


def names_for(group: Path | None) -> list[str]:
    return by_locale(secret_values.saved_names(folder_for(group)))


def run_store(verb: str, group: Path | None, *name: str, value: bytes | None = None) -> int:
    words = [str(group), *name] if group else [str(SHARED), *name, "--shared"]
    return subprocess.run([os.environ["AI_SLOTH_ELECTRON"], str(HERE / "secret_store.js"), verb, *words], input=value,
                          env={**os.environ, "ELECTRON_RUN_AS_NODE": "1"}, check=False).returncode


def save(group: Path | None, name: str, value: bytes) -> bool:
    if run_store("add", group, name, value=value):
        return False
    print(f"saved {name} for {named(group) if group else 'every task'}; sessions use it with their use_secret tool")
    return True


def paste(group: Path | None, name: str) -> int:
    if sys.stdin.isatty():
        value = getpass.getpass(f"Paste {name} (hidden), then Enter: ", sys.stderr).strip(" \t").encode()
    else:
        # A program started from a Windows process with no console gets a new console, not our input, unless it is handed over.
        value = sys.stdin.buffer.read()
    return 0 if save(group, name, value) else 1


def remove(group: Path | None, name: str) -> int:
    if not SECRET_NAME.fullmatch(name) or name not in names_for(group):
        die(f"no secret named {name or '(none given)'} here ({ME} secret list{'' if group else ' --shared'})")
    whose = f" of {named(group)}" if group else ", saved for every task"
    if not confirm(f"Delete {name}{whose}? Tasks that copied it keep their copy."):
        print("nothing deleted")
        return 0
    failed = run_store("rm", group, name)
    if not failed:
        print(f"deleted {name}")
    return failed


def pick(question: str, options: list[str]) -> str:
    if not at_a_terminal():
        return ""
    with Path(system.SCREEN).open("w", encoding="utf-8") as screen:
        print(question, *(f"  {i}) {option}" for i, option in enumerate(options, 1)), sep="\n", file=screen)
    answer = ask(f"Choose 1-{len(options)}: ")
    chosen = int(answer) if re.fullmatch(r"[0-9]+", answer) else 0
    return options[chosen - 1] if 1 <= chosen <= len(options) else ""


def group_and_name(words: list[str], shared: bool) -> tuple[Path | None, str]:
    return (None, word(words, 0)) if shared else (find_task(word(words, 0)), word(words, 1))


def env_add(words: list[str], shared: bool) -> int:
    group, name = group_and_name(words, shared)
    if not name:
        if not at_a_terminal():
            die(f"name the value: {ME} env-add {'-g' if shared else '<id>'} NAME")
        name = ask("Name (letters, digits, _): ")
    if "=" not in name:
        return paste(group, name)
    name, value = name.split("=", 1)
    if not save(group, name, value.encode()):
        return 1
    print("note: a value typed on the command line stays in your shell history; "
          "next time leave out =value to paste it hidden", file=sys.stderr)
    return 0


def env_list(words: list[str], shared: bool) -> int:
    if not shared:
        return show_all(words, shared)
    names = names_for(None)
    print("\n".join(f"{name}  (for every task)" for name in names) or "no secrets saved for every task")
    return 0


def env_pull(words: list[str], _shared: bool) -> int:
    group, name = find_task(word(words, 0)), word(words, 1)
    if not name:
        names = names_for(None) or die(f"nothing is saved for every task yet ({ME} env-add -g NAME)")
        name = pick(f"Which one, into {named(group)}?", names) or die(f"name it: {ME} env-pull <id> NAME")
    if not save(group, name, secret_values.read_secret(SHARED, "shared", name)):
        die(f"{name} is not saved for every task ({ME} env-list -g)")
    return 0


def env_remove(words: list[str], shared: bool) -> int:
    return remove(*group_and_name(words, shared))


def secret(words: list[str], shared: bool) -> int:
    group, verb, name = None if shared else find_task(""), word(words, 0), word(words, 1)
    if verb == "add":
        return paste(group, name or die(f"name it: {ME} secret add NAME [--shared]"))
    if verb == "rm":
        return remove(group, name)
    if verb == "list":
        return run_store("list", group)
    die("secret takes add NAME, list or rm NAME (--shared: the ones for every task)")


def show_all(words: list[str], _shared: bool) -> int:
    group = find_task(word(words, 0))
    own, shared = names_for(group), names_for(None)
    for folder, names, whose in ((folder_for(group), own, ""), (SHARED, shared, "  (for every task)")):
        for name in names:
            marker = folder / f"{name}.keyring"
            file = marker if marker.exists() else folder / f"{name}.gpg"
            print(f"{name:<28} saved {time.strftime('%d %b %Y %H:%M', time.localtime(file.stat().st_mtime))}{whose}")
    if not own and not shared:
        print(f"no secrets saved yet (add them in the window: Secrets, in the side bar, or with {ME} env-add)")
    return 0
