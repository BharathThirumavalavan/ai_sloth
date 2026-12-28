# ai_sloth: notes for agents working in this repository

ai_sloth is an Electron window plus a Python engine that runs Claude Code sessions on one task, each started by type
from the + in Sessions.
Read [GOALS.md](GOALS.md) first: what ai_sloth is for and the rules every choice is checked against.
Then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the look is in [DESIGN.md](DESIGN.md).

The chat is the main module: every other area serves it. Rank work by its effect on the chat, fix chat problems first
(over-wordy replies are the main one), and never trade chat space or clarity for another area.

## Layout

| Folder | Holds |
|---|---|
| `desktop/` | The window: `main.js`, `bridge.py`, `preload.js`, `ptyhost.js`, `renderer/`, `test/`, `tools/` |
| `desktop/renderer/` | The page: plain global scripts, `index.html`, CSS, `tw.src.css` (built into `tailwind.css`) |
| `desktop/renderer/components/` | `window.M3`: the Material components, `theme.css`, `gallery.html` |
| `desktop/inspector/` | Inspect and tour modes, kept apart from the app: `ai_sloth --inspect`. To show the user a change, write a tour; to read their notes, `ai_sloth --inspect list`. See its [README](desktop/inspector/README.md) |
| `skill/` | The engine: `scripts/` (`group.py` and the Python beside it, `test_*`), `roles/`, `steps/` (session types), `notepads/` |
| `docs/` | Setup, architecture, storage, backend, releasing |
| `python/` | The bundled Python, built by `desktop/tools/build_python.py` |

## Run and test

`. ./dev.sh` names this copy's command. From `desktop/`: `npm test`, and one window part with
`AI_SLOTH_HIDDEN=1 E2E_ONLY=<part> npx electron --no-sandbox --ozone-platform=x11 test/e2e.js`. From `skill/scripts/`:
each `test_*.py` with `python3`. Run window tests hidden
with a throwaway `CLAUDE_GROUP_CONFIG`. A change ships with its test; a window part has its file
`desktop/test/e2e/wNN-<part>.js`. `npm run css` after a Tailwind class changes.

## The user's coding rules

| Rule | In practice |
|---|---|
| A comment is a last resort | Follow [CODING.md](CODING.md): names carry the meaning; at most one line saying why, when the code cannot show it; no docstrings; a script's help is a printed string |
| Readable, easy to read and write | Short functions, plain names, one idea per function |
| Reuse, never copy | Search for an existing function first, in JavaScript and Python alike; shared code has one owner |
| Tailwind's standard scale only | `mx-2`, never `mx-[10px]`; `test/no-arbitrary.test.js` fails on a bracket class |
| Material components only | Build with `window.M3`; never hand-make a button, chip, tab, row, card, menu or dialog |
| Icons | Material Symbols Rounded, by name |
| M3 shape, elevation and spacing | The corner scale, elevation levels and type of `theme.css`; spacing from Tailwind's scale |
| Fonts | Plus Jakarta Sans for the interface, JetBrains Mono only for code and terminals; nothing under 12 px or weight 500 (`DESIGN.md`, Readable text) |

## Rules that bite

- Renderer scripts are classic scripts sharing one global scope: a new top-level function name must not exist in
  another script already.
- A new bridge call needs its name in `COMMANDS` in both `bridge.py` and `main.js`.
- Never start a program on a timer (no `git`, `bash` or Python per poll): ask the pty host over its socket, read a file,
  or run the program only when something can have changed. See "Keeping it light" in `docs/ARCHITECTURE.md`.
- Older unlayered CSS beats Tailwind utilities; a leftover rule stays plain CSS until its area is replaced.
- Never read, print or edit environment files or anything in a credentials folder.
- No commit message or pull request text carries AI attribution.
