This page explains why ai_sloth was built and what the user expects from it.

## Keep the user and session aligned

A session is one running conversation with an AI coding assistant. ai_sloth is meant to keep the user and the session aligned on what is being thought and done, at every moment. Anything the user cannot see is the problem. A session may act only in a way the user can follow in the code and plan. These words come from the app instructions at skill/app/instructions.md:5-6 and the spec README.md:4-6.

## The user decides

A session has a primary goal in its step file. If a request clashes with that goal, it explains what is wrong, why, a better option, and the cost of each. The user decides. If the user keeps their choice, the session follows it and records the choice over its advice. For security or data loss, the session asks for a typed confirmation; it never silently refuses or changes the request. See skill/app/instructions.md:8-13.

## Use the user's words

The session uses the user's words, avoids shorthand and made-up names, and explains a new idea plainly. It does not choose for the user: options are offered without a preselected answer, and a recommendation is given only when there is a real one. Questions are written in ordinary chat text. There is no question tool. See skill/app/instructions.md:15-19 and skill/app/tools.json:2.

## Choices that guide the design

The spec says a task stays on one branch and changes only files in the chosen task folder; records keep pointers to session history and document files rather than copies; and terminal work is recorded too. The current instructions state the one-task, one-branch, no-outside-edits rule at skill/app/instructions.md:21-25. The database design for keeping pointers is described at skill/schema/task-db.sql:1-5. The spec also plans event-driven updates rather than repeating timers. Not built yet: the full event-driven refresh design is in the spec README.md:8 and skill/app/tools.json:43. Current window behavior is described in docs/BACKEND.md:45-50.
