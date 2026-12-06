#!/usr/bin/env python3
import hashlib
import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
HOME = T / "claude"
os.environ["AI_SLOTH_CLAUDE_HOME"] = str(HOME)
os.environ["CLAUDE_GROUP_CONFIG"] = str(T / "ai_sloth" / "config.json")
DESKTOP = Path(__file__).resolve().parent.parent.parent / "desktop"
SPEC = importlib.util.spec_from_file_location("import_device", DESKTOP / "import_device.py")
imp = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(imp)
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def home_print() -> str:
    files = sorted(p for p in HOME.rglob("*") if p.is_file())
    return hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest() + str(len(files))


def listed() -> dict:
    return {(i["group"], i["name"]): i for g in imp.import_list("t1", G)["groups"].values() for i in g}


write(HOME / "skills" / "tidy" / "SKILL.md", "---\nname: tidy\ndescription: Keep the code tidy\n---\nBody\n")
write(HOME / "agents" / "reviewer.md", "---\nname: reviewer\ndescription: Reads a diff for bugs\n---\nPrompt\n")
SERVER = {"command": "npx", "args": ["-y", "tracker-mcp", "--token", "arg-secret-456"],
          "env": {"API_TOKEN": "secret-value-123", "MODE": "${MODE}"}}
WEB = {"url": "https://user:url-secret-789@mcp.example.com/sse?key=query-secret-000"}
write(HOME / ".claude.json", json.dumps({"mcpServers": {"tracker": SERVER, "web": WEB, "broken": None}}))
HOOK = {"type": "command", "command": "~/bin/guard.sh"}
GUARD = {"type": "command", "command": "python3 ~/.claude/hooks/secret-guard.py --strict"}
write(HOME / "hooks" / "secret-guard.py", "print('guard')\n")
write(HOME / "settings.json", json.dumps({"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [HOOK]}],
                                                    "Stop": [{"hooks": [GUARD]}]}}))
G = T / "group"
write(G / "credentials" / "API_TOKEN.keyring", "")
before = home_print()

s = imp.import_list("t1", G)
items = listed()
ok("I1 import_list gives four groups, every item new, nothing ticked by the backend",
   s["ok"] and set(s["groups"]) == {"skills", "subagents", "servers", "hooks"}
   and {i["state"] for i in items.values()} == {"new"}
   and not any("ticked" in i for i in items.values()))
ok("I1b each item says where it came from and what it is in one line",
   items[("skills", "tidy")]["about"] == "Keep the code tidy"
   and items[("subagents", "reviewer")]["from"].endswith("agents/reviewer.md")
   and items[("servers", "tracker")]["about"] == "npx")
ok("I1d a server's arguments, address login and query never show, and a broken entry is skipped",
   items[("servers", "web")]["about"] == "https://mcp.example.com" and ("servers", "broken") not in items
   and not any(v in json.dumps(s) for v in ("arg-secret-456", "url-secret-789", "query-secret-000")))
ok("I1c a tool server lists its secret names, set or missing, never the values",
   items[("servers", "tracker")]["secrets"] == [{"name": "API_TOKEN", "set": True}, {"name": "MODE", "set": False}]
   and "secret-value-123" not in json.dumps(s))

ticked = [{"group": "skills", "name": "tidy"}, {"group": "subagents", "name": "reviewer"},
          {"group": "servers", "name": "tracker"}, {"group": "hooks", "name": "PreToolUse (Bash): ~/bin/guard.sh"}]
r = imp.import_run("t1", G, items=ticked)
ok("I2 import_run copies only the ticked items and says how many, with the restart line",
   r["ok"] and r["imported"] == 4 and r["status"].startswith("4 items imported") and "restart" in r["status"]
   and all(x["ok"] for x in r["items"]))
own = imp.own()
mcp = json.loads(imp.servers_file().read_text())["mcpServers"]["tracker"]
ok("I2b subagents and hooks land in ai_sloth's own plugin folder, the server in ai_sloth's server settings",
   (own / "agents" / "reviewer.md").exists() and (own / "skills" / "tidy" / "SKILL.md").exists()
   and json.loads(imp.hooks_file().read_text())["hooks"]["PreToolUse"] == [{"matcher": "Bash", "hooks": [HOOK]}]
   and mcp["env"] == {"API_TOKEN": "${API_TOKEN}", "MODE": "${MODE}"})
ok("I2c no secret value is copied anywhere", "secret-value-123" not in imp.servers_file().read_text())
ok("I3 after the import every ticked item reads imported, the one not ticked stays new",
   {k[1]: i["state"] for k, i in listed().items() if k[0] == "hooks"}
   == {"PreToolUse (Bash): ~/bin/guard.sh": "imported", "Stop: python3 ~/.claude/hooks/secret-guard.py --strict": "new"}
   and {k[1]: i["state"] for k, i in listed().items() if k[0] != "hooks"}
   == {"tidy": "imported", "reviewer": "imported", "tracker": "imported", "web": "new"})

ok("I0 listing and importing changed nothing under ~/.claude", home_print() == before)
write(HOME / "agents" / "reviewer.md", "---\nname: reviewer\ndescription: Reads a diff for bugs and risks\n---\nP\n")
before = home_print()
ok("I4 an item edited in ~/.claude since the import reads changed",
   listed()[("subagents", "reviewer")]["state"] == "changed")
r = imp.import_run("t1", G, items=[{"group": "subagents", "name": "reviewer"}])
ok("I4b importing it again takes the new version, one item", r["status"].startswith("1 item imported")
   and "risks" in (own / "agents" / "reviewer.md").read_text())

r = imp.import_run("t1", G, items=[{"group": "skills", "name": "gone"}, {"group": "plugins", "name": "x"},
                                   {"group": "subagents", "name": "../../etc/passwd"}])
ok("I5 a missing item, an unknown group and a path-like name each say why, and nothing is imported",
   not r["ok"] and r["status"] == "Nothing was imported." and [x["ok"] for x in r["items"]] == [False, False, False]
   and "no longer" in r["items"][0]["status"] and "not one of" in r["items"][1]["status"])
ok("I5b nothing ticked is refused in words", imp.import_run("t1", G, items=[])["status"] == "Nothing was ticked.")
r = imp.import_run("t1", G, items=[{"group": "hooks", "name": "PreToolUse (Bash): ~/bin/guard.sh"}])
kept = json.loads(imp.hooks_file().read_text())["hooks"]["PreToolUse"][0]["hooks"]
ok("I6 importing a hook twice keeps one copy", r["ok"] and len(kept) == 1)
ok("I6b a hook whose script lives outside ~/.claude stays as it is and says which file it uses",
   listed()[("hooks", "PreToolUse (Bash): ~/bin/guard.sh")]["about"].endswith("uses ~/bin/guard.sh"))
GUARD_NAME = "Stop: python3 ~/.claude/hooks/secret-guard.py --strict"
ok("I8 a hook whose script lives in ~/.claude is new until imported", listed()[("hooks", GUARD_NAME)]["state"] == "new")
r = imp.import_run("t1", G, items=[{"group": "hooks", "name": GUARD_NAME}])
stop = json.loads(imp.hooks_file().read_text())["hooks"]["Stop"][0]["hooks"][0]["command"]
ok("I8b its script is copied into ai_sloth's hooks folder and the command points at the copy",
   r["ok"] and (imp.hooks_file().parent / "secret-guard.py").read_text() == "print('guard')\n"
   and stop == "python3 ${CLAUDE_PLUGIN_ROOT}/hooks/secret-guard.py --strict"
   and listed()[("hooks", GUARD_NAME)]["state"] == "imported")
ok("I7 nothing under ~/.claude was changed by the later imports either", home_print() == before)

print(f"test_import_device: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
