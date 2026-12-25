# Inspector: review ai_sloth in the window itself

Two modes, one list of notes, one report. Everything of it is in this folder; the app holds only the switch that turns it on.

| Mode | Who leads | Start it | You get |
|---|---|---|---|
| Inspect | You: point at a part or draw on the screen, and say what should change | `ai_sloth --inspect [folder]` | Notes with the place and a picture; mark as many as you like, then **Submit review** in the badge's menu saves one report |
| Tour | Claude: plays each change, and you answer Right or Wrong | `ai_sloth --inspect tour [file] [part ...]` | An answer for each part; the report is saved at the end and printed |

A badge in the title bar says which mode is on. A window is in one mode at a time. `ctrl+shift+i` freezes the screen to point or draw in both; what you mark during a tour goes into that tour's report.

## For a session that fixes the notes

| Command | What it does |
|---|---|
| `ai_sloth --inspect list [--all]` | The open notes: words, place (a CSS selector and its text) and picture |
| `ai_sloth --inspect done 3 4` | Marks notes as fixed |

Notes are in the `inspect` folder beside the settings file, one `.json` and one `.png` each; reports are in `inspect/reports`.

## Files

| File | Holds |
|---|---|
| `window.js` | Turns a mode on in a window, and answers its page |
| `page.js`, `card.js` | The badge, the frozen screen and the feedback card; loaded only while a mode is on |
| `notes.py` | The notes and the report: the one owner of those files |
| `command.py` | The `--inspect` commands |
| `tour/play.js`, `panel.html`, `panel.js` | Plays a tour in a window with sample data. Needs a source copy: it uses the tests' sample task |
| `tour/<name>.js` | One tour |

## Write a tour

A tour file exports `{ title, sample, parts }`. `sample(fx)` may add sample files and can be left out. Each part:

| Field | Meaning |
|---|---|
| `title` | What changed, as a result |
| `about` | Short lines for the user |
| `real`, `pretend` | What truly runs, and what is made up. Always say when something is made up |
| `play(t)` | The steps: `t.press(selector)`, `t.point(selector)`, `t.chat()`, `t.settings(id, title)`, `t.until(what, check)`, `t.js(code)`, `t.pretend({ command: answer })` |
| `after(t)` | Puts things back; can be left out |

Rehearse it hidden before showing it: `AI_SLOTH_TOUR_AUTO=1 AI_SLOTH_HIDDEN=1 ai_sloth --inspect tour <file>`. Pictures go to `rehearsal` in the notes folder, or to `AI_SLOTH_TOUR_SHOTS`. A rehearsal saves its answers too, so give it its own `AI_SLOTH_INSPECT_DIR`.
