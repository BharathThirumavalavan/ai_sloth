#!/usr/bin/env python3
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import cards
import system
from app_test_kit import (
    CONFIG,
    DESKTOP,
    N1,
    NAMES,
    PLAIN,
    PLAN,
    PLAIN_GROUP,
    SCRIPTS,
    SCRIPTS_TEXT,
    SLOTH,
    SLOTH_GROUP,
    SLOTH_WORK,
    USER_SETTINGS,
    T,
    app,
    args_of,
    case,
    drop_ai_sloth_mark,
    gate,
    gate_all,
    git,
    group,
    held_back,
    hook_commands,
    let_through,
    make_plain_task,
    missing,
    note,
    prompt_of,
    put_on_path,
    read,
    read_json,
    rows,
    run,
    run_cases,
    said,
    settings_of,
    shell_call,
    start_three,
    tool_call,
    write,
    write_json,
)

REPO, INBOX, CARDS = SLOTH_WORK / "api", SLOTH_GROUP / "inbox.jsonl", SLOTH_GROUP / "cards"
FOLDER, SETTINGS, APP = (system.shell_path(path) for path in (SLOTH_GROUP, CONFIG, DESKTOP / "ai_sloth"))
CLOSED = "Environment files are not opened"


def start_tasks() -> None:
    make_plain_task()
    start_three(PLAIN)
    drop_ai_sloth_mark()
    for name in NAMES:
        group("restart", PLAIN, name)
    app("start", "pla-2154-fix", cwd=SLOTH_WORK)
    start_three(SLOTH)


def check_guarded_sessions() -> None:
    deny = {name: settings_of(f"{SLOTH}-{name}")["permissions"]["deny"] for name in NAMES}
    with case("cards: an ai_sloth session starts with the guard, may not commit by hand, and is told how cards work; a "
              "task not started with ai_sloth has none of it"):
        assert any(f"cards.py gate {FOLDER} {SLOTH}" in c for c in hook_commands(f"{SLOTH}-chat1", "PreToolUse"))
        assert "Bash(git commit*)" in deny["chat1"]
        assert missing(prompt_of(SLOTH_GROUP, "chat1"), "^## Approval cards") == []
        assert "cards.py gate" not in " ".join(args_of("tdemo-chat1"))
        assert "Approval cards" not in prompt_of(PLAIN_GROUP, "chat1")
    with case("permissions: every session of an ai_sloth task starts with rules that refuse reading or editing an "
              "environment file; a task not started with ai_sloth has none of them"):
        for name in NAMES:
            assert {"Read(**/.env)", "Read(**/.env.*)", "Edit(**/.env)", "Edit(**/env.yaml)"} <= set(deny[name])
        assert "Read(**/.env)" not in " ".join(args_of("tdemo-chat2"))
    with case("user settings: no hook entry or rule of the user's settings.json reaches a new task's sessions, which "
              "have the engine's own guards"):
        user = read_json(USER_SETTINGS)
        for name in NAMES:
            settings = settings_of(f"{SLOTH}-{name}")
            wanted = [(event, entry) for event, entries in user["hooks"].items() for entry in entries]
            assert len(wanted) == 5
            assert [e for event, e in wanted if e in settings["hooks"].get(event, [])] == []
            assert any("cards.py gate" in c for c in hook_commands(f"{SLOTH}-{name}", "PreToolUse"))
            assert set(user["permissions"]["deny"]).isdisjoint(deny[name])
            assert "Bash(ls*)" not in settings["permissions"]["allow"]
            assert len(deny[name]) == len(set(deny[name]))
        assert "/stand-in/" not in " ".join(args_of("tdemo-chat2"))
    with case("permission cards: every session of an ai_sloth task has the PermissionRequest hook (cards.py "
              "permission, 60 s); a task not started with ai_sloth has none"):
        for name in NAMES:
            hook = settings_of(f"{SLOTH}-{name}")["hooks"]["PermissionRequest"][0]["hooks"][0]
            assert hook["command"].endswith(f"cards.py permission {FOLDER} {name}")
            assert hook["timeout"] == 60
        assert "PermissionRequest" not in " ".join(args_of("tdemo-chat1"))


def check_skills_and_guidelines() -> None:
    with case("skills: each ai_sloth session starts with --setting-sources project,local and the app's plugin, and "
              "turns off every skill its type does not name"):
        for name in NAMES:
            args = args_of(f"{SLOTH}-{name}")
            assert args[args.index("--setting-sources") + 1] == "project,local"
            assert f"--plugin-dir {SCRIPTS.parent / 'plugin'}" in " ".join(args)
        off = {name: settings_of(f"{SLOTH}-{name}")["skillOverrides"] for name in NAMES}
        assert "ai-sloth:brainstorming" in off["chat2"]
        assert "ai-sloth:coding-discipline" not in off["chat2"]
        assert "ai-sloth:coding-discipline" in off["chat1"]
        assert "--setting-sources" not in args_of("tdemo-chat2")
    with case("Chrome: every ai_sloth session starts with the Chrome tools and their skill on"):
        for name in NAMES:
            assert "--chrome" in args_of(f"{SLOTH}-{name}")
            assert "claude-in-chrome" not in off[name]
    with case("guidelines: every ai_sloth prompt names the user's guidelines and how to read them; the copy is the "
              "test's own"):
        for name in NAMES:
            assert missing(prompt_of(SLOTH_GROUP, name), "^- Guidelines, the user.s rules for every task: ") == []
        assert "mcp__notepad__guidelines" in prompt_of(SLOTH_GROUP, "chat2")
        assert missing(prompt_of(SLOTH_GROUP, "chat1"), r"^\| waiver \|") == []
        assert (CONFIG.parent / "notepads/Code guidelines.md").is_file()


def check_outside_actions() -> None:
    with case("guard: a commit, a push, a pull request or a post from the shell is refused however it is written"):
        assert let_through(
            "git commit -m x", "git -C r commit -m x", 'bash -c "git push"', "env A=1 git push origin main",
            "gh pr create --fill", "gh api -X POST repos/o/r/issues",
            "curl -d x https://slack.com/api/chat.postMessage") == []
    with case("guard: a GitHub command runs only when its verb reads; every other one is refused"):
        assert let_through(
            "gh pr comment 12 --body hi", "gh pr review 12 --approve", "gh pr close 12", "gh issue create",
            "gh release create v1", "gh api --method=DELETE repos/o/r/git/refs/heads/x", "gh api -XDELETE repos/o/r",
            "gh api repos/o/r/issues -f title=x", "gh -R o/r pr merge 3", "gh repo delete x", "gh some-new-thing do",
            "sudo gh pr edit 3 --title x") == []
        assert held_back(
            "gh pr view 12", "gh pr list --state open", "gh pr checks 12", "gh pr diff 12", "gh run view 5 --log",
            "gh run watch 5", "gh api repos/o/r/pulls/1", "gh api -X GET search/issues -f q=x",
            "gh search prs reminders", "gh status") == []
    with case("guard: one task, one branch: making another branch or changing to one is refused, naming the rule; "
              "putting a file back runs"):
        assert let_through(
            "git checkout main", "git checkout -b feature", "git checkout -B x", "git checkout --orphan x",
            "git checkout -", "git switch main", "git switch -c x", "git branch feature", "git worktree add ../x",
            "git worktree add -b x ../x", "git stash branch x", "git -C sub checkout main") == []
        assert "one task, one branch" in gate(shell_call("git switch main"))
        assert held_back(
            "git checkout", "git checkout -- a.txt", "git checkout HEAD~1 -- a.txt", "git worktree list",
            "git stash list", "git branch") == []


def check_git_commands() -> None:
    with case("guard: a git command that can create a commit, move a branch or change a remote is refused, an unknown "
              "one too; reading and working-file commands run"):
        assert let_through(
            "git revert HEAD --no-edit", "git merge main", "git pull", "git reset --hard HEAD~1", "git branch -D old",
            "git checkout -B main origin/main", "git fetch origin main:main", "git update-ref refs/heads/main abc",
            "git -c alias.p=push p", "timeout 5 git pull", "x=$(git merge main)", "git remote set-url origin x",
            "git am x.patch", "ls\ngit pull") == []
        assert "raise a risky-command card" in gate(shell_call("git merge main"))
        assert held_back(
            "git status", "git log --oneline -5", "git diff main..other", "git fetch", "git fetch origin main",
            "git show HEAD:a.txt", "git add -A", "git restore --staged a.txt", "git stash", "git checkout -- a.txt",
            "git cherry-pick abc123", "git rebase main", "git rebase -i HEAD~3", "git pull --rebase", "git branch -a",
            "git branch --list", "git branch -v", "git reset", "git reset HEAD a.txt", "git write-tree",
            "git log --grep push", "npm test", "pytest -k push") == []
    with case("guard: a call the guard cannot read or judge does not run; a long note text is no trouble"):
        assert "could not judge this call" in gate("not json")
        assert held_back(f'{SCRIPTS_TEXT}/group.sh note {SLOTH} chat1 info "{"word " * 400}"') == []
    with case("guard: git and gh among the words of a note are not a command; behind a wrapper's own words, or in a "
              "quoted command, they are judged like one"):
        assert held_back('echo "we use git daily and the gh CLI is fine"', 'echo "run git status, then git log"',
                         "apt list git gh") == []
        assert let_through('bash -c "git p"', "env A=1 git p", "xargs -n1 git frob", "timeout 5 gh newthing x",
                           "sudo -u x gh pr merge 3", 'echo "then git pull runs"') == []
        assert "only words in a note" in gate(shell_call('echo "then git pull runs"'))
    with case("guard: ordinary commands run; only the exact do command may act"):
        act = f"{SCRIPTS_TEXT}/group.sh do {SLOTH} c3"
        assert held_back("git status", "git diff --stat", "ls -la", f"cat {FOLDER}/card-answers.jsonl", act) == []
        assert "card the user approved" in gate(shell_call(f"{act} && git push"))


def not_closed(calls: list[dict], why: str = CLOSED) -> list[dict]:
    return [call for call, answer in zip(calls, gate_all(calls), strict=True) if why not in answer]


def file_calls(*calls: tuple[str, str, str]) -> list[dict]:
    return [tool_call(tool, key, path) for tool, key, path in calls]


def check_environment_files() -> None:
    with case("guard: no session opens an environment file, by the shell or by a file tool; it may see that the file "
              "is there; code that says process.env and a file that only lists the names stay open"):
        assert not_closed([shell_call(c) for c in (
            "cat .env", "cat agent-builder/.env.local", "grep KEY prod.env", "head -3 backend/env.yml",
            "cp env.yaml /tmp/x", "git show HEAD:.env", "source .env && echo $A", "ls .env && cat .env")]) == []
        assert held_back(
            "ls -la .env", "test -e agent-builder/.env.local", "[ -f env.yml ]", "stat prod.env", "cat .env.example",
            'node -e "console.log(process.env.HOME)"', "grep -rn process.env.NODE_ENV src", "cat environment.ts") == []
        assert not_closed(file_calls(
            ("Read", "file_path", "/w/.env"), ("Read", "file_path", "/w/app/env.yml"), ("Grep", "path", "/w/prod.env"),
            ("Edit", "file_path", "/w/.env.local"), ("Write", "file_path", "/w/env.yaml"))) == []
        assert gate_all(file_calls(("Read", "file_path", "/w/.env.example"),
                                   ("Read", "file_path", "/w/src/env.ts"))) == ["", ""]
        matchers = [entry.get("matcher", "") for entry in settings_of(f"{SLOTH}-chat2")["hooks"]["PreToolUse"]]
        assert any(matcher.startswith("Bash|Read|Grep|Edit") for matcher in matchers)
        assert "Environment files are closed to every session" in prompt_of(SLOTH_GROUP, "chat2")


def check_secret_files() -> None:
    with case("guard: no session opens a file in a credentials folder (any depth) or one named for a secret or a "
              "credential; an ordinary file, a sample and the word secret in a search stay open"):
        assert let_through(
            "cat credentials/db.json", "cat app/config/credentials/token.txt", "grep KEY credentials/x.yml",
            "cp app/credentials/a.json /tmp/a", "head client_secret.json", "less db-credentials.yml") == []
        assert not_closed(file_calls(
            ("Read", "file_path", "/w/credentials/db.json"), ("Grep", "path", "/w/app/credentials/x.yml"),
            ("Edit", "file_path", "/w/client_secret.json"), ("Write", "file_path", "/w/x/credentials/new.txt"))) == []
        assert held_back(
            "cat app/settings.json", "ls credentials", "cat client_secret.example.json", "grep -n secret src/app.ts",
            "cat shots/12-secret-dialog.png", "cat src/credentials.service.ts",
            "sed -n 1,5p lib/SecretService.py") == []
    with case("guard: no session opens a key file or anything in .ssh, .aws or .gnupg; jq paths and code named for "
              "keys stay open"):
        assert let_through("cat .vw-certs/cert.pem", "cat ~/.ssh/id_ed25519", "cp deploy.p12 /tmp/x",
                           "cat ~/.aws/config", "cat id_rsa") == []
        key = str(SLOTH_WORK / "certs/server.key")
        assert not_closed(file_calls(("Read", "file_path", key), ("Edit", "file_path", key)), "a key file") == []
        assert held_back("jq .data.key a.json", "jq .key a.json", "cat src/keys.ts", "cat src/monkey.js") == []
    with case("guard: a session never loads the task's saved secrets in its own shell (use_secret does that), and may "
              "not change or copy that helper"):
        assert "secrets.sh" not in [f.name for f in SLOTH_GROUP.iterdir()]
        load = f'source {FOLDER}/secrets.sh && test -n "${{ACCESS_TOKEN:-}}"'
        assert "use_secret" in gate(shell_call(load))
        helper = f"{SCRIPTS_TEXT}/secret_values.py"
        assert let_through(f"cp {helper} /tmp/s.py", f"sed -i s/a/b/ {helper}", f"source {SCRIPTS_TEXT}/cards.py") == []


def check_engine_files() -> None:
    never = "a session never writes them"
    with case("guard: a session cannot write the user's answers, the plan's approvals, the settings file or the task's "
              "own record; reading them and writing beside them run"):
        assert let_through(
            f"cd {FOLDER} && echo x > cards/c1.v1.json", f"cd {FOLDER} && echo x >> card-answers.jsonl",
            f"echo x >> {FOLDER}/plan-approvals.jsonl", f"rm -rf {FOLDER}/cards", f"echo x > {SETTINGS}",
            f"jq . x > {FOLDER}/pla-2154-fix.json", f"rm -rf {FOLDER}") == []
        kept = [SLOTH_GROUP / "plan-approvals.jsonl", CONFIG, SLOTH_GROUP / "pla-2154-fix.json",
                SLOTH_GROUP / "card-used.jsonl"]
        assert not_closed([tool_call("Write", "file_path", str(path), content="x") for path in kept], never) == []
        assert held_back(f"cat {FOLDER}/card-answers.jsonl", f"cat {SETTINGS}", f"echo x > {FOLDER}/commit.json",
                         f"mkdir -p {FOLDER}/reports") == []
        assert gate(tool_call("Write", "file_path", str(SLOTH_GROUP / "commit.json"), content="x")) == ""
    with case("guard: a session does not run or change ai_sloth's own helpers; the commands that are its own, and "
              "reading, run"):
        assert let_through(
            f"echo {{}} | python3 {system.shell_path(DESKTOP)}/bridge.py",
            f"python3 {SCRIPTS_TEXT}/cards.py new {FOLDER} x.json", f"python3 {SCRIPTS_TEXT}/settings.py list",
            f"bash {SCRIPTS_TEXT}/group.sh note {SLOTH} chat1 info x", f"sed -i s/a/b/ {SCRIPTS_TEXT}/cards.py",
            f"{APP} settings", f"{APP} rm pla-9", f"{SCRIPTS_TEXT}/group.sh folder {SLOTH} /tmp") == []
        change = tool_call("Edit", "file_path", str(SCRIPTS / "cards.py"), content="x")
        assert "not run or changed from a session" in gate(change)
        assert held_back(f"{SCRIPTS_TEXT}/group.sh cards {SLOTH}", f"{SCRIPTS_TEXT}/group.sh note {SLOTH} chat1 info x",
                         f"cat {SCRIPTS_TEXT}/cards.py", f"{APP} secrets pla-9", f"{APP} ls") == []
    with case("guard: a session reads another one's screen through the terminal command its prompt names; starting, "
              "ending or attaching to one, and stopping the host, are refused"):
        terminal = system.shell_path(os.environ["HC"])
        assert f"{terminal} read --lines 80 {SLOTH}-<name>" in prompt_of(SLOTH_GROUP, "chat1")
        hc = f"{SCRIPTS_TEXT}/hc"
        assert held_back(f"{hc} read --lines 80 {SLOTH}-chat3", f"{hc} ls --label group={SLOTH}") == []
        assert let_through(f"{hc} shutdown", f"{hc} kill {SLOTH}-chat2", f"{hc} run --bg --name x bash",
                           f"{hc} attach {SLOTH}-chat2") == []


def approve(card: str, version: int = 1) -> None:
    shown = read_json(CARDS / f"{card}.v{version}.json")
    answer = {key: shown[key] for key in ("id", "version", "hash", "kind")}
    given = {**answer, "choice": "approve", "text": "", "at": "2026-11-19T00:00:00Z", "by": "window"}
    with (SLOTH_GROUP / "card-answers.jsonl").open("a", encoding="utf-8", newline="\n") as answers:
        answers.write(json.dumps(given) + "\n")


def do(card: str) -> str:
    return said(group("do", SLOTH, card))


def check_plan_cards() -> None:
    ask = N1.replace("pass.", "pass. Say go and I will commit.")
    with case("gate: a note that asks for a yes is refused, naming the card; outside ai_sloth it is judged as before"):
        assert f"approval card: group.sh card {SLOTH}" in note("chat1", "info", ask, issue=SLOTH)
        assert "asked with a card" in note("chat1", "approve", N1, issue=SLOTH)
        assert "approval card" not in note("chat1", "info", ask)
        assert not INBOX.exists()
    write(SLOTH_GROUP / "plan-draft.md", PLAN)
    shown = said(group("plan", SLOTH, "plan-draft.md", "by:chat2"))
    with case("plan: in an ai_sloth task the plan comes with its approval card, from the session that wrote it"):
        assert "with its approval card c1" in shown
        card, sent = read_json(CARDS / "c1.v1.json"), rows(INBOX)[-1]
        assert (card["kind"], card["exact"]["plan_version"], card["version"]) == ("implement", 1, 1)
        assert (sent["kind"], sent["card"], sent["version"], sent["from"]) == ("card", "c1", 1, "chat2")
    with case("do: nothing runs before the user's Approve"):
        assert "still waits for the user" in do("c1")
    approve("c1")
    with case("do: after Approve the plan is agreed, once"):
        assert "agreed" in do("c1")
        assert "already acted on" in do("c1")
    group("plan", SLOTH, "plan-draft.md", "by:chat2")
    approve("c2")
    group("plan", SLOTH, "plan-draft.md", "by:chat2")
    with case("do: an Approve given to a version that was replaced since does not count"):
        assert read_json(CARDS / "c2.v2.json")["exact"]["plan_version"] == 3
        assert "still waits for the user" in do("c2")
        assert missing(group("cards", SLOTH).stdout, "^c2  *2  *implement  *waiting") == []


def put_card(name: str, card: dict, *more: str, env: dict | None = None) -> str:
    write_json(SLOTH_GROUP / name, card)
    return said(group("card", SLOTH, name, *more, env=env))


def commit_card() -> dict:
    return {
        "type": "approval", "kind": "commit", "title": "Commit 1 file to the task branch",
        "why": "The reminder fix is built and tested", "scope": "main issue",
        "what_will_happen": ["Commit the file below", "Nothing is pushed: pushing has its own card"],
        "what_else_changes": [], "after_approve_you_will_be_asked": ["Push the commit"],
        "exact": {"repo": str(REPO), "branch": git(REPO, "rev-parse", "--abbrev-ref", "HEAD"),
                  "tree": git(REPO, "write-tree"), "files": [{"path": "a.txt", "add": 1, "del": 0}],
                  "message": "Name the booked technician in reminders\n\nOne shared lookup for emails and texts."}}


def check_commit_card() -> None:
    git(REPO, "init", "-q")
    for name, value in (("user.name", "t"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")):
        git(REPO, "config", name, value)
    write(REPO / "a.txt", "one\n")
    git(REPO, "add", "a.txt")
    git(REPO, "commit", "-qm", "start")
    write(REPO / "a.txt", "one\ntwo\n")
    git(REPO, "add", "a.txt")
    card = commit_card()
    with case("card: one that does not say exactly what is done, names other files than are staged, has an unknown key or "
              "names no session is refused and not shown; its title and exact are enough"):
        enough = {key: card[key] for key in ("type", "kind", "title", "exact")}
        miscounted = {**card, "exact": {**card["exact"], "files": [{"path": "a.txt", "add": 5, "del": 0}]}}
        assert cards.problems(enough) == []
        assert '"exact" is missing' in put_card("bad1.json", {**enough, "exact": None}, "by:chat2")
        assert "not what is staged" in put_card("bad2.json", miscounted, "by:chat2")
        assert missing(put_card("bad3.json", {**card, "note": "x"}, "by:chat2"), "Unknown key .note") == []
        assert "say whose card it is" in put_card("commit.json", card)
        assert not list(CARDS.glob("c3*"))
    shown = put_card("commit.json", card, "re:1", "by:chat2")
    with case("card: a commit card records the exact files, message and a fingerprint of them, and who asked"):
        assert "card c3 version 1" in shown
        saved, sent = read_json(CARDS / "c3.v1.json"), rows(INBOX)[-1]
        assert (saved["kind"], saved["version"], len(saved["hash"])) == ("commit", 1, 64)
        assert saved["exact"]["files"][0]["path"] == "a.txt"
        assert (sent["kind"], sent["card"], sent["re"], sent["from"]) == ("card", "c3", 1, "chat2")
        assert "[chat2] card c3 version 1 (commit)" in read(SLOTH_GROUP / "decisions.md")
    approve("c3")
    write(REPO / "b.txt", "x\n")
    git(REPO, "add", "b.txt")
    with case("do: an approved commit is refused when the staged files changed since the card"):
        assert "the tree differs" in do("c3")
        assert git(REPO, "rev-list", "--count", "HEAD") == "1"
    git(REPO, "rm", "-q", "--cached", "b.txt")
    (REPO / "b.txt").unlink()
    with case("do: the approved commit is made with exactly the card's message, once; a push still needs its own card"):
        assert missing(do("c3"), "^committed [0-9a-f]{40} on ") == []
        assert git(REPO, "log", "-1", "--format=%B") == card["exact"]["message"]
        assert rows(SLOTH_GROUP / "card-used.jsonl")[-1]["commit"] == git(REPO, "rev-parse", "HEAD")
        assert "already acted on" in do("c3")
        assert "card the user approved" in gate(shell_call(f"git -C {system.shell_path(REPO)} push origin HEAD"))


def check_pull_request() -> None:
    # The engine takes the repository's GitHub name from the end of origin's address.
    origin = T / "github.com/o/r.git"
    origin.mkdir(parents=True)
    git(origin, "init", "-q", "--bare")
    git(REPO, "remote", "add", "origin", system.shell_path(origin))
    git(REPO, "push", "-q", "origin", "HEAD:refs/heads/fix-names")
    title = "Name the booked technician in reminders"
    body = "Reminders now name the booked technician.\n\n- one case\n- two cases"
    asked = T / "github.jsonl"
    github = {"GITHUB_LOG": str(asked), "GITHUB_TOKEN": "made-up-token"}
    shown = put_card("pr.json", {
        "type": "approval", "kind": "pull-request", "title": "Open the pull request for the reminder fix",
        "why": "The fix is pushed", "scope": "main issue",
        "what_will_happen": ["Open the pull request below on GitHub"], "what_else_changes": [],
        "exact": {"repo": str(REPO), "base": "main", "head": "fix-names", "title": title, "body": body,
                  "draft": False}}, "by:chat2", env=github)
    with case("do: no pull request before the user approves; after Approve it is opened once, with exactly the card's "
              "branches, title and description"):
        card = re.search("card (c[0-9]+) version", shown)[1]
        assert "still waits for the user" in said(group("do", SLOTH, card, env=github))
        assert not asked.exists()
        approve(card)
        opened = said(group("do", SLOTH, card, env=github))
        assert missing(opened, "^opened the pull request fix-names → main: https://github.com/o/r/pull/7") == []
        assert "already acted on" in said(group("do", SLOTH, card, env=github))
        assert rows(asked) == [["POST", "https://api.github.com/repos/o/r/pulls", {
            "title": title, "body": body, "base": "main", "head": "fix-names", "draft": False}]]


GH = """import os, pathlib, sys
pathlib.Path(os.environ["GH_LOG"]).write_text(" ".join(sys.argv[1:]) + "\\n" + sys.stdin.read(), encoding="utf-8")
print('HTTP/2.0 201 Created\\n\\n{"html_url": "https://github.com/o/r/pull/8"}')
"""


def check_approved_gh() -> None:
    with case("do: with no saved token an approved pull request opens through the gh the user signed in to"):
        put_on_path(T / "path", "gh", GH)
        with_gh = {"GH_LOG": str(T / "gh.log")}
        shown = put_card("pr-gh.json", {**read_json(SLOTH_GROUP / "pr.json"), "title": "Open the second pull request"}, "by:chat2")
        card = re.search("card (c[0-9]+) version", shown)[1]
        approve(card)
        assert "https://github.com/o/r/pull/8" in said(group("do", SLOTH, card, env=with_gh))
        assert "--method POST repos/o/r/pulls --input -" in read(T / "gh.log")
    with case("guard: a gh pr create the user approved word for word runs once; before the yes, in other words and a "
              "second time it is refused, and no fixed rule of the session refuses it"):
        command = "gh pr create -R o/r --base main --head fix-names --title 'fix: names' --body-file /tmp/body.md"
        shown = put_card("gh.json", {
            "type": "approval", "kind": "risky-command", "title": "Open the pull request with gh", "why": "You asked for gh",
            "scope": "main issue", "what_will_happen": ["The pull request opens"], "what_else_changes": [],
            "exact": {"command": command, "cwd": str(SLOTH_WORK), "risk": "Others see it", "why": "The user asked",
                      "undo": "Close it"}}, "by:chat2")
        assert "card the user approved" in gate(shell_call(command))
        approve(re.search("card (c[0-9]+) version", shown)[1])
        assert "card the user approved" in gate(shell_call(command.replace("names'", "others'")))
        assert gate(shell_call(command)) == ""
        assert "card the user approved" in gate(shell_call(command))
        assert not [rule for rule in settings_of(f"{SLOTH}-chat2")["permissions"]["deny"] if "gh pr" in rule]
        assert "Bash(gh pr create*)" in settings_of("tdemo-chat2")["permissions"]["deny"]


def check_with_nested_tests() -> None:
    with ThreadPoolExecutor() as pool:
        nested = [(name, pool.submit(run, system.script_command(SCRIPTS / file))) for name, file in (
            ("skills: the skills folder's own cases pass (test_skills.py)", "test_skills.py"),
            ("the rules checker's own cases pass (test_rules.py)", "test_rules.py"))]
        for part in PARTS:
            part()
        for name, running in nested:
            with case(name):
                done = running.result()
                assert done.returncode == 0, "\n".join(
                    line for line in said(done).splitlines() if not line.startswith("ok"))


PARTS = (start_tasks, check_guarded_sessions, check_skills_and_guidelines, check_outside_actions, check_git_commands,
         check_environment_files, check_secret_files, check_engine_files, check_plan_cards, check_commit_card,
         check_pull_request, check_approved_gh)

if __name__ == "__main__":
    sys.exit(run_cases(check_with_nested_tests))
