# ai_sloth's own setup: design

Status: approved and built on branch `split-zuper`, from `os-agnostic` at 417f31d. The goal grew on 24 Dec: ai_sloth
fits any user, so nothing that ships names one company or person (`skill/scripts/test_generic.py` checks it).

Proven with real Claude Code 2.1.357: a web server signed in inside ai_sloth's own Claude folder is connected in a
session that gets the same server through `--mcp-config`.

## 1. Intent

A Claude session opened from ai_sloth must differ from one the user opens in the same folder. ai_sloth holds its own
account, connections, skills and hooks, and the user adds to them from inside ai_sloth. Zuper, Linear and Agent Smith
are things the user adds, never things ai_sloth knows about. One file carries the setup to another build or computer.

| The user asked for | Section |
|---|---|
| Connector and account settings in ai_sloth, separate from the user's own Claude | 4, 5 |
| An "ai_sloth setup" session where they add tool servers and skills | 7 |
| Each addition for one task or for every task | 5 |
| Agent Smith and Linear still usable | 8 |
| Export, so skills, tool servers, hooks and connections survive a new build or system | 9 |

**Non-goals:** running sessions on another AI tool; syncing two computers automatically; a marketplace of connections.

**This fails, even if it works technically, when:** a secret reaches a chat, a file or an export; something is added
without the user seeing exactly what it runs; or an existing task can no longer resume its chats.

## 2. What happens today

Tool servers, plugins and personal instructions were measured on Windows 11 with Claude Code 2.1.357 on 24 Dec 2026,
using one-shot sessions. The other rows are from the code.

| Part | Today |
|---|---|
| Tool servers and account connections | Separate: none of the user's own reach a session (`--setting-sources project,local`) |
| Installed plugins | Separate: only ai_sloth's copies load |
| The user's `CLAUDE.md` | Not loaded for a project on `D:`; it appeared to load for a folder inside the home folder |
| The user's hooks and deny rules | Copied into every session (`session_permissions.py`, `user_settings`) |
| Sign-in, memory, transcripts | Shared, in `~/.claude` |
| Tool servers for every task | `mcp.json` in the settings folder, filled only by Import from this device; a hand-written preset folder can add more |
| Tool servers or skills for one task | Not possible |
| A tool server's token | Replaced by `${NAME}` on import, and no code found gives it a value at start, so such a server starts without it |
| A new skill | Loaded but switched off, unless the session type names it (`skills.py`, `overrides`) |

## 3. Approaches

| Approach | For | Against |
|---|---|---|
| **A. ai_sloth's own Claude folder** (`CLAUDE_CONFIG_DIR`), chosen by the user | Own account, memory, history and connection sign-ins; one switch separates them all | One more sign-in per computer |
| B. Keep sharing `~/.claude`, stop copying hooks | No sign-in | Account, memory and history stay shared |
| C. One Claude folder per task | Tasks separate from each other too | A sign-in per task |

## 4. Account and Claude folder

- The folder is `<settings folder>/claude`, normally `~/.config/ai_sloth/claude`. One function returns it for a task;
  every place that builds a path from `~/.claude` for a session's records goes through that function.
- **New tasks** record that they use it in `group.json`. **A task without that record keeps `~/.claude`**, with the
  user's hooks and deny rules copied in as today, so its chats resume. No transcript is moved.
- An old task still gets every-task additions, as it does today, but connection sign-ins belong to a Claude folder:
  Linear must be signed in once more inside an old task. A hook that is both copied and imported runs once.
- Sessions in the new folder do not get the user's hooks or deny rules. Dropping a safety rule must not be silent:
  the first new task offers Import from this device, which gains a "Never allow" group beside Hooks.
- ai_sloth's own guard, denied commands and secret rules apply to every session, old or new.
- `--setting-sources project,local` stays, and account connections are switched off explicitly
  (`ENABLE_CLAUDEAI_MCP_SERVERS=false`). A repository's own `CLAUDE.md`, `.mcp.json` and settings still load.
- The user's `~/.claude/CLAUDE.md` is excluded by path (`claudeMdExcludes`), because Claude Code reads the `.claude`
  folder of every folder above a project, which includes the home folder. Part 1 proves this with a project there.
- Short checks ai_sloth runs itself (`model_checks.py`) use the same folder as the task.

**Settings › Connections** starts with an Account row: signed in as whom, **Sign in** and **Sign out**. Sign in opens a
terminal tab in the panel running Claude Code's own sign-in with ai_sloth's folder. ai_sloth never reads the
credentials file. Starting a session while signed out shows one message with a Sign in button, and starts nothing.
With "Sessions start with" set to `ccs claude`, the proxy supplies the account, so the row says so.

## 5. Where additions live

The same layout holds both levels, so one piece of code reads both.

| | Every task | One task |
|---|---|---|
| Tool servers | `<settings folder>/mcp.json` (exists) | `<task folder>/setup/mcp.json` |
| Skills, subagents, hooks | `<settings folder>/skills/aisloth/` (exists) | `<task folder>/setup/skills/task/` |
| Which are on | `<settings folder>/setup.json` | `<task folder>/setup/setup.json` |

- When names clash, the task's addition wins over the global one. A preset's own server wins over the global one, as
  today. The name `notepad` is reserved for ai_sloth's own server.
- A skill added through setup or a file is on for every session type unless the user limits it to some types. Skills
  already in the settings folder keep today's rule: on only where a session type names them.
- Type limits and a task's off switch cover skills and tool servers. Subagents and hooks apply to every session at
  their level.
- The silent first-use copy of skills from `~/.claude` stops for new settings folders; Import offers them instead. A
  session type's `user_skills` are looked up in ai_sloth's folders, and a missing one offers the import.
- A task can switch off a global skill or server for itself. Removing a skill moves it to `.prev/`, as today.
- Deleting a task deletes its additions; the delete question says how many there are.
- Running sessions do not change. They get an addition when they restart, and the app offers the restart.

## 6. Secrets and permission

- A tool server's entry names its secrets as `${NAME}`; the values stay in Secrets. A global server uses shared
  secrets, a task's server may use either.
- **Local servers** start through a small ai_sloth launcher that loads the named secrets into that server's process
  only. **Web servers** get their headers from a helper command run by Claude Code.
- Values never enter the session's own environment, its settings, its prompt or `prompts/mcp-<session>.json`.
- The guard refuses any session command that runs the launcher or the header helper, because their output or
  environment holds a value.
- A missing secret stops only that server. The session starts, and the user is told which name is missing.
- An added server's tools are not allowed in advance: the existing permission card asks, with its existing choices.
  A preset that names a server still allows it in advance, as today, and the server's row says so. The preset's
  missing-tool check looks at ai_sloth's servers, not the user's `~/.claude.json`.
- Import today treats every setting of a server as a secret, even a log level. It will list each name with "secret"
  ticked, and the user unticks plain ones. Only unticked values are saved or exported as text.
- The guard's check on commands that post to GitHub, Slack or Linear stays. It is a safety rule, not a connection.

## 7. The "ai_sloth setup" session

A new session type, `skill/steps/setup.json`, listed under + in Sessions. It cannot change code.

What the user sees, adding Linear for every task:

```text
You    add linear
Setup  ┌ Add a tool server ───────────────────────────────┐
       │ linear                                            │
       │ Connects to  https://mcp.linear.app/mcp           │
       │ Sign-in      in the browser, after you add it     │
       │ Secrets      none                                 │
       │ [This task]  [Every task]  [Do not add]           │
       └───────────────────────────────────────────────────┘
You    Every task
Setup  linear is added. It needs a sign-in:  [Sign in]
You    (signs in)
Setup  linear works: it answered with its list of tools.  [Restart sessions]
```

- The session gets four tools: list what is set up, propose an addition, test one, propose a removal. Proposing only
  puts up a card. **Only the user's answer on the card writes anything.**
- A card shows the exact command or address, every secret name with set or missing, and what a skill folder contains,
  including any scripts. It offers no pre-selected answer.
- A pasted token is never put in an addition. The session asks for it through Secrets and says the pasted one should
  be replaced, since the chat now holds it.
- Sources: a server's JSON, a command, a web address, a skill's GitHub link or folder, or hook JSON. GitHub skills
  reuse `skill_install.py`'s download, but land in the user's folders, never in ai_sloth's shipped plugin.
- **Test** runs only after the user has added the server, because testing a local server runs its command. It ends as
  works, needs sign-in, missing secret, program not found, or failed with the server's own message. An addition that
  fails is kept and marked Not working; it still loads, so a restart or a sign-in can fix it, until switched off.
- Test starts a short Claude Code session in ai_sloth's folder with only that server, reads the server status Claude
  Code reports, and stops it. Claude Code also does the browser sign-in, so ai_sloth never handles those tokens.
- The same additions show as rows in Settings › Connections, with a switch, Test and Remove, so nobody needs a chat
  for a small change.

## 8. Zuper, Linear and Agent Smith

| Where | Change |
|---|---|
| `gallery.js` sample label "Preset zuper" | Becomes a neutral name |
| `CHANGELOG.md` link to `docs/presets/zuper.json` | The link goes, since the file no longer exists; the history line stays |
| `docs/references/` test evidence | Unchanged: it is a record of past tests |
| Linear | Added through setup; no code of its own |
| Agent Smith | Added through setup as an ordinary local server, on a computer that has its program |

Agent Smith cannot be tested on this Windows computer yet: its server is not configured here, and its helper file in
`~/.claude/agents` is switched off (`agent-smith.md.off`). The user must supply its command. Its helper file is added
as a subagent.

## 9. Export and import

**Builds:** the setup lives in the settings folder, outside the app, so an update leaves it alone.

**Export** is a button in Settings › Connections. The user ticks items and saves one `.zip` holding a `manifest.json`
(format version, ai_sloth version, system it came from) and the files.

| In the file | Never in the file |
|---|---|
| Skills, subagents, hooks and the scripts they use | Secret values |
| Tool servers, with secrets by name | Account and connection sign-ins |
| Never-allow rules, the user's session types and guidelines | Chats, memory, tasks |
| Presets, and which additions are on | |

- A value that looks like a secret in a command, address, hook or script stops the export of that item, and names it.
- By default the list shows every-task items; a task's own items are a second group.

**Import** reuses the Import screen with "From a file" beside "From this device".

- Each item is New, Changed or Already here. Nothing is ticked in advance, and a Changed item shows both versions.
- The file is treated as untrusted. Paths that leave their folder, links, oversized files and unknown format versions
  are refused before anything is written. Commands are shown in full.
- Per item it says what is missing here: a program not found, a path from another system, a secret not set.
- A replaced item is kept in `.prev/`. Import runs no command; the user tests a server afterwards.

## 10. Build order

Each part ships with its tests and is useful by itself.

**Prove first, before part 2:** Claude Code's documentation does not say whether a browser sign-in is kept for a server
given through `--mcp-config`, or whether `headersHelper` and `${NAME}` work there. Try all three with a test server. If a
sign-in is not kept, every-task and task servers are registered in ai_sloth's own Claude folder instead.

| # | Part | Proven when |
|---|---|---|
| 1 | Own Claude folder and account row | A new task signs in separately; an old task still resumes; the user's hooks do not run in the new one |
| 2 | Additions for a task or every task, with secrets reaching servers | A test server gets its token; the value is in no file, prompt or session environment |
| 3 | Setup session, test and Connections rows | Linear is added from the chat and answers after a restart |
| 4 | Export and import | A setup exported on one system imports into an empty settings folder, and no secret is in the file |
| 5 | Zuper leftovers | A search of the app's own code finds no Zuper mention |

Tests use a throwaway settings folder and a stand-in Claude program, as the existing tests do. The user's local Windows
results decide; the Linear and Agent Smith checks need the user's sign-in.

## 11. Calls made for the user to check

1. Existing tasks stay on the old folder for good; there is no "move this task" button.
2. The user's hooks and never-allow rules reach new tasks only if imported.
3. An added skill is on for every session type unless limited.
4. An added server's tools ask first, through today's permission card.
5. Session types and guidelines are part of the export.
6. Skills already in ai_sloth keep today's on and off rule; only new additions are on everywhere.
7. New settings folders no longer copy skills from the user's Claude without asking.

Left to the builder: function and tool names, the exact card layout within Material 3, and the launcher's internals.
