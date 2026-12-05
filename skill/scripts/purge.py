#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path


def git(repo, *a):
    r = subprocess.run(["git", "-C", str(repo), *a], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None


def repos(folder):
    return [p for p in [folder, *sorted(folder.iterdir())] if p.is_dir() and (p / ".git").exists()]


def why_kept(repo):
    dirs = git(repo, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir")
    if not dirs:
        return "git could not read it"
    git_dir, common = dirs.splitlines()
    if git_dir == common:
        return "it is a main checkout, not a worktree the task made"
    if git(repo, "status", "--porcelain") != "":
        return "it has uncommitted changes"
    if git(repo, "rev-list", "--count", "HEAD", "--not", "--remotes") != "0":
        return "it has commits that are not pushed"
    return None


def group_json(group):
    try:
        data = json.loads((group / "group.json").read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def archived_at(group):
    at = group_json(group).get("archived_at")
    try:
        return datetime.fromisoformat(at.replace("Z", "+00:00")) if isinstance(at, str) else None
    except ValueError:
        return None


def folders_of(group):
    cwd = group_json(group).get("cwd")
    return sorted({Path(f).resolve() for f in (cwd.values() if isinstance(cwd, dict) else []) if isinstance(f, str) and Path(f).is_dir()})


def purge(root, days=30, dry=False):
    out = {"dry_run": dry, "purged": [], "skipped": []}
    cutoff, home = datetime.now(timezone.utc) - timedelta(days=days), Path.home().resolve()
    groups = sorted(p for p in root.iterdir() if (p / "group.json").is_file())
    old = [g for g in groups if (at := archived_at(g)) and (at if at.tzinfo else at.replace(tzinfo=timezone.utc)) <= cutoff]
    in_use = {f for g in groups if g not in old for f in folders_of(g)}
    for group in old:
        plan, kept = [], []
        for folder in folders_of(group):
            found = repos(folder)
            if folder in (home, Path("/"), *[root.resolve(), *root.resolve().parents]):
                bad = [(folder, "it is the home folder or holds the tasks")]
            elif folder in in_use:
                bad = [(folder, "another task still uses it")]
            else:
                bad = [(r, w) for r in found if (w := why_kept(r))] or ([] if found else [(folder, "it holds no worktree the task made")])
            kept += [{"task": group.name, "folder": str(folder), "repo": str(r), "why": w} for r, w in bad]
            plan += [] if bad else [(folder, found)]
        out["skipped"] += kept
        if not dry:
            for folder, found in plan:
                commons = {git(r, "rev-parse", "--path-format=absolute", "--git-common-dir") for r in found}
                shutil.rmtree(folder, ignore_errors=True)
                for common in commons:
                    subprocess.run(["git", "--git-dir", common, "worktree", "prune"], capture_output=True)
            if not kept:
                shutil.rmtree(group, ignore_errors=True)
        if plan or not kept:
            out["purged"].append({"task": group.name, "folders": [str(f) for f, _ in plan], "group_removed": not kept})
    return out


def main(argv):
    dry, days = "--dry-run" in argv, 30
    root = Path(os.environ.get("SHARED_SPACE_ROOT") or Path.home() / ".claude/shared-spaces")
    for flag, val in zip(argv, argv[1:]):
        if flag == "--days":
            days = int(val)
        elif flag == "--root":
            root = Path(val)
    print(json.dumps(purge(root, days, dry) if root.is_dir() else {"dry_run": dry, "purged": [], "skipped": []}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
