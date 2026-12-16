# Readability research: what makes our posts and replies readable in 30 seconds

**Bottom line.** Three changes would help a 30-second reader most:
1. Put the result in the first line and in every heading.
2. Turn every set of test results into one matrix: a row for each behaviour, a column for each data case, and an icon plus a word in each cell.
3. Show the whole lifecycle in one status strip at the top of the Linear issue.

The current rules already cover plain words and short chunks well. The main gaps:
- Headings carry topics, not results.
- Each document sets a different length limit.
- The test write-up uses two tables where one is needed.
- There is no shape for the plan, code review, staging or live stages.
- The posting hook misses cheap, high-value checks: hints of AI authorship, local paths, relative dates, Slack mentions that notify nobody, and description patches.

Audience: product managers, testers, customer success and engineers, each skimming for about 30 seconds.

---

## 1. Principles, ranked by impact on a 30-second skim

Evidence is cited by short name. The full sources are listed at the end.

| # | Rule | Why (evidence) | Bad | Good |
|---|---|---|---|---|
| 1 | **Answer first.** The first sentence gives the outcome. Context, reasons and history come after it. | Readers take in about 20% of a page's words [NN-little]. The inverted pyramid puts the conclusion first so the reader gets it even if they stop reading early [NN-pyramid]. The Army's BLUF rule says to put the recommendation or conclusion in the first sentence [BLUF]. | "We looked into the batch update flow and found that the agent was calling the tool once per job, which…" | "A batch of 31 jobs now finishes in 22 steps, down from being cut off at 60." |
| 2 | **Headings and the first two words of each line say the result.** Write "Testing: 18 of 19 pass on staging", not "Testing". | Scanners often read only the headings (the "layer-cake" pattern) [NN-F]. They see about the first two words of a line or list item [NN-2words]. Words the reader is looking for give a scent that tells them whether to read on [Pirolli-Card]. | `## ✅ Testing` (the tick suggests a pass even when cases failed) | `## Testing: 18 of 19 pass on staging, 1 waits on test data` |
| 3 | **Use a matrix when 3 or more things share attributes.** One idea per cell. Every status is an icon plus a word. | The federal plain-language guidelines recommend tables for complex material [Fed-PL]. Text written to be scannable tested 47% more usable, and concise text 58% [Morkes-Nielsen]. Colour or an icon alone fails readers who cannot tell the signs apart (accessibility rule WCAG 1.4.1) [WCAG]. | A bulleted list of 12 test results, each with its own explanation. | A grid: rows are behaviours, columns are Correct, Empty, No data, Wrong, Fault and Regression, and each cell says "✅ Pass" or "❌ Fail". |
| 4 | **Layer for mixed readers.** Write the top part for everyone. Collapse the engineer-only detail. | Detail that helps a novice slows an expert down, and the reverse also holds (the expertise reversal effect) [Kalyuga-2003]. Progressive disclosure means showing the core first and the rest on request [NN-progressive]. Experts also prefer plain, scannable text [NN-experts]. Linear supports collapsible `+++ Title … +++` sections. | One comment where customer success has to read past file names and a migration note. | Plain summary and matrix at the top, then `+++ For developers` holding files, flags and the migration. |
| 5 | **Plain words, defined once. Always use the same word for the same thing.** | Readers juggle fewer unknowns. GOV.UK writes for a reading age of 9, even for specialist audiences [GOV-UK]. Linear's guidance says to use the same term for the same concept. | "UC06 S3 offload broke on stagingv2" in one line, then "the test env" later. | "Use case 6 (bulk job reschedule) failed on staging." The word "staging" is used every time. |
| 6 | **Short units:** sentences of 25 words or fewer, paragraphs of 3 sentences or fewer, lists of 5 items or fewer (4 is better). | GOV.UK counts sentences over 25 words as errors [GOV-25]. Working memory holds about 4 chunks [Cowan-2001]. | A 70-word paragraph that explains a retry, a timeout and a fallback together. | Three short sentences, or a 3-row table with the columns retry, timeout and fallback. |
| 7 | **Be concrete and checkable.** Use real values. Give every number a source. Use absolute dates. | Objective, non-promotional text tested 27% more usable [Morkes-Nielsen]. A Linear issue is read weeks later, when "yesterday" no longer means anything. | "Far fewer errors after yesterday's deploy." | "0 refused calls (staging, 3 Nov, run 58bb71a3), down from 15 (live, 27 Oct)." |
| 8 | **Put evidence next to the claim it proves.** Place a screenshot or run link in the row it proves. | When a reader has to join two separate sources in their head, it costs working memory (the split-attention effect) [Sweller-split]. | A results table, then 6 unlabelled screenshots at the bottom. | Each matrix row ends with a link such as "[screenshot](…)", or a Before and After pair labelled with that row's number. |
| 9 | **Describe behaviour before you name code.** | Rule 4 above, and this team's experience: readers who are not engineers stop reading at a function name. | "`process_zuper_records` returns 207." | "The step that saves many jobs at once (`process_zuper_records`) now reports each failed job." |
| 10 | **End with the next step and its owner, plus any decision needed.** | BLUF puts the action required up front or at a fixed place [BLUF]. A decision buried in the middle gets missed. The team's own judge log flagged buried decisions in 307 of 345 checked replies, but that judge is not calibrated (see section 2). | "Let me know what you think." | "**Next:** Sanjay reviews pull request #412 (by 14 Nov). **Needs your decision:** keep the 60-step limit? Yes / No" |
| 11 | **Make link text say where the link goes.** | Information scent: a reader decides from the link text whether to follow it [Pirolli-Card]. Readers often see only the first 11 characters of a link [NN-2words]. | "Pull request [here](…)" | "[agent-builder #412: batch job updates](…)" |
| 12 | **Put the condition before the instruction.** | Readers can skip an instruction that does not apply to them [Google-style]. | "Restart the server if the tool server port changed." | "If the tool server port changed, restart the server." |

Ranking logic: rules 1 to 3 decide whether a 30-second reader gets anything at all. Rules 4 to 7 decide whether what they get is right for them. Rules 8 to 12 are polish that saves the second read.

---

## 2. Gap analysis of the current rules

### 2a. Already covered well

| Principle | Where | Quote |
|---|---|---|
| Answer first | readable.md rule 1, reminder.txt, linear-formatter | "The first sentence says the outcome or the answer." |
| Plain words and no coined labels | readable.md rule 2, plus the hook check | "A label you or the session coined … is never a substitute for the words." |
| Behaviour before code names | readable.md rule 3 | "A function, tool, field or file name is never the subject of a sentence." |
| Tables for comparisons | readable.md rule 5, linear-formatter | "If three or more things share attributes … put them in a table" |
| Numbers with a source | linear-formatter only | "0 refused calls (staging, 3 Nov, run 58bb71a3)" |
| Decisions placed last | readable.md rule 9 | "end the reply with a short **Needs your decision** list" |
| Repeated question gets a new explanation | readable.md rule 8, plus the hook | |

### 2b. Missing

| Missing principle | Impact | Suggested one-line rule |
|---|---|---|
| Headings that carry the result | High (layer-cake readers) | "A heading states the result, not the topic: 'Testing: 18 of 19 pass', not 'Testing'." |
| Status is always an icon plus a word | High | "Never put an icon alone in a cell. Write ✅ Pass, ❌ Fail, ⏳ Not run, ⚠️ Partly." |
| Layering for mixed readers (collapsed developer detail) | High for Linear | "Write the top part for everyone. Put engineer-only detail in `+++ For developers`." |
| Absolute dates | Medium | "Write '12 Nov', never 'yesterday' or 'today'." |
| Descriptive link text | Medium | "Link text names the target, for example 'agent-builder #412: batch job updates'." |
| Same term for the same thing | Medium | "Pick one name per thing (staging, live, company 1) and keep it." |
| Next step and owner | High for the lifecycle | "Each stage comment ends with **Next:** what, who and by when." |
| Evidence beside the claim | Medium | "A screenshot or run link sits in the row it proves." |
| Comment shapes for plan, code review, staging and live | High (the user's ask) | See section 4. |
| Slack message shape | High (the user's ask) | See section 5. |

### 2c. Wrong or contradictory

| Problem | Quotes | Fix |
|---|---|---|
| **Three different sentence limits** | readable.md: "sentences to about 25 words". linear-formatter: "Sentences of about 20 words". readable.py: `> 40` words, and paragraphs at `> 60` words. | Set one number, 25 (from GOV.UK), and define it once. The hook should hint at more than 25 words and warn harder at more than 40, and check paragraphs by sentence count (more than 3) as well as words. |
| **The marker icon suggests a pass** | linear-formatter: `## ✅ Testing` | Use a neutral marker plus the result: `## Testing: 18 of 19 pass on staging`. The lookup stays the same, because it matches the prefix "## Testing". |
| **Coverage columns do not match the tester's cases** | linear-formatter: "Normal use \| Empty or missing data \| Bad input \| Other system down". tester.md: "correct data, empty, no data, wrong data, fault … Then the regression" | Use the tester's six columns everywhere: Correct, Empty, No data, Wrong, Fault, Regression. |
| **Two tables for one question** | The testing template has a "Test cases" list of rows, then a "Coverage" grid cross-referenced with "✅ #n". | This is split attention: the reader has to match row numbers between two tables. Use one matrix, and put the steps and inputs per row in a collapsed section. |
| **Steps inside a table cell** | "\| 1. Do X 2. Do Y \|" | Steps make every row tall and wreck scanning. Move them to `+++ Steps and inputs`. |
| **"Report" means two things** | linear-formatter has "Kind 3: report". The memory rule says "Reports use the fundamentals-report skill". | Rename the Linear kind to **Before and after**, so "report" means only the fundamentals page. |
| **The output style's reader is too narrow** | readable.md: "The reader is an engineer building a feature across long sessions." | Right for terminal replies. Skills that write posts need their own line about mixed readers. linear-formatter has one; the Slack step and the plan, review and staging stages have none. |
| **Coined case numbers get blocked** | The label pattern in readable.py matches `[A-Z][0-9]{1,3}`, so "T1", "C3" and "S2" are refused (S2 and S1 appear in the stop log). | Number cases as "#1", which the hook allows. Say this in the template. |
| **Plurals of built-in terms are flagged** | The stop log shows "PRs" flagged as unknown 3 times, although "PR" is a built-in term. | The plural handling covers only the allowed-terms list. Apply it to the built-in terms too. |
| **The background judge gives no signal** | judge-log: **344 of 345 replies rated "unclear"**. The top "jargon" entries are Agent Smith (63), tool server (33), Agent Studio (30), staging (22) and Linear (13). | The judge has no audience and no glossary, so team vocabulary counts as jargon. Pass it the glossary and the reader type, or switch it off. As it stands it costs a model call per reply and tells nobody anything. |
| **Description patches skip the posting hook** | `POST_TEXT_KEYS = ("body", "description", …)` does not include `patch`. | Add `patch`, or the lifecycle strip update in section 4 goes unchecked. |

### 2d. Too long for an agent to follow

| File | Size | What happens | Change |
|---|---|---|---|
| reminder.txt | 3 lines, injected every turn | Agents follow it most, because it is always fresh. It has no line on headings, status words or dates. | Keep it at 5 lines or fewer and rank them: answer first; headings carry the result; tables or matrices with icon plus word; plain words; decisions last. |
| readable.md | 9 rules. Rule 9 alone is 5 sentences, and rule 6 adds a worked example. | The paragraph hint fires most (128 times in the stop log), so rule 4 is not held. Rules buried mid-file are the ones agents drop. | Turn each rule into one imperative line with one bad-and-good pair. Move rule 9's explanation into its example. |
| linear-formatter SKILL.md | 200 lines, with the "Easy to read" table repeated from readable.md | The same rules in two places have already drifted (20 versus 25 words). Agents copy templates far more reliably than prose rules. | Replace the "Easy to read" table with a pointer to readable.md plus the three rules unique to Linear. Let the templates carry the rest, and add templates for each lifecycle stage. |

---

## 3. Checks a script can run versus checks that need judgement

"Stop" is the end-of-reply hook. It only hints. "Pre" is the posting hook on Linear and Slack, and it refuses the post. "Lint" checks a file.

### 3a. Script checks

The prose is the text left after removing code, tables, links and `+++` blocks, using the existing `prose_only` function.

| # | Check | Exact test | Hook | Action |
|---|---|---|---|---|
| M1 | Answer first, with no warm-up opener | First non-heading line matches `^(Sure\|Great\|Okay\|OK,\|So,\|Let me\|I'll\|I've\|I will\|Here's\|Here is\|Alright)\b`, case-insensitive | Stop, Pre | Hint; Pre refuses |
| M2 | Sentence length | Split the prose on `(?<=[.!?])\s+`. More than 25 words gives a hint; more than 40 gives a stronger hint. | Stop, Lint | Hint |
| M3 | Paragraph length | More than 3 sentences, or more than 60 words | Stop | Hint (exists, by words only) |
| M4 | Long lists | More than 5 consecutive lines matching `^\s*([-*]\|\d+\.)\s` at the same indent, with no heading or bold label between them | Stop, Lint | Hint |
| M5 | Structure early | Reply prose over 300 words, and the first `^#{1,4} \|^\|.*\|\|^\s*[-*] ` line comes after word 120 | Stop | Hint |
| M6 | Short table cells | Count words in each cell, skipping images and links. More than 12 words, outside a `+++` block. | Pre, Lint | Hint (Pre refuses if more than 25) |
| M7 | Icon alone in a cell | A cell made only of `[✅❌⏳⚠️➖]` plus optional `#\d+` refs, and the section has no line containing both the icon and a word such as "pass", "fail" or "not run" (a legend) | Pre, Lint | Refuse |
| M8 | Unexplained labels | Existing `shorthand()`, fixed to handle plurals of built-in terms | Stop, Pre | Exists |
| M9 | Code name as the subject | `(^\|[.!?]\s+)` followed by a backticked name, then `\s+(is\|was\|fails?\|failed\|returns?\|does\|has\|calls?\|throws?)\b` | Stop, Pre | Hint; Pre refuses in Linear |
| M10 | Relative dates in posts | `\b(yesterday\|today\|tomorrow\|tonight\|this (morning\|week)\|last (week\|night)\|earlier today)\b` | Pre | Refuse |
| M11 | Vague amounts with no number | The sentence matches `\b(far (fewer\|more)\|much (faster\|slower)\|significantly\|a lot\|drastically\|many errors)\b` and has no digit | Pre, Lint | Hint |
| M12 | Vague link text | `\[(here\|link\|this\|click here\|PR\|pull request)\]\(` | Pre | Refuse |
| M13 | Local detail in posts | `localhost\|127\.0\.0\.1\|0\.0\.0\.0\|/home/\|~/\|\.ai/\|/tmp/\|tokens\.env\|\.env\b` | Pre | Refuse (a linear-formatter rule that nothing enforces today) |
| M14 | Signs of AI authorship in posts | `(?i)\bclaude\b\|generated (by\|with)\|co-authored-by\|🤖\|\bAI[- ]generated\|agent smith\|anthropic` | Pre | Refuse (a standing rule that nothing enforces today) |
| M15 | Placeholders | `\bTODO\b\|\bTBD\b\|<[a-z ]+>\|\(uploaded-url\)\|^#{2,4} .*\n\s*(#\|$)` (an empty heading) | Pre | Refuse |
| M16 | Stage marker present | A Linear comment's first line matches `^## (Plan\|Implementation\|Testing\|Code review\|Staging\|Live\|Before and after)\b`, or the lifecycle strip marker | Pre (Linear `save_comment`) | Refuse; the lookup and update logic depends on it |
| M17 | The result is in the marker heading | Marker line matches `^## \w[\w ]*: .{8,}`, meaning a colon followed by a result | Pre | Refuse |
| M18 | Test matrix shape | A Testing, Staging or Live comment has a table whose header contains `Correct`, `Empty`, `No data`, `Wrong`, `Fault` and `Regression`, or a line saying "does not apply: …" | Pre | Refuse |
| M19 | The Slack mention will notify | Slack message contains `<@[UW][A-Z0-9]+>`. A plain "@Sanjay" does not notify through the API. | Pre (Slack send) | Refuse |
| M20 | Slack message is one line | First line has 40 words or fewer, and the total is 3 lines or fewer, not counting a screenshot | Pre (Slack send) | Hint |
| M21 | Posts name the issue or pull request | Slack text contains `linear\.app/.+/issue/` or `github\.com/.+/pull/\d+` | Pre (Slack send) | Hint |
| M22 | Description patches are checked | Add `patch` (and `new_str`, if present) to `POST_TEXT_KEYS` | Pre | Fix |
| M23 | Yes-or-no question length | Exists | Stop | Exists |

### 3b. Checks that need judgement

These go in the model judge, if it is kept and calibrated, or in the read-aloud check.

| Check | Why a script cannot do it |
|---|---|
| Whether the first sentence is actually the answer | It needs the question to compare against. |
| Whether a term is jargon for this audience | "Staging" is fine for a tester and not for a customer. It needs the glossary plus the reader type. |
| Whether a heading states a result or only a topic | M17 catches the missing colon, but not a vague result such as "Testing: done". |
| Whether every departure from the issue is listed | It needs the issue compared with the diff. |
| Whether the example is concrete and real | It needs to know which values came from a real run. |
| What belongs in the top layer and what in the collapsed layer | This depends on the audience. |
| Whether a screenshot leaks tokens or customer data | Looking at the image needs vision and judgement. |
| Whether a decision is buried mid-reply | Phrases such as "should I", "do you want" or "which" before the last section can raise a hint, but the judge decides. |

---

## 4. Lifecycle readability on the Linear issue

**Goal:** a newcomer opens the issue and knows within a minute where the work stands, how it got there, and who acts next.

**Shape:** one **lifecycle strip** that updates in place, plus **one comment per stage**, each with a fixed marker.

### 4a. Where the strip lives

The session-group script already posts one fixed comment, "Work on this issue is in progress … <board link>", and keeps that comment's ID in group.json. The smallest change is to make that comment the lifecycle strip and update it at each stage.

Two reasons for using that comment rather than the description:
- Linear lists comments oldest first, so the first comment stays at the top of the thread.
- The description often belongs to the reporter. linear-formatter treats customer-report tasks as read-only.

Fallback: if the team prefers the strip at the very top of the issue, add it to the description under the `## Lifecycle` heading, using a patch (see M22).

### 4b. The strip template

```markdown
## Lifecycle: on staging, waiting for the live check (12 Nov)

**Now:** staging check passed 18 of 19 cases. **Next:** live check by Bharath on 13 Nov.

| Stage | State | Date | Where |
|---|---|---|---|
| Plan | ✅ Agreed | 4 Nov | [Plan comment](…) |
| Build | ✅ Done | 6 Nov | [agent-builder #412: batch job updates](…) |
| End-to-end test | ✅ 19 of 19 pass | 7 Nov | [Testing comment](…) |
| Code review | ✅ 0 open | 8 Nov | [Code review comment](…) |
| Review request | ✅ Approved by Sanjay | 9 Nov | [Slack message](…) |
| Merge | ✅ Merged | 10 Nov | [agent-builder #412](…) |
| Staging check | ⚠️ 18 of 19 pass | 11 Nov | [Staging comment](…) |
| Live check | ⏳ Not started | n/a | n/a |
| Owners told | ⏳ Not started | n/a | n/a |

Live board: [issue board](…)
```

Rules for the strip:
- The heading carries the current stage and the date.
- The "Now" and "Next" line names a person and a date.
- There is one row per stage, always 9 rows, so the strip looks the same on every issue.
- The State column always has an icon plus a word.
- Every "Where" is a descriptive link.
- Nothing else goes in the strip; all detail lives in the stage comments.

### 4c. One comment per stage

Each stage comment has the same skeleton:
1. A marker heading with the result.
2. One sentence giving the answer.
3. At most one table.
4. A "Next" line with the owner.
5. A collapsed section for developers.

| Stage | Marker (first line) | Body | Collapsed (`+++ For developers`) |
|---|---|---|---|
| Plan | `## Plan: <what will change for users>` | A table of points: point, what users get, done when. Then what is out of scope. | Files, approach, risks |
| Implementation | `## Implementation: <what works now>` | Root cause in one sentence; a before-and-after table; departures from the issue (what, the issue said, we did, why) | Pull request links, migrations, settings |
| Testing (end-to-end) | `## Testing: <n of m pass on local>` | **The matrix** (4d) plus up to 2 screenshots placed with their rows | Steps and inputs for each row, numbered `#n` |
| Code review | `## Code review: <n found, n fixed, n open>` | A table of findings: finding in plain words, severity, source (thermo-nuclear review or CodeRabbit), state | Links to the GitHub review comments |
| Staging | `## Staging: <n of m pass, 12 Nov>` | The same matrix, same rows, with a column for each environment. Screenshots beside rows. | Run IDs, deploy version |
| Live | `## Live: <n of m pass, 13 Nov>` | The same matrix, with the Live column filled in | Run IDs, version, company used |
| Before and after (optional) | `## Before and after: <headline>` | The existing report template | |

Review request, merge and owner update are Slack events. Each one becomes a row in the strip with a link to its Slack message. They do not get Linear comments, which keeps the thread short.

### 4d. The test matrix (one table, readable at a glance)

**Legend:** ✅ Pass · ❌ Fail · ⏳ Not run · ➖ Does not apply

| # | Behaviour (what the user does) | Correct | Empty | No data | Wrong | Fault | Regression |
|---|---|---|---|---|---|---|---|
| #1 | Reschedule 31 jobs in one request | ✅ Pass | ✅ Pass | ✅ Pass | ✅ Pass | ❌ Fail | ✅ Pass |
| #2 | Ask for jobs by a custom field | ✅ Pass | ✅ Pass | ➖ | ✅ Pass | ⏳ Not run | ✅ Pass |

**Across environments:** the staging and live comments use the same row numbers, so a reader can compare columns.

| # | Behaviour | Local, 7 Nov | Staging, 11 Nov | Live, 13 Nov |
|---|---|---|---|---|
| #1 | Reschedule 31 jobs | ✅ 6 of 6 | ⚠️ 5 of 6 (fault case) | ⏳ Not run |

Under the matrix, a **Gaps** list repeats every ❌ and ⏳ cell with one line on what follows from it.

### 4e. The 60-second newcomer path

```
open issue → read the strip heading (5 s: where it stands) → scan the 9 rows (15 s: how it got here)
           → click the latest stage comment → read its heading and first sentence (10 s) → matrix (20 s)
```

---

## 5. One-line Slack messages

**Shape:** `<@person> <Event>: <what users get, in their words> (<descriptive link>). <one clause on what changed or what to do>.`

| Part | Rule | Evidence |
|---|---|---|
| Mention first, using `<@USERID>` | The person sees they are needed. A plain "@name" sent through the API does not notify anyone. | Slack mention syntax (M19) |
| Event word second | Use one of: Review request, Merged, On staging, Live, Blocked. These are the first two words a skimmer reads. | [NN-2words] |
| What users get | Behaviour in plain words, never the branch name | Principles 5 and 9 |
| One descriptive link | Pull request for a review or merge; the Linear issue for owners | [Pirolli-Card] |
| Ask or "no action needed" | Every message ends with exactly what the reader must do | [BLUF] |

| Event | Template | Example |
|---|---|---|
| Review request | `<@reviewer> Review request: <what users get> ([<repository> #<n>: <title>](…)). It changes <one clause>; tested <n of m> cases locally ([PLA-<n>](…)).` | `<@U0SANJAY> Review request: agents can now reschedule many jobs in one step ([agent-builder #412: batch job updates](…)). It changes how job updates are sent; 19 of 19 cases pass locally ([PLA-2074](…)).` |
| Merge notice | `<@people> Merged: <what users get> ([<repository> #<n>](…)). Reaches staging after the next deploy; <action or "no action needed">.` | `<@U0QA> Merged: batch job rescheduling ([agent-builder #412](…)). Reaches staging after the next deploy; please run the staging check on company 1.` |
| Owner update | `<@owners> Live: <what changed for customers> ([PLA-<n>](…)). Checked on live <date>: <n of m> cases pass. <Action or "No action needed">.` | `<@U0CS> Live: agents now finish large reschedules instead of stopping halfway ([PLA-2074](…)). Checked on live 13 Nov: 6 of 6 cases pass. No action needed.` |

Rules for Slack messages:
- No abbreviations.
- No hints of AI authorship (M14).
- Absolute dates.
- At most 3 lines; attach a screenshot only if it shows the result better than the sentence.
- Send from the user's own account, and only after the user says yes.

---

## Sources

| Short name | Source |
|---|---|
| NN-little | Nielsen, "How Little Do Users Read?" (2008): about 20% of words read. https://www.nngroup.com/articles/how-little-do-users-read/ |
| NN-F | NN/g, "F-Shaped Pattern of Reading on the Web" (2006, updated later), which also covers the layer-cake pattern. https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/ |
| NN-2words | Nielsen, "First 2 Words: A Signal for the Scanning Eye" (year not verified), on the first 11 characters of links. https://www.nngroup.com/articles/first-2-words-a-signal-for-scanning/ |
| NN-pyramid | NN/g, "Inverted Pyramid: Writing for Comprehension". https://www.nngroup.com/articles/inverted-pyramid/ |
| NN-progressive | Nielsen, "Progressive Disclosure" (2006). https://www.nngroup.com/articles/progressive-disclosure/ (seen through secondary sources only) |
| NN-experts | Loranger, "Plain Language Is for Everyone, Even Experts" (2017). https://www.nngroup.com/articles/plain-language-experts/ |
| Morkes-Nielsen | Morkes and Nielsen, "Concise, SCANNABLE, and Objective" (1997): +58% concise, +47% scannable, +27% objective, +124% combined. https://www.nngroup.com/articles/concise-scannable-and-objective-how-to-write-for-the-web/ |
| Pirolli-Card | Pirolli and Card, "Information Foraging", Psychological Review 106(4), 1999. doi:10.1037/0033-295X.106.4.643 |
| Cowan-2001 | Cowan, "The magical number 4 in short-term memory", Behavioral and Brain Sciences, 2001. https://pubmed.ncbi.nlm.nih.gov/11515286/ |
| Sweller-split | Kalyuga, Chandler and Sweller (1999), split attention and redundancy. https://tecfa.unige.ch/tecfa/teaching/methodo/Kalyuga99.pdf |
| Kalyuga-2003 | Kalyuga, Ayres, Chandler and Sweller, "The Expertise Reversal Effect", Educational Psychologist 38(1), 2003 |
| GOV-UK | GOV.UK, "Writing for GOV.UK" (reading age 9, front-loading). https://www.gov.uk/guidance/content-design/writing-for-gov-uk |
| GOV-25 | GOV.UK blog, "Sentence length: why 25 words is our limit" (2014). https://insidegovuk.blog.gov.uk/2014/08/04/sentence-length-why-25-words-is-our-limit/ |
| Fed-PL | Federal Plain Language Guidelines (March 2011, revised May 2011): headings, short sections, tables, active voice. https://www.plainlanguage.gov |
| BLUF | US Army Regulation 25-50, "state purpose and main point up front". https://en.wikipedia.org/wiki/BLUF_(communication) |
| Google-style | Google developer documentation style guide, "Put conditions before instructions". https://developers.google.com/style/clause-order |
| WCAG | WCAG 2.x success criterion 1.4.1, Use of Color. https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html |
| Team logs | ~/.claude/readable-state/stop-log.jsonl (5,035 rows, 60 blocked) and judge-log.jsonl (345 rows, 344 rated "unclear"), read on 12 Nov 2026 |
