This page explains the address kinds in the spec and where each one opens.

## Address form

An address is a short pointer written as module:id, optionally followed by # and a part such as a heading or line. The spec says the window turns recognized addresses into links. See skill/schema/address.json:1-4. The address kinds below are listed in that file.

- task:id — the task chat.
- step:id — the step and its handoff summary.
- session:id — the session terminal and history.
- doc:id#heading — a document at a heading; doc:id#Lnumber (or #Lfrom-Lto) — a document at a line or line range.
- comment:id — a comment thread (review or info) on a document or file line.
- file:repository/path#Lnumber — a file at a line or line range.
- lint:id — a lint rule or finding.
- progress:id — a work item.
- decision:id — a decision and its reason.
- activity:id — an answered card in the Progress tab.
- word:word — a task word-list entry.
- learning:id — a saved learning and where it came from.
- secret:name — the secret name and repository using it, never its value.
- help:page#heading — a Help page at a heading.
- system:page#heading — a system page at a heading; it is never listed and is read only for an explicit question about ai_sloth's purpose or inner workings when Help cannot answer.

## Current code and planned addresses

The current address schema at skill/schema/address.json:1-20 lists task through secret. The Help and system address kinds are planned in the spec, not in this branch's schema. Not built yet: current address resolution does not provide the full spec behavior.
