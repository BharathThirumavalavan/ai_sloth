# Coding guidelines for ai_sloth

The rules for every change to ai_sloth's own code, in JavaScript and Python, by people and agents alike. Why they exist is in [GOALS.md](GOALS.md). The look is in [DESIGN.md](DESIGN.md) and the components in [desktop/renderer/components/README.md](desktop/renderer/components/README.md); this file says how code is written.

Each rule is checked by machine where it can be:

| Check | Runs | Catches |
|---|---|---|
| `desktop/eslint.config.mjs` | `npx eslint .` in `desktop/` | JavaScript rules a linter knows |
| `ruff.toml` | `ruff check` at the repository root | Python rules a linter knows |
| `desktop/test/code-rules.test.js` | `npm test` | Comments, recursion, timers, hand-made controls, colours and fonts outside the theme, in the window's files |
| `desktop/test/no-arbitrary.test.js` | `npm test` | Tailwind values outside the standard scale (D5) |
| `skill/scripts/test_code_rules.py` | `python3 skill/scripts/test_code_rules.py` | Comments, docstrings, recursion, sleep loops, functions over 60 lines and files over 1000 lines in Python; Ruff findings when Ruff is installed; without it, Ruff's rules are skipped and the run says so |

Existing code is not rewritten at once. Each check keeps a list of the breaks that were there when it was added (ESLint's `eslint-suppressions.json`, the two tests' `code-rules.baseline.json`); a change may shrink that list, never grow it. Fix a break when you touch its file, then lock the smaller list in the same change: `npx eslint . --prune-suppressions`, `node test/code-rules.test.js --baseline`, `python3 skill/scripts/test_code_rules.py --baseline`. The checks fail until you do, so a fixed break cannot come back.

## 1. Rules for all code

| # | Rule | In practice |
|---|---|---|
| 1 | A comment is a last resort | Names carry the meaning; when a better name or a split removes the need for a comment, do that. The only comment kept is one line saying why the code is as it is, when the code cannot show it (an outside constraint, a workaround for a known bug). No comment saying what the code does, no docstrings, no commented-out code, no TODO notes, never an excuse ("temporary", "one time thing"). A script's help is a string it prints on `--help`. |
| 2 | No turning a check off | No `eslint-disable`, `noqa`, `type: ignore` or similar. A rule that looks wrong is raised with the user, and the rule is changed, not silenced. |
| 3 | One idea per function | A function does one job, which its verb-phrase name says; code that can only be understood together stays in one function. 60 lines at most; within the linters' own limits for complexity, nesting and number of parameters. |
| 4 | Clear names | A function is a verb phrase (`refreshComments`, `read_handoff`); a value is what it holds (`openTasks`, `step_files`). No abbreviations the user would not say. |
| 5 | No recursion | A function never calls itself. Walk trees with a loop and a list of what is left to visit. |
| 6 | No timers or polling | No `setInterval`, no `setTimeout` that starts itself again, no `while True` with `sleep`. Refresh from an event: a file-watcher event, a main-process event, window focus, a button. |
| 7 | Reuse, never copy | Search for an existing function first, in JavaScript and Python alike. Shared code has one owner; a second copy of the same rule is a bug. |
| 8 | Nothing nobody asked for | No option, wrapper, layer or setting that no one needs today. |
| 9 | Errors are never swallowed | An error is shown to the user or passed up with what was being done; never an empty `catch` or `except: pass`. |
| 10 | A change ships with its test | A window part has its `desktop/test/e2e/wNN-<part>.js`; an engine change its `skill/scripts/test_*`. |
| 11 | Files stay small | 1000 lines at most per file; split by what the code does, not by kind of code. |

## 2. JavaScript

| # | Rule | Good | Bad |
|---|---|---|---|
| J1 | Renderer files are classic scripts sharing one global scope: a new top-level name must not exist in another script | `function paintWordBox()` after searching for the name | a second `function refresh()` in another file |
| J2 | `const` by default, `let` only when the value changes, never `var` | `const rows = list.map(toRow)` | `var rows = []` |
| J3 | Strict equality | `a === b` | `a == b` |
| J4 | Early return instead of deep nesting | `if (!task) return;` | three nested `if` blocks |
| J5 | Refresh through the shared helpers: `once()` for one run at a time, a 1 s pause for bursts, nothing while the window is hidden | `onChanged((paths) => routeRefresh(paths))` | `setInterval(refreshState, 2000)` |
| J6 | Walk a tree with a loop | `const left = [root]; while (left.length) visit(left.pop());` | `function walk(n) { n.children.forEach(walk); }` |
| J7 | No debugging output left in | `status('Saved', 'good')` | `console.log(x)` |
| J8 | A new bridge call has its name in `COMMANDS` in both `bridge.py` and `main.js` | | |
| J9 | No action freezes the window or stays silent for more than 50 ms: show the page, dialog or loader first, then wait, and say what is happening (DESIGN.md, Answering a press) | `M3.loadingOver(page, api.call('helper_new', args), 'Opening Build…')` | `const types = await api.call(…); openDialog(types)` |
## 3. Python

| # | Rule | Good | Bad |
|---|---|---|---|
| P1 | No docstrings; the help of a command-line script is a printed string | `USAGE = "task_docs.py list <group>"` printed on `--help` | `"""The task's documents …"""` |
| P2 | Type hints on every function's parameters and return value | `def read_handoff(path: Path) -> dict:` | `def read_handoff(path):` |
| P3 | `pathlib.Path` for paths | `folder / "docs"` | `os.path.join(folder, "docs")` |
| P4 | Walk a tree with a loop | `left = [root]` and `while left: visit(left.pop())` | a function that calls itself for each child |
| P5 | No sleep loops | wait for an event, a file, or the process to end | `while True: check(); time.sleep(2)` |
| P6 | Catch only what you can handle, and say what failed | `except OSError as e: die(f"could not read {path}: {e}")` | `except Exception: pass` |
| P7 | Never start a program on a timer | run `git` when something can have changed | `git status` every few seconds |

## 4. Components and design (the window)

Follow [DESIGN.md](DESIGN.md). Any doubt about how a part should look or behave is settled at [m3.material.io](https://m3.material.io/) (components, shape, colour roles, type, spacing), adapted to ai_sloth's theme. In code that means:

| # | Rule | Good | Bad |
|---|---|---|---|
| D1 | Build every page from `window.M3`; a missing part is added to `components/` first, then used | `M3.button({ label: 'Save' })` | `document.createElement('button')` or `h('button', …)` outside `components/` |
| D2 | One look for the same thing: links to a file, comment, note, doc or message are `M3.linkChip`; counts are `M3.countBadge`; floating boxes are `M3.floatingCard` (added to `components/` with the words box, before its first use) | `M3.linkChip(...)` | a styled `<a>` made by hand |
| D3 | Colours come from the theme roles only | `bg-surface-container-high`, `text-on-surface` | `#167d8d` or `rgb(…)` in a stylesheet or script |
| D4 | Fonts from the theme only: Plus Jakarta Sans for the interface, JetBrains Mono for code; text at least 12 px and weight 500 | `font-sans`, `font-mono`, `text-label-small` | `font-family: Arial`, `font-size: 11px`, `font-normal` |
| D5 | Tailwind's standard scale only | `mx-2` | `mx-[10px]` |
| D6 | Icons are Material Symbols Rounded, by name | `M3.icon('add')` | a hand-drawn SVG |
| D7 | Corners, elevation and type from `theme.css` | `rounded-medium`, `shadow-level-2`, `text-body-medium` | `border-radius: 7px` |
| D8 | Everything you read or edit is a tab; creating a thing is the + on its side bar section | | |
| D9 | Monaco, xterm and diagram canvases are left as they are | | |

## 5. How a change is made

These rules come from the coding-discipline contract, adapted to ai_sloth. Where they meet a rule above, the rule above wins.

### Never, unless the user asks for that exact step in words

| # | Rule | In practice |
|---|---|---|
| W1 | Never commit without the user's yes for that commit | "Looks good", "go", "finish it" or silence after a diff are not a yes to commit. "Go" means change the files on this machine only. |
| W2 | Never push or open a pull request without its own yes | A yes to commit is not a yes to push; a yes to push is not a yes to open a pull request. |
| W3 | Never stage what this change did not touch | Name each path: `git add desktop/renderer/files.js`. Never `git add -A`, `git add .` or `git commit -a`. |
| W4 | Never write outside the checkout you were given | If it is gone or not the one you looked at, stop and ask. Never move to another worktree on your own. |
| W5 | No attribution lines | No `Co-Authored-By`, no "Generated with" footer, in commits or pull requests. |
| W6 | Never create or switch branches unasked | One task, one branch. |

### Before you write

| # | Rule | In practice |
|---|---|---|
| W7 | Nothing changes before a "go" | Read, search and run tests freely; editing, adding, deleting or installing waits for the user's go on a plan that says what changes and why. |
| W8 | Touch only what the task needs | No tidying, renaming or reformatting next to the change. Something else worth fixing is reported in one line ("noticed X at `file.js:120`, left it"), not fixed. |
| W9 | Search before you write | Two searches and one folder listing before any new function: the thing's everyday name (not the name you planned), a literal from it (a message, a constant, a key), and the folder it would live in. Say what you searched if nothing turned up. |
| W10 | Read two neighbours | Before a new file or part, read two of the same kind and match their shape. |
| W11 | Edit files with the editor's edit tool | Agents change project files with their Edit/Write tools, never with shell scripts (`sed`, heredocs, Python). Throwaway debugging happens in a copy outside the checkout. |

### Changing code that already works

| # | Rule | In practice |
|---|---|---|
| W12 | Pin today's behaviour first | Find the test that covers the path; if there is none, write one for how it works now and see it pass before changing it. |
| W13 | Count a repeated rule exactly | When the change is a rule that appears in several places, search the expression itself and list every place. Changing some and not others is the user's call, said out loud. |
| W14 | Add rather than change | Add a new function when callers must stay as they are; when you replace one, move every caller and delete it (Code guidelines C23). A changed signature, default or return shape makes every caller a question to check. |
| W15 | Check callers both ways | Backwards: every place that calls what you changed, how you found them (a search can miss renamed imports), which a test covers. Forwards: everything that now gets new data or a new shape, and what it does with it. |
| W16 | Deleting a check changes what it kept out | Before removing a filter or guard, write what it was keeping out and confirm from the code that writes the data whether that can happen. |

### Testing and saying what happened

| # | Rule | In practice |
|---|---|---|
| W17 | A fix ships with the test that proves it | In the same change, not as a later ask. |
| W18 | Say what actually ran | Name the command and its real result, failures included. A run that skipped the changed code proves nothing. Untested code is said to be untested, in the reply and, if committed, in the commit message. |
| W19 | Every claim and number comes from a command run in this task | If you cannot name the command that produced it, leave it out or say it is a guess. |
| W20 | Surprises go first | Anything the user would not expect (a test never ran, a step skipped, a file written somewhere else, the scope moved) is the first line of the report, with how to undo it. |
| W21 | Look at the screen you changed | A window change is checked in a screenshot: buttons on screen, not cut off, matching the Material parts around them, with long lines and narrow windows too. |

### Talking about it

| # | Rule | In practice |
|---|---|---|
| W22 | Plain words first | Say what happens, to whom and what it costs; file names and functions come after, as evidence. |
| W23 | Push back once, then do it fully | When the design is wrong: the real cost, when it lands, the alternative, and the question "this way or as asked?". Then do what the user picks, fully, and never undo it quietly later. Only new facts reopen it. |
| W24 | Doubt stops the work | If two readings of the request lead to different code, ask. If you cannot write two readings, there is no doubt: go on and say which reading you took. |

## 6. Before you call a change done

1. `npx eslint .` (in `desktop/`) and `ruff check` show nothing new.
2. `npm test` and the touched `skill/scripts/test_*` pass, the two code-rules tests included.
3. The change has its test.
4. The changed screens were looked at in a screenshot (W21).
5. The report says which commands ran and what they returned (W18), and nothing is committed without the user's yes (W1).
