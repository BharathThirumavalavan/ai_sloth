---
name: start-shared-space-group
description: Start a four-session team in the herder terminal app for one issue — a conversation session the user talks to, a coordinator that plans and runs the work, a builder that implements each approved point in the background with ponytail, and a tester that reviews each point with the thermo-nuclear review and checks it on its own copy of the code (five data cases plus regression) — with a live issue board artifact holding the plan and checklist, linked to the Linear issue. Use when the user types /start-shared-space-group <issue>, or asks to start the session group, the session team, or a builder and tester for an issue.
argument-hint: "<issue, for example pla-1983>"
disable-model-invocation: true
allowed-tools:
  - Bash(~/.claude/skills/start-shared-space-group/scripts/group.sh *)
  - Bash(claude-group *)
---

# Session group for issue $0

This session only sets the group up. Afterwards the user talks to the conversation terminal, not to this one.

Helper: `scripts/group.sh` in this skill's folder, `~/.claude/skills/start-shared-space-group/` when installed (no arguments prints its commands).

## The team

| Session | Talks to the user | Does |
|---|---|---|
| Conversation | Yes, the only one | A plain terminal app, no AI (`group.sh talk`): each line the user types goes to the coordinator as "[from the user] ..."; notes print as they arrive |
| Coordinator | No | The planner: design pushback, a brief per point, the issue board, a note for each result and decision |
| Builder | No | Builds one approved point at a time with ponytail, unit tests, never commits |
| Tester | No | On its own copy and ports: per point, a light check of only the touch points (Correct cases, cases on changed code, changed files' unit tests); before commit and publishing, the full run: thermo-nuclear review, every case under every condition, regression, full suites |

Coding always uses ponytail; code review always uses the thermo-nuclear review (pstack:thermos) and the SonarQube scan (sonar-review), run by the tester, never
by the builder on its own work. The report check enforces both.

Agent Smith, Linear, logs and test data come from background agents any session starts. Each session has its own
background agents: coordinator 1, builder 1, tester 2 (the thermo-nuclear review); the sessions themselves are not counted.
At launch each session's system prompt is built into <group>/prompts/<role>.md, so it survives long conversations:
coordinator = role card + kickoff's user-facing sections (rules 2, 3, 4, 6, Clarity
rules); builder = role card + coding-discipline; tester = role card. The role card wins on any clash. Every prompt
ends with the application's notes, the only project-specific part.

## Notes: the only way up to the user

The coordinator, builder and tester cannot send to the conversation session (deny rules on `herdr-core send` and
`hc send` to `<issue>-conversation`). They leave a note: `group.sh note <issue> <role> <kind> "<text>" [report-file]`
adds one line to `<group>/inbox.jsonl`, and the talk app prints it within two seconds, rendered as markdown (rich).
The form is light markdown: a bold first line `**<task>: <result>**`; `**What happened:**` with up to 3 bullets or a
small table; `**What I need from you:**` with a table (Question | Why I ask | Answer changes | Default) or
`**Nothing needed**`. The script refuses a note over 100 words (table marks not counted), without that form, with more
than 3 bullets, a status icon without a word, a term `readable.py lint` finds unexplained, or a question lacking its
Why I ask, Answer changes and Default columns.
Refusals are logged to `<group>/notes/refused.jsonl`; the user sees only accepted notes.

| Kind | For | The script refuses it without |
|---|---|---|
| info | A result or progress | |
| question | A decision for the user | "Why I ask", "Answer changes" and "Default" columns (the worker carries on with other work, and with the default if no answer comes) |
| approve | An action waiting for the user's yes (commit, push, post) | an "Action" column |

Model and effort are set per role, only when a session is new (changing them on resume makes it save its whole
history again): coordinator opus + high, builder opus + medium, tester sonnet + medium.
`CLAUDE_GROUP_MODEL_<ROLE>` and `CLAUDE_GROUP_EFFORT_<ROLE>` override them. A group made before the conversation
session existed gets one the next time it is started or resumed.

## Applications are plug-ins: settings only

The engine (claude-group, `scripts/group.sh`, the role cards) knows no project. A project plugs in with one settings
file, `~/.config/claude-group/apps/<name>.conf` (template `example.conf.off`), and the shared functions in
`scripts/app.sh` do the work from it:

| Setting | Used for |
|---|---|
| `ROOT_DIR` | Where checkouts live; task folders go in `ROOT_DIR/worktree/<task>` and `<task>-test` |
| `REPOS` or `SETUP` | Building a task folder: plain worktrees per repository, or one command |
| `START`, `STOP`, `STATUS` | The task's servers (`{task}` = folder name, `{folder}` = full path); left out = none |
| `<name>.md` | Notes added to every session's prompt: ports, tools, code maps |

The Linear team is the task id's prefix (pla-123 → PLA): the coordinator may change Linear only for that team's
issues (`scripts/linear-scope.sh` checks every Linear change), and a task id that is not an issue key changes nothing.
Sense is `sense.conf` (init-task builds the folders and runs the servers) plus `sense.md`. Test the engine with
`bash scripts/test_app.sh`: a throwaway application, stand-in terminals, no real sessions.

```
user → conversation → coordinator (pushback, brief) → builder plans, reading only → Plan page shown
     → note → conversation tells the user → user reads it, says "go" (approves local edits for that point)
     → builder builds → snapshot copies the code to the tester → tester tests
     → coordinator records the point on Things done, ticks the board → one note, which the conversation tells the user
```

Approval rule: "go" on a point allows local edits for that point. Anything not local (commit, push, pull request, posts,
staging writes, Linear attachments) needs the user's separate yes.

## Steps (in this session)

1. **Issue.** Use `$0` (lowercase, for example `pla-1983`). If empty, take it from the conversation or ask.
2. **Start:** `claude-group start $0` (10-minute timeout; another application: `claude-group <app> start $0`). It
   builds both task folders from the application's settings if missing (the tester's is a second copy on its own
   ports), runs `group.sh start`, which writes `~/.claude/shared-spaces/$0/group.json`, and opens four herder terminals: `$0-conversation`, `$0-coordinator`, `$0-builder`, `$0-tester`. Builder and tester are children of
   the coordinator, so herder tells it when either stops. What a role's allow list covers runs without a
   question; anything else asks the user in that session's tab (allow once or always), and deny rules refuse
   outright. Each gets its own allow list (`permissions()` in group.sh): the conversation session reads, sends to the
   other three and runs only the inbox and status commands; the other three read and run shell commands; only the builder edits code (its worktrees); the tester writes test reports, notes and its test folder's
   `references/`; the coordinator writes group bookkeeping and reports, and alone may post (after the user's yes). Builder and
   tester cannot commit, push or open pull requests. Group folders really live in `~/.local/share/claude-shared-spaces`
   (linked from `~/.claude/shared-spaces`), because Claude Code refuses writes inside `~/.claude`.
3. **Check:** `claude-group status $0` shows four live sessions. If one is missing, show the user herder's message.
4. **Tell the user** in two lines: switch to the `$0-conversation` terminal and talk there (`claude-group attach $0`); the
   issue board link arrives there as the first note.

## Group folder: `~/.claude/shared-spaces/<issue>/`

```
group.json      task folders, session ids (for restarts), page links (board, plan, done, scratch), plan_point
points/<n>.md   one brief per point; "Approved for local edits" is added by `group.sh go`
points/<n>-plan.md  the builder's read-only plan: approach, critique of the brief, could break, questions
reports/        point-<n>-build.md, point-<n>-check.md, full-run.md, FINAL.md
decisions.md    the user's decisions in their words
inbox.jsonl     notes for the user, one JSON line each: at, from, kind, text, report; inbox.seen counts those shown
members/        each session's message address
notes/<role>.md handoff notes for restarts
board.html      the Tracker page (template: board/index.html)
plan.html       the Plan page, current point only (template: board/plan.html)
done.html       the Things done page, one entry per checked point (template: board/done.html)
scratch.html    the Scratchpad: rough answers to the user's questions
```

## The four pages

| Page | Answers | Kept as |
|---|---|---|
| Tracker (the issue board) | Where are we? A "now" line, every point with its stage | Live data (ArtifactData) |
| Plan | What is being done now, and how? Rotates to the current point at one link | plan.html, republished |
| Things done | What exactly was done, and why? One linked entry per point (`#point-N`), never erased | done.html, republished |
| Scratchpad | Rough answers to the user's questions | scratch.html, republished |

`group.sh` enforces the order: `go` refuses until points/<n>-plan.md has its parts and `plan-shown` recorded that the
Plan page shows point n; `checked` refuses until done.html has the point's entry; a build report needs
"Differs from plan"; a plan is refused if code changed since the last snapshot. The user may comment on any page; the
coordinator reads comments before acting on a go.

## The issue board (Tracker)

One artifact per issue: the plan, then one section per point (plan agreed, built, the five cases, regression, user said
done), live Linear status at the top. The coordinator publishes it on start and ticks items through ArtifactData; the
user can tick and add items on the page. Once the coordinator saves the board link in group.json, `group.sh board-comment`
(started in the background by `start`) posts one fixed Linear comment from the user's API key: "Work on this issue is in
progress. You can track progress here: <board link>". Once per issue; the comment id is kept in group.json. Any other Linear post
or attachment needs the user's yes.

## Other commands

| Need | Command |
|---|---|
| Copy what the builder built into the tester's copy | `group.sh snapshot <issue>` (coordinator, on each BUILT) |
| Bring back a session that died | `group.sh restart <issue> <role>` (resumes its own history) |
| Leave the user a note / read the notes | `group.sh note <issue> <role> <info\|question\|approve> "<text>" [report]` / `group.sh inbox <issue> [--all]` |
| Record the user's "go" | `group.sh go <issue> <n> "<their words>"` |
| Check a report before sending it | `group.sh check-report <file>` |
| Stop the team | `claude-group stop <issue>` (servers stay up; `claude-group servers <issue> stop`) |

## Not verified yet
- Whether SendMessage reaches sessions started by herder (first real run proves it; fall back to `hc send` if not).
- Which herder workspace the terminals land in.
- Whether a worker can still reach the conversation session with the SendMessage tool: the deny rules cover shell
  sends only, and the conversation session publishes no address in members/.
