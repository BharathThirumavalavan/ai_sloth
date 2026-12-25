# Code guidelines

How code is written in every task and repository, by every session. Two models read each build step's change against
these lines. A line that ends in a `check:` tag is also checked by machine before each edit and after each build step,
in the files its tag names; the rules a linter enforces (ESLint, Ruff) are in Lint rules, on the Rules page. Every rule
Warns: a break is reported, grouped by rule, and the edit goes through. A rule you set to Blocks on the Rules page refuses
the edit, and a waiver card ("false alarm" or "no way around it") still lets it through.

Each line is guidance that keeps code clean and easy to change, with its reason. When a change breaks one, the session
names the line and why, once, and the user decides. A line with a `check:` tag or a Lint rule is the machine's job, so
reviews leave it out. A rule with no exceptions gets a check; a rule that needs judgement stays one short line. A new
Lint rule goes in after it has run on the installed ESLint and Ruff and the existing code passes it; the candidates are
no-else-return / RET505 (C13), no-nested-ternary (C25), id-length / E741 (C12), no-throw-literal / B904 (C9) and
S105 / S106 (C22).

- C1 Names carry the meaning; a comment is a last resort. When a better name or a split removes the need, do that and delete the comment. The only comment kept is one line saying why the code is as it is, when the code cannot show it (an outside constraint, a workaround for a known bug). No comment saying what the code does, no doc blocks or docstrings, no commented-out code, and never an excuse ("one time thing", "temporary", "hack for now"); a known shortcut goes into the decision log. `check: comment-lines 1`
- C3 No debugging output left in: breakpoint(), pdb, print or console.log used for debugging, or a line that only traces the code's path. A log line that stays is one the plan named (P14). `check: debug-print py`
- C4 No commented-out code. `check: commented-code cjs,js,jsx,mjs,ts,tsx`
- C5 A function is 60 lines at most. `check: function-lines 60 py`
- C6 A file is 1000 lines at most. `check: file-lines 1000 py`
- C7 Search for an existing function that does the same job and reuse it: a second copy of the same rule is a bug, because the copies drift apart.
- C8 Solve today's problem: leave out any option, wrapper, layer, setting, dependency or "for later" code nobody asked for, since each is more to read and keep working. A new layer earns its place by hiding a decision its callers no longer need.
- C9 Let an error reach the place that can act on it (shown to the user, or a named fallback), passed up with what was being attempted; a swallowed error or a made-up default hides the failure. A retry or time limit for an outside call lives in one function.
- C10 Code becomes shared on its third use, not before; two pieces that only look alike may stay apart.
- C11 A function does one job, which its verb-phrase name says. Code that can only be understood together stays in one function.
- C12 A name says what a value holds, in words the user would say, with no abbreviations. One-letter names fit only a very short scope. A true/false name reads as a yes/no question (is_, has_).
- C13 Return early instead of nesting, and write no else after a return, so the main path stays at the left edge.
- C14 A change does one thing and ships with its test. Aim for about 100 changed lines per plan step; near 1000 the plan splits it; renames and moves are their own step. The test calls the code the way its users do, checks the exact result they see, fails when the code is broken and stays the same when the inside is rewritten.
- C15 A file holds one area of the code; split it when it holds two. Split by what the code knows (comments, tabs, git), not by when it runs: one kind of data does not get separate load, check, change and save files.
- C16 Folders group files by what they do, not by kind; no catch-all folder such as utils, helpers or misc.
- C17 A new file goes next to the code it works with and is named for what it holds, not for a step or role (loader, validator, processor, manager, service).
- C18 New code follows the shape of the files around it: naming, error handling, imports.
- C19 Inline a function, class or adapter that only passes its arguments on, and a wrapper with one caller and no second version: each layer is one more place to open. A one-caller function that names a real part of a longer function stays. Test: a new reader finds where a value comes from and what can change it in 30 seconds.
- C20 A value has one owner: state that changes is written by one module only, and a value that can be worked out from other state is computed when needed, not stored a second time and kept in step.
- C21 Check outside input (user, file, network, other process) once, where it comes in, with one function that returns a named shape or raises an error naming the field; code past that point trusts it.
- C22 Keep secrets out of code. A value that differs between machines (path, port, address) comes from what the platform already gives (environment variable, app.getPath), not a hard-coded constant and not a new setting nobody asked for.
- C23 When a new function replaces an old one, move every caller and delete the old one in the same change, with no shim; code the change leaves with no caller goes too, so there is one way to do each thing.
- C24 Give a shared function no true/false or mode argument that sends one caller down a different path; split it into two functions so each reads straight through. An argument that is real data, such as a limit or a sort order, is fine.
- C25 Name a condition with more than two parts before using it, and avoid nested ternaries, so the reader sees the intent.
- C26 Write a list of things (steps, commands, kinds) in one place; when the same value is branched on in a second file, move the cases into one table or map both files read. Where a copy cannot be derived, a test fails when the copies differ. A single if-chain in one file stays as it is.
- C27 Use another module only through the functions it offers, not its variables, screen elements or internal files, so it can change inside without breaking its callers.
- C28 Move data through parameters and return values. A function changes a module-level variable or its arguments only when its name says so, so every effect shows at the call.
- C29 Logic that needs a test takes its data as arguments and returns its result, so the test calls it without a fake file, network or screen; the caller does the reading and writing.
- C30 A test shows, in its own body, every input its assertion depends on and the full expected result. A shared helper may build objects but keeps those values visible, so a failing test explains itself.
