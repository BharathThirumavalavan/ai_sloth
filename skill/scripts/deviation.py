#!/usr/bin/env python3
"""Deviation checks (ai_sloth tasks): after a build step, compare what really changed with the approved approach cards.

  deviation.py check <group> [--staged] [--transcript <path>] [--hook]
        compare every repository the task reached with the approved approach: the tree diff, the code rules of the
        user's notepads (rules.py) and the data-writing commands first, then two models in parallel, given the notepads too. Any finding, failure or a diff over the cap opens
        a deviation card (approach/paused.json); work goes on, and new items ask the builder for its reason ("message").
        Prints JSON; exit 0 when no card is open, 3 when one is.
        --staged checks what is staged (before a commit card); --transcript is the session's transcript (Stop hook);
        --hook reads the Stop hook's input on stdin for it and always exits 0. With no approved approach card for the
        current plan version nothing is compared (the guard keeps the code closed then).
        A clean check while the user's Reject of the pausing card stands ends the pause: the builder put it back.
  deviation.py baseline <group> c<n>   save approach/c<n>.base.json: head and base tree of every task repository
  deviation.py allowed <group>         the files the approved approach cards and kept deviations allow (JSON)
  deviation.py keep <group> c<n>       the user approved deviation card c<n> (Keep): its items join approach/extra.json
  deviation.py undo <group> c<n>       the user rejected deviation card c<n> (Undo): flagged files go back to the base tree
  deviation.py report <group>          the "Build: as planned" or "Build: changed from the plan" note since the last report

Files in <group>/approach/ (written by the engine only):
  c<n>.base.json   {"card", "at", "repos": {<repository path>: {"head", "base_tree"}}}
  extra.json       kept deviation items and rule waivers; the files among them count as approved, a rule item's never does
  paused.json      {"card", "checks", "at", "items"}: the open deviation card; only a Reject of it stops other changes
  checks/<n>.json  every check, clean or not
  repos.json       repositories found in transcripts; seen.json how far each transcript was read
  decisions.jsonl  keep and undo, one row each"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cards  # noqa: E402
import disk  # noqa: E402
import rules  # noqa: E402

MODELS = ("sonnet", "opus")
CHECK_CMD = os.environ.get("CLAUDE_GROUP_CHECK_CMD", "claude")
TIMEOUT = float(os.environ.get("CLAUDE_GROUP_DEVIATION_TIMEOUT", "240"))
CAP = 4000  # diff lines
# The design's three, plus their glob forms: the plain ones miss a nested .env.local and a top-level credentials/ folder.
EXCLUDE = (":!*.env", ":!.env*", ":!**/credentials/**",
           ":(exclude,glob)**/*.env", ":(exclude,glob)**/.env*", ":(exclude,glob)**/credentials/**")
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
KINDS = ("file", "function", "constant", "behaviour", "data", "command", "system", "rule")
WRITE_TOOLS = ("Edit", "Write", "MultiEdit", "NotebookEdit")
STATUS = {"A": "added", "M": "changed", "D": "deleted", "T": "changed"}
CHANGE = {"A": "new", "M": "edit", "T": "edit", "D": "delete"}
PROMPT = """You compare a finished build step with the approach the user approved, before anyone builds on it.
You get the approved approach (JSON), differences the user already accepted, the unified diff of every repository from the approved starting point, and the commands run since the last check.
List every difference, however small: a file, function, constant, behaviour, stored data, command or system that the approach does not name or describes differently. New code that changes stored data by itself (at start-up, on a timer, in a migration or a sweep) is a difference unless the approach's data_changed or data_deleted says so. A changed limit, timeout or threshold is a difference unless the approach's constants name it. A command that writes, deletes or migrates data, or reaches a system the approach does not list, is a difference.
Do not list what the approach or the accepted differences already cover.
You also get the user's guidelines (their notepads, for every task). Judge every added line against them: a breach is an item of kind "rule" whose "rule" is the guideline's id (C7), or its notepad's name when the line has none. An accepted difference of kind rule with the same text is no breach.
Answer with JSON only, no prose: {"verdict": "match" or "mismatch", "items": [{"kind": "file|function|constant|behaviour|data|command|system|rule", "what": "one plain line", "evidence": "file and line, or the command", "approach_row": "the step or row it concerns, or none", "rule": "only for kind rule"}]}. The verdict is match only when items is empty."""


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def save(path, data):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    disk.save(path, json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def run_git(repo, *args, env=None, input=None):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=120, env=env, input=input)
    if r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args[:2])} in {repo}: {(r.stderr or r.stdout).strip()[:200]}")
    return r.stdout


def toplevel(path):
    p = Path(path).expanduser()
    while not p.is_dir() and p != p.parent:
        p = p.parent
    r = subprocess.run(["git", "-C", str(p), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    return str(Path(r.stdout.strip()).resolve()) if r.returncode == 0 and r.stdout.strip() else None


OWN_REPO = toplevel(Path(__file__).resolve().parent)  # the engine's own repository: every helper call names it, and it is never task code


def blob(repo, tree, path):
    """A file's text in a tree; None when it is not there or not text."""
    r = subprocess.run(["git", "-C", repo, "cat-file", "blob", f"{tree}:{path}"], capture_output=True, timeout=60)
    try:
        return r.stdout.decode() if r.returncode == 0 and b"\0" not in r.stdout else None
    except UnicodeDecodeError:
        return None


def head_tree(repo):
    r = subprocess.run(["git", "-C", repo, "rev-parse", "--verify", "-q", "HEAD^{tree}"], capture_output=True, text=True)
    return r.stdout.strip() or EMPTY_TREE


def task_repos(g):
    """The repositories in the task's folders: each folder that is one, and those one level down."""
    out = set()
    for d in {Path(c) for c in (load(g / "group.json", {}).get("cwd") or {}).values() if c and Path(c).is_dir()}:
        out |= {str(p.resolve()) for p in [d, *d.iterdir()] if p.is_dir() and (p / ".git").exists()}
    return out


def capture(repo):
    """The working tree as a tree object, untracked files included, env files and credentials/ never. git add refuses
    when a skip pattern names an ignored file, so the files come from git's own list, which leaves ignored ones out."""
    listed = run_git(repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ".", *EXCLUDE).split("\0")
    keep = [f.rstrip("/") for f in dict.fromkeys(listed) if f and os.path.lexists(Path(repo) / f)]
    with tempfile.TemporaryDirectory() as t:
        env = {**os.environ, "GIT_INDEX_FILE": f"{t}/index"}
        run_git(repo, "update-index", "--add", "-z", "--stdin", env=env, input="".join(f + "\0" for f in keep))
        return run_git(repo, "write-tree", env=env).strip()


def baseline(g, cid):
    repos = {}
    for r in sorted(task_repos(g)):
        try:  # a repository git cannot read is left out, so it never blocks the others; check() then treats it as one with no baseline
            tree = capture(r)
        except (OSError, RuntimeError, subprocess.SubprocessError):
            continue
        head = subprocess.run(["git", "-C", r, "rev-parse", "--verify", "-q", "HEAD"], capture_output=True, text=True).stdout.strip() or None
        repos[r] = {"head": head, "base_tree": tree}
    save(g / "approach" / f"{cid}.base.json", {"card": cid, "at": time.time(), "repos": repos})
    return repos


def bases(g, approved):
    """{repo: base_tree} from the earliest baseline that names the repo, and the time of the earliest baseline."""
    out, first = {}, None
    for c in sorted(approved, key=lambda c: int(c["id"][1:])):
        b = load(g / "approach" / f"{c['id']}.base.json", None)
        if not b:
            raise RuntimeError(f"approach card {c['id']} has no baseline (approach/{c['id']}.base.json)")
        first = b.get("at") if first is None else first
        for r, v in b["repos"].items():
            out.setdefault(str(Path(r).resolve()), v["base_tree"])
    return out, first


def mask(text, names):
    for n in names:
        text = re.sub(rf"\b({re.escape(n)}=)(?!\$)\S+", r"\1***", text)
    return re.sub(r"(Bearer\s+)(?!\$)[^\s'\"]+", r"\1***", text)


def transcript_entries(g, transcript):
    """Tool inputs (never outputs) of the session's transcript and its subagents', since the last check: [(tool, input, cwd)]."""
    if not transcript:
        return [], {}
    main = Path(transcript)
    seen, out = load(g / "approach" / "seen.json", {}), []
    for f in [main, *sorted(main.with_suffix("").glob("subagents/*.jsonl"))]:
        try:
            lines = f.read_text(errors="replace").splitlines()
        except OSError:
            continue
        for line in lines[seen.get(str(f), 0):]:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            content = (d.get("message") or {}).get("content") if isinstance(d, dict) else None
            for b in content if isinstance(content, list) else []:
                if isinstance(b, dict) and b.get("type") == "tool_use" and isinstance(b.get("input"), dict):
                    out.append((b.get("name"), b["input"], d.get("cwd") or ""))
        seen[str(f)] = len(lines)
    return out, seen


PATHS = re.compile(r"""(?:^|[\s'"=(])(~?/[^\s'";|&<>()]+)""")
CD = re.compile(r"""(?:^|[;&|(]|\s)(?:cd|pushd)\s+['"]?([^\s'";|&)]+)""")
GIT_C = re.compile(r"""\bgit\s+-C\s+['"]?([^\s'";|&)]+)""")


def named_repos(entries):
    """Repositories a command names (cd X, git -C X, absolute paths) or a file tool wrote in."""
    named = set()
    for tool, ti, cwd in entries:
        if tool == "Bash":
            cmd = str(ti.get("command") or "")
            named |= {str(Path(cwd or "/", os.path.expanduser(p))) for rx in (CD, GIT_C, PATHS) for p in rx.findall(cmd)}
        elif tool in WRITE_TOOLS:
            named |= {str(Path(cwd or "/", str(ti[k]))) for k in ("file_path", "notebook_path") if ti.get(k)}
    return {t for t in map(toplevel, named) if t and t != OWN_REPO}


def command_findings(cmds, listed):
    """Data-writing commands (cards.data_write) that neither an approach nor a kept deviation lists."""
    data_write = getattr(cards, "data_write", None)
    if data_write is None:  # no command classifier in the guard (parked): the commands go to the two models only
        return []
    pattern = lambda s: re.escape(" ".join(s.split())).replace(re.escape("<id>"), r"\S+")
    out = []
    for c in cmds:
        try:
            writes = data_write(c)
        except Exception as e:  # noqa: BLE001  fail closed: a command that cannot be judged is a finding
            out.append({"kind": "check", "what": f"check could not run: command not classified ({e})", "cmd": c, "source": "mechanical"})
            continue
        if writes and not any(re.fullmatch(pattern(l), " ".join(c.split())) for l in listed):
            out.append({"kind": "command", "what": f"a command that writes data is not on the approach: {c[:200]}", "cmd": c,
                        "undo": "cannot be undone", "source": "mechanical"})
    return out


def ask_model(model, text, prompt=PROMPT, timeout=TIMEOUT):
    t0 = time.time()
    try:
        r = subprocess.run([CHECK_CMD, "-p", "--model", model, "--tools", "", "--strict-mcp-config", "--no-session-persistence",
                            "--setting-sources", "", "--system-prompt", prompt], input=text, capture_output=True, text=True, timeout=timeout)
        if r.returncode != 0:
            raise ValueError(f"exit {r.returncode}")
        a = json.loads(r.stdout[r.stdout.index("{"):r.stdout.rindex("}") + 1])
        items = a.get("items")
        if a.get("verdict") not in ("match", "mismatch") or not isinstance(items, list) or not all(
                isinstance(i, dict) and i.get("kind") in KINDS and isinstance(i.get("what"), str) and i["what"].strip() for i in items):
            raise ValueError("the answer is not in the asked form")
        if a["verdict"] == "mismatch" and not items:
            items = [{"kind": "behaviour", "what": "the check says the build differs, but named nothing", "evidence": "", "approach_row": "none"}]
        return {"ok": True, "verdict": a["verdict"], "items": [{**i, "source": model} for i in items], "seconds": round(time.time() - t0, 1)}
    except subprocess.TimeoutExpired:
        err = f"took over {timeout:g} s"
    except (OSError, ValueError) as e:
        err = str(e) or type(e).__name__
    return {"ok": False, "error": err, "seconds": round(time.time() - t0, 1),
            "items": [{"kind": "check", "what": f"check could not run: {model} {err}", "source": model}]}


def card_spec(items, approach_ids, n):
    many = f"{len(items)} difference{'s' if len(items) != 1 else ''}"
    return {"type": "approval", "kind": "deviation", "title": "The build differs from the approved approach",
            "why": f"{many} found after a build step; building goes on, and the builder gives its reason for each in the chat",
            "scope": "main issue",
            "what_will_happen": ["Approve: what differs joins the approved approach",
                                 "Reject: the builder puts back only what is listed, changing nothing else until then, and the check runs again",
                                 "Commands that already ran cannot be undone"],
            "what_else_changes": [], "after_approve_you_will_be_asked": [],
            "exact": {"check": n, "approach": approach_ids, "items": items}}


def pause(g, n, items, approach_ids):
    """Write paused.json and issue the deviation card, or a new version of it while unanswered. The pause holds even when no card can be issued."""
    old = load(g / "approach" / "paused.json", {})
    waiting = next((c for c in cards.listing(g) if c["id"] == old.get("card") and c["newest"] and c["state"] == "waiting"), None)
    known = {json.dumps(i, sort_keys=True) for i in (waiting["exact"]["items"] if waiting else [])}
    fresh = [i for i in items if json.dumps(i, sort_keys=True) not in known]  # the builder is asked for its reason once per item
    if waiting and not fresh:
        return {**old, "fresh": []}
    if waiting:
        items = list({json.dumps(i, sort_keys=True): i for i in waiting["exact"]["items"] + items}.values())
    try:
        made = cards.new(g, card_spec(items, approach_ids, n), replaces=waiting["id"] if waiting else None)
    except Exception as e:  # noqa: BLE001  the pause must not depend on the card
        made = {"problems": [f"{type(e).__name__}: {e}"]}
    paused = {"card": made.get("id"), "checks": sorted(set((old.get("checks") or []) + [n])), "at": cards.now(), "items": items,
              **({"card_problems": made["problems"]} if "problems" in made else {})}
    save(g / "approach" / "paused.json", paused)
    return {**paused, "fresh": fresh}


def check(g, staged=False, transcript=None):
    approved = cards.approaches(g)
    base, since = bases(g, approved)
    allow, extra = cards.allowed(g), load(g / "approach" / "extra.json", [])
    entries, seen = transcript_entries(g, transcript)
    secrets = cards.secret_names(g)
    cmds = [mask(str(ti.get("command") or ""), secrets) for tool, ti, _ in entries if tool == "Bash" and ti.get("command")]
    repos = sorted(r for r in task_repos(g) | set(base) | set(load(g / "approach" / "repos.json", [])) | named_repos(entries) if Path(r).is_dir())
    save(g / "approach" / "repos.json", repos)
    findings, per_repo, diff, texts, skipped = [], {}, [], [], {}
    for r in repos:
        b = base.get(r) or head_tree(r)
        try:  # one repository git cannot read (mid-merge, broken, too slow) is skipped, not a pause for every repository
            tree = run_git(r, "write-tree").strip() if staged else capture(r)
            changes = [l.split("\t", 1) for l in run_git(r, "diff", "--no-renames", "--name-status", b, tree, "--", ".", *EXCLUDE).splitlines() if "\t" in l]
        except (OSError, RuntimeError, subprocess.SubprocessError) as e:
            skipped[r] = f"{type(e).__name__}: {e}"[:300]
            continue
        if r not in base and since:  # no baseline (named in a transcript): only what changed after building was approved
            changes = [(s, p) for s, p in changes if not (Path(r) / p).exists() or (Path(r) / p).stat().st_mtime >= since]
        per_repo[r] = {"base": b, "tree": tree, "changes": changes}
        for s, p in changes:
            want = allow.get((r, p))
            if (r, p) not in allow or (want and want != CHANGE.get(s[:1], want)):
                findings.append({"kind": "file", "what": f"{Path(r).name}/{p} {STATUS.get(s[:1], 'changed')}"
                                 + (f", the approach says {want}" if (r, p) in allow else ", not on the approach"),
                                 "repo": r, "path": p, "status": s[:1], "base": b, "source": "mechanical"})
            if s[:1] != "D":
                texts.append((r, p, "" if s[:1] == "A" else blob(r, b, p), blob(r, tree, p)))
        if changes:
            diff += [f"### repository {r}"] + run_git(r, "diff", "--no-renames", "--no-color", "--no-ext-diff", b, tree, "--",
                                                       *[f":(literal){p}" for _, p in changes]).splitlines()
    listed = [c["cmd"] for c in [c for a in approved if isinstance(a["exact"]["commands"], list) for c in a["exact"]["commands"]] + extra
              if isinstance(c, dict) and c.get("cmd")]
    findings += command_findings(cmds, listed)
    found, lint = rules.diff_findings(g, texts, extra)  # the code rules on what the step added, made by any means (sed -i, a script)
    findings += found
    records = [load(f, {}) for f in (g / "approach" / "checks").glob("*.json")]
    n = max([x.get("n", 0) for x in records] or [0]) + 1
    last = max((x for x in records if x.get("staged") == staged), key=lambda x: x.get("n", 0), default=None)
    trees = {r: v["tree"] for r, v in per_repo.items()}
    changed = any(v["changes"] for v in per_repo.values()) and (staged or not last or last.get("trees") != trees)
    models = {}
    if changed and len(diff) > CAP:
        findings.append({"kind": "check", "what": f"the diff is {len(diff)} lines, over the {CAP}-line cap: not checked by the models", "source": "mechanical"})
    elif changed:
        text = (f"Approved approach:\n{json.dumps([a['exact'] for a in approved], indent=1, ensure_ascii=False)}\n\n"
                f"Differences the user already accepted:\n{json.dumps(extra, ensure_ascii=False)}\n\n"
                "Diff from the approved starting point:\n" + "\n".join(diff) + "\n\nCommands run since the last check:\n" + ("\n".join(cmds) or "none")
                + f"\n\nThe user's guidelines:\n{rules.guidelines()}")
        with ThreadPoolExecutor(len(MODELS)) as pool:
            models = dict(zip(MODELS, pool.map(lambda m: ask_model(m, text), MODELS)))
        findings += [i for a in models.values() for i in a["items"]]
    tell = rules.lint_note(g, lint) if changed and not staged else ""
    record = {"n": n, "at": cards.now(), "staged": staged, "transcript": transcript, "trees": trees, "lint_tell": tell,
              "repos": {r: {"base": v["base"], "changes": v["changes"]} for r, v in per_repo.items()},
              "approach": [a["id"] for a in approved], "commands": cmds, "diff_lines": len(diff), "skipped": skipped,
              "models": {m: {k: v for k, v in a.items() if k != "items"} for m, a in models.items()}, "items": findings}
    if findings:
        opened = pause(g, n, findings, record["approach"])
        record["card"], record["fresh"] = opened.get("card"), opened["fresh"]
    else:  # the builder put back what the user rejected: the build matches the approach again, so the pause ends
        held = load(g / "approach" / "paused.json", {}).get("card")
        if held and any(c["id"] == held and c["newest"] and c["state"] == "rejected" for c in cards.listing(g)):
            resolve(g, held, "fixed", [])
    save(g / "approach" / "checks" / f"{n}.json", record)
    if transcript:
        save(g / "approach" / "seen.json", seen)
    return record


def run_check(g, staged, transcript):
    """check() under the group's lock. Anything that breaks it pauses the work too (fail closed)."""
    if not cards.approaches(g):  # nothing is approved to build yet (the guard keeps the code closed): nothing to compare with
        paused = load(g / "approach" / "paused.json", None)
        return {"check": None, "clean": True, "paused": bool(paused), "card": (paused or {}).get("card"), "items": [], "record": None,
                "skipped": "no approved approach card for the current plan version"}
    (g / "approach").mkdir(parents=True, exist_ok=True)
    with disk.locked(g / "approach" / ".lock"):
        try:
            rec = check(g, staged, transcript)
        except Exception as e:  # noqa: BLE001
            n = max([int(p.stem) for p in (g / "approach" / "checks").glob("*.json") if p.stem.isdigit()] or [0]) + 1
            rec = {"n": n, "at": cards.now(), "staged": staged, "transcript": transcript,
                   "items": [{"kind": "check", "what": f"check could not run: {type(e).__name__}: {e}", "source": "mechanical"}]}
            opened = pause(g, n, rec["items"], [])
            rec["card"], rec["fresh"] = opened.get("card"), opened["fresh"]
            save(g / "approach" / "checks" / f"{n}.json", rec)
    paused = load(g / "approach" / "paused.json", None)
    fresh = rec.get("fresh") or []
    return {"check": rec["n"], "clean": not rec["items"], "paused": bool(paused), "card": (paused or {}).get("card"),
            "items": rec["items"], "fresh": fresh, "record": str(g / "approach" / "checks" / f"{rec['n']}.json"),
            **({"lint_tell": f"Lint: {rec['lint_tell']} The user is told in the chat and installs it; never install a package yourself. "
                              "Until then those rules are not checked there: carry on."} if rec.get("lint_tell") else {}),
            **({"message": reason_ask((paused or {}).get("card"), fresh)} if fresh else {})}


def reason_ask(cid, items):
    """What the builder is told about a new deviation: work goes on, and each item needs its reason, once."""
    listed = "; ".join(i["what"] for i in items)
    return (f"DEVIATION: deviation card {cid or '(not issued)'} shows the user what the build did that the approved approach does not name: "
            f"{listed}. Work goes on. Builder: give the coordinator your reason for each, one line each: "
            f"`REASON {cid or 'c?'} — <item>: <why>`. The user decides on the card.")


def decided(g, cid):
    return next((d for d in cards.rows(g / "approach" / "decisions.jsonl") if d.get("card") == cid), None)


def answered(g, cid, states):
    card = next((c for c in cards.listing(g) if c["id"] == cid and c["newest"] and c.get("kind") == "deviation"), None)
    if card is None:
        raise SystemExit(f"There is no deviation card {cid}.")
    if card["state"] not in states:
        raise SystemExit(f"Deviation card {cid} is {card['state']}; this needs the user's answer first.")
    return card


def resolve(g, cid, choice, items):
    with open(g / "approach" / "decisions.jsonl", "a") as fh:
        fh.write(json.dumps({"card": cid, "choice": choice, "at": cards.now(), "items": items}, ensure_ascii=False) + "\n")
    if load(g / "approach" / "paused.json", {}).get("card") == cid:
        (g / "approach" / "paused.json").unlink()


def keep(g, cid):
    card = answered(g, cid, ("approved", "used"))
    if not decided(g, cid):
        save(g / "approach" / "extra.json", load(g / "approach" / "extra.json", []) + [{**i, "card": cid} for i in card["exact"]["items"]])
        resolve(g, cid, "keep", card["exact"]["items"])
    return {"card": cid, "kept": len(card["exact"]["items"])}


def undo(g, cid):
    card = answered(g, cid, ("rejected",))
    if decided(g, cid):
        return {"card": cid, "already": decided(g, cid)["choice"]}
    restored, removed, left = [], [], []
    for i in card["exact"]["items"]:
        if i.get("kind") == "file" and i.get("repo") and i.get("path"):
            where = f"{i['repo']}/{i['path']}"
            if subprocess.run(["git", "-C", i["repo"], "cat-file", "-e", f"{i['base']}:{i['path']}"], capture_output=True).returncode == 0:
                run_git(i["repo"], "restore", f"--source={i['base']}", "--worktree", "--", f":(literal){i['path']}")
                restored.append(where)
            else:
                Path(where).unlink(missing_ok=True)
                removed.append(where)
        else:
            left.append({**i, "undo": "cannot be undone" if i.get("kind") == "command" else "not a file: nothing to restore"})
    resolve(g, cid, "undo", card["exact"]["items"])
    return {"card": cid, "restored": restored, "removed": removed, "not_undone": left}


def report(g):
    """The build note from the check records since the last report: the script's word, not the builder's."""
    last = load(g / "approach" / "reported.json", {}).get("check", 0)
    recs = sorted((x for x in (load(f, {}) for f in (g / "approach" / "checks").glob("*.json")) if x.get("n", 0) > last), key=lambda x: x["n"])
    choice = {d["card"]: d["choice"] for d in cards.rows(g / "approach" / "decisions.jsonl")}
    items = [{**i, "state": {"keep": "kept", "undo": "undone", "fixed": "put back"}.get(choice.get(x.get("card")), "open")} for x in recs for i in x.get("items", [])]
    if recs:
        save(g / "approach" / "reported.json", {"check": recs[-1]["n"]})
    lines = [f"- {i['what']} ({i.get('source', 'mechanical')}): {i['state']}" for i in items]
    return {"note": "\n".join(["Build: changed from the plan" if items else "Build: as planned", *lines]), "items": items, "checks": [x["n"] for x in recs]}


def main(argv):
    cmd = argv[0] if argv else ""
    if cmd not in ("check", "baseline", "allowed", "keep", "undo", "report") or len(argv) < (3 if cmd in ("baseline", "keep", "undo") else 2):
        print(__doc__, file=sys.stderr)
        return 1
    g = Path(argv[1]).resolve()
    if cmd == "check":
        transcript = argv[argv.index("--transcript") + 1] if "--transcript" in argv[:-1] else None
        if "--hook" in argv:  # a Stop hook (the coordinator's): its input on stdin names the transcript
            try:
                hook = json.loads(sys.stdin.read() or "{}")
            except ValueError:
                hook = {}
            if hook.get("stop_hook_active"):
                return 0
            transcript = hook.get("transcript_path") or transcript
        out = run_check(g, "--staged" in argv, transcript)
        if "--hook" in argv and out.get("lint_tell"):  # a Stop hook's block: the session reads the reason and goes on
            out = {**out, "decision": "block", "reason": out["lint_tell"]}
        print(json.dumps(out, ensure_ascii=False))
        return 0 if "--hook" in argv else 3 if out["paused"] else 0
    (g / "approach").mkdir(parents=True, exist_ok=True)
    with disk.locked(g / "approach" / ".lock"):
        out = {"baseline": lambda: baseline(g, argv[2]), "keep": lambda: keep(g, argv[2]), "undo": lambda: undo(g, argv[2]), "report": lambda: report(g),
               "allowed": lambda: [{"repo": r, "path": p, "change": c} for (r, p), c in sorted(cards.allowed(g).items())]}[cmd]()
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
