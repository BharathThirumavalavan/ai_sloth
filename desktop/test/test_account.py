#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp(prefix="sloth-account-"))
HERE = Path(__file__).resolve().parent
(T / "hc.py").write_text(f"""import json, os, sys
with open({str(T / 'terminal.jsonl')!r}, "a", encoding="utf-8") as out:
    out.write(json.dumps({{"words": sys.argv[1:], "folder": os.environ.get("CLAUDE_CONFIG_DIR")}}) + "\\n")
""")
(T / "claude.py").write_text(f"""import json, os, sys
from pathlib import Path
signed_in = Path({str(T / 'signed-in')!r})
if sys.argv[1:] == ["auth", "logout"]:
    signed_in.unlink()
print(json.dumps({{"loggedIn": signed_in.exists(), "email": "ada@example.com", "subscriptionType": "max"}}))
""")
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), HC=str(T / "hc.py"),
                  AI_SLOTH_CLAUDE_HOME=str(T / "claude"), PYTHONUTF8="1")
sys.path.insert(0, str(HERE.parent))
import bridge
import account
import claude_program

CLAUDE = [sys.executable, str(T / "claude.py")]
OWN = T / "config/claude"
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def ask(command: str, **args: str) -> dict:
    return bridge.COMMANDS[command]("sloth-a", T, **args)


def check_account() -> None:
    ok("signed out is said, for ai_sloth's own folder", ask("account_get")["signed_in"] is False and OWN.is_dir())
    said = ask("account_do", action="sign_in")
    opened = json.loads((T / "terminal.jsonl").read_text().splitlines()[-1])
    ok("Sign in opens Claude Code's own sign-in in a terminal tab of this task, for ai_sloth's folder",
       said["ok"] and opened["words"][-2:] == ["auth", "login"] and opened["folder"] == str(OWN)
       and "sloth-a-run-claude-sign-in" in opened["words"] and "shell=sloth-a" in opened["words"])
    (T / "signed-in").write_text("")
    got = ask("account_get")
    ok("signed in shows who", (got["signed_in"], got["email"], got["plan"]) == (True, "ada@example.com", "max"))
    ok("Sign out signs out of ai_sloth's folder only", ask("account_do", action="sign_out")["ok"]
       and ask("account_get")["signed_in"] is False)
    (T / "group.json").write_text(json.dumps({"claude_folder": str(OWN), "cwd": {"coordinator": str(T / "work")}}))
    said, state = ask("account_do", action="trust"), json.loads((OWN / ".claude.json").read_text())
    ok("a yes to the task's folder is kept in ai_sloth's own account folder", said["ok"]
       and state["projects"][(T / "work").as_posix()] == {"hasTrustDialogAccepted": True})
    said, state = ask("account_do", action="trust", folder=str(T / "next")), json.loads((OWN / ".claude.json").read_text())
    ok("a yes to the folder a task is about to move to is kept for that folder", said["ok"]
       and state["projects"][(T / "next").as_posix()] == {"hasTrustDialogAccepted": True})
    ok("any other action is refused in words", ask("account_do", action="rm")["ok"] is False)


def check_faults() -> None:
    with mock.patch.object(claude_program, "claude_words", return_value=[str(T / "none")]):
        ok("no Claude Code program is said in words", "could not be read" in ask("account_get")["status"]
           and "did not answer" in ask("account_do", action="sign_out")["status"])
    (T / "config/config.json").write_text(json.dumps({"session_command": "ccs claude"}))
    ok("with ccs claude the account is left to ccs", ask("account_get")["proxy"] is True)


with mock.patch.object(claude_program, "claude_words", return_value=CLAUDE):
    check_account()
    check_faults()
print(f"\ntest_account: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
