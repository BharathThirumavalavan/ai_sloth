#!/usr/bin/env python3
HELP = """The board as a copy of Linear: the task's Linear issue read into <task-folder>/linear.json, only when asked (board
open or Refresh; no timer), and the Linear status changed when a step starts or Publish ends, as app/board.json says.
  linear_board.py refresh <task-folder>                 read the issue and its team's statuses (JSON)
  linear_board.py team <task-folder> [<next>]           the open issues of the task's team (JSON), 100 at a time, on request
                                                        only; <next> is the last answer's "next" for the following 100
  linear_board.py write <task-folder> <step|publish> [--yes]   change the status for that event; linear_write
                                                        ask needs --yes (the user's click), automatic does not, off never writes
The issue is group.json's linear_key, else the task id when it is an issue key (as group.sh linear-link picks it).
The token is the secret LINEAR_API_KEY the user saved in ai_sloth; only the task's own issue, on its own team, is changed."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import group_read as R
import publish as P
import steps as S

GRAPHQL = "https://api.linear.app/graphql"
MODES = ("ask", "automatic", "off")
ISSUE = re.compile(r"[a-z][a-z0-9]*-[0-9]+")
READ = "query($i:String!){issue(id:$i){id identifier url title state{name} team{key states{nodes{id name position}}}}}"
WRITE = "mutation($i:String!,$s:String!){issueUpdate(id:$i,input:{stateId:$s}){success issue{state{name}}}}"
TEAM_OPEN = ('query($t:String!,$a:String){issues(first:100,after:$a,orderBy:updatedAt,filter:{team:{key:{eq:$t}},state:{type:{nin:["completed","canceled"]}}})'
             "{nodes{identifier title url priority updatedAt state{name} assignee{name}} pageInfo{hasNextPage endCursor}}}")


def settings():
    return R.load(S.ROOT / "app" / "board.json", {})


def mode():
    m = settings().get("linear_write")
    return m if m in MODES else "ask"


def status_for(event):
    own = R.SET.linear_statuses()
    if event in own:
        return own[event]
    b = settings()
    return b.get("status_after_publish") if event == "publish" else (b.get("status_when_step_starts") or {}).get(event)


def key_of(g):
    g = Path(g)
    k = R.load(g / "group.json", {}).get("linear_key") or g.name.removeprefix("sloth-")
    return k.upper() if ISSUE.fullmatch(k.lower()) else None


def linear(g, query, variables):
    off = R.SET.outside_refusal("linear")
    if off:
        return None, off[0].upper() + off[1:]
    token = P.secret(g, "LINEAR_API_KEY")
    if not token:
        return None, "Save your Linear API key in ai_sloth's Secrets as LINEAR_API_KEY, then press Refresh."
    code, out = P.request("POST", GRAPHQL, {"Authorization": token}, {"query": query, "variables": variables})
    if code != 200 or not isinstance(out, dict) or out.get("errors"):
        said = ((out.get("errors") or [{}])[0].get("message") or out.get("message")) if isinstance(out, dict) else None
        return None, f"Linear answered {code or 'nothing (not reached)'}" + (f": {said}" if said else ".")
    return out.get("data") or {}, None


def refresh(g):
    g, k = Path(g), key_of(g)
    if not k:
        return {"ok": False, "status": "This task names no Linear issue."}
    data, why = linear(g, READ, {"i": k})
    issue = (data or {}).get("issue")
    if not issue:
        return {"ok": False, "status": why or f"Linear has no issue {k}."}
    states = sorted((issue.get("team") or {}).get("states", {}).get("nodes") or [], key=lambda s: s.get("position") or 0)
    old = R.load(g / "linear.json", {})
    board = {"key": issue.get("identifier") or k, "id": issue["id"], "url": issue.get("url"), "title": issue.get("title"),
             "team": (issue.get("team") or {}).get("key"), "status": (issue.get("state") or {}).get("name"),
             "statuses": [{"id": s["id"], "name": s["name"]} for s in states], "fetched_at": R.now(), "set_by_app": old.get("set_by_app")}
    R.save_json(g / "linear.json", board)
    differs = bool(board["set_by_app"]) and board["set_by_app"] != board["status"]
    return {"ok": True, "board": {**board, "differs": differs, "linear_write": mode()}}


def team_issues(g: Path, after: str | None = None) -> dict:
    k = key_of(g)
    team = k.split("-")[0] if k else R.load(Path(g) / "linear.json", {}).get("team")
    if not team:
        return {"ok": False, "status": "This task names no Linear issue, so its team is not known."}
    data, why = linear(g, TEAM_OPEN, {"t": team, "a": after})
    if why:
        return {"ok": False, "status": why}
    found = (data or {}).get("issues") or {}
    nodes, page = found.get("nodes") or [], found.get("pageInfo") or {}
    return {"ok": True, "team": team, "fetched_at": R.now(), "next": page.get("endCursor") if page.get("hasNextPage") else None, "issues": [
        {"key": n.get("identifier"), "title": n.get("title"), "url": n.get("url"), "priority": n.get("priority"), "updated_at": n.get("updatedAt"),
         "status": (n.get("state") or {}).get("name"), "assignee": (n.get("assignee") or {}).get("name")} for n in nodes]}


def write(g, event, confirmed=False):
    g, to = Path(g), status_for(event)
    if not to:
        return {"ok": True, "skipped": True, "status": f"{event} leaves the Linear status as it is."}
    m = mode()
    if m == "off":
        return {"ok": True, "skipped": True, "status": "Linear changes are off in the board settings; nothing was changed."}
    off = R.SET.outside_refusal("linear")
    if off:
        return {"ok": True, "skipped": True, "status": off[0].upper() + off[1:]}
    k = key_of(g)
    if m == "ask" and not confirmed:
        return {"ok": False, "need": "ask", "to": to, "status": f"Change {k or 'the issue'} in Linear to {to}?"}
    got = refresh(g)
    if not got["ok"]:
        return got
    b = got["board"]
    if b["team"] and b["team"] != b["key"].split("-")[0]:
        return {"ok": False, "status": f"{b['key']} is not on the {b['key'].split('-')[0]} team; ai_sloth changes only the task's own team."}
    sid = next((s["id"] for s in b["statuses"] if s["name"].lower() == to.lower()), None)
    if not sid:
        return {"ok": False, "status": f"The Linear team has no status named {to}; set the status names in the board settings."}
    data, why = linear(g, WRITE, {"i": b["id"], "s": sid})
    if not (data or {}).get("issueUpdate", {}).get("success"):
        return {"ok": False, "status": why or "Linear did not change the status."}
    R.save_json(g / "linear.json", {**R.load(g / "linear.json", {}), "status": to, "set_by_app": to})
    R.record(g, "linear-writes.jsonl", {"at": R.now(), "by": "user" if confirmed else "app", "what": f"{b['key']} to {to}"})
    return {"ok": True, "status": f"{b['key']} is now {to} in Linear."}


def main(argv):
    if len(argv) == 3 and argv[1] == "refresh":
        res = refresh(argv[2])
    elif len(argv) in (3, 4) and argv[1] == "team":
        res = team_issues(argv[2], argv[3] if len(argv) == 4 else None)
    elif len(argv) in (4, 5) and argv[1] == "write":
        try:
            res = write(argv[2], argv[3], argv[4:] == ["--yes"])
        except R.SET.Wrong as e:
            res = {"ok": False, "status": f"The Linear status names in your settings cannot be read: {e}"}
    else:
        print(HELP, file=sys.stderr)
        return 2
    print(json.dumps(res))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
