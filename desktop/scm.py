"""Source Control on one repository of the task: what the view shows of it and the git actions the user clicks there.
The bridge lets a request name only one of the task's own repositories."""
import re
from pathlib import Path

import filetree as FT  # noqa: E402  what the file page may show is decided there
import group_read as R  # noqa: E402

WROTE = [0]  # the changes made here so far: each one makes the bridge's next read of changed files run git again


def shown(repo, *paths):
    """Do the file page's rules let each path show (nothing outside the repository, nothing named like a secret)?"""
    try:
        for p in paths:
            FT.locate(repo, p)
    except ValueError:
        return False
    return True


def change(path, letter, old=None):
    return {"path": path, "letter": letter, **({"from": old} if old else {})}


GIT_LETTER = {"M": "M", "T": "M", "A": "A", "C": "A", "D": "D", "R": "R"}  # git's letter for a file as VS Code's Source Control shows it
CONFLICT = {"DD", "AU", "UD", "UA", "DU", "AA", "UU"}  # git status's both-sides letters of a merge conflict


def changes_of(repo):
    """The changed files the view shows, as VS Code's two groups: "staged", the index against the last commit, and
    "files", the disk against the index; each {"path", "letter", "from" for a rename}. A file staged and changed again
    is in both. None when the folder is not a repository. Letters: M, A, D, R, U untracked, C conflict (in "files")."""
    raw = R.git(repo, "status", "--porcelain=v1", "-z", "-uall")
    if raw is None:
        return None
    out, it = {"staged": [], "files": []}, iter(raw.split("\0"))
    for rec in it:
        xy, path = rec[:2], rec[3:]
        old = next(it, "") if "R" in xy or "C" in xy else None  # -z: the new name, then the old one
        if len(rec) < 4 or not shown(repo, path, *([old] if old else [])):
            continue
        if xy in CONFLICT or xy == "??":
            out["files"].append(change(path, "C" if xy in CONFLICT else "U"))
            continue
        if xy[0] in GIT_LETTER:
            out["staged"].append(change(path, GIT_LETTER[xy[0]], old if xy[0] in "RC" else None))
        if xy[1] in GIT_LETTER:
            out["files"].append(change(path, GIT_LETTER[xy[1]]))
    return out


def branch_of(repo):
    return (R.git(repo, "branch", "--show-current") or "").strip()


def upstream_of(repo):
    return (R.git(repo, "rev-parse", "--abbrev-ref", "@{upstream}") or "").strip()


def git_dir(repo):
    return Path((R.git(repo, "rev-parse", "--absolute-git-dir") or "").strip() or repo)


def state_of(repo):
    """"rebase" or "merge" while one stopped for conflicts, else ""."""
    gd = git_dir(repo)
    return "rebase" if (gd / "rebase-merge").is_dir() or (gd / "rebase-apply").is_dir() else "merge" if (gd / "MERGE_HEAD").is_file() else ""


def rebasing_branch(gd):
    """The branch a rebase stopped on, from git's own note of it; "" when git keeps none."""
    for kind in ("rebase-merge", "rebase-apply"):
        try:
            return (gd / kind / "head-name").read_text().strip().removeprefix("refs/heads/")
        except OSError:
            continue
    return ""


def merge_message(gd):
    """git's MERGE_MSG without its comment lines, as VS Code fills the commit input with it; "" when there is none."""
    try:
        raw = (gd / "MERGE_MSG").read_text(errors="replace")
    except OSError:
        return ""
    lines = ["" if not line.strip() else line for line in raw.splitlines() if not line.lstrip().startswith("#")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def view(repo):
    """One repository as the view shows it: its branch (the one a rebase stopped on, else a short hash when detached),
    its short path, its upstream ("" for none), a merge or rebase stopped ("state") with the merge's message, whether it is a linked worktree, how many commits it is ahead of and
    behind its upstream, and its changed files, staged and not (changes_of). When git cannot read it, "error" in place of
    all but its name, path and no files."""
    head = {"repo": repo, "name": Path(repo).name, "short": f"…/{Path(repo).parent.name}"}
    changed = changes_of(repo)
    if changed is None:
        return {**head, "error": f"git cannot read {Path(repo).name}.", "staged": [], "files": []}
    branch, state = branch_of(repo), state_of(repo)
    gd = git_dir(repo) if state else None
    ahead, behind = (R.git(repo, "rev-list", "--left-right", "--count", "HEAD...@{upstream}") or "0 0").split()
    common = Path(repo, (R.git(repo, "rev-parse", "--git-common-dir") or ".git").strip()).resolve()
    return {**head, "branch": branch or (state == "rebase" and rebasing_branch(gd)) or (R.git(repo, "rev-parse", "--short", "HEAD") or "").strip(),
            "detached": not branch, "upstream": upstream_of(repo), "state": state, "message": merge_message(gd) if state == "merge" else "", "worktree": common != (Path(repo) / ".git").resolve(), "ahead": int(ahead), "behind": int(behind), **changed}


def commit_of(repo, commit):
    """(the commit's full hash, what it is compared with: its first parent, or the empty tree for a first commit); None
    when commit is not a 4 to 40 digit hash of one commit of the repository."""
    if not re.fullmatch(r"[0-9a-fA-F]{4,40}", str(commit)):
        return None
    found = (R.git(repo, "rev-list", "--parents", "-n", "1", str(commit), "--") or "").split()
    if not found:
        return None
    return found[0], found[1] if len(found) > 1 else (R.git(repo, "hash-object", "-t", "tree", "/dev/null") or "").strip()


def commit_files(repo, commit):
    """The files one commit changed, against its first parent (a first commit: against nothing)."""
    found = commit_of(repo, commit)
    if not found:
        return {"error": "not a commit of this repository"}
    files, it = [], iter((R.git(repo, "diff", "--name-status", "-z", "-M", found[1], found[0]) or "").split("\0"))
    for status in it:
        old = next(it, "") if status[:1] in ("R", "C") else None  # -z: the old name, then the new one
        path = next(it, "")
        if status and shown(repo, path, *([old] if old else [])):
            files.append(change(path, GIT_LETTER.get(status[0], "M"), old))
    return {"files": files}


LOGIN_IN_LINK = re.compile(r"(\w+://)[^/@\s]+@")  # https://user:token@host: a remote's address may carry a password
NEXT_STEP = ((re.compile(r"authentication failed|could not read username|permission denied \(publickey\)|terminal prompts disabled", re.I),
              "Sign in to the remote with git in a terminal once, then try again."),
             (re.compile(r"no configured push destination|does not appear to be a git repository|no remote repository specified|no such remote", re.I),
              "Add a remote in a terminal (git remote add origin <address>), then try again."),
             (re.compile(r"conflict|unmerged", re.I), "Resolve the files marked C in Changes, then commit."),
             (re.compile(r"would be overwritten|commit your changes or stash them", re.I), "Commit or stash your changes, then try again."))
NO_UPSTREAM = re.compile(r"has no upstream branch", re.I)
LITERAL = "--literal-pathspecs"  # file names given to git are names, never patterns: a file named * is only itself


def git_act(repo, done, *args, env=None):
    """A git command the user clicked in Source Control, as a status line: git's last line after what was done; when
    it failed, all git said ("said") and the next step to take. Never a login a remote's address carries."""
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
    """A name the user picked or typed that git can only read as a name: never empty, never an option."""
    return isinstance(word, str) and bool(word.strip()) and not word.startswith("-")


def publish_needed(repo, done, names):
    """git's failure for a branch with no upstream, offering Publish: it pushes to the remote picked and tracks it."""
    return {**done, "need": "publish", "branch": branch_of(repo), "remotes": names}


def branches(repo):
    """Checkout's list: the branch checked out, every branch, local ones first, [{"name", "remote"}], and the tags."""
    raw = R.git(repo, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes") or ""
    return {"current": branch_of(repo),
            "branches": [{"name": ref.split("/", 2)[2], "remote": ref.startswith("refs/remotes/")} for ref in raw.split() if not ref.endswith("/HEAD")],
            "tags": (R.git(repo, "for-each-ref", "--format=%(refname:short)", "refs/tags") or "").split()}


def branch_names(repo, remote):
    """The names of the repository's remote branches (remote True) or of its local ones."""
    return {b["name"] for b in branches(repo)["branches"] if b["remote"] == remote}


def refs_of(repo):
    """Every branch and tag name, the only names a branch action may start from."""
    found = branches(repo)
    return {b["name"] for b in found["branches"]} | set(found["tags"])


def remotes(repo):
    return {"remotes": (R.git(repo, "remote") or "").split()}


def pull(repo, how=None, remote=None, branch=None):
    """Pull is exactly `git pull`; Rebase is an item of its own; Pull from names a remote and one of its branches."""
    if how not in PULL_HOW:
        return {"error": "not a way of pulling this window knows"}
    if remote is None:
        return git_act(repo, "pulled", "pull", *PULL_HOW[how])
    if not (named(remote) and named(branch) and f"{remote}/{branch}" in branch_names(repo, True)):
        return {"ok": False, "status": "Not pulled: that remote has no such branch."}
    return git_act(repo, "pulled", "pull", *PULL_HOW[how], remote, branch)


def sync(repo, rebase=False):
    """Sync is a pull, then a push, as VS Code's; a branch with no upstream is offered Publish instead."""
    if not upstream_of(repo):
        said = f"The branch '{branch_of(repo)}' has no upstream branch."
        return publish_needed(repo, {"ok": False, "status": f"Not synced: {said}", "said": said}, remotes(repo)["remotes"])
    pulled = pull(repo, "rebase" if rebase else None)
    return git_act(repo, "synced", "push") if pulled["ok"] else pulled


def fetch(repo, prune=False, every=False):
    return git_act(repo, "fetched", "fetch", *(["--prune"] if prune else []), *(["--all"] if every else []))


def push(repo, remote=None, force=False, main_ok=False):
    """Push is exactly `git push`. When git says the branch has no upstream, the failure offers Publish (need
    "publish"). Push to names the remote, and tracks it when the branch tracks none. Force is --force-with-lease, and
    on main or master only with main_ok, the user's second yes."""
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


def commit(repo, message="", only=None, amend=False, signoff=False):
    """Commit with the user's message: only "staged" the index, "all" every change the view shows, neither the index
    when something is staged, else every change (VS Code's smart commit). A file the view hides (a key) is never
    committed. Amend with no message keeps the last one. While a merge or a rebase stops for conflicts, it continues."""
    if only not in (None, "staged", "all"):
        return {"error": "not a way of committing this window knows"}
    changed, state, message = changes_of(repo) or {"staged": [], "files": []}, state_of(repo), str(message)
    if not message.strip() and not amend and not state:
        return {"ok": False, "status": "Not committed: write a message first."}
    if any(f["letter"] == "C" for f in changed["files"]):
        return {"ok": False, "status": "Not committed: resolve the conflicts first."}
    if key := next((p for p in (R.git(repo, "diff", "--cached", "--name-only", "-z") or "").split("\0") if p and FT.is_key(p)), None):
        return {"ok": False, "status": f"Not committed: {key} looks like a key and is staged. Unstage it in a terminal first."}
    staged_only = only == "staged" or (only is None and changed["staged"])
    paths = [] if staged_only else [f["path"] for f in changed["files"]]
    if not changed["staged"] and not paths and not amend and not state:
        return {"ok": False, "status": f"Not committed: {'nothing is staged' if staged_only else 'nothing has changed'}."}
    if paths and not (added := git_act(repo, "committed", LITERAL, "add", "-A", "--", *paths))["ok"]:
        return added
    if state == "rebase":
        return git_act(repo, "continued the rebase", "rebase", "--continue", env={"GIT_EDITOR": "true", "GIT_SEQUENCE_EDITOR": "true"})
    words = ["-m", message] if message.strip() else ["--no-edit"]
    return git_act(repo, "committed", "commit", "-q", *words, *(["--amend"] if amend else []), *(["--signoff"] if signoff else []))


def undo_commit(repo, merge_ok=False):
    """Undo Last Commit: its changes go back to Staged Changes and its message comes back ("message"); a merge commit
    only with merge_ok, the user's yes."""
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


GROUP_NAME = {"files": "Changes", "staged": "Staged Changes"}


def pick_or_refuse(repo, group, paths, verb):
    """(the files of a group the user picked by path, None), or (None, the refusal) when one of them is not in it
    (hidden, or gone since)."""
    by = {f["path"]: f for f in (changes_of(repo) or {group: []})[group]}
    if isinstance(paths, list) and paths and all(isinstance(p, str) and p in by for p in paths):
        return [by[p] for p in paths], None
    return None, {"ok": False, "status": f"Not {verb}: that file is no longer in {GROUP_NAME[group]}."}


def stage(repo, paths):
    """Stage files of Changes, as `git add`: a deleted one too, an untracked one starts being tracked."""
    files, refused = pick_or_refuse(repo, "files", paths, "staged")
    return refused or git_act(repo, "staged", LITERAL, "add", "-A", "--", *[f["path"] for f in files])


def unstage(repo, paths):
    """Take files out of Staged Changes, keeping them on disk as they are; a rename's old name comes back too."""
    files, refused = pick_or_refuse(repo, "staged", paths, "unstaged")
    return refused or git_act(repo, "unstaged", LITERAL, "restore", "--staged", "--", *[p for f in files for p in (f["path"], f.get("from")) if p])


def discard(repo, paths):
    """Discard files' changes in Changes: the disk goes back to the index, so what is staged stays; an untracked file
    is deleted. Every file is checked before any is touched: with a folder among them (a repository of its own)
    nothing is discarded."""
    files, refused = pick_or_refuse(repo, "files", paths, "discarded")
    if refused:
        return refused
    loose = [Path(repo) / f["path"] for f in files if f["letter"] == "U"]
    if folder := next((p for p in loose if p.is_dir() and not p.is_symlink()), None):
        return {"ok": False, "status": f"Not discarded: {folder.relative_to(repo)} is a folder with a git repository of its own. Delete it yourself if you mean to."}
    tracked = [f["path"] for f in files if f["letter"] != "U"]
    done = git_act(repo, "discarded", LITERAL, "restore", "--", *tracked) if tracked else {"ok": True, "status": f"{Path(repo).name}: discarded."}
    if done["ok"]:
        WROTE[0] += 1
        for p in loose:
            p.unlink()
    return done


GLOB = re.compile(r"([*?\[\]\\])")


def ignore(repo, paths):
    """Add to .gitignore: each file of Changes picked, as its own name, never a pattern."""
    files, refused = pick_or_refuse(repo, "files", paths, "ignored")
    if refused:
        return refused
    WROTE[0] += 1
    gi = Path(repo) / ".gitignore"
    text = gi.read_text() if gi.is_file() else ""
    lines = [("\\" if p[0] in "!#" else "") + GLOB.sub(r"\\\1", p) for p in (f["path"] for f in files)]
    gi.write_text(text + ("\n" if text and not text.endswith("\n") else "") + "\n".join(lines) + "\n")
    return {"ok": True, "status": f"{Path(repo).name}: added to .gitignore."}


def branch_name_ok(repo, new):
    return named(new) and R.git(repo, "check-ref-format", "--branch", new) is not None


def checkout(repo, branch=None, new=None, start=None, detached=False):
    """Check out a listed branch (a remote one as a local branch that tracks it, a tag detached), never over changes
    not committed; or make the new branch here, from start when given, which keeps them. Detached: any branch, tag or
    commit (its hash, short or full) as it is, with no branch."""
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
        if R.git(repo, "status", "--porcelain", "--untracked-files=no"):
            return {"ok": False, "dirty": True, "status": f"Not checked out: {Path(repo).name} has changes not committed. Stash them, then check out {branch}."}
        return git_act(repo, f"checked out {branch} detached", "checkout", "-q", "--detach", found.strip())
    local, remote = branch_names(repo, False), branch_names(repo, True)
    if branch not in local | remote and branch not in branches(repo)["tags"]:
        return {"ok": False, "status": "Not checked out: the repository has no such branch."}
    if R.git(repo, "status", "--porcelain", "--untracked-files=no"):
        return {"ok": False, "dirty": True, "status": f"Not checked out: {Path(repo).name} has changes not committed. Stash them, then check out {branch}."}
    if branch not in local | remote:
        return git_act(repo, f"checked out {branch}", "checkout", "-q", "--detach", f"refs/tags/{branch}")
    if branch in remote and branch.split("/", 1)[1] not in local:
        return git_act(repo, f"checked out {branch.split('/', 1)[1]}", "checkout", "-q", "--track", branch)
    name = branch.split("/", 1)[1] if branch in remote else branch
    return git_act(repo, f"checked out {name}", "checkout", "-q", name, "--")


def rename_branch(repo, new):
    if not branch_of(repo):
        return {"ok": False, "status": "Not renamed: no branch is checked out."}
    if not branch_name_ok(repo, new):
        return {"ok": False, "status": f"Not renamed: '{new}' cannot be a branch name."}
    return git_act(repo, f"renamed the branch to {new}", "branch", "-m", new)


def delete_branch(repo, name, force=False):
    """Delete a local branch other than the one checked out; one not fully merged needs force, the user's second yes."""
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
    """A git action on a branch or tag the user picked: refused unless the repository has it."""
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
    """Create Tag on the commit checked out: annotated when a message is given, as VS Code's."""
    if not named(name) or R.git(repo, "check-ref-format", f"refs/tags/{name}") is None:
        return {"ok": False, "status": f"Not tagged: '{name}' cannot be a tag name."}
    message = str(message).strip()
    return git_act(repo, f"tagged {name}", "tag", *(["-a", "-m", message] if message else []), name)


def tag_delete(repo, name, remote=None):
    """Delete a tag here, or with remote on that remote."""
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
    """The stashes, newest first, [{"hash", "ref", "subject"}]. Every worktree of a repository shares them, so a
    stash's stash@{n} moves while its hash stays."""
    raw = R.git(repo, "stash", "list", "--format=%H%x1f%gd%x1f%gs") or ""
    return {"stashes": [dict(zip(("hash", "ref", "subject"), line.split("\x1f"))) for line in raw.splitlines() if line.count("\x1f") == 2]}


def stash(repo, message="", untracked=False, staged=False):
    """Stash the changes (untracked files too when asked), or only what is staged."""
    if staged and not R.git(repo, "diff", "--cached", "--name-only"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing staged to stash."}
    if not R.git(repo, "status", "--porcelain", f"--untracked-files={'all' if untracked else 'no'}"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing to stash."}
    message = str(message).strip()
    return git_act(repo, "stashed", "stash", "push", "-q", *(["-u"] if untracked else []), *(["--staged"] if staged else []), *(["-m", message] if message else []))


STASH_DONE = {"apply": "applied", "pop": "popped", "drop": "dropped"}


def stash_do(repo, hash, action):
    """Apply, pop or drop one stash, found by its hash where it is now."""
    if action not in STASH_DONE:
        return {"error": "not something this window does to a stash"}
    ref = next((s["ref"] for s in stashes(repo)["stashes"] if s["hash"] == hash), None)
    if not ref:
        return {"ok": False, "status": "That stash is gone: it was used or dropped somewhere else."}
    return git_act(repo, f"{STASH_DONE[action]} {ref}", "stash", action, "-q", ref)


def stash_files(repo, hash):
    """View Stash's files: what the stash changed against its commit, and the untracked files it holds (its third
    parent) as U; each names the commit its diff is read from."""
    if hash not in {s["hash"] for s in stashes(repo)["stashes"]}:
        return {"ok": False, "status": "That stash is gone: it was used or dropped somewhere else."}
    files = [{**f, "commit": hash} for f in commit_files(repo, hash)["files"]]
    loose = (R.git(repo, "rev-parse", "-q", "--verify", f"{hash}^3") or "").strip()
    return {"files": files + ([{**f, "letter": "U", "commit": loose} for f in commit_files(repo, loose)["files"]] if loose else [])}


def stash_clear(repo):
    return git_act(repo, "dropped every stash", "stash", "clear")


def worktrees(repo):
    """The repository's worktrees, the main one first, [{"path", "branch", "main"}]; branch "" when detached."""
    trees = []
    for block in (R.git(repo, "worktree", "list", "--porcelain") or "").split("\n\n"):
        f = dict(line.split(" ", 1) if " " in line else (line, "") for line in block.splitlines())
        if "worktree" in f and "bare" not in f:
            trees.append({"path": f["worktree"], "branch": f.get("branch", "").removeprefix("refs/heads/"), "main": not trees})
    return {"worktrees": trees}


def worktree_add(repo, path, ref=None, new=None):
    """Create Worktree in a new folder: on a new branch (from ref when given), or on a branch or tag as it is."""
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
    """Delete a worktree other than the main one; one with changes needs force, the user's second yes."""
    trees = worktrees(repo)["worktrees"]
    if path not in {w["path"] for w in trees if not w["main"]}:
        return {"ok": False, "status": "Not deleted: that is not one of the repository's worktrees."}
    done = git_act(trees[0]["path"], f"deleted the worktree {Path(path).name}", "worktree", "remove", *(["--force"] if force else []), "--", path)
    return {**done, "need": "force"} if not done["ok"] and re.search(r"modified or untracked|use --force", done["said"]) else done


# what the window may ask for by name, as scm_<name>; Delete Worktree goes through the bridge, which knows the tasks
ACTIONS = (pull, sync, fetch, remotes, push, commit, undo_commit, rebase_abort, branches, checkout, rename_branch, delete_branch,
           delete_remote_branch, merge, rebase, remote_add, remote_remove, tag, tag_delete, push_tags, stashes, stash, stash_do,
           stash_files, stash_clear, worktrees, worktree_add, stage, unstage, discard, ignore)
