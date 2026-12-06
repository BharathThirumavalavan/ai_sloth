This page explains the records the spec keeps for one task and across the app.

## Task records

The task database is one file for a task, kept beside the task work. It stores records and pointers; a session's full history stays in its transcript and document text stays in its Markdown file. See skill/schema/task-db.sql:1-5.

Its tables are task, steps, sessions, step_files, docs, notes, comments, progress, evidence, decisions, activity, words, lint_runs, lint_findings, secrets and changes. They keep the task request and flow; step instances and session pointers; changed-file paths; document paths and summaries; notes and comments; progress and test evidence; decisions and answers to cards; task words; lint results; secret names and their file pointers; and a change log that records who changed which address and when. See skill/schema/task-db.sql:10-190.

## App records shared across tasks

The app database keeps the task board rows, saved versions of step files, and learnings that can be kept for a task, repository or everyone. See skill/schema/app-db.sql:1-43. A step instance points to the saved step version so a later edit does not change the record of what that task ran; see skill/schema/app-db.sql:21-29.

## What the current code stores

The current branch has database helpers and tables, but its running task flow still also uses JSON and line-based files such as group state, progress and chat records. See docs/BACKEND.md:25-35 and skill/scripts/db.py:1-30. The spec's single task database with all listed record types is Not built yet as the only source of task state.
