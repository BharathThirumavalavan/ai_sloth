# Research: making test results, lifecycle and changes visual (Linear, Slack, HTML)

Researcher: visualisation. Scope: one grid grammar, one stage strip, screenshot rules, before/after forms, anti-patterns.
The Zuper example throughout is **illustrative** (made-up issue PLA-2130: the scheduling agent updates many jobs in
one step). Numbers in it are invented to show the format; real comments take numbers from real runs only.

## 0. The evidence these decisions rest on (short)

| Principle | Source | What it decides here |
|---|---|---|
| Data-ink: spend ink on data, erase what carries none | Tufte, *The Visual Display of Quantitative Information* (1983) | Cells hold a symbol and a number, nothing else. No "Passed (run 58bb…)" prose in cells. |
| Small multiples: same frame, data changes | Tufte, *Envisioning Information* (1990) | One grid per environment, **identical rows, columns and order**, so the eye compares by position. |
| Pre-attentive pop-out: one feature differing (hue, shape) is found in about one glance (~200–250 ms) | Healey & Enns, IEEE TVCG 18(7), 2012 | The exception (❌) must differ in **shape**, not only colour, and be rare. Quiet pass, loud fail. |
| Gestalt proximity, similarity, common region | Wertheimer (1923); common region: Palmer (1992) | Evidence sits next to its cell (case number), rows group by area under one heading, legend sits directly under the grid. |
| Do not convey meaning by colour alone; non-text contrast 3:1 | WCAG 2.1 SC 1.4.1 and 1.4.11 | Every status has a distinct glyph and a word in the legend; HTML cells add text, not just fill. Red-green deficiency affects roughly 1 in 12 men. |
| Working memory holds about 4 chunks | Cowan, *Behavioral and Brain Sciences* (2001) | At most 5 condition columns, 4–8 rows per grid, 5 symbols in the vocabulary. |
| Traceability matrix: requirement ↔ test ↔ result | Common QA practice; ISTQB glossary ("traceability") | Rows are the issue's requirements as behaviours; cell → case → evidence → screenshot, and back. |
| Equivalence partitioning / decision tables | ISTQB Foundation syllabus (test techniques) | The tester's five data cases are input classes; they are the columns, fixed in this order. |
| Pixelated or blurred text can be recovered | Bishop Fox, "Unredacter" (2022) | Redact screenshots with solid boxes, never blur or pixelation. |

Medium facts checked: Linear API markdown takes `+++ Title … +++` collapsibles (Linear MCP server instructions; the
editor shortcut is `>>>`) and tables. Slack added a Block Kit table block for apps (Aug 2025, plain-text cells) and a
data-table block (May 2026), but posts sent from the user's own account go as mrkdwn text: **assume no tables in Slack.**

## 1. The test matrix: one grid grammar, two zoom levels

### 1.1 Decisions

| Question | Decision | Why |
|---|---|---|
| Rows | **Behaviours**: what a user can see or do, ≤ 6 words, one per requirement in the issue (tag `R1`…) | Traceability: "Meets the issue" becomes reading a column of rows |
| Columns (detail grid) | The five data cases, **always in this order**: Correct · Empty · No data · Wrong · Fault. A column that is ➖ in every row is dropped (13 Nov: a PLA-2094 grid was 50 of 65 cells ➖) | Fixed order = small multiples; 1 label + 5 = 6 columns, the cap. Data-ink: an all-➖ column carries none |
| Regression | **Not a column.** A row group "Earlier behaviour" under the same columns, plus one line for unit suites | Regression is more cases, not a condition; a 7th column breaks the cap |
| Environments | **Not a third axis in one grid.** One detail grid per stage (end-to-end on local, staging, live), same rows and order | Small multiples; each lives in its own Linear comment |
| Roll-up (zoom out) | Behaviours × environments: Local · Staging · Live; cell = worst symbol + passed/total | One glance shows how far each behaviour got; goes in the issue description and the owner update |
| Cell content | `symbol case-number`, for example `✅ 4`, `❌ 5`. Roll-up: `✅ 5/5` | ≤ 3 tokens per cell; the number is the link to evidence |
| Evidence | In a case list (collapsible) under the grid: input, expected, actual, run ID, screenshot `S<n>` | Grid stays scannable; evidence is one hop away and traceable both ways |
| Row order | Fixed, same in every environment. **Never sort by status** | Sorting breaks position comparison across grids; the headline names the failures instead |
| Denominator | Total excludes ➖; ⏳ counts in the total but not as passed | "13/15" cannot hide unrun cases |

### 1.2 Cell vocabulary (exactly five; legend printed under every grid)

| Symbol | Means | Rule |
|---|---|---|
| ✅ | Passed | Only from a case actually run and looked at |
| ❌ | Failed | Repeated under "Gaps" with cause and next step |
| ⚠️ | Passed with a caveat | Needs a one-line note under the grid; if it needs more, it is ❌ |
| ⏳ | Not run yet | Note says why (waiting on data, deploy, a person) |
| ➖ | Does not apply | Note once if not obvious (for example "no fault injection on live") |

Distinct shapes (check, cross, triangle, hourglass, dash), so no meaning rests on colour. Screen readers say
"check mark button", "cross mark", "warning", "hourglass not done", "minus" (Unicode CLDR names), all distinct.

Legend line, printed verbatim: `✅ passed · ❌ failed · ⚠️ passed with a caveat · ⏳ not run yet · ➖ does not apply · number = case below`

Column definitions (put in the testing skill once, not in every comment):
Correct = valid realistic input; Empty = input present but blank (`[]`, `""`, zero jobs selected);
No data = input or source missing (no jobs in the range, field absent); Wrong = invalid input (unknown status,
bad date); Fault = a dependency fails (server error, timeout).

### 1.3 Linear: detail grid (end-to-end comment)

```markdown
## ✅ Testing: end-to-end, local, 12 Nov

13 of 15 cases pass. 1 fails: a tool-server timeout shows the user a raw error. 1 waits on a staging job type.

| Behaviour | Correct | Empty | No data | Wrong | Fault |
|---|---|---|---|---|---|
| R1 Update many jobs at once | ✅ 1 | ✅ 2 | ✅ 3 | ✅ 4 | ❌ 5 |
| R2 Filter by several statuses | ✅ 6 | ✅ 7 | ➖ | ✅ 8 | ✅ 9 |
| R3 Summary matches the work | ✅ 10 | ✅ 11 | ⚠️ 12 | ✅ 13 | ⏳ 14 |
| **Earlier behaviour** | | | | | |
| Update one job (PLA-1980) | ✅ 15 | ➖ | ➖ | ➖ | ➖ |

✅ passed · ❌ failed · ⚠️ passed with a caveat · ⏳ not run yet · ➖ does not apply · number = case below
Unit suites: agent-builder 412/412, tool server 88/88.
⚠️ 12: the summary is right but says "0 jobs" instead of "no jobs in this range".

+++ Cases and evidence (15)

| # | Input | Expected | Actual | Evidence |
|---|---|---|---|---|
| 1 | 31 jobs, set status Scheduled | All 31 updated in one step | 31 updated, 22 steps | run 58bb71a3 · S1 |
| 5 | Tool server returns a timeout | Friendly retry message | Raw "ETIMEDOUT" text | run 9c02e1f4 · S2 |
| … | | | | |

+++

### Gaps
- ❌ 5: a timeout reaches the user as raw text. Same fault in any tool call without a wrapper. Fix in progress.
- ⏳ 14: needs a staging job type with a custom status; asked on 12 Nov.
```

Growth rules: more than 8 behaviours → split into one grid per area (`#### Jobs`, `#### Filters`), each ≤ 8 rows,
with a roll-up line per area above them: `Jobs ✅ 10/10 · Filters ❌ 7/8`. Never add a 7th column; a new condition
that matters (for example "heavy company, 465 custom fields") becomes a row group or its own small grid.

### 1.4 Linear: same grid on staging and live (small multiples)

Same rows, same columns, same order. Cells not run in that environment by plan are ➖ with one note.

```markdown
## ✅ Testing: staging, 14 Nov (company 1)

12 of 12 planned cases pass, including the timeout fix from end-to-end case 5.

| Behaviour | Correct | Empty | No data | Wrong | Fault |
|---|---|---|---|---|---|
| R1 Update many jobs at once | ✅ 1 | ✅ 2 | ✅ 3 | ✅ 4 | ✅ 5 |
| R2 Filter by several statuses | ✅ 6 | ✅ 7 | ➖ | ✅ 8 | ➖ |
| R3 Summary matches the work | ✅ 9 | ✅ 10 | ✅ 11 | ✅ 12 | ➖ |
```
(legend line, case list, gaps as above; ➖ note: "fault injection only on local".)

### 1.5 Linear: roll-up grid (issue description and owner update)

```markdown
| Behaviour | Local 13 Nov (2nd run) | Staging 14 Nov | Live 18 Nov |
|---|---|---|---|
| R1 Update many jobs at once | ✅ 5/5 | ✅ 5/5 | ✅ 1/1 |
| R2 Filter by several statuses | ✅ 4/4 | ✅ 3/3 | ✅ 1/1 |
| R3 Summary matches the work | ⏳ 4/5 | ✅ 4/4 | ⏳ 0/1 |
```
Cell = worst symbol in that grid row + passed/total. Column headings name the environment and date; each heading
may link to that stage's comment.

### 1.6 Slack: one-line summary forms

Grammar: `<stage> <worst symbol> <passed>/<total>` then, only if not all pass, the failing behaviour in ≤ 8 words.

```
staging ✅ 12/12
end-to-end ❌ 13/15 · timeout shows a raw error
local ⏳ 14/15 · staging ✅ 12/12 · live ⏳ 2/3
```
No grids in Slack (no tables in mrkdwn; code-block grids wrap on phones). The full matrix is one link away:
`<linear-comment-url|matrix and screenshots>`.

### 1.7 HTML (fundamentals report): detail grid + small-multiple roll-up

Uses the report's existing tokens (`--ok`, `--danger`, `--warn`, `--muted`, `--line`), so light and dark come free.
Quiet pass, loud fail: pass is a small muted glyph; fail and caveat get a tinted cell plus glyph plus word.

```html
<div class="table-wrap"><table class="matrix" aria-describedby="m-legend">
  <caption>End-to-end, local, 12 Nov: 13 of 15 pass</caption>
  <thead><tr><th scope="col">Behaviour</th><th scope="col">Correct</th><th scope="col">Empty</th>
    <th scope="col">No data</th><th scope="col">Wrong</th><th scope="col">Fault</th></tr></thead>
  <tbody>
    <tr><th scope="row">Update many jobs at once</th>
      <td class="pass">✓ <a href="#c1">1</a></td><td class="pass">✓ <a href="#c2">2</a></td>
      <td class="pass">✓ <a href="#c3">3</a></td><td class="pass">✓ <a href="#c4">4</a></td>
      <td class="fail">✕ failed <a href="#c5">5</a></td></tr>
    <tr class="group"><th colspan="6" scope="rowgroup">Earlier behaviour</th></tr>
  </tbody>
</table></div>
<p id="m-legend" class="legend">✓ passed · ✕ failed · ! caveat · … not run · – does not apply</p>
<style>
  .matrix th[scope=row]{ text-align:left; font-weight:500 }
  .matrix td{ text-align:center; font-variant-numeric:tabular-nums; white-space:nowrap }
  .matrix .pass{ color:var(--muted) }                                   /* quiet */
  .matrix .fail{ background:var(--danger-soft); color:var(--danger); font-weight:600 } /* loud */
  .matrix .warn{ background:var(--warn-soft);  color:var(--warn) }
  .matrix .wait, .matrix .na{ color:var(--muted) }
  .matrix th[scope=row]{ position:sticky; left:0; background:var(--bg) } /* phone width */
</style>
```

Roll-up as small multiples: three identical mini grids (Local · Staging · Live) side by side, rows aligned, each
cell a 14px square (filled `--ok-soft` with ✓, `--danger` with ✕, outline only for ⏳), the row labels printed once
on the left. At ≤ 480px the three stack vertically with labels repeated. Caption says what to look at:
"Every behaviour reached live; R3 is still waiting on one live case."

Case anchors (`#c5`) let a cell jump to the case row, and the case row links its screenshot figure (`#s2`).

## 2. Lifecycle strip at the top of a Linear issue

One line, first line of the issue description, updated in place with `patch` (a description edit is a Linear write:
user's yes first). Each stage name links to its comment's permalink ("Copy link" on the comment, ends `#comment-…`).

```markdown
**Status:** [Plan](…#comment-a1) ✅ → [Build](…#comment-b2) ✅ → [End-to-end](…#comment-c3) ✅ → [Review](…#comment-d4) ⏳ → Merged · Staging · Live
**Next:** review by Sanjay, asked 12 Nov · [pull request #812](…)
```

| Rule | Detail |
|---|---|
| Stages, fixed | Plan → Build → End-to-end → Review → Merged → Staging → Live (owner update is a notice, not a stage) |
| Done | `✅` after the name, name linked to its comment |
| Current | `⏳` after the name; the **Next** line says who or what it waits on, since when |
| Failed / looped back | `❌` on the stage that failed; when the re-run passes: `End-to-end ✅ (2nd run)`, link to the newest comment |
| Not started | Plain name, no symbol, no link, joined by ` · ` instead of ` → ` (absence of ink = not reached) |
| Skipped | `➖` with the reason on the Next line ("Live ➖ behind a feature flag") |
| Length | Visible text ≤ ~110 characters; no dates in the strip (they go in the timeline) |

Below it, optional, collapsed:

```markdown
+++ Timeline
| Stage | Date | Result | Comment |
|---|---|---|---|
| Plan | 10 Nov | Agreed with Sanjay | [link](…) |
| End-to-end | 13 Nov | ⏳ 14/15 after fix, 1 waits on data | [link](…) |
+++
```

Then the roll-up grid (1.5) once testing has started. So the description reads top-down: where it is, what is next,
how far each behaviour got.

HTML form (report header): an `<ol>` of stages, each `<li>` with glyph + word + date, done stages linked; current
stage in `--accent` with a 2px outline, not-started stages in `--muted`. No progress bar (a bar implies equal-sized
stages and invents a percentage).

## 3. Screenshot rules

**When a screenshot beats a table:** the claim is about what a person sees (wording, layout, an empty state, a chart
that renders, an error message), or it proves which environment or record was used. **When a table beats it:**
numbers, counts, more than two cases, anything compared across rows. A screenshot never carries a number the text
does not also state (images are not searchable or read aloud).

| Rule | Detail |
|---|---|
| One claim per screenshot | Its caption states the claim; if the caption needs "and", take two |
| Numbering | `S1, S2…` per comment, in the order the text cites them |
| Caption | `S2 · case 5 · staging · 14 Nov: the timeout now shows "Couldn't reach Zuper, retrying".` Says what to look at |
| Alt text | Short form of the caption: `![S2 timeout message on staging](url)` |
| From a cell | Cell holds the case number; the case row's Evidence holds `S2`; the caption names `case 5`. Two hops, both ways |
| Before/after pair | Same view, same record, same filters, same window width, same theme, same crop. Side by side, before left |
| Annotation | At most one outline box per image around the changed region; no arrows, stickers or text on the image |
| Crop | The region that proves the claim plus one landmark (page title or panel header). Drop browser chrome unless the address bar proves the environment and shows no token |
| Readable | Text in the image no smaller than body text at the comment's width; else crop tighter |
| Redact | Solid box over tokens, session or cookie values, query strings with keys, emails, phone numbers, customer names and addresses, other tabs, notifications. Never blur or pixelate |
| Live data | Live screenshots show only what the claim needs; a customer's personal data is always covered |
| Check before upload | Open every image and look at it (the linear-formatter step 4 already requires this) |

Linear pair:
```markdown
| Before (live, 27 Oct) | After (staging, 14 Nov) |
|---|---|
| ![S1 before: raw ETIMEDOUT error](url) | ![S2 after: friendly retry message](url) |
| S1 · case 5: the user sees raw error text. | S2 · case 5: a plain retry message instead. |
```

Slack: upload **one composite** image (before and after side by side, each half labelled in a header strip
"Before · live 27 Oct" / "After · staging 14 Nov") rather than two files, which Slack stacks or galleries.

## 4. Before/after and change summaries per medium

| Medium | Numbers | Behaviour change | Code change |
|---|---|---|---|
| Linear | Table: rows = what a reader cares about, columns = `Before (env, date, run)` / `After (…)`; cells as `62, cut off at 60` → `22`; optional third column `Change` with `−65%` | `| Before | After |` table, ≤ 5 rows, user words | Implementation comment "What was done", ≤ 5 bullets as behaviours; files only in the developer note |
| Slack | Inline arrow: `62 → 22 steps`, at most two pairs per message | One clause: "the agent now finishes a 31-job batch" | `(4 files, agent-builder)`: size, not content |
| HTML | Dumbbell or slopegraph (Tufte 1983) for 2–6 measures on one scale; otherwise a before/after table with a bar in the Change column. Label values on the marks, no legend | Before/after figure pair, identical size, caption names the difference | Pipeline diagram before vs after (method.md "The fix") |

Number notation everywhere: `before → after (change)`, for example `8.80M → 1.43M tokens (−84%)`. Same unit both sides,
the better direction stated once if not obvious ("lower is better"). Never a percentage without the two raw numbers.

Slack message templates (one line each, people tagged, from the user's account):

```
Review: <@U_SANJAY> could you review <pr-url|agent-builder #812>? PLA-2130: the scheduling agent now updates many jobs in one step (4 files). end-to-end ⏳ 14/15, 1 waits on staging data · <issue-url|PLA-2130>
Merged: <@U_OWNER> <pr-url|#812> is merged for PLA-2130 (bulk job updates); it reaches staging with the next deploy.
Staging: PLA-2130 on staging ✅ 12/12 · a 31-job batch finishes in 22 steps (was cut off at 60) · <comment-url|matrix and screenshots>
Owner: <@U_OWNER> PLA-2130 is live ✅ 3/3: batches of jobs now update in one step, 62 → 22 steps. <issue-url|Details>
```

Order inside a line: who → what (issue + plain outcome) → evidence (symbol + count, or before → after) → link.
≤ ~35 words. Bold at most one phrase; emoji only the status symbol.

Code review summary in Linear (fits the same grid grammar, area × severity is a decision table, not a matrix):

```markdown
| Finding | Severity | Source | Status |
|---|---|---|---|
| Timeout message leaks the host name | High | thermo-nuclear review | ✅ fixed in 3f1c2aa |
| Duplicate filter parser | Low | CodeRabbit | ➖ kept, follow-up PLA-2141 |
```
Headline: "Review: 2 findings, 1 fixed, 1 deferred with a follow-up issue."

## 5. Anti-patterns to forbid (a lint can check most)

| Anti-pattern | Why it fails | Instead |
|---|---|---|
| Grid wider than 6 columns | Exceeds working memory; wraps on phones and in Linear's side panel | Split by area or move a dimension to rows or to another grid |
| Grid taller than ~8 rows | Eye loses row alignment | Group under area headings; roll-up line per area |
| Cell longer than ~8 words or with a sentence | Breaks scanning; prose belongs in the case list | Symbol + case number; text goes to notes |
| Two results in one cell (`✅/❌`) | Ambiguous | One case per cell; add a row |
| Symbols outside the five, or two for one meaning (✔️ ☑️ 🟢 ✅) | Reader must learn a new legend | The fixed vocabulary, legend under every grid |
| Emoji soup: decorative emoji in headings, cells or Slack lines | Dilutes pop-out of ❌ | Emoji only as status symbols and the existing comment markers |
| Colour-only meaning (green/red cell, coloured text) | Fails WCAG 1.4.1; Linear and Slack drop colour anyway | Shape glyph + word in legend; HTML adds fill as a third cue |
| Traffic-light status for stages (🟢🟡🔴) | Same shape, colour-only | ✅ ⏳ ❌ |
| ✅ for a case that was not run, or "should pass" | False evidence | ⏳ with the reason |
| Sorting rows by status, or a different row order per environment | Breaks small-multiple comparison | Fixed order; headline names failures |
| Percentages without counts ("92% pass") | Hides the denominator | `23/25` |
| Totals that silently drop ⏳ | Overstates readiness | ⏳ stays in the total |
| ASCII/code-block tables in Slack | Wrap on phones, unreadable to screen readers | One-line summary + link |
| Screenshot as the only carrier of a number or a result | Not searchable or read aloud | State it in text; screenshot is supporting evidence |
| Blur or pixelation as redaction | Recoverable | Solid boxes |
| Before/after with different crop, zoom, data or theme | Difference you see may be the capture, not the change | Same view rules (section 3) |
| Unlabelled image pair or "see screenshot" | Reader doesn't know what to look at | Numbered caption stating the claim |
| Progress bar or "70% done" for lifecycle | Stages are not equal-sized; invents a number | The stage strip |
| Session labels in cells or headings ("UC06", "P3") | Undefined for the reader (existing readable rule) | Behaviour in plain words; `R1` only if defined in the issue |
| Legend far from the grid, or no legend | Breaks proximity | Legend line directly under each grid |

## 6. What to change where (for the coordinator)

| Piece | Change |
|---|---|
| linear-formatter, testing kind | Replace the list-of-rows + coverage grid with 1.3: headline, detail grid, legend, collapsed case list, gaps. One comment per stage (end-to-end, staging, live), same grid |
| linear-formatter, new "status" step | Maintain the description strip (2) and roll-up grid (1.5) on each stage change, via `patch` |
| tester role report | Its table becomes the case list; add the detail grid at the top so `For the human` is the headline + grid |
| fundamentals-report method.md | Add 1.7 (matrix + small-multiple roll-up) and the lifecycle `<ol>` to "Graphics" |
| readable hook lint | Check: ≤ 6 table columns, cell ≤ 8 words, only the five status symbols, legend line present when a status symbol appears, no `%` without `n/m` |
| Slack sends | The four one-line templates (4) |

Sources: Tufte 1983, 1990; Healey & Enns 2012 (doi 10.1109/TVCG.2011.127,
https://www.csc2.ncsu.edu/faculty/healey/download/tvcg.12a.pdf); Cowan 2001; Palmer 1992; WCAG 2.1;
ISTQB Foundation syllabus and glossary; Bishop Fox Unredacter (2022); Slack table block
https://docs.slack.dev/changelog/2025/08/14/block-kit-table-block and data table
https://docs.slack.dev/changelog/2026/05/20/block-kit-more-new-blocks/; Linear editor https://linear.app/docs/editor.
Not verified by fetch: exact Linear comment permalink format (`#comment-…`); check once on a real comment.
