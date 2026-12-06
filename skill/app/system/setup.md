This page explains how the spec starts sessions and what setup features it plans.

## Session startup

The spec says a step session receives the app instructions, its step file, the user's instructions and the previous handoff. The app can add learnings kept for the repository or everyone. The step file controls its model, effort and allowed tools. See skill/schema/step.schema.json:3-22 and skill/app/tools.json:30.

The current launcher builds a prompt and runs Claude Code with role-specific settings in skill/scripts/group.sh:32-48 and 66-83. It currently uses project and local settings and loads the app plugin when a role has a step configured. It does not yet start the full spec's one-session-per-step flow or import selected setup for every session. See skill/scripts/group.sh:71-83.

## Setup features in the spec

The spec plans import of selected Claude Code skills, subagents, tool servers and hooks into ai_sloth's own settings; login to Claude there; checks for skills supplied by the user; and installing a chosen skill into the app's bundled plugin. These actions are described in skill/app/tools.json:27-46 and the skill file at skill/schema/step.schema.json:13-16.

The current branch has Settings and import commands, but the full session startup and selective import behavior above is not confirmed as implemented. See desktop/main.js:46 and desktop/bridge.py:1254-1274. Not built yet: the complete setup design described in the spec.
