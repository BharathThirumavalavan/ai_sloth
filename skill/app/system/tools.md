This page lists every session tool and app action described by the spec, and marks how the current code differs.

## Tools a session can call

A session is a Claude Code conversation. The step file controls which tools it may call. These tools are planned in skill/app/tools.json:3-25.

- cases_card — show cases for the user to approve.
- plan_card — show plan options, files and slices for approval.
- push_back — explain a conflict with the step goal and let the user decide.
- progress — create or update work items and the current doing-now line.
- step_change — ask the user to add or remove a step.
- handoff_read — read the previous handoff and check it against the repository.
- handoff_write — save a handoff and show its short summary.
- add_doc — add a document, report or plan.
- update_doc — replace a document's text.
- comment_add — comment on an address or create a review finding.
- comment_resolve — resolve a document comment with an explanation.
- add_word — save a word and its meaning.
- learning_add — save a learning for the task.
- decision_add — save a decision and its reason.
- request_throwaway — ask before making a temporary branch folder inside the task folder.
- lint_run — run the configured checks and return new findings.
- lint_cant_fix — ask what to do with a lint finding that cannot be fixed safely.
- evidence_add — attach evidence to a test case.
- browser — use ai_sloth's built-in browser to inspect a web page.
- skill_request — ask to add a skill to ai_sloth and a step.
- read — read a task record or, when explicitly asked and Help cannot answer, a Help or system page.
- list — list task records; it never lists system pages.

Sessions ask the user questions in plain chat text. There is no question tool. The spec explicitly says not to use a question card; see skill/app/tools.json:2.

## Actions performed by the app

These actions belong to the app, not sessions. Each line names the action and summarizes its trigger and effect, as specified in skill/app/tools.json:27-46.

- import from this device — on the user's request, copy selected Claude Code setup items into ai_sloth's settings; show changed items on a later import and offer a restart.
- log in to Claude — on first run or when needed, open Claude Code login in ai_sloth's settings.
- start task — when the user picks a folder, add task records and take a starting lint baseline.
- start step — after approval or a user click, save the step version and start or resume its session.
- end step — after the handoff is approved, end that session while keeping its transcript.
- record files — after a session tool call, record files it changed, including terminal work.
- deliver comment — after a user comment, queue it for the chat session.
- answered card to activity line — after a card answer, save the answer and show a chat line pointing to it.
- reply — save a draft answer to a review finding.
- resolve with comment — resolve one finding and send the user's answer to the chat session.
- close comment — close a finding without sending it to the session.
- submit review — send drafted replies and save the user's review choice.
- show comment status — show whether a comment is open, drafted, sent, resolved or closed.
- lint after slice — after a work slice is done, run lint on changed repositories.
- build check — after implementation, run lint and the repository build command.
- user skill check — when a step starts, check for skills that the user must supply.
- refresh on change — update views after a file change, terminal event or focus change.
- publish — run the repository actions the user selected.
- board — draw open tasks in their step columns.
- install skill — copy a chosen skill into ai_sloth and connect it to a step.
- outside services — use GitHub for publishing; no Linear code is planned.
- purge — once at app start, remove old archived task records.
- help — open the Help page related to the focused part of the window.

## What exists in this branch

The current app uses its own window commands and Python bridge, not this complete set of planned session tools. The window command allow-list is in desktop/main.js:46 and the Python command map is in desktop/bridge.py:1254-1274. Some related pieces exist, such as the browser tool in skill/scripts/browser_tool.py:1-42, lint in skill/scripts/lint_run.py:53-93, handoffs in skill/scripts/handoffs.py:84-125, and older stage tools in skill/scripts/notepad_mcp.py:150-203. The per-tool and app action behavior above is therefore planned unless named as existing here. Not built yet.
