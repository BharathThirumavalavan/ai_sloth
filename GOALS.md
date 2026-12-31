# ai_sloth goals

What ai_sloth is for, and the rules every design, prompt and change is checked against. Read this first; the other
docs give the detail. Lessons learned so far, with their evidence, are in [docs/learnings.md](docs/learnings.md); the
research and measurements behind them are in [docs/references/](docs/references/README.md).

## 1. What ai_sloth is for

ai_sloth is a desktop window around AI coding sessions (Claude Code today) for one task. Its job, in the user's words:
"align the user and agent on thought and progress … every step of the way from start to finish."

| Goal | What it means in practice |
|---|---|
| Align on thought and progress | The user and each session use the same words and agree on what is being done and why, before code changes |
| Hide no work | Anything happening that the user cannot see is the problem: branch switches, edits in other folders, agents acting on their own |
| Cut context fatigue | Each task has its own context; each session has one job; the user's words reach the session unchanged |
| Cut decision fatigue | Questions come 3 or 4 at a time, only about what the user raised or what changes what they will see |
| Review at scale | Large changes stay reviewable: small slices, diffs to comment on, decisions logged, coding guidelines that help rather than enforce |

Every choice is checked against these first. A feature stays only if it serves one of them.

## 2. What we are aiming at next

| Aim | Where it stands |
|---|---|
| Replies without filler | The main chat problem today: sessions give more than the user needs. Fixed by rules on what each sentence is for, never by word counts |
| Track progress and goals | Each session's goal checks, decision log and parked items; the board as an inbox |
| Easy diff review | Ask questions from the diff; comments on lines; one Submit review |
| Help the user prompt better | The prompt card is offered from the chat box, never pushed |
| Not tied to Claude Code | ai_sloth's own parts are plain files it owns; Claude-specific parts (hooks, permission prompts, `--resume`) go behind one connector per harness. A later stage; the first version stays on Claude Code |
| Measure, don't guess | Judge chat changes by fewer "I'm lost" moments on real tasks, not by shorter replies |

## 3. The chat is the heart

The chat is where the user and a session agree on what is happening. Every other module exists to help that
conversation, never to replace it. When a design trades chat space or clarity for another area, the chat wins, and a
chat problem is fixed first.

| Module | The one way it helps the chat |
|---|---|
| Docs | Holds plans, reports and handoffs a reply can link to, so the reply stays short |
| Context (Guidelines, Dictionary, Secrets) | Gives sessions the rules and the task's words, so the user and the session mean the same thing |
| Files | Lets the user open the exact line a reply points at |
| Source control | Shows what the session changed; the user commits, pushes and opens pull requests here |
| Tasks and Sessions boards | Show which session needs the user, so no question waits unseen |
| Rules | Tell the user once, grouped, when code breaks a guideline |
| Cards | Turn a decision into one clear answer: plan, cases, commit, risky command |
| Notifications | Bring the user back to the chat when a session needs them |
| Terminal | Shows the raw session when the user wants proof; terminal answers do not count as replies |
| Progress | Shows each session's goal checks and assumptions, so "where are we" needs no reply |

## 4. Chat rules for readable replies

These hold for every session prompt and every reply. The full text the sessions get is in `skill/roles/writing.md`.

| # | Rule | In practice |
|---|---|---|
| 1 | Correct a wrong premise first | If the message rests on a wrong idea, a `Gap:` box says so first and shows the difference as a picture, a table or a real scenario; answering the wrong question causes more confusion |
| 2 | Answer first | The first line is the answer ("None.", "Yes, because…"); questions for the user come right after it |
| 3 | No filler, which is not the same as short | Every sentence is needed for this question. No preamble, restating or unasked extras. A long answer to a big question is fine |
| 4 | One row per item | Like things go in a table, one row each; never merged into a total |
| 5 | No agent shorthand | Only words the user used, or words explained in the same message; code names come last |
| 6 | The user's own words | Quote them; never reword what the user wants into a brief for another agent |
| 7 | Numbered rows the user must answer | Labels work only inside the message that defines them; never "option 2" or "as above" across messages |
| 8 | Never scroll sideways | What does not fit is cut off, with the full text on hover |
| 9 | The form follows what the reader must do | See a flow: a diagram. Compare: a table or a chart. Follow steps: a numbered scenario. One fact is one sentence |
| 10 | Surface gaps, don't fill them | A gap inside the user's direction becomes a question; topics they never raised are decided only if easily undone, and listed under Scope |
| 11 | Start from the user's side | What they did, saw or will see, with one real example; a general picture first when they are lost |
| 12 | "Done" only with proof | Name what ran and what it showed; say plainly what was not checked |
| 13 | Basic first, deeper by question | The first answer makes sense with no context; each question shows what the user has understood, and the next answer starts there. Failures, risks and decisions are always in the first answer |

What the evidence behind these showed:

- Readers take in about 100 to 190 words of a reply; what lost the blind tests was plain prose outside tables, not length.
- Folds hold sources, raw output and long lists. The answer, decisions, what is blocked, side effects and what was not
  checked never go in a fold.
- The angriest moments came from agents acting on their own: asking about things the user never raised, chasing their
  own diagnosis. The replies that recovered opened in the user's world with one example and put code last.
- Meaning drifts each time one agent rewords another, so there is no coordinator: each session talks to the user directly.

## 5. Prompt philosophy

For every session prompt, step file and card.

| Rule | In practice |
|---|---|
| The user sets how freely Claude works | One slider per project: Hands on (the default), Balanced, Break and fix. The user's click moves it; commit, push, pull request and risky commands keep their cards in all three. The guard refuses the direct ways around it; it is not a sandbox, so a script a session writes and runs is not held |
| Inform, never block | Rules warn by default and let the work through. A rule blocks only when the user sets it to Blocks, and a waiver is one click away. Friction is fine; a flood of cards that makes the user give up is not |
| Help and equip, never enforce | A finding reads as help: what, why, the smallest fix |
| One row per rule, never a merged total | Findings are grouped by rule, one row each, on the changed lines only |
| Risky commands get a risk card | The exact command, the risk, why the task needs it and how to undo it. Approve once runs that command one time; there is no allow always |
| Secrets are the only hard stop | Sessions never read or print a secret; commit, push and pull request each need their own yes on a card |
| Ask when a request has two readings | If two readings lead to different work, ask; otherwise go on and say which reading was taken |
| Don't choose for the user | No pre-selected answers or silent defaults; offer options, 3 or 4 at a time |
| No background loops | Nothing polls or runs on a timer; data refreshes from an event, a click or a one-off check at start |

## 6. Design rules

| Rule | In short |
|---|---|
| Material 3 parts only | Every control comes from `window.M3`; a missing part is added to the library first |
| One way per action | Each action has one entry point and one look |
| Quiet by default | Little bold, few borders, one short line per thing; detail opens on a click |
| Colours carry state | The five status roles and the area's colour; never set by hand |

Detail: [DESIGN.md](DESIGN.md) and [the components README](desktop/renderer/components/README.md).

## 7. Code rules

| Rule | In short |
|---|---|
| Names carry the meaning | A function is a verb phrase, a value says what it holds |
| At most one why-comment line | Only when a better name or split cannot remove it; never a what-comment or an excuse |
| Reuse before writing | Search for an existing function first; shared code has one owner |
| No over-engineering | No option, layer or setting nobody needs today |
| Small reviewable changes with their test | One idea per slice; a change ships with the test that proves it |

Detail: [CODING.md](CODING.md) for ai_sloth's own code. The rules sessions follow in the user's projects are the
notepads in `skill/notepads/`: Code guidelines, Planning guidelines and Review guidelines.

## 8. Session types

A task starts with no session. The + in Sessions starts one of a type, each a file in `skill/steps/`. A session asks
the goal first and ends with a handoff that can start the next one; there is no fixed chain.

| Type | What it is for | Skills |
|---|---|---|
| Normal | Whatever the user asks; the agreed goal is the only plan | handoff |
| Brainstorm | Agree what is needed and why, before any code: the user's words, the cases, what is out | grilling, handoff |
| Research | Answers the user can trust: every claim has a source or is marked inferred | dehallucination-check, how, handoff |
| Root cause | The real cause, with evidence, before any fix is planned | systematic-debugging, why, handoff |
| Plan | The simplest design that fits the existing code and makes every agreed case work | writing-plans, architect, how, why, ponytail, blast-radius, principles, handoff |
| Build | Readable code that does exactly what the approved plan says, with its tests | executing-plans, coding-discipline, ponytail, tdd, systematic-debugging, principles, handoff |
| Test | Prove each case the way a user would use it, with evidence | principle-prove-it-works, handoff |
| Review | The change matches the plan and leaves the code healthier; the user has read it | thermos, ponytail-review, blast-radius, principle-minimize-reader-load, handoff |
| Write-up | A write-up the reader can act on in one look, in their words | dehallucination-check, handoff |

Every type also has two skills: plain-read turns a long or data-rich text into what the user needs, and post writes
anything people read outside the chat for one named reader, asked for first.

Publishing is not a session: the user opens the pull request from Source control's Commit menu.
