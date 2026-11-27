# Lint guidelines

The lint rules every session's code must pass, in every task and repository. Each line ends in a `check:` tag, so it is
checked by machine before each edit and again after each build step. An edit that breaks one is refused.

- C1 A comment is one line at most, a /** */ doc block or a Python docstring too. `check: comment-lines 1`
- C2 No TODO, FIXME, XXX or HACK left in code. A `shortcut: <limit>, <when to upgrade>` line is allowed. `check: todo`
- C3 No debugging output left in: console.log, console.debug, debugger, breakpoint(), pdb, print used for debugging. `check: debug-print`
- C4 No commented-out code. `check: commented-code`
- C5 A function is 60 lines at most. `check: function-lines 60`
- C6 A file is 1000 lines at most. `check: file-lines 1000`
