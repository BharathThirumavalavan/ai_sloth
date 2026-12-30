# Review guidelines

How a change is reviewed, and how the builder answers the findings, in every task. Findings and the verdict are
advice: each one helps the user see a real problem and its smallest fix, and the user decides what to act on.

- R1 One full review pass per change. Another full pass runs when the user asks for one.
- R2 The reviewer did not write the code, starts from the plan and the diff (not the build chat), and does not edit.
- R3 Scope is the changed lines plus what they can break: callers of each changed function, the functions it calls, and readers of any changed data shape (return value, stored field, message). The rest of the repository is out of scope.
- R4 A finding is (a) a departure from a plan D-line, (b) a bug, security or breaking-change problem, or (c) a break of a numbered guideline line (a Code guidelines C line, a Planning guidelines P line or a CODING.md row), quoted by its number. Anything else, restructuring ideas included, is Good to have.
- R5 No case, no finding: each names the input or situation, the file:line and the wrong result. The Review session re-reads those lines and their callers once before comment_add, whichever helper raised it.
- R6 Every finding has one shape: level with file:line, what goes wrong in which case, why it matters, and the smallest fix. One finding per problem, written about the code, not the author; duplicates from helpers are merged into one.
- R7 Four levels. Critical: data loss or leak, security hole, crash on a normal path. Major: a wrong result or broken caller shown by a case, or code this change added that copies an existing function (C7) or adds a layer nobody asked for (C8), with the lines to delete named. Everything else is Minor or Good to have. The bundled skills' scales map to these: Must fix and High priority to Critical or Major by these definitions, Should fix to Major only when it meets the definition (otherwise Minor), Nice to have to Good to have.
- R8 A bug that was already there before this change is tagged Pre-existing (a tag, not a fifth level), listed once, and left for a suggested new task.
- R9 A Minor or Good to have finding is raised only when the user would likely act on it; the rest are dropped, not saved for a later round. They are optional and start no fix round.
- R10 Review leaves out what lint, the formatter, the type checker or the build already checks (the guideline lines tagged `check:` and Lint rules).
- R11 Ready means the change makes the code better than it was and has no open Critical or Major finding, not that nothing more could be improved. This bar replaces the bundled skills' "NOTHING can slip through" and "presumptive blockers".
- R12 A redesign idea is a finding only when this change added the complexity, and then it names the lines to delete. A redesign of older code is a suggested new task.
- R13 A reader-load finding names the wrapper and its one caller (or the shared value and each place that changes it) and gives the lines to inline or delete. Test: can a reader answer "where does this come from" and "what can change this" in under 30 seconds.
- R14 A finding is raised once. A resolved, closed or user-kept finding is not raised again, even in other words; only a new fact (a failing case that did not exist before) reopens it. An approved D-line is reopened only on a new fact, as one finding for the user to decide.
- R15 The review ends by saying whether the change is ready or which open Critical and Major findings to fix first, each by what it is, and what was not checked, if anything. That is a recommendation; what to fix and when to submit stay the user's call.
- R16 A fix check reads only the fix's diff and answers Addressed or Not addressed for its own finding. It raises a new finding only for a Critical or Major problem inside the fix's own lines.
- R17 A fix changes only what its finding needs: the lines, their callers and its test. A fix that needs a new layer, a refactor or a change in an unrelated file becomes a suggested new task.
- R18 The builder checks each finding against the code before fixing it. A wrong finding gets one answer with evidence (code, test or run); the user decides, recorded with decision_add.
- R19 After two fix rounds a finding still Not addressed goes to the user, who picks: fix it another way, keep the code as is, or make it a new task. The choice is recorded with decision_add.
- R20 When a finding repeats a lesson already in the guidelines or the decision log, the reviewer proposes one lint rule or guideline line with decision_add; it is added after the user's yes.
- R21 Breaks are reported one row per rule: the rule's number, its words, how many times and where. Breaks of different rules stay in separate rows.

## Good findings

1. Critical, a verified case: "Critical · sessions/save.js:58 · saveHandoff writes the new file before the old one is renamed. If the write fails (disk full), the catch at line 63 deletes the old file too, so the handoff is lost. Case: make the write throw; docs/handoff.json is gone afterwards. Fix: write to handoff.json.tmp, then rename over the old file; delete nothing in the catch."
2. Major, a break outside the changed lines with its callers named: "Major · bridge.py:120 · read_comments now returns a dict keyed by file; it returned a list. Two callers still loop over it as a list: comments_panel.js:44 and test_comments.py:31 (found by searching 'read_comments('). The panel shows file names instead of comments. Fix: keep the list return and add read_comments_by_file for the new caller (CODING.md W14, add rather than change)."
3. Major, a C7 copy added by this change, quoted by number, fixed by a deletion: "Major · tabs/open.js:17 · Breaks C7: pickTabFor, added in this change, repeats the three lines of findTemporaryTab in tabs/stack.js:9. Call findTemporaryTab(stack) and delete lines 17 to 19."

## Bad findings

1. No case, no line, no fix: "Major · Error handling in this module could be more robust. Consider handling edge cases." Nothing to check or fix, and it can be raised again after any change.
2. Taste raised as Critical, with a fix that adds a layer: "Critical · tabs/open.js · This would be cleaner as a TabManager class with a strategy per tab kind. Please restructure before merging." No guideline says it, the code is not wrong, and the fix becomes a new change to review.
3. Untouched code raised during a fix check: "Major · While checking the fix for finding 2 I saw that bridge.py:310 (untouched) catches Exception too broadly, and the file is over 900 lines. Both should be fixed before publish." Neither the task nor the fix changed that line; this is how review loops start.
