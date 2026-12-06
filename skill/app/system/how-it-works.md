This page explains the planned task flow and how it compares with the running code.

## What a task means

In the spec, a task is one piece of work in a folder the user already has. The user picks a work flow and size, and the app runs the matching step files. A step is one part of that work, such as Plan or Test; a session is the Claude Code conversation that performs a step. See the spec overview in step-spec/README.md:20-25 and skill/steps/brainstorm.json:1-5.

The current code still uses named roles and numbered stages. Its default roles are coordinator, builder and tester in skill/scripts/group_read.py:35-36; its stage list and transitions are in skill/scripts/stages.py:103-166. The Electron window starts the Python bridge in desktop/main.js:89-110, and the bridge reads task state in desktop/bridge.py:26-45. The new one-session-per-step model is Not built yet.

## Intended step flow

1. The user starts with a plain chat, then picks a flow and size.
2. The app starts the next step's session using the app instructions, step file, user's instructions and previous handoff, in that order. The spec defines these layers in skill/schema/step.schema.json:3-22.
3. The session reads the handoff, does its step, and writes a handoff with agreed work, decisions, changes, unverified items and what comes next. See skill/schema/handoff.json:1-25.
4. The user approves the handoff before the next step begins.

The current code moves the task through numeric stages and stage cards, rather than using the step file flow. See skill/scripts/stages.py:103-166 and skill/scripts/handoffs.py:43-62.

## Updates to the window

The spec plans file events, terminal start or end events, focus and an explicit refresh to update views, with a short quiet period. Not built yet: see skill/app/tools.json:43. Current backend documentation describes the existing refresh process at docs/BACKEND.md:45-50. The app currently uses file watching in some areas, but the full planned refresh behavior is not implemented as a single event-driven system.
