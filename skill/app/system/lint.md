This page explains the lint design in the spec and what this branch runs today.

## Three sets of checks

The spec's lint adapter combines built-in ai_sloth rules, the repository's own lint command, and the user's rules for the detected programming framework. Each set has its own starting baseline so earlier findings are not shown as new. The shared finding includes the file, line, rule, message and set. The current branch settings are skill/app/lint.json:1-14; the expanded design is in step-spec/skill/app/lint.json:1-102.

For the React framework, the spec uses ESLint. For Python, it uses Ruff. It also names readers for ESLint results, Ruff results, the standard report format, and plain file-and-line messages; see step-spec/skill/app/lint.json:20-102.

## When checks run

The planned flow runs a starting baseline when a task begins, lint after a completed work slice, and a build check after implementation. A finding the session cannot fix goes to the user to choose an action. See skill/app/tools.json:19-21 and 40-42.

## Current code

The current branch has a lint runner and result handling in skill/scripts/lint_run.py:1-93 and bridge commands in desktop/bridge.py:1254-1274. The spec's settings for built-in, repository and user lint sets across frameworks are not all implemented as described. Not built yet: the complete three-set adapter, per-framework user rule management and the planned baseline flow.
