import base64
import json
from datetime import datetime, timezone
from pathlib import Path

import cards
import db
import linear_board as LB
import notepad_mcp as NM
from disk import now


def has_task_db(g: Path) -> bool:
    return (Path(g) / "ai_sloth.db").exists()


def decisions_list(issue: str, g: Path) -> dict:
    return {"ok": True, "decisions": db.list_decisions(g) if has_task_db(g) else []}


def learnings_list(issue: str, g: Path) -> dict:
    return {"ok": True, "learnings": [{**r, "in_use": r["stopped_at"] is None} for r in db.list_learnings()]}


def keep_learning(found: dict, scope: str | None) -> dict:
    if found["stopped_at"]:
        db.change_learning(found["id"], "stopped_at", None)
        return {"ok": True, "status": "The learning is in use again."}
    if scope not in ("repository", "everyone") or (scope == "repository" and not found["repository"]):
        return {"ok": False, "status": "A learning is kept for everyone, or for its repository when it has one."}
    db.change_learning(found["id"], "scope", scope)
    return {"ok": True, "status": f"The learning is kept for {found['repository'] if scope == 'repository' else 'everyone'}."}


def change_one_learning(found: dict, action: str, body: str | None, scope: str | None) -> dict:
    if action == "edit":
        body = body.strip() if isinstance(body, str) else ""
        if not body or len(body) > 2000:
            return {"ok": False, "status": "A learning is 1 to 2000 characters."}
        db.change_learning(found["id"], "body", body)
        return {"ok": True, "status": "Saved the learning."}
    if action == "stop":
        db.change_learning(found["id"], "stopped_at", now())
        return {"ok": True, "status": "The learning is no longer given to sessions; it stays in the list for history."}
    if action == "keep":
        return keep_learning(found, scope)
    return {"ok": False, "status": "A learning is kept, stopped or edited."}


def learning_do(issue: str, g: Path, id: str, action: str, body: str | None = None, scope: str | None = None) -> dict:
    found = next((r for r in db.list_learnings() if r["id"] == str(id)), None)
    if found is None:
        return {"ok": False, "status": f"There is no learning {id}."}
    done = change_one_learning(found, action, body, scope)
    if done["ok"]:
        db.add_change(g, "user", f"learning:{found['id']}", "update")
    return done


def token_expiry(value: str) -> float | None:
    parts = value.split(".")
    if len(parts) != 3:
        return None
    try:
        claims = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except ValueError:
        return None
    found = claims.get("exp") if isinstance(claims, dict) else None
    return float(found) if isinstance(found, (int, float)) and not isinstance(found, bool) else None


def secret_row(name: str, needed: bool, value: str | None, at: float) -> dict:
    expires = token_expiry(value) if value else None
    status = "missing" if value is None else "expired" if expires is not None and expires <= at else "saved"
    return {"name": name, "needed": needed, "status": status,
            "expires_at": datetime.fromtimestamp(expires, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if expires is not None else None}


def secrets_status(issue: str, g: Path) -> dict:
    g = Path(g)
    saved = sorted(cards.secret_names(g))
    needed = {r["name"] for r in db.with_task(g, lambda c: db.rows(c, "SELECT name FROM secrets"))} if has_task_db(g) else set()
    values = NM.secret_values(g, saved) if saved else {}
    at = datetime.now(timezone.utc).timestamp()
    return {"ok": True, "secrets": [secret_row(n, n in needed, values.get(n, "") if n in saved else None, at) for n in sorted(needed | set(saved))]}


def linear_team_issues(issue: str, g: Path, after: str | None = None) -> dict:
    if after is not None and (not isinstance(after, str) or not after or len(after) > 500):
        return {"ok": False, "status": "Load more needs the list's own next mark."}
    return LB.team_issues(g, after)


COMMANDS = {"decisions_list": decisions_list, "learnings_list": learnings_list, "learning_do": learning_do, "secrets_status": secrets_status,
            "linear_team_issues": linear_team_issues}
