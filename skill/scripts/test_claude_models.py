import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp(prefix="claude-models-"))
os.environ["CLAUDE_GROUP_CONFIG"] = str(T / "config.json")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import claude_models as models

failed = 0


def ok(name, cond):
    global failed
    failed += not cond
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def claude_says(text):
    (T / "claude.py").write_text(f"import sys\nasked = sys.stdin.read()\nassert 'initialize' in asked\nprint({text!r})\n", encoding="utf-8")
    os.environ["CLAUDE_GROUP_CHECK_CMD"] = str(T / "claude.py")


LISTED = [{"value": "default", "displayName": "Default"}, {"value": "opus", "displayName": "Opus 9.1"},
          {"value": "claude-opus-9-0", "displayName": "Opus 9.0", "overflow": True}, {"value": "--bad flag"}]
ANSWER = json.dumps({"type": "control_response", "response": {"response": {"models": LISTED}}})

ok("nothing kept yet: an empty list that is not fresh", models.kept() == {"models": [], "fresh": False})
claude_says("not json\n" + ANSWER)
wanted = [{"id": "opus", "name": "Opus 9.1", "older": False}, {"id": "claude-opus-9-0", "name": "Opus 9.0", "older": True}]
ok("Claude Code's own list is read, without its default row or a name that is no model", models.refresh(None)["models"] == wanted)
ok("the list is kept for the next window, fresh", models.kept() == {"models": wanted, "fresh": True})
claude_says("Not signed in")
ok("an answer with no list keeps the last one", models.refresh(None)["models"] == wanted)
kept = json.loads(models.kept_file().read_text(encoding="utf-8"))
models.kept_file().write_text(json.dumps({**kept, "program": "an older claude"}), encoding="utf-8")
ok("another Claude Code program makes the list due again", models.kept() == {"models": wanted, "fresh": False})
models.kept_file().write_text("{broken", encoding="utf-8")
ok("a broken file reads as nothing kept", models.kept()["models"] == [])
ok("a family or a full name is a model", all(models.is_model(m) for m in ("opus", "claude-opus-5-5", "claude-sonnet-5-6[1m]")))
ok("anything else is not", not any(models.is_model(m) for m in ("gpt", "", None, "--model", "claude-x; rm", "claude-opus 5")))
sys.exit(1 if failed else 0)
