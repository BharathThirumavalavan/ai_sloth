import base64
import json
from datetime import datetime, timezone
from pathlib import Path

import account
import board
import cards
import db
import import_device
import lint_settings
import secret_values
import setup_rows


def has_task_db(g: Path) -> bool:
    return (Path(g) / "ai_sloth.db").exists()


def decisions_list(issue: str, g: Path) -> dict:
    return {"ok": True, "decisions": db.list_decisions(g) if has_task_db(g) else []}


def decision_do(issue: str, g: Path, action: str, id: str, what: str = "", reason: str = "") -> dict:
    if action not in ("change", "delete"):
        return {"ok": False, "status": "A decision is changed or deleted."}
    if not has_task_db(g):
        return {"ok": False, "status": "This task has no decisions."}
    if action == "change" and not (str(what).strip() and str(reason).strip()):
        return {"ok": False, "status": "Not changed: a decision needs what was decided and why."}
    done = db.change_decision(g, id, str(what).strip(), str(reason).strip()) if action == "change" else db.remove_decision(g, id)
    return {"ok": done, "status": ("Changed." if action == "change" else "Deleted.") if done else f"There is no decision {id}."}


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
    values = secret_values.load_secrets(g, saved) if saved else {}
    at = datetime.now(timezone.utc).timestamp()
    return {"ok": True, "secrets": [secret_row(n, n in needed, values.get(n, "") if n in saved else None, at) for n in sorted(needed | set(saved))]}


COMMANDS = {"decisions_list": decisions_list, "decision_do": decision_do, "secrets_status": secrets_status,
            **lint_settings.COMMANDS, **import_device.COMMANDS, **account.COMMANDS, **setup_rows.COMMANDS, **board.COMMANDS}
