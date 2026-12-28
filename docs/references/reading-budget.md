# Reading budget for AI replies: what a person can take in, and limits ai_sloth can enforce

14 Dec 2026. Web research plus a read of the existing rules and the blind test. Nothing in the project was changed.

**One correction first.** The blind test does not show that "about 2,000 characters loses". The 1,995-character reply lost to a *longer* one (2,081 characters) that had a table, and a 1,046-character reply beat a 768-character one. What separated winner from loser in all four decided pairs was **fewer words of plain prose outside tables**, not total length (table in section 2). Four pairs, one reader: a pointer, not proof.

**The short answer.** No study measures a daily cap on reading AI output. What is measured: people read at about 238 words a minute, give one screen about 47 seconds, and read roughly a fifth of a long page. That works out to **100 to 190 words actually read per reply**. Everything past that is skimmed or skipped, at any hour, and more so late in a long day.

## 1. Answer table

| Limit | Number | Evidence strength | Source |
|---|---|---|---|
| Prose a reply can expect to have read (outside tables and folds) | About 150 words (range 100 to 190) | Medium: 2005 web-page data and office logging, carried over to chat | [Nielsen 2008](https://www.nngroup.com/articles/how-little-do-users-read/), [Brysbaert 2019](https://doi.org/10.1016/j.jml.2019.104047), [Mark](https://www.universityofcalifornia.edu/news/how-sharpen-your-attention-and-meet-your-goals-2024) |
| Where attention goes | 57% of viewing time on the first screenful, 74% on the first two | Medium: eyetracking on web pages, not chat | [NN/g 2018](https://www.nngroup.com/articles/scrolling-and-attention/) |
| Things held in mind at once | 3 to 5, about 4 | Strong for the memory limit; weak for turning it into "4 blocks per reply" | [Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/) |
| Decisions asked in one message | 1, at most 3, each with a safe default | Weak to medium: a design judgement backed by late-day drift to the easy option and by how strongly defaults are taken | [Linder 2014](https://jamanetwork.com/journals/jamainternalmedicine/fullarticle/1910546), [Jachimowicz 2019](https://business.columbia.edu/faculty/research/when-and-why-defaults-influence-decisions-meta-analysis-default-effects) |
| When a table beats prose | 3 or more items that share 2 or more attributes; looking up or comparing values | Medium: about 80% against 70% understood in one registered trial; theory agrees | [Fact-box trial 2020](https://royalsocietypublishing.org/doi/pdf/10.1098/rsos.190876), [Vessey 1991](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1540-5915.1991.tb00344.x) |
| Sentence and paragraph | 25 words; 2 to 3 sentences | Medium: a government standard; the studies under it are thin | [GOV.UK](https://insidegovuk.blog.gov.uk/2014/08/04/sentence-length-why-25-words-is-our-limit/), [NN/g 2026](https://www.nngroup.com/articles/less-chat-more-answer/) |
| Decline across a long day | Test scores fall 0.9% of a standard deviation per hour; doctors' odds of taking the easy option (prescribing an antibiotic) are 26% higher by hour 4 of a clinic session | Medium for the drift; the "willpower runs out" explanation failed replication | [Sievertsen 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4790980), [Linder 2014](https://jamanetwork.com/journals/jamainternalmedicine/fullarticle/1910546), [Vohs 2021](https://pubmed.ncbi.nlm.nih.gov/34520296/) |
| Order inside anything reviewed | A defect in the last file has 64% lower odds of being found than in the first | Medium: one controlled experiment, 106 people, one of two defect types | [Fregnan 2022](https://arxiv.org/abs/2208.04259) |
| Size of one review sitting | 200 to 400 lines, 60 to 90 minutes | Weak: one company, 2006, published by a tool vendor | [SmartBear](https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/) |
| Folds | 2 levels at most (no fold inside a fold); nothing the reader must see inside one | Medium: guidance from usability studies, no counts published | [NN/g 2006](https://www.nngroup.com/articles/progressive-disclosure/), [NN/g 2023](https://www.nngroup.com/articles/accordions-on-desktop/), [GOV.UK](https://design-system.service.gov.uk/components/accordion/) |

## 2. The reading budget

### How the 150 words is worked out

| Input | Number | What it gives |
|---|---|---|
| Silent reading speed, non-fiction | 238 words a minute (190 studies, about 18,000 readers) | About 4 words a second |
| Average attention on one screen | 47 seconds (2.5 minutes in 2004) | About 186 words if every second is reading |
| Time spent on a web page | 25 seconds, plus 4.4 seconds for each extra 100 words | About 104 words on a short page; of each extra 100 words, about 18 get read |
| Nielsen's own headline | At most 28% of a 593-word page, more likely 20% | About 120 to 165 words |

The middle of those is about 150 words. The arithmetic in the last column is mine, from the sources' constants; it is an estimate, not a measured figure for chat.

### What the blind test adds (round 2, five pairs, one reader)

| Pair (what was asked) | Picked | Characters: picked / other | Prose words outside tables: picked / other | Table in picked / other |
|---|---|---|---|---|
| Send the direction to Agent Smith | Old | 2,081 / 1,995 | 261 / 354 | Yes / No |
| List what is in progress | Old | 1,385 / 1,915 | 85 / 140 | Yes / Yes |
| Check the Dry Out Roofing issue | New (v3) | 2,814 / 6,004 | 240 / 247 | Yes / Yes |
| Any commits missing | New (v3) | 1,046 / 768 | 49 / 64 | Yes / Yes |
| Remove the copied instructions | Neither | 2,547 and 1,996 | 429 and 221 | No and Yes (starts after 1,017 characters) |

- Shorter total length won 2 of 4. Less prose outside tables won 4 of 4 (one by 7 words).
- Every picked reply had a table. Picked replies held 49 to 261 prose words, 3 to 8 table rows. The 22-row reply lost.
- Round 1 has no per-pair picks saved, so it could not be analysed the same way.

### Proposed limits

**Holds for everyone** (each tied to a finding):

| Limit | Number | Tied to | Can a script check it? |
|---|---|---|---|
| First line is the answer | 25 words at most | 57% of viewing time on the first screenful; in NN/g's 2026 chat study a participant read only the first sentence and missed the useful part in paragraph two | Length yes; "is it the answer" needs judgement |
| What is needed from the user | Directly under the answer | Same | Position yes |
| Prose outside tables and folds | Aim 150 words; stop at 250 | Section above. The 250 stop is my judgement | Yes |
| Visible part of a reply | One chat screen, about 20 lines with the table | First-screenful finding. The line count is a guess that depends on window size | Yes, roughly |
| Blocks in the visible part | About 4 (3 to 5): answer, one table or diagram, the ask or next step, fold titles | Cowan's 3 to 5 | Count yes |
| Table rows visible | 8 at most across the reply; the rest in a fold | 4 to 8 rows per grid (existing visualisation research); picked replies had 3 to 8 | Yes |
| Table columns and cells | 5 columns; 12 words a cell | Cowan; a cell that holds a paragraph stops being a table | Yes |
| Paragraph and sentence | 3 lines; 25 words | GOV.UK; NN/g 2026 ("2 to 3 sentences") | Yes |
| Decisions per message | 1; never more than 3; each says what changes and what happens with no answer; 2 to 4 choices | Odds of the easy option 26% higher by hour 4; defaults taken with effect size 0.68; 93 to 97% of permission prompts approved unread (existing alignment research) | Count yes |
| The default of a decision | Always the safe, undoable one | Because the default is what a tired reader takes | Partly (group.sh already does this for commit and push) |
| Order of findings, rows, files to review | Most important first | 64% lower odds of spotting a defect in the last file | No |
| Messages | One reply per user message; no progress chatter | A 2.8-second interruption doubled sequence errors; only 1 in 10 interrupted programming sessions resumed within a minute | Yes |

**When a table must be used:** 3 or more items share 2 or more attributes, or the reader will look up or compare values. **When not:** a sequence or a cause chain (numbered steps or a diagram), a single fact (a sentence). The evidence is "match the form to the task", not "tables always".

**What goes in a fold:** where facts came from, raw output, the full list past 8 rows, file and function names, how it was found, per-row detail.

**What never goes in a fold:** the answer, anything the user must decide, what is broken or blocked, side effects, and what was not checked. NN/g's 2023 guidance says to keep crucial information outside collapsed panels. GOV.UK: "Do not use an accordion for content that all users need to see."

**This user's preference, not a general finding:**

| Preference | Why it is not general |
|---|---|
| Lead with a table or diagram, even when the content is not a comparison | Evidence supports tables for lookup and comparison only |
| The fixed order diagram > table > bullets > text | Evidence says pick by task; a diagram is worse than a table for looking up values |
| Friction is fine if the ask is clear | Personal tolerance |
| "What I understood" and "Side effects" lines | Useful for alignment (grounding research), but in the blind test both new replies that carried these lines and a table started the table after 1,000 characters |
| Replies near 2,000 characters feel too long | Fits the 150-word finding, but the test itself does not isolate length |

## 3. Where the existing rules contradict or miss this

Files: `skill/roles/solo.md` and `skill/scripts/group.sh` in the cleanup worktree; skills under `~/.claude/skills`.

| Where | What it says or does | Problem |
|---|---|---|
| solo.md lines 35 to 39 | "a few lines back, not 400 words", "about three chunks", "No paragraph over three lines" | Right direction, no number, and nothing checks it: group.sh line 781 calls `readable` for a chat message with no limit, and test_app.sh line 539 asserts that 600 words are sent "with no hint about their length" |
| group.sh lines 485 to 490 | The check "three or more bullets of one shape: use a table" sits inside the `if` that only runs when a word limit is passed | It never runs for chat messages, the one place the user wants it |
| group.sh line 792 | Every readability finding on a chat message becomes a hint | solo.md line 15 says a refused message "never reached the user"; for readability nothing is refused |
| solo.md line 14, group.sh line 1094 | solo.md says every message is checked for filler | `filler` is called only for reports |
| group.sh lines 462 to 465 | `words()` counts table cells and fold contents like prose | A budget needs prose outside tables and folds counted apart. The report check on line 631 already leaves tables out; the two disagree |
| solo.md lines 38 to 39 against lines 40 to 41 | "what was not checked go in a fold … titled Scope" and "If you didn't check it on the real thing, say so" | "Not checked" changes whether to trust "done", so it must be visible. Sources can stay folded |
| solo.md line 30 | Fixed format order, diagram first | The user's preference, written as a rule for all content. Missing: when each form fits |
| solo.md lines 20 to 23 | Answer, then needs, then "What I understood" and "Side effects" | Up to four fixed blocks before the content, which is the whole 4-block budget. Put the table before them, or fold them, on anything but a new direction |
| solo.md line 25 against group.sh lines 807 to 808 | "At most three questions" | A question in message text is refused; one message carries one question card. Three questions means three messages. The evidence favours 1 |
| solo.md lines 46 to 57, group.sh lines 891 and 908 | Plan card: 200 words plus 60 words of detail per row | Up to 500 words on the read that matters most. Not checked here whether row details show folded on the card |
| group.sh line 899 | Plan table of 5 rows at most | Agrees with the findings |
| group.sh lines 757 to 758 | Status note: one line and 3 bullets | Agrees |
| readable/standard.md line 136 | Linear stage comment: 150 words above the fold, tables not counted | Agrees exactly. Chat replies have no such number |
| artifact-builder SKILL.md lines 47 and 111 against line 63 | Every section needs a picture; yet "one or two numbers: a sentence, not a chart" | Mild clash. Evidence supports a picture only where it carries the content |
| fundamentals-report SKILL.md line 6 | "Everything else sits below, folded" | NN/g advises against folds when readers need most of the content or read straight through, which a teaching page is. Fold the optional parts only |
| Nowhere | | No rule on where the first table sits, no cap on folds, no ban on a fold inside a fold (md.js allows it), no "most important first", and a missing closing `+++` swallows the rest of the message into the fold |

## 4. Weak or disputed evidence

| Claim | Status |
|---|---|
| "Decision fatigue" as willpower that runs out | Disputed. Two large replications found almost nothing: 23 labs, effect 0.04; 36 labs, effect 0.06 ([Hagger 2016](https://cris.maastrichtuniversity.nl/en/publications/a-multilab-preregistered-replication-of-the-ego-depletion-effect/), [Vohs 2021](https://pubmed.ncbi.nlm.nih.gov/34520296/)) |
| Judges grant less parole before lunch | Disputed. Case order and case length can explain it ([Glöckner 2016](https://dlab.sauder.ubc.ca/sjdm/journal/16/16823/jdm16823.html)). Not used here |
| Brain chemistry of a tiring day | One study of 40 people; its measurement is questioned, and its own author says earlier fatigue studies show "on average, no effect" ([Scientific American](https://www.scientificamerican.com/article/why-thinking-hard-wears-you-out/)) |
| What does hold about late-day decline | Field data: later hours bring lower test scores and more easy-option choices. It supports "do not ask more late in the day". It gives no number for how much shorter to write |
| Too many choices cause paralysis | Disputed. A 50-experiment review found an average effect near zero ([Scheibehenne 2010](https://abcwest.cogs.indiana.edu/pmwiki/pdf/scheibehenne.options.2010.pdf)); a later one found it appears when options are complex and the chooser unsure. The "2 to 4 choices" cap rests on working memory, not on this |
| "People read 20%" | One 2005 data set of 25 users and web pages, not chat replies |
| 47 seconds of attention | Reported in Mark's interviews and book; I did not open the underlying papers |
| "23 minutes to recover from an interruption" | Seen only in secondary reports. Closer to a primary source: about 10 minutes to return after an email alert, a figure taken from a summary of the paper ([Iqbal and Horvitz 2007](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/11/CHI_2007_Iqbal_Horvitz-1.pdf)); interrupted work is as fast but more stressful ([Mark 2008](https://www.ics.uci.edu/~gmark/chi08-mark.pdf)) |
| Sentence length and understanding (14 words: 90%; 43 words: under 10%) | GOV.UK quotes one trainer's figures; no study found |
| Eye strain | About half of computer users report it ([Sheppard 2018](https://pubmed.ncbi.nlm.nih.gov/29963645/)). I found no measured link to how much gets read |
| Screens against paper | Screens lose slightly for factual text, more under time pressure ([Delgado 2018](https://www.uv.es/lasalgon/papers/Delgado%202018%20dont%20throw%20away%20your%20printed%20books.pdf)). No use for an app's limits |
| Watching for rare errors | Detection falls 10 to 15% in the first 30 minutes ([Vigilance](https://en.wikipedia.org/wiki/Vigilance_(psychology))). Lab tasks; applying it to approval cards is by analogy |
| Reading AI output specifically | Thin. Programmers spent 51.5% of session time on assistant-related activity, 22.4% checking suggestions (21 people, [Mozannar 2024](https://arxiv.org/abs/2210.14306)). 77% of ChatGPT answers to programming questions were verbose, and readers missed the wrong ones 39% of the time ([Kabir 2024](https://arxiv.org/abs/2308.02312)). AI help raised measured mental load 11% while people felt no change (20 students, [2026 preprint](https://arxiv.org/abs/2611.12019)). **No study tests reply length as the variable** |
| Tables against prose | The fact-box numbers come from a search summary; the page itself refused the fetch. Wright and Reid 1973 is cited everywhere for this, but I could not confirm its findings and left it out |
| Cowan's "about 4" | Taken from the existing readability research and general knowledge; the page did not load in this session |
| The blind test | 5 pairs, 4 decided, one reader, replies differ in several ways at once |

## 5. Folds, and a small / medium / large choice

**Is the user's idea right?** Half of it is well supported. Folds for detail: yes, with firm rules. A size choice: yes on each reply, weak as a global setting, because settings get set once and forgotten.

### What the evidence says

| Finding | Source |
|---|---|
| Most people get what they need from the first level and do not open the second | [NN/g 2006](https://www.nngroup.com/articles/progressive-disclosure/) |
| It works only if the split is right and the way to more is obvious. Past 2 levels people get lost | Same |
| On a desktop, folds help when the reader needs only a few pieces. Avoid them when the reader needs most of the content or reads straight through | [NN/g 2023](https://www.nngroup.com/articles/accordions-on-desktop/) |
| Each fold costs a scan, a choice and a click; "valuable content … hidden under an accordion may be missed altogether" | Same |
| "Not all users will notice them"; no fold inside a fold | [GOV.UK](https://design-system.service.gov.uk/components/accordion/) |
| In chat, give the essential answer first and put the rest behind follow-ups ("truncated pyramid") | [NN/g 2026](https://www.nngroup.com/articles/less-chat-more-answer/), 9 participants |
| People already ask the AI to shrink or expand a reply, back to back, by typing | [NN/g 2023](https://www.nngroup.com/articles/accordion-editing-apple-picking/), 8 participants, no counts |
| Fewer than 5% of users changed any setting in one survey; across 58 studies the default is taken with effect size 0.68, varying a lot | [Spool 2011](https://archive.uie.com/brainsparks/2011/09/14/do-users-change-their-settings/), [Jachimowicz 2019](https://business.columbia.edu/faculty/research/when-and-why-defaults-influence-decisions-meta-analysis-default-effects) |
| No public figures on how many people use a length setting in any AI product | Not found |

### What real products do

| Product | Control | Kind |
|---|---|---|
| Gemini | "Modify response": Shorter, Longer, Simpler, under each reply ([Google help](https://support.google.com/gemini/answer/14262426); labels from press reports) | On each reply |
| OpenAI API | `verbosity`: low, medium, high. In OpenAI's own example 560, 849 and 1,288 tokens ([cookbook](https://developers.openai.com/cookbook/examples/gpt-5/gpt-5_new_params_and_tools)) | Global, three levels |
| ChatGPT | Base style (one is "Efficient") and a "headers and lists" control in Settings ([OpenAI help](https://help.openai.com/en/articles/11899719-customizing-your-chatgpt-personality)) | Global |
| Claude | Styles: Concise, Explanatory, Formal ([press report](https://www.notebookcheck.net/Anthropic-allows-Claude-AI-users-to-customize-writing-styles.924555.0.html)). Another press headline calls it the setting "most people miss" | Global |
| Claude Code | Output style Concise: answer first, no recap, but full length for "anything you need in order to act safely" ([docs](https://code.claude.com/docs/en/output-styles)) | Global, saved |
| GitHub, Linear | Collapsed sections in comments, closed by default ([GitHub docs](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/organizing-information-with-collapsed-sections)) | Folds |
| Perplexity, Gmail summaries, VS Code Copilot | Not checked | |

### The four ways compared

| Way | What the user gets | Cost | What can go wrong |
|---|---|---|---|
| Folds inside each reply, nothing else | Detail one click away, no wait, no extra tokens | Already built. Needs rules and a check | The session picks what to hide; an important fact ends up folded; most folds are never opened |
| One global small / medium / large setting | Every reply at the chosen size | A setting, a way to tell the session, three definitions, checks per size | Set once and forgotten. The right size depends on the question, not the person. "Large" left on brings the bloat back |
| A "More" control on each reply that asks for the next size | Size chosen at the moment of need, for that reply only | A wait and tokens per press; one more message in the chat | The longer version is written fresh, so it can differ from the short one; more messages to read |
| Folds inside each reply plus the "More" control | Small by default; known detail in folds; deeper explanation on request | The sum of the first and third | Two places to look for more; needs a clear line between them |

### Recommendation

**Folds inside each reply, plus a Small | Medium | Large control on each reply. No global setting for now.**

- Every reply arrives Small: the budget in section 2, at most 3 folds.
- Folds hold what the session already has (sources, raw output, full lists). Opening one is instant.
- The control under a reply asks the session to rewrite that reply as Medium or Large, for when the user wants explanation the session did not write. This is the user's "small | medium | large, even in the UI", placed where the need arises.
- Suggested sizes, a design choice following OpenAI's roughly 1 : 1.5 : 2.3 spread: Small about 150 prose words; Medium about 300; Large opens as a task document, not a chat bubble.
- Add a global default later only if the app's own count shows the user pressing Medium or Large on most replies.

Three rules that keep it safe:
1. Nothing needed to decide or act safely goes in a fold or waits for Medium (the Claude Code Concise rule).
2. A fold's title says what is inside and how much ("The 12 cases the retry run covered").
3. No fold inside a fold; 3 folds at most.

### Feasibility in ai_sloth (read only; nothing run, nothing changed)

**The fold rule in solo.md is real.** `+++ <title>` … `+++` works in the cleanup worktree (commit 40a621c) and in the installed copy.

| Piece | Where | State |
|---|---|---|
| Reading the fold marks | `desktop/renderer/md.js` lines 43 and 73 to 78 | Built. Allows a fold inside a fold; a fold left open runs to the end of the message |
| Drawing the fold | `desktop/renderer/files.js` line 251, `components/chat.js` lines 183 to 188 | Built: a closed `<details>` with a turning arrow |
| Tests | `desktop/test/unit.test.js` lines 64 to 68, `desktop/test/e2e/w59-chat-forms.js` | Built: "a fold is closed with its title and opens on a click" |
| Sending a line to the session from a button | `renderer/composer.js` lines 143 and 232, `renderer/reply.js` line 55 ("Ask in chat") | Built for other buttons; reusable |
| A saved preference | `renderer/app.js` line 63 (`prefs`), `renderer/settings.js` lines 530 to 531 | Pattern exists |

| To build | Roughly | Files |
|---|---|---|
| Fold rules enforced: count prose outside tables and folds, give chat messages a limit, refuse an unclosed or nested fold, cap at 3 | 15 to 25 lines and 3 or 4 test lines; the "no word limit" test on line 539 must flip | `skill/scripts/group.sh` (`words`, `readable`, line 781), `skill/scripts/test_app.sh`, 3 lines in `skill/roles/solo.md` |
| Small / Medium / Large control on each reply | 30 to 50 lines and one end-to-end test | The note drawing in `renderer/app.js` or `notes.js`, the send call as in `reply.js`, 5 lines in `solo.md` saying what each size means |
| Global size setting | 40 to 60 lines and tests | `renderer/settings.js`, `app.js` prefs, a line added in `composer.js` or to the session's start text, a limit per size in `group.sh` |

Sizes are estimates from reading the code, not from building it. Not verified: where exactly a reply's buttons are drawn, and how the installed copy's `group.sh` compares with the worktree's.

## Sources read first (not redone)

- `/home/bharath/Downloads/Working with AI coding tools under deadline pressure.md` (14% report "AI brain fry", 18% in software roles; Yegge's 4 to 5 hours a day is one practitioner's limit)
- `/home/bharath/.claude/readable/research/readability.md`, `visualization.md`, `charts-and-animation.md`, and `readable/standard.md`, `rules.md`
- `research-alignment.md` (this folder), and the 14 Dec direction and reply rules (since replaced by `GOALS.md`)
- Blind test: `abtest2.json`, `abkey2.json`, `abtest.json`, `abkey.json` in `blind-test/`
