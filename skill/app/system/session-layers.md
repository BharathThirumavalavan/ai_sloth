This page explains which instructions and records are intended to shape a step session.

## The four instruction layers

A session is the Claude Code conversation doing work for a task. The spec gives it these layers in order:

1. The app instructions: shared rules for every session.
2. The step file: the goal, instructions, allowed tools, model and completion conditions.
3. The user's instructions for this task.
4. The handoff from the previous step.

The step file is user-owned configuration. Sessions read it and do not change it. The layer order is specified at skill/app/instructions.md:1-3 and skill/schema/step.schema.json:3-22.

## Learnings and helpers

The spec adds a Learnings block containing learnings kept for the repository or for everyone, unless the user has stopped them. It also lets a session start helper sessions, shown as a tree. These designs are described in skill/app/tools.json:30 and skill/schema/app-db.sql:32-43. Not built yet: current sessions start with project and local settings and the code does not add the spec's learning block to every new step session; see skill/scripts/group.sh:66-83.

## What a session may change

The step file says whether the session may change code. For example, Identify may inspect and explain a bug but cannot change code; Implement can change code. A session cannot edit the app instructions, the step file or the user's own instructions. See skill/schema/step.schema.json:9-22 and skill/app/instructions.md:21-25.

## Handoffs

A handoff is the written summary passed from one step to the next. It records what was agreed in the user's words, progress, choices, changes, learnings, unverified claims and checks. Its headings are defined at skill/schema/handoff.json:1-25. The current stage-based code also reads and writes handoffs through skill/scripts/handoffs.py:84-125, but it does not yet implement every spec layer and record.
