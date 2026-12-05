# Coding guidelines for ai_sloth

The rules for every change to ai_sloth's own code, in JavaScript and Python, by people and agents alike. The look is in [DESIGN.md](DESIGN.md) and the components in [desktop/renderer/components/README.md](desktop/renderer/components/README.md); this file says how code is written.

Each rule is checked by machine where it can be:

| Check | Runs | Catches |
|---|---|---|
| `desktop/eslint.config.mjs` | `npx eslint .` in `desktop/` | JavaScript rules a linter knows |
| `ruff.toml` | `ruff check` at the repository root | Python rules a linter knows |
| `desktop/test/code-rules.test.js` | `npm test` | Comments, recursion, timers, hand-made controls, colours and fonts outside the theme, in the window's files |
| `desktop/test/no-arbitrary.test.js` | `npm test` | Tailwind values outside the standard scale (D5) |
| `skill/scripts/test_code_rules.py` | `python3 skill/scripts/test_code_rules.py` | Comments, docstrings, recursion, sleep loops, functions over 60 lines and files over 1000 lines in Python; Ruff findings (Ruff must be installed) |

Existing code is not rewritten at once. Each check keeps a list of the breaks that were there when it was added (ESLint's `eslint-suppressions.json`, the two tests' `code-rules.baseline.json`); a change may shrink that list, never grow it. Fix a break when you touch its file, then lock the smaller list in the same change: `npx eslint . --prune-suppressions`, `node test/code-rules.test.js --baseline`, `python3 skill/scripts/test_code_rules.py --baseline`. The checks fail until you do, so a fixed break cannot come back.

## 1. Rules for all code

| # | Rule | In practice |
|---|---|---|
| 1 | No comments | Names carry the meaning. No line comments, no block comments, no docstrings, no commented-out code, no TODO notes. A script's help is a string it prints on `--help`. |
| 2 | No turning a check off | No `eslint-disable`, `noqa`, `type: ignore` or similar. A rule that looks wrong is raised with the user, and the rule is changed, not silenced. |
| 3 | One idea per function | A function does one thing its name says. 60 lines at most; within the linters' own limits for complexity, nesting and number of parameters. |
| 4 | Clear names | A function is a verb phrase (`refreshComments`, `read_handoff`); a value is what it holds (`openTasks`, `step_files`). No abbreviations the user would not say. |
| 5 | No recursion | A function never calls itself. Walk trees with a loop and a list of what is left to visit. |
| 6 | No timers or polling | No `setInterval`, no `setTimeout` that starts itself again, no `while True` with `sleep`. Refresh from an event: a file-watcher event, a main-process event, window focus, a button. The only allowed timer is the opt-in Linear auto-refresh. |
| 7 | Reuse, never copy | Search for an existing function first, in JavaScript and Python alike. Shared code has one owner; a second copy is a bug. |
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

Follow [DESIGN.md](DESIGN.md). In code that means:

| # | Rule | Good | Bad |
|---|---|---|---|
| D1 | Build every page from `window.M3`; a missing part is added to `components/` first, then used | `M3.button({ label: 'Save' })` | `document.createElement('button')` or `h('button', …)` outside `components/` |
| D2 | One look for the same thing: links to a file, comment, note, doc or message are `M3.linkChip`; counts are `M3.countBadge`; floating boxes are `M3.floatingCard` (added to `components/` with the words box, before its first use) | `M3.linkChip(...)` | a styled `<a>` made by hand |
| D3 | Colours come from the theme roles only | `bg-surface-container-high`, `text-on-surface` | `#167d8d` or `rgb(…)` in a stylesheet or script |
| D4 | Fonts from the theme only: Quicksand for the interface, JetBrains Mono for code | `font-sans`, `font-mono` | `font-family: Arial` |
| D5 | Tailwind's standard scale only | `mx-2` | `mx-[10px]` |
| D6 | Icons are Material Symbols Rounded, by name | `M3.icon('add')` | a hand-drawn SVG |
| D7 | Corners, elevation and type from `theme.css` | `rounded-medium`, `shadow-level-2`, `text-body-medium` | `border-radius: 7px` |
| D8 | Everything you read or edit is a tab; creating a thing is the + on its side bar section | | |
| D9 | Monaco, xterm and diagram canvases are left as they are | | |

## 5. Before you call a change done

1. `npx eslint .` (in `desktop/`) and `ruff check` show nothing new.
2. `npm test` and the touched `skill/scripts/test_*` pass, the two code-rules tests included.
3. The change has its test.
