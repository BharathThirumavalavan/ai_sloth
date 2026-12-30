import itertools
import re
import stat
import threading
from pathlib import Path

import filetree as FT
import group_read as R
import system

WROTE = [0]
STATUS = {}
COUNTS = {}
STATUS_ARGS = ("status", "--porcelain=v2", "-z", "-uall")
LOCKS = {}
LOCKS_GUARD = threading.Lock()


def status_raw(repo, refresh=False):
    key = str(Path(repo).resolve())
    cached = STATUS.get(key)
    if not refresh and cached and cached[0] == WROTE[0]:
        return cached[1]
    raw = R.git(repo, *STATUS_ARGS, "--branch")
    STATUS[key] = (WROTE[0], raw)
    return raw


def invalidate(repo=None):
    if repo is None:
        STATUS.clear()
    else:
        STATUS.pop(str(Path(repo).resolve()), None)


def numstat(repo):
    counts, parts = {}, iter((R.git(repo, "diff", "--numstat", "-z", "HEAD") or "").split("\0"))
    for rec in parts:
        fields = rec.split("\t", 2)
        if len(fields) < 3:
            continue
        added, removed, path = fields
        if not path:
            next(parts, "")
            path = next(parts, "")
        counts[path] = (added, removed)
    return counts


UNTRACKED_MAX = 256 * 1024
UNTRACKED_COUNTED = 500


def untracked_lines(file: Path) -> str:
    try:
        info = file.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > UNTRACKED_MAX:
            return "?"
        data = file.read_bytes()
    except OSError:
        return "?"
    return "?" if b"\0" in data else str(len(data.splitlines()))


def numstat_once(repo: str | Path, current: dict) -> dict:
    tracked = {f["path"] for f in current["staged"] + current["files"] if f["letter"] != "U"}
    known = (status_raw(repo), tuple((p, system.stamp_of(Path(repo) / p)) for p in sorted(tracked)))
    key = str(repo)
    if not tracked:
        return {}
    if key not in COUNTS or COUNTS[key][0] != known:
        counts = numstat(repo)
        if not counts:
            return {}
        COUNTS[key] = (known, counts)
    return COUNTS[key][1]


def team_changes(repo, current):
    if current is None:
        return None
    counts, files = numstat_once(repo, current), {}
    untracked = [f["path"] for f in current["files"] if f["letter"] == "U"]
    lines = {p: untracked_lines(Path(repo) / p) for p in untracked[:UNTRACKED_COUNTED]}
    for item in current["staged"] + current["files"]:
        path = item["path"]
        added, removed = counts.get(path, ("0", "0"))
        if item["letter"] == "U":
            added = lines.get(path, "?")
        files[path] = (path, item["letter"], added, removed)
    return sorted(files.values())


def change(path, letter, old=None):
    return {"path": path, "letter": letter, **({"from": old} if old else {})}


GIT_LETTER = {"M": "M", "T": "M", "A": "A", "C": "A", "D": "D", "R": "R"}
FIELDS_BEFORE_PATH = {"1": 8, "2": 9, "u": 10, "?": 1}


def name_status(raw: str | None) -> list[dict]:
    files, it = [], iter((raw or "").split("\0"))
    for status in it:
        old = next(it, "") if status[:1] in ("R", "C") else None
        path = next(it, "")
        if status and status != "U":
            files.append(change(path, GIT_LETTER.get(status[0], "M"), old))
    return files


def changes_from_status(raw: str | None) -> dict | None:
    if raw is None:
        return None
    out, it = {"staged": [], "files": []}, iter(raw.split("\0"))
    for rec in it:
        kind = rec[:1]
        if kind not in FIELDS_BEFORE_PATH:
            continue
        fields = rec.split(" ", FIELDS_BEFORE_PATH[kind])
        old = next(it, "") if kind == "2" else None
        if kind in "?u":
            out["files"].append(change(fields[-1], "U" if kind == "?" else "C"))
            continue
        xy = fields[1]
        if xy[0] in GIT_LETTER:
            out["staged"].append(change(fields[-1], GIT_LETTER[xy[0]], old if xy[0] in "RC" else None))
        if xy[1] in GIT_LETTER:
            out["files"].append(change(fields[-1], GIT_LETTER[xy[1]]))
    return out


def last_touched(views: list[dict]) -> float:
    return max((touched_at(Path(v["repo"]) / f["path"]) for v in views for f in v["staged"] + v["files"]), default=0)


def touched_at(path: Path) -> float:
    # A deleted file leaves its time on its folder.
    for p in (path, path.parent):
        try:
            return system.changed_at(p.lstat())
        except OSError:
            continue
    return 0


def branch_info(raw: str) -> dict:
    heads = itertools.takewhile(lambda rec: rec.startswith("# "), raw.split("\0"))
    return dict(rec[2:].split(" ", 1) for rec in heads if " " in rec[2:])


def changes_of(repo, refresh=True):
    return changes_from_status(status_raw(repo, refresh=refresh))


def branch_of(repo):
    return (R.git(repo, "branch", "--show-current") or "").strip()


def upstream_of(repo):
    return (R.git(repo, "rev-parse", "--abbrev-ref", "@{upstream}") or "").strip()


def git_dir(repo):
    return Path((R.git(repo, "rev-parse", "--absolute-git-dir") or "").strip() or repo)


def state_of(repo):
    return state_in(git_dir(repo))


def state_in(gd: Path) -> str:
    return "rebase" if (gd / "rebase-merge").is_dir() or (gd / "rebase-apply").is_dir() else "merge" if (gd / "MERGE_HEAD").is_file() else ""


def rebasing_branch(gd):
    for kind in ("rebase-merge", "rebase-apply"):
        try:
            return (gd / kind / "head-name").read_text(encoding="utf-8").strip().removeprefix("refs/heads/")
        except OSError:
            continue
    return ""


def merge_message(gd):
    found = [f for f in (gd / "MERGE_MSG", gd / "rebase-merge" / "message", gd / "rebase-apply" / "msg") if f.is_file()]
    if not found:
        return ""
    raw = found[0].read_text(encoding="utf-8", errors="replace")
    lines = ["" if not line.strip() else line for line in raw.splitlines() if not line.lstrip().startswith("#")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def git_folders(repo: str | Path, own: Path) -> tuple[Path, Path]:
    if own.is_dir():
        return own, own
    dirs = (R.git(repo, "rev-parse", "--absolute-git-dir", "--git-common-dir") or "").splitlines()
    return (Path(dirs[0]), Path(repo, dirs[1]).resolve()) if len(dirs) == 2 else (Path(repo), own)


def view(repo):
    head = {"repo": repo, "name": Path(repo).name}
    raw = status_raw(repo)
    changed = changes_from_status(raw)
    if changed is None:
        return {**head, "error": f"git cannot read {Path(repo).name}.", "staged": [], "files": []}
    info, own = branch_info(raw), (Path(repo) / ".git").resolve()
    gd, common = git_folders(repo, own)
    branch, state = info.get("branch.head", "").removeprefix("(detached)"), state_in(gd)
    ahead, behind = info.get("branch.ab", "+0 -0").split()
    return {**head, "branch": branch or (state == "rebase" and rebasing_branch(gd)) or info.get("branch.oid", "").removeprefix("(initial)")[:7],
            "detached": not branch, "upstream": info.get("branch.upstream", ""), "state": state,
            "message": merge_message(gd) if state else "", "worktree": common != own, "main": system.shell_path(common.parent) if common != own else "", "ahead": int(ahead), "behind": -int(behind), **changed}


def commit_of(repo, commit):
    if not re.fullmatch(r"[0-9a-fA-F]{4,40}", str(commit)):
        return None
    found = (R.git(repo, "rev-list", "--parents", "-n", "1", str(commit), "--") or "").split()
    if not found:
        return None
    return found[0], found[1] if len(found) > 1 else empty_tree(repo)


def empty_tree(repo: str) -> str:
    return (R.git(repo, "hash-object", "-t", "tree", "/dev/null") or "").strip()


def tree_on(repo: str, tree: str, parent: str) -> tuple[str, str] | None:
    if not re.fullmatch(r"[0-9a-f]{40,64}", str(tree)) or not re.fullmatch(r"([0-9a-f]{40,64})?", str(parent)):
        return None
    there = all((R.git(repo, "cat-file", "-t", name) or "").strip() == kind for name, kind in ((tree, "tree"), (parent, "commit")) if name)
    return (tree, parent or empty_tree(repo)) if there else None


def commit_files(repo, commit):
    found = commit_of(repo, commit)
    if not found:
        return {"error": "not a commit of this repository"}
    return {"files": name_status(R.git(repo, "diff", "--name-status", "-z", "-M", found[1], found[0]))}


LOGIN_IN_LINK = re.compile(r"(\w+://)[^/@\s]+@")
KEYLIKE = re.compile(r"(^|/)(\.env(\.(?!example$)[^/]*)?|credentials/.*|[^/]*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa|dsa))$")
NEXT_STEP = ((re.compile(r"authentication failed|could not read username|permission denied \(publickey\)|terminal prompts disabled", re.I),
              "Sign in to the remote with git in a terminal once, then try again."),
             (re.compile(r"no configured push destination|does not appear to be a git repository|no remote repository specified|no such remote", re.I),
              "Add a remote in a terminal (git remote add origin <address>), then try again."),
             (re.compile(r"conflict|unmerged", re.I), "Resolve the files marked ! in Merge Changes, then Continue."),
             (re.compile(r"would be overwritten|commit your changes or stash them", re.I), "Commit or stash your changes, then try again."))
NO_UPSTREAM = re.compile(r"has no upstream branch", re.I)
LITERAL = "--literal-pathspecs"


def repo_lock(repo: str) -> threading.Lock:
    with LOCKS_GUARD:
        return LOCKS.setdefault(str(git_dir(repo)), threading.Lock())


def git_act(repo, done, *args, env=None):
    with repo_lock(repo):
        WROTE[0] += 1
        code, out, err = R.git_run(repo, *args, timeout=120, env=env)
    said = LOGIN_IN_LINK.sub(r"\1", (out.strip() or err.strip()) if code == 0 else (err.strip() or out.strip()))
    if code != 0:
        said = said or "git failed and said nothing."
        return {"ok": False, "status": f"{Path(repo).name}: not {done}. {said}", "said": said,
                "next": next((step for found, step in NEXT_STEP if found.search(said)), "Fix it in a terminal, then try again.")}
    return {"ok": True, "status": f"{Path(repo).name}: {done}." + (f" {said.splitlines()[-1]}" if said else "")}


PULL_HOW = {None: (), "rebase": ("--rebase",)}


def named(word):
    return isinstance(word, str) and bool(word.strip()) and not word.startswith("-")


def publish_needed(repo, done, names):
    return {**done, "need": "publish", "branch": branch_of(repo), "remotes": names}


def branches(repo):
    raw = R.git(repo, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes") or ""
    return {"current": branch_of(repo),
            "branches": [{"name": ref.split("/", 2)[2], "remote": ref.startswith("refs/remotes/")} for ref in raw.split() if not ref.endswith("/HEAD")],
            "tags": (R.git(repo, "for-each-ref", "--format=%(refname:short)", "refs/tags") or "").split()}


def branch_names(repo, remote):
    return {b["name"] for b in branches(repo)["branches"] if b["remote"] == remote}


def refs_of(repo):
    found = branches(repo)
    return {b["name"] for b in found["branches"]} | set(found["tags"])


def remotes(repo):
    return {"remotes": (R.git(repo, "remote") or "").split()}


def pull(repo, how=None, remote=None, branch=None):
    if how not in PULL_HOW:
        return {"error": "not a way of pulling this window knows"}
    if remote is None:
        return git_act(repo, "pulled", "pull", *PULL_HOW[how])
    if not (named(remote) and named(branch) and f"{remote}/{branch}" in branch_names(repo, True)):
        return {"ok": False, "status": "Not pulled: that remote has no such branch."}
    return git_act(repo, "pulled", "pull", *PULL_HOW[how], remote, branch)


def sync(repo, rebase=False):
    if not upstream_of(repo):
        said = f"The branch '{branch_of(repo)}' has no upstream branch."
        return publish_needed(repo, {"ok": False, "status": f"Not synced: {said}", "said": said}, remotes(repo)["remotes"])
    pulled = pull(repo, "rebase" if rebase else None)
    return git_act(repo, "synced", "push") if pulled["ok"] else pulled


def fetch(repo, prune=False, every=False):
    return git_act(repo, "fetched", "fetch", *(["--prune"] if prune else []), *(["--all"] if every else []))


def push(repo, remote=None, force=False, main_ok=False):
    branch, names = branch_of(repo), remotes(repo)["remotes"]
    if remote is not None and remote not in names:
        return {"ok": False, "status": f"Not pushed: {Path(repo).name} has no remote named {remote}."}
    if force and branch in ("main", "master") and not main_ok:
        return {"ok": False, "need": "main", "status": f"Not pushed: force pushing {branch} needs your second yes."}
    to = [*([] if upstream_of(repo) else ["-u"]), remote, branch] if remote else []
    done = git_act(repo, "force pushed" if force else "pushed", "push", *(["--force-with-lease"] if force else []), *to)
    if not done["ok"] and remote is None and names and NO_UPSTREAM.search(done["said"]):
        return publish_needed(repo, done, names)
    return done


def commit(repo, message="", only=None, amend=False, signoff=False, force=False):
    if only not in (None, "staged", "all"):
        return {"error": "not a way of committing this window knows"}
    changed, state, message = changes_of(repo) or {"staged": [], "files": []}, state_of(repo), str(message)
    if not message.strip() and not amend and not state:
        return {"ok": False, "status": "Not committed: write a message first."}
    if any(f["letter"] == "C" for f in changed["files"]):
        return {"ok": False, "status": "Not committed: resolve the conflicts first."}
    staged_only = only == "staged" or (only is None and changed["staged"])
    paths = [] if staged_only else [f["path"] for f in changed["files"]]
    if not changed["staged"] and not paths and not amend and not state:
        return {"ok": False, "status": f"Not committed: {'nothing is staged' if staged_only else 'nothing has changed'}."}
    going = changed["staged"] + ([] if staged_only else changed["files"])
    keys = [] if force else sorted({f["path"] for f in going if f["letter"] != "D" and KEYLIKE.search(f["path"])})
    if keys:
        return {"ok": False, "need": "force", "paths": keys, "status": f"This file looks like it holds a key: {', '.join(keys)}"}
    if paths and not (added := git_act(repo, "committed", LITERAL, "add", "-A", "--", *paths))["ok"]:
        return added
    if state == "rebase":
        return git_act(repo, "continued the rebase", "rebase", "--continue", env={"GIT_EDITOR": "true", "GIT_SEQUENCE_EDITOR": "true"})
    words = ["-m", message] if message.strip() else ["--no-edit"]
    return git_act(repo, "committed", "commit", "-q", *words, *(["--amend"] if amend else []), *(["--signoff"] if signoff else []))


def undo_commit(repo, merge_ok=False):
    found = (R.git(repo, "rev-list", "--parents", "-n", "1", "HEAD", "--") or "").split()
    if not found:
        return {"ok": False, "status": "Not undone: there is no commit yet."}
    if len(found) > 2 and not merge_ok:
        return {"ok": False, "need": "merge", "status": "Not undone: the last commit is a merge; undoing it needs your yes."}
    message = (R.git(repo, "log", "-1", "--format=%B") or "").strip()
    done = git_act(repo, "undid the last commit", *(["reset", "-q", "--soft", "HEAD~"] if len(found) > 1 else ["update-ref", "-d", "HEAD"]))
    return {**done, "message": message} if done["ok"] else done


def rebase_abort(repo):
    if state_of(repo) != "rebase":
        return {"ok": False, "status": "Not aborted: no rebase is in progress."}
    return git_act(repo, "aborted the rebase", "rebase", "--abort")


def merge_abort(repo: str) -> dict:
    if state_of(repo) != "merge":
        return {"ok": False, "status": "Not aborted: no merge is in progress."}
    return git_act(repo, "aborted the merge", "merge", "--abort")


GROUP_NAME = {"files": "Changes", "staged": "Staged Changes"}


def changes_in(repo: str, group: str, paths: list[str]) -> list[dict]:
    if group == "staged":
        return name_status(R.git(repo, "diff", "--cached", "--name-status", "-z", "-M"))
    return (changes_from_status(R.git(repo, LITERAL, *STATUS_ARGS, "--", *paths)) or {"files": []})["files"]


def pick_or_refuse(repo, group, paths, verb):
    if isinstance(paths, list) and paths and all(isinstance(p, str) and p for p in paths):
        by = {f["path"]: f for f in changes_in(repo, group, paths)}
        if all(p in by for p in paths):
            return [by[p] for p in paths], None
    return None, {"ok": False, "status": f"Not {verb}: that file is no longer in {GROUP_NAME[group]}."}


CONFLICT_MARK = re.compile(rb"^(?:<{7}|>{7})(?: |\r?$)", re.M)


def has_markers(file: Path) -> bool:
    try:
        return bool(CONFLICT_MARK.search(file.read_bytes()))
    except OSError:
        return False


def stage(repo: str, paths: list, force: bool = False) -> dict:
    files, refused = pick_or_refuse(repo, "files", paths, "staged")
    if refused:
        return refused
    marked = [] if force else [f["path"] for f in files if f["letter"] == "C" and has_markers(Path(repo) / f["path"])]
    if marked:
        return {"ok": False, "need": "force", "status": f"Not staged: {', '.join(marked)} still holds conflict markers "
                "(<<<<<<< or >>>>>>>). Resolve them first, or stage anyway."}
    return git_act(repo, "staged", LITERAL, "add", "-A", "--", *[f["path"] for f in files])


def unstage(repo: str, paths: list) -> dict:
    files, refused = pick_or_refuse(repo, "staged", paths, "unstaged")
    if refused:
        return refused
    named_paths = [p for f in files for p in (f["path"], f.get("from")) if p]
    if not R.git(repo, "rev-parse", "-q", "--verify", "HEAD"):
        return git_act(repo, "unstaged", LITERAL, "rm", "-q", "--cached", "--", *named_paths)
    return git_act(repo, "unstaged", LITERAL, "restore", "--staged", "--", *named_paths)


def delete_untracked(repo: str, loose: list[Path]) -> list[str]:
    WROTE[0] += 1
    failed = []
    for p in loose:
        try:
            p.unlink()
        except OSError as e:
            failed.append(f"{p.relative_to(repo).as_posix()} ({e.strerror})")
    return failed


def discard(repo: str, paths: list) -> dict:
    files, refused = pick_or_refuse(repo, "files", paths, "discarded")
    if refused:
        return refused
    loose = [Path(repo) / f["path"] for f in files if f["letter"] == "U"]
    if folder := next((p for p in loose if p.is_dir() and not p.is_symlink()), None):
        return {"ok": False, "status": f"Not discarded: {folder.relative_to(repo).as_posix()} is a folder with a git repository of its own. Delete it yourself if you mean to."}
    tracked = [f["path"] for f in files if f["letter"] not in "UC"]
    conflicted = [f["path"] for f in files if f["letter"] == "C"]
    done = {"ok": True, "status": f"{Path(repo).name}: discarded."}
    if tracked:
        done = git_act(repo, "discarded", LITERAL, "restore", "--", *tracked)
    if done["ok"] and conflicted:
        done = git_act(repo, "discarded", LITERAL, "checkout", "HEAD", "--", *conflicted)
    if done["ok"] and (failed := delete_untracked(repo, loose)):
        return {"ok": False, "status": f"{Path(repo).name}: not discarded: {', '.join(failed)}."}
    return done


GLOB = re.compile(r"([*?\[\]\\])")


BLOCK_KEYS = ("originalStartLineNumber", "originalEndLineNumber", "modifiedStartLineNumber", "modifiedEndLineNumber")


def not_staged(why: str) -> dict:
    return {"ok": False, "status": f"Not staged: {why}", "error": f"Not staged: {why}"}


def lines_of(data: bytes | None) -> list[str]:
    return (data or b"").decode("utf-8", "surrogateescape").splitlines(keepends=True)


def patch_lines(sign: str, lines: list[str]) -> str:
    return "".join(sign + x + ("" if x.endswith("\n") else "\n\\ No newline at end of file\n") for x in lines)


def as_git_stores(repo: str, lines: list[str]) -> list[str]:
    if not system.WINDOWS or (R.git(repo, "config", "core.autocrlf") or "").strip() not in ("true", "input"):
        return lines
    return [x.replace("\r\n", "\n") for x in lines]


def stage_block(repo: str, path: str, change: dict) -> dict:
    nums = [change.get(k) for k in BLOCK_KEYS] if isinstance(change, dict) else []
    shown = [change.get("before"), change.get("after")] if isinstance(change, dict) else []
    good = len(nums) == 4 and all(type(n) is int and n >= 0 for n in nums) and all(isinstance(s, list) for s in shown)
    if not good:
        return not_staged("that is not a change block of the diff.")
    try:
        file = FT.locate(repo, path)
    except ValueError as e:
        return not_staged(str(e))
    os_, oe, ms, me = nums
    new_file = not (R.git(repo, LITERAL, "ls-files", "--", path) or "").strip()
    if new_file and not git_act(repo, "staged", LITERAL, "add", "--intent-to-add", "--", path)["ok"]:
        return not_staged("git would not add the new file.")
    old = lines_of((R.git(repo, "cat-file", "blob", f":{path}") or "").encode("utf-8", "surrogateescape"))
    new = as_git_stores(repo, lines_of(file.read_bytes() if file.is_file() else None))
    gone, came = old[os_ - 1:oe] if oe else [], new[ms - 1:me] if me else []
    if [x.rstrip("\r\n") for x in gone] != shown[0] or [x.rstrip("\r\n") for x in came] != shown[1] or gone == came:
        if new_file:
            R.git(repo, LITERAL, "reset", "-q", "--", path)
        return not_staged("the file changed since this diff was shown, or this block is staged already. "
                          "Open the diff again.")
    head = f"diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n@@ -{os_},{len(gone)} +{ms},{len(came)} @@\n"
    f = git_dir(repo) / "ai_sloth-block.patch"
    f.write_bytes((head + patch_lines("-", gone) + patch_lines("+", came)).encode("utf-8", "surrogateescape"))
    try:
        done = git_act(repo, "staged", "apply", "--cached", "--unidiff-zero", str(f))
    finally:
        f.unlink(missing_ok=True)
    if not done["ok"] and new_file:
        R.git(repo, LITERAL, "reset", "-q", "--", path)
    return done if done["ok"] else {**done, "error": done["status"]}


def ignore(repo, paths):
    files, refused = pick_or_refuse(repo, "files", paths, "ignored")
    if refused:
        return refused
    WROTE[0] += 1
    gi = Path(repo) / ".gitignore"
    text = gi.read_bytes().decode("utf-8", "surrogateescape") if gi.is_file() else ""
    lines = [("\\" if p[0] in "!#" else "") + GLOB.sub(r"\\\1", p) for p in (f["path"] for f in files)]
    end = "\r\n" if "\r\n" in text else "\n"
    added = "".join(f"{line}{end}" for line in (*([""] if text and not text.endswith("\n") else []), *lines))
    gi.write_bytes((text + added).encode("utf-8", "surrogateescape"))
    return {"ok": True, "status": f"{Path(repo).name}: added to .gitignore."}


def branch_name_ok(repo, new):
    return named(new) and R.git(repo, "check-ref-format", "--branch", new) is not None


OVERWRITTEN = re.compile(r"would be overwritten|commit your changes or stash them", re.I)


def offer_stash(repo: str, branch: str, done: dict) -> dict:
    if done["ok"] or not OVERWRITTEN.search(done["said"]):
        return done
    return {"ok": False, "dirty": True, "status": f"Not checked out: {Path(repo).name} has changes that checking out {branch} "
            f"would overwrite. Stash them, then check out {branch}."}


def checkout(repo, branch=None, new=None, start=None, detached=False):
    if new is not None:
        new = str(new).strip()
        if not branch_name_ok(repo, new):
            return {"ok": False, "status": f"Not made: '{new}' cannot be a branch name."}
        if start is not None and start not in refs_of(repo):
            return {"ok": False, "status": "Not made: the repository has no such branch or tag."}
        return git_act(repo, f"made {new}", "checkout", "-q", "-b", new, *([start] if start else []))
    if detached:
        found = named(branch) and R.git(repo, "rev-parse", "-q", "--verify", "--end-of-options", f"{branch}^{{commit}}")
        if not found:
            return {"ok": False, "status": f"Not checked out: {Path(repo).name} has no branch, tag or commit '{branch}'."}
        return offer_stash(repo, branch, git_act(repo, f"checked out {branch} detached", "checkout", "-q", "--detach", found.strip()))
    local, remote = branch_names(repo, False), branch_names(repo, True)
    if branch not in local | remote and branch not in branches(repo)["tags"]:
        return {"ok": False, "status": "Not checked out: the repository has no such branch."}
    name = branch.split("/", 1)[1] if branch in remote else branch
    if branch not in local | remote:
        how = ("--detach", f"refs/tags/{branch}")
    elif branch in remote and name not in local:
        how = ("--track", branch)
    else:
        how = (name, "--")
    return offer_stash(repo, branch, git_act(repo, f"checked out {name}", "checkout", "-q", *how))


def rename_branch(repo, new):
    if not branch_of(repo):
        return {"ok": False, "status": "Not renamed: no branch is checked out."}
    if not branch_name_ok(repo, new):
        return {"ok": False, "status": f"Not renamed: '{new}' cannot be a branch name."}
    return git_act(repo, f"renamed the branch to {new}", "branch", "-m", new)


def delete_branch(repo, name, force=False):
    if name == branch_of(repo) or name not in branch_names(repo, False):
        return {"ok": False, "status": "Not deleted: pick a local branch that is not checked out."}
    done = git_act(repo, f"deleted {name}", "branch", "-D" if force else "-d", name)
    return {**done, "need": "force"} if not done["ok"] and "not fully merged" in done["said"] else done


def delete_remote_branch(repo, name):
    if name not in branch_names(repo, True):
        return {"ok": False, "status": "Not deleted: the repository has no such remote branch."}
    remote, branch = name.split("/", 1)
    return git_act(repo, f"deleted {name}", "push", remote, "--delete", branch)


def ref_act(repo, ref, verb, done, *args):
    if ref not in refs_of(repo):
        return {"ok": False, "status": f"Not {verb}: the repository has no such branch or tag."}
    return git_act(repo, done, *args, ref)


def merge(repo, ref):
    return ref_act(repo, ref, "merged", f"merged {ref}", "merge", "--no-edit")


def rebase(repo, ref):
    return ref_act(repo, ref, "rebased", f"rebased onto {ref}", "rebase")


REMOTE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


def remote_add(repo, name, url):
    if not (isinstance(name, str) and REMOTE_NAME.fullmatch(name)) or not named(url) or any(c.isspace() for c in url):
        return {"ok": False, "status": "Not added: a remote needs a name of letters, digits, . _ - and an address."}
    return git_act(repo, f"added the remote {name}", "remote", "add", name, url)


def remote_remove(repo, name):
    if name not in remotes(repo)["remotes"]:
        return {"ok": False, "status": f"Not removed: {Path(repo).name} has no remote named {name}."}
    return git_act(repo, f"removed the remote {name}", "remote", "remove", name)


def tag(repo, name, message=""):
    if not named(name) or R.git(repo, "check-ref-format", f"refs/tags/{name}") is None:
        return {"ok": False, "status": f"Not tagged: '{name}' cannot be a tag name."}
    message = str(message).strip()
    return git_act(repo, f"tagged {name}", "tag", *(["-a", "-m", message] if message else []), name)


def tag_delete(repo, name, remote=None):
    if name not in branches(repo)["tags"]:
        return {"ok": False, "status": "Not deleted: the repository has no such tag."}
    if remote is None:
        return git_act(repo, f"deleted the tag {name}", "tag", "-d", name)
    if remote not in remotes(repo)["remotes"]:
        return {"ok": False, "status": f"Not deleted: {Path(repo).name} has no remote named {remote}."}
    return git_act(repo, f"deleted the tag {name} on {remote}", "push", remote, "--delete", f"refs/tags/{name}")


def push_tags(repo):
    return git_act(repo, "pushed the tags", "push", "--tags")


def stashes(repo):
    raw = R.git(repo, "stash", "list", "--format=%H%x1f%gd%x1f%gs") or ""
    return {"stashes": [dict(zip(("hash", "ref", "subject"), line.split("\x1f"))) for line in raw.splitlines() if line.count("\x1f") == 2]}


def stash(repo, message="", untracked=False, staged=False):
    if staged and not R.git(repo, "diff", "--cached", "--name-only"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing staged to stash."}
    if not R.git(repo, "status", "--porcelain", f"--untracked-files={'all' if untracked else 'no'}"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing to stash."}
    message = str(message).strip()
    return git_act(repo, "stashed", "stash", "push", "-q", *(["-u"] if untracked else []), *(["--staged"] if staged else []), *(["-m", message] if message else []))


STASH_DONE = {"apply": "applied", "pop": "popped", "drop": "dropped"}


def stash_do(repo, hash, action):
    if action not in STASH_DONE:
        return {"error": "not something this window does to a stash"}
    ref = next((s["ref"] for s in stashes(repo)["stashes"] if s["hash"] == hash), None)
    if not ref:
        return {"ok": False, "status": "That stash is gone: it was used or dropped somewhere else."}
    return git_act(repo, f"{STASH_DONE[action]} {ref}", "stash", action, "-q", ref)


def stash_files(repo, hash):
    if hash not in {s["hash"] for s in stashes(repo)["stashes"]}:
        return {"ok": False, "status": "That stash is gone: it was used or dropped somewhere else."}
    files = [{**f, "commit": hash} for f in commit_files(repo, hash)["files"]]
    loose = (R.git(repo, "rev-parse", "-q", "--verify", f"{hash}^3") or "").strip()
    return {"files": files + ([{**f, "letter": "U", "commit": loose} for f in commit_files(repo, loose)["files"]] if loose else [])}


def stash_clear(repo):
    return git_act(repo, "dropped every stash", "stash", "clear")


def worktrees(repo):
    trees = []
    for block in (R.git(repo, "worktree", "list", "--porcelain") or "").split("\n\n"):
        f = dict(line.split(" ", 1) if " " in line else (line, "") for line in block.splitlines())
        if "worktree" in f and "bare" not in f:
            trees.append({"path": f["worktree"], "branch": f.get("branch", "").removeprefix("refs/heads/"), "main": not trees})
    return {"worktrees": trees}


def worktree_add(repo, path, ref=None, new=None):
    if not named(path) or not Path(path).is_absolute() or Path(path).exists():
        return {"ok": False, "status": "Not created: the worktree needs a new folder, as a full path."}
    if ref is not None and ref not in refs_of(repo):
        return {"ok": False, "status": "Not created: the repository has no such branch or tag."}
    if new is not None and not branch_name_ok(repo, new):
        return {"ok": False, "status": f"Not created: '{new}' cannot be a branch name."}
    if new is None and ref is None:
        return {"ok": False, "status": "Not created: pick a branch or name a new one."}
    return git_act(repo, f"created the worktree {Path(path).name}", "worktree", "add", *(["-b", new] if new else []), "--", path, *([ref] if ref else []))


def worktree_remove(repo, path, force=False):
    trees = worktrees(repo)["worktrees"]
    if path not in {w["path"] for w in trees if not w["main"]}:
        return {"ok": False, "status": "Not deleted: that is not one of the repository's worktrees."}
    done = git_act(trees[0]["path"], f"deleted the worktree {Path(path).name}", "worktree", "remove", *(["--force"] if force else []), "--", path)
    return {**done, "need": "force"} if not done["ok"] and re.search(r"modified or untracked|use --force", done["said"]) else done


ACTIONS = (pull, sync, fetch, remotes, push, commit, undo_commit, rebase_abort, merge_abort, branches, checkout, rename_branch, delete_branch,
           delete_remote_branch, merge, rebase, remote_add, remote_remove, tag, tag_delete, push_tags, stashes, stash, stash_do,
           stash_files, stash_clear, worktrees, worktree_add, stage, unstage, discard, ignore, stage_block)
