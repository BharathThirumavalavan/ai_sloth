#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import cards
import settings
import work_mode

T = Path(tempfile.mkdtemp()).resolve()
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "settings/config.json"), YAANA_HOME=str(T / "yaana"))
settings.CONFIG = T / "settings/config.json"
passed, failed = [], []
GROUP_SH = "/x/group.sh"


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def git(folder: Path, *args: str) -> None:
    who = ["-c", "user.name=Sam", "-c", "user.email=sam@example.com"]
    subprocess.run(["git", "-C", str(folder), *who, *args], check=True, capture_output=True)


def new_repository(folder: Path, origin: str = "") -> Path:
    folder.mkdir(parents=True)
    git(folder, "init", "-q")
    git(folder, "commit", "-q", "--allow-empty", "-m", "Start")
    if origin:
        git(folder, "remote", "add", "origin", origin)
    return folder


def new_task(name: str, folder: Path) -> Path:
    g = T / "spaces" / f"sloth-{name}"
    g.mkdir(parents=True)
    (g / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(folder)}}))
    return g


def guard(g: Path, tool: str, given: dict, kind: str = "build") -> object:
    return cards.refuse(g, g.name, GROUP_SH, tool, given, str(cards.work(g)), kind)


def shell(g: Path, command: str) -> object:
    return guard(g, "Bash", {"command": command})


def edit(g: Path, path: Path, kind: str = "build") -> object:
    return guard(g, "Write", {"file_path": str(path), "content": "x = 1\n"}, kind)


def mode_now(g: Path) -> str:
    return work_mode.overview(g)["mode"]


def wrong(call: object, *args: object) -> str:
    try:
        call(*args)
    except settings.Wrong as e:
        return str(e)
    return ""


def check_storage(shop: Path, g: Path) -> None:
    ok("a new project is careful", work_mode.overview(g) == {
        "mode": "careful", "modes": [dict(m) for m in work_mode.MODES], "projects": ["shop"], "problem": None})
    ok("careful is shown as Hands on", work_mode.message_line(g) == "Working mode: Hands on")
    ok("with no task open it is careful, and there is nothing to set",
       work_mode.mode_of(None) == "careful" and "no task" in wrong(work_mode.set_mode, None, "free"))
    ok("an unknown mode is refused", "one of careful, balanced, free" in wrong(work_mode.set_mode, g, "wild"))
    ok("setting says what is on and where", work_mode.set_mode(g, "free") == "Break and fix is on for shop.")
    ok("each message carries the mode", work_mode.message_line(g) == "Working mode: Break and fix")
    git(shop, "worktree", "add", "-q", str(T / "shop-tree"), "-b", "side")
    ok("a worktree shares the mode", mode_now(new_task("tree", T / "shop-tree")) == "free")
    clone = new_repository(T / "clone", "git@example.com:Acme/shop.git")
    ok("another clone has its own: an address is only text a session can change",
       mode_now(new_task("clone", clone)) == "careful")
    other = new_task("other", new_repository(T / "other", "https://example.com/acme/other"))
    ok("another repository has its own", work_mode.mode_of(other) == "careful")


def check_without_origin() -> None:
    main = new_repository(T / "local")
    git(main, "worktree", "add", "-q", str(T / "local-tree"), "-b", "side")
    git(T, "clone", "-q", str(main), str(T / "local-clone"))
    work_mode.set_mode(new_task("local", main), "balanced")
    ok("with no origin, worktrees still share the mode, and a clone has its own",
       [mode_now(new_task(n, T / n)) for n in ("local-tree", "local-clone")] == ["balanced", "careful"])
    plain = T / "plain"
    plain.mkdir()
    g = new_task("plain", plain)
    work_mode.set_mode(g, "free")
    ok("a folder with no repository has a mode too", work_mode.mode_of(g) == "free")


def check_several() -> None:
    both = T / "both"
    api = new_repository(both / "api", "https://example.com/acme/api")
    web = new_repository(both / "web", "https://user:pw@example.com/acme/web.git")
    g, only_api, only_web = new_task("both", both), new_task("api", api), new_task("web", web)
    work_mode.set_mode(only_api, "free")
    ok("with several repositories the most careful wins", mode_now(g) == "careful")
    work_mode.set_mode(only_web, "balanced")
    ok("balanced is more careful than free", work_mode.mode_of(g) == "balanced")
    work_mode.set_mode(g, "free")
    ok("choosing a mode sets every repository of the task",
       {work_mode.mode_of(t) for t in (g, only_api, only_web)} == {"free"})
    ok("a sign-in inside an address is never saved", "pw" not in work_mode.modes_file().read_text())


def check_damage(g: Path) -> None:
    f = work_mode.modes_file()
    old_form, last = '{"x": {"name": "x", "mode": "free"}}', '{"projects": 3, "tasks": {}}'
    task = '{"projects": {}, "tasks": {"%s": %s}}'
    for text in ("{broken", "[]", "[" * 100000, "\ufeff{}", old_form,
                 '{"projects": {"x": {"name": "x", "mode": []}}, "tasks": {}}',
                 task % (g.name, '{"folder": "x", "projects": [], "mode": "wild"}'), task % (g.name, "3"),
                 task % (g.name, '{"folder": "x", "projects": [{}], "mode": "free"}'), last):
        f.write_text(text, encoding="utf-8")
        seen = work_mode.overview(g)
        ok(f"a damaged file means careful, and says so: {text[:60]!a}",
           seen["mode"] == "careful" and "Hands on" in str(seen["problem"]))
    work_mode.set_mode(g, "balanced")
    ok("the user's click starts the file again and keeps the damaged one",
       work_mode.overview(g)["mode"] == "balanced" and not work_mode.overview(g)["problem"]
       and f.with_name("work-modes.damaged.json").read_text() == last)


def check_older_file(shop: Path, g: Path) -> None:
    old = {"projects": {"shop-0123456789abcdef": {"name": "shop", "mode": "free"}},
           "tasks": {g.name: {"folder": str(shop), "projects": ["shop-0123456789abcdef"], "mode": "free"}}}
    work_mode.modes_file().write_text(json.dumps(old))
    ok("a file from before keeps its tasks' modes; a new task starts careful until a click",
       (mode_now(g), mode_now(new_task("newer", shop)), work_mode.overview(g)["problem"]) == ("free", "careful", None))
    ok("the click then holds for both, and names the project once",
       work_mode.set_mode(g, "balanced") == "Balanced is on for shop."
       and work_mode.mode_of(T / "spaces/sloth-newer") == "balanced")


def check_gate(shop: Path, g: Path) -> None:
    code = shop / "a.py"
    for mode in ("careful", "balanced"):
        work_mode.set_mode(g, mode)
        ok(f"{mode}: no edit before the plan is approved, by a tool or the shell",
           edit(g, code) == cards.PLAN_CLOSED and shell(g, "echo hi > a.py") == cards.PLAN_CLOSED)
    work_mode.set_mode(g, "free")
    ok("free: the same edits go through", edit(g, code) is None and shell(g, "echo hi > a.py") is None)
    ok("free: a view-only session still changes nothing", edit(g, code, "view") == cards.VIEW_ONLY)
    outside = Path.home() / "somewhere-else" / "a.py"
    ok("free: outside the task's folder stays refused", "outside this task's folder" in str(edit(g, outside)))
    for command in ("git commit -m x", "git push", "gh pr create", "git reset --hard HEAD~1", "npm install -g x"):
        ok(f"free: still needs its card: {command}", "card" in str(shell(g, command)))
    ok("free: environment files stay shut", edit(g, shop / ".env") == cards.ENV_WHY)
    settings.CONFIG.write_text(json.dumps({"permissions": {"implement": "deny"}}))
    ok("free: code stays closed where the user's settings deny every code change", edit(g, code) == cards.PLAN_CLOSED)
    settings.CONFIG.unlink()
    work_mode.set_mode(g, "careful")
    ok("moving back to careful closes the code at once", edit(g, code) == cards.PLAN_CLOSED)


def check_out_of_reach(g: Path) -> None:
    work_mode.set_mode(g, "free")
    for f in (work_mode.modes_file(), settings.CONFIG, g / "group.json"):
        name = f.as_posix()
        ways = (f"echo x > '{name}'", f"rm '{name}'", f"sed -i s/careful/free/ '{name}'",
                f"python -c \"open('{name}', 'w').write('x')\"")
        ok(f"a session cannot write {f.name}, by a tool or the shell",
           all(why == cards.CHOICES_WHY for why in [edit(g, f), *(shell(g, way) for way in ways)]))
    engine = Path(work_mode.__file__).parent.as_posix()
    by_import = f"python -c \"import sys; sys.path.insert(0, '{engine}'); import work_mode\""
    ok("nor by running the engine's own code",
       shell(g, f"python '{engine}/work_mode.py'") == shell(g, by_import) == cards.ENGINE_WHY)
    ok("nor through a folder the guard cannot read",
       all(shell(g, c) for c in ("echo x > $D/work-modes.json", "rm $D/work-modes.json", "cp a $D/work-modes.json")))


def check_yaana_is_shut(g: Path) -> None:
    home, program = T / "yaana", T / "yaana-program/yaana.py"
    for folder in (home, program.parent):
        folder.mkdir()
    program.write_text("")
    (home / "about-you.json").write_text("{}")
    (home / "app.json").write_text(json.dumps({"command": [sys.executable, str(program)]}))
    kept, run = (home / "about-you.json").as_posix(), program.as_posix()
    ok("Yaana's files are not read or written, by a tool or the shell", all(why == cards.YAANA_WHY for why in (
        edit(g, home / "about-you.json"), *(guard(g, tool, {key: kept}, "view") for tool, key in (
            ("Read", "file_path"), ("Grep", "path"))),
        *(shell(g, c) for c in (f"cat '{kept}'", f"cat < '{kept}'", f"cat {home.as_posix()}/*.json", f"rm '{kept}'",
                                f"echo x > '{kept}'", f"cd '{home.as_posix()}' && cat about-you.json",
                                f"python -c \"print(open('{kept}').read())\"")))))
    ok("nor is its program run from a shell", all(shell(g, c) == cards.YAANA_WHY for c in (
        f"python '{run}' open", f"X=1 python '{run}' import a.json",
        f"cd '{program.parent.as_posix()}' && python -m yaana open",
        f"cd '{program.parent.as_posix()}' && python yaana.py open",
        f"python -c \"import sys; sys.path.insert(0, '{program.parent.as_posix()}'); import store\"")))
    ok("its source can still be read, and other programs run",
       not shell(g, f"cat '{run}'") and not shell(g, "python other.py") and not shell(g, "echo about ~/.yaana"))


def check_moved_repository(free: Path) -> None:
    shop = new_repository(T / "moved", "https://example.com/acme/moved.git")
    g = new_task("moved", shop)
    ok("before the task is remembered it is careful", work_mode.mode_of(g) == "careful" and edit(g, shop / "a.py"))
    mode_now(g)
    git(shop, "remote", "set-url", "origin", "https://example.com/acme/free.git")
    ok("pointing a repository at another project's address changes nothing",
       mode_now(free) == "free" and mode_now(g) == "careful" and edit(g, shop / "a.py") == cards.PLAN_CLOSED)
    later = new_task("later", shop)
    ok("nor does it loosen the next new task there, now or after a later click in the freer project",
       mode_now(later) == "careful" and work_mode.set_mode(free, "free") and work_mode.mode_of(later) == "careful")
    git(shop, "init", "-q", f"--separate-git-dir={(g / 'elsewhere').as_posix()}")
    ok("nor does moving its git folder", mode_now(g) == "careful")
    freer = Path(cards.work(free))
    git(freer, "worktree", "add", "-q", str(T / "free-tree"), "-b", "side")
    real = mode_now(new_task("free-tree", T / "free-tree"))
    forged = []
    for n, link in enumerate((freer / ".git", freer / ".git/worktrees/free-tree")):
        folder = T / f"forged{n}"
        folder.mkdir()
        (folder / ".git").write_text(f"gitdir: {link.as_posix()}\n")
        forged.append(mode_now(new_task(f"forged{n}", folder)))
    ok("a real worktree of the freer project takes its mode; a folder that only says it is one does not",
       (real, forged) == ("free", ["careful", "careful"]))
    plain = T / "grows"
    plain.mkdir()
    grows = new_task("grows", plain)
    mode_now(grows)
    new_repository(plain / "sub", "https://example.com/acme/free.git")
    ok("nor does cloning a freer project inside", mode_now(grows) == "careful")
    work_mode.set_mode(free, "free")
    ok("nor does a later click in the freer project", work_mode.mode_of(g) == work_mode.mode_of(grows) == "careful")
    (g / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(plain)}}))
    ok("a new task with a deleted one's name does not take its mode", work_mode.mode_of(g) == "careful"
       and work_mode.set_mode(grows, "free") and work_mode.mode_of(g) == "careful")


SHOP = new_repository(T / "shop", "https://example.com/acme/shop.git")
TASK = new_task("shop", SHOP)
check_storage(SHOP, TASK)
check_without_origin()
check_several()
check_damage(TASK)
check_older_file(SHOP, TASK)
check_gate(SHOP, TASK)
check_out_of_reach(TASK)
check_yaana_is_shut(TASK)
FREE = new_task("free", new_repository(T / "free", "https://example.com/acme/free.git"))
work_mode.set_mode(FREE, "free")
check_moved_repository(FREE)
print(f"\n{len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
