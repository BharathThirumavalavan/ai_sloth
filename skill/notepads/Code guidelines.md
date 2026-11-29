# Code guidelines

How code is written in every task and repository, by every session. Two models read each build step's change against
these lines. A line that ends in a `check:` tag is also checked by machine before each edit and after each build step,
in the files its tag names; the rules a linter enforces (ESLint, Ruff) are in Lint rules, on the Rules page.

- C1 A comment is one line at most, a /** */ doc block or a Python docstring too. `check: comment-lines 1`
- C3 No debugging output left in: breakpoint(), pdb, print used for debugging. `check: debug-print py`
- C4 No commented-out code. `check: commented-code cjs,js,jsx,mjs,ts,tsx`
- C5 A function is 60 lines at most. `check: function-lines 60 py`
- C6 A file is 1000 lines at most. `check: file-lines 1000 py`
- C7 Search for an existing function before writing a new one.
- C8 No option, wrapper or abstraction nobody asked for.
- C9 An error is never swallowed silently.
