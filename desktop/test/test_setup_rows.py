#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest import mock

T = Path(tempfile.mkdtemp(prefix="sloth-setup-"))
HERE = Path(__file__).resolve().parent
(T / "hc.py").write_text(f"""import json, os, sys
with open({str(T / 'terminal.jsonl')!r}, "a", encoding="utf-8") as out:
    out.write(json.dumps([sys.argv[1:], os.environ.get("CLAUDE_CONFIG_DIR")]) + "\\n")
""")
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config/config.json"), HC=str(T / "hc.py"), AI_SLOTH_CLAUDE_HOME=str(T / "claude"), PYTHONUTF8="1")
sys.path.insert(0, str(HERE.parent))
import bridge
import additions
import server_check

G = T / "spaces/sloth-a"
G.mkdir(parents=True)
FILE = str(T / "saved.zip")
LINEAR = {"kind": "servers", "level": "every", "name": "linear_app"}
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def ask(command: str, **args: object) -> dict:
    return bridge.COMMANDS[command]("sloth-a", G, **args)


def check_rows() -> None:
    ok("nothing set up is an empty list", ask("setup_rows") == {"ok": True, "rows": []})
    additions.save_server(None, "linear_app", {"type": "http", "url": "https://tools.example/mcp"})
    additions.save_server(G, "local", {"command": "no-such-program"})
    ok("both levels are listed", [(r["name"], r["level"]) for r in ask("setup_rows")["rows"]] == [("linear_app", "every"), ("local", "task")])
    ok("the switch turns a server off in this task", ask("setup_do", action="switch", **LINEAR, on=False)["ok"] and list(additions.servers(G, None)) == ["local"])
    ask("setup_do", action="switch", **LINEAR, on=True)
    ok("a test's result is said", ask("setup_do", action="test", kind="servers", level="task", name="local")["state"] == "program")
    ok("a row that is gone and an unknown action are said", not ask("setup_do", action="remove", kind="servers", level="task", name="nope")["ok"]
       and not ask("setup_do", action="paint", **LINEAR)["ok"])


def check_sign_in() -> None:
    with mock.patch.object(server_check, "ready_to_sign_in", return_value=""), \
            mock.patch.object(server_check.claude_program, "claude_words", return_value=["claude"]):
        said = ask("setup_do", action="sign_in", **LINEAR)
    words, folder = json.loads((T / "terminal.jsonl").read_text().splitlines()[-1])
    ok("Sign in opens Claude Code's sign-in for that server in a terminal tab, in ai_sloth's folder", said["ok"]
       and words[-4:] == ["claude", "mcp", "login", "linear_app"] and "sloth-a-run-sign-in-linear-app" in words and folder == str(T / "config/claude"))
    ok("a server on this computer has no sign-in", not ask("setup_do", action="sign_in", kind="servers", level="task", name="local")["ok"])


def check_file() -> None:
    ok("no file chosen is said", not ask("setup_export", items=[LINEAR])["ok"] and not ask("setup_file_list")["ok"])
    ok("Export saves the file", ask("setup_export", items=[LINEAR], file=FILE)["ok"])
    with mock.patch.object(server_check, "forget_sign_in"):
        ask("setup_do", action="remove", **LINEAR)
    listed = ask("setup_file_list", file=FILE)
    ok("the file is listed in the Import page's groups", listed["ok"] and [i["state"] for i in listed["groups"]["servers"]] == ["new"] and listed["groups"]["hooks"] == [])
    done = ask("setup_file_run", file=FILE, items=[{"group": "servers", "name": "linear_app"}])
    ok("importing brings it back", done["imported"] == 1 and "linear_app" in additions.servers(None, None))
    (T / "broken.zip").write_text("no")
    ok("a file that cannot be read is said", not ask("setup_file_list", file=str(T / "broken.zip"))["ok"] and not ask("setup_file_run", file=str(T / "broken.zip"))["ok"])
    additions.record_file(G).write_text("{broken")
    ok("a setup that cannot be read is said", "could not be read" in ask("setup_rows")["status"])


check_rows()
check_sign_in()
check_file()
print(f"\ntest_setup_rows: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
