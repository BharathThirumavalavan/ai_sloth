This page links to every user Help page.

## Help pages

- [Start a task](../help/start.md) — choose a folder, task type and size.
- [Chat](../help/chat.md) — send messages and answer cards.
- [Steps](../help/steps.md) — open steps and read handoffs.
- [Task board](../help/board.md) — see tasks by their current step.
- [Files and terminal](../help/editor-terminal.md) — edit files, review changes and use terminals.
- [Documents](../help/docs.md) — read and edit documents and comments.
- [Progress](../help/progress.md) — review work, evidence and waiting choices.
- [Notes](../help/notes.md) — add task notes and notes on file lines.
- [Decisions and learnings](../help/decisions-learnings.md) — read decisions and manage saved learnings.
- [Words](../help/words.md) — read and change task terms.
- [Secrets](../help/secrets.md) — add, replace and remove a secret by name.
- [Lint](../help/lint.md) — configure checks and review findings.
- [Settings](../help/settings.md) — change task setup and window preferences.
- [Import setup](../help/import.md) — choose Claude Code setup items to import.
- [Browser](../help/browser.md) — ask a session to inspect a web page.
- [Publish](../help/publish.md) — planned publishing actions.
- [Keyboard keys](../help/keys.md) — see keyboard shortcuts.

## When sessions read these pages

Help is for instructions on using the window. The spec says sessions may read a Help page when the user asks about ai_sloth or a feature needs explaining. System pages are for explicit questions about ai_sloth's purpose, tools or inner workings when Help cannot answer. They are not listed to the user. See skill/app/tools.json:2 and 24-25.

Current code has Help page listing commands, but the full rule for reading Help and system pages is Not built yet; see desktop/main.js:46 and desktop/bridge.py:1254-1274.
