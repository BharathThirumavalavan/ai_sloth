This page explains the rules that are meant to keep a task visible and within its agreed bounds.

## Rules from the app instructions

1. Work on one task and one branch. Do not create or switch branches or worktrees; ask the user before a throwaway branch.
2. Change only files inside the task folder.
3. Never read or show secret values; refer to a secret by its name.
4. Do not turn off a lint rule or add an ignore comment just to pass a check.

These rules are in skill/app/instructions.md:21-25. When the session's request conflicts with its goal, it explains the conflict and lets the user decide, as described in skill/app/instructions.md:8-13.

## Browser addresses

The spec permits the built-in browser to open web addresses beginning with http or https. See skill/app/tools.json:22 and skill/app/tools.json:43. The current branch also defines this scheme in desktop/main.js:44 and checks browser requests in skill/scripts/browser_tool.py:1-42.

## Current safeguards

The current code has a guard for file and shell changes and checks stage permissions; see skill/scripts/cards.py:1-25 and skill/scripts/cards.py:290-370. The current guard also blocks environment files. The step-based guard rules and app tools in the spec do not yet replace the current stage-based rules. Not built yet: the spec's exact one-task, one-branch rule across all app and session actions.
