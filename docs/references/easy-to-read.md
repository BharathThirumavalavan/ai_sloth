# Easy to read: which form a reply should take, and when

14 Dec 2026. Web research plus a read of the existing research in this folder and of what the ai_sloth chat can draw. Nothing in the project was changed except this folder. Everything here is a guideline with its reason, not a hard limit: sizes are written as "about".

**One correction first.** The ladder "HTML page > diagram > table > formatted text > plain text" is not an order of quality. The evidence says the best form is the one that matches what the reader has to do with the content. A diagram is worse than a table for looking up a value, a table is worse than a diagram for a flow that branches, and both are worse than one sentence for a single fact. The ladder is right for one situation, the one the user named: "when confusing and too much is going on".

**The short answer.** Three things decide the form:
1. **What the reader has to do**: see how parts connect (diagram), compare or look up (table), follow steps (numbered list), take in one fact (a sentence), come back later (a page).
2. **How new it is to them.** Words with a picture beat words alone for someone new to the thing. For someone who already knows it, the picture is extra reading.
3. **Size.** Every form stops working when it gets big. A diagram of 20 boxes is harder than a table of 6 rows.

"Slop" is not plain text. It is text with little in it for its length, in any form. A two-line plain answer is not slop; a table padded with filler is.

Evidence strength used below: **strong** = many experiments or a meta-analysis; **medium** = a few studies, or solid studies in another setting (lessons, web pages) carried over to chat; **weak** = one study, practice, or a design judgement.

## 1. Chooser: what the reader needs → form

| What the reader needs | Form | When not to use it | Evidence | Source |
|---|---|---|---|---|
| An overview of something new to them ("I have no idea what is happening") | One real example from this task, or a small diagram, first; a caption of 1 to 2 lines; then the detail | They already know it (the picture is extra). The diagram needs symbols they have not learned. More than about 8 boxes | Strong for picture plus words and for "context first"; medium for the size | [Mayer](https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-research-based-principles-for-designing-multimedia-instruction-mayer.pdf), [Bransford and Johnson 1972](https://doi.org/10.1016/S0022-5371(72)80006-9), [Tetzlaff 2025](https://link.springer.com/article/10.1007/s10648-025-10071-x) |
| Steps or a flow | A numbered list when the steps run in a straight line. A diagram when the flow branches or loops, or several parts call each other | A diagram for a straight list of steps. More than about 8 boxes in one diagram (split it) | Medium | [Larkin and Simon 1987](https://mechanism.ucsd.edu/bill/teaching/F12/cs200/Readings/larkin.whyadiagramissometimesworth.1987.pdf), [Störrle 2014](https://orbit.dtu.dk/en/publications/on-the-impact-of-layout-quality-to-understanding-uml-diagrams/) |
| To compare options | A table: one option per column (or row), the same details for each, 2 to 4 options | One option. Options that share no details (use sentences). More than about 5 columns | Medium | [Vessey 1991](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1540-5915.1991.tb00344.x), [fact-box trial 2020](https://royalsocietypublishing.org/doi/pdf/10.1098/rsos.190876) |
| To look up values | A table, most important row first, about 8 rows in view | The point is the shape of the numbers, a trend or a big gap (use a chart). One value (a sentence) | Medium | [Vessey and Galletta 1991](https://pubsonline.informs.org/doi/epdf/10.1287/isre.2.1.63), [Cleveland and McGill 1984](https://vis.pku.edu.cn/course/visclass_f25/material/Graphical_perception.pdf) |
| To make a decision | The answer line, then one question card: 2 to 4 choices, what each changes, a safe default. A small comparison table when the choices have details | More than 1 to 3 decisions at once. A decision inside a fold or in the middle of prose | Weak to medium | `reading-budget.md` in this folder ([Linder 2014](https://jamanetwork.com/journals/jamainternalmedicine/fullarticle/1910546), [Jachimowicz 2019](https://business.columbia.edu/faculty/research/when-and-why-defaults-influence-decisions-meta-analysis-default-effects)) |
| Status: where things stand | One line (done, now, next, blocked), then a short checklist or a status table with a word beside every icon | A diagram. Long prose. A percentage done | Medium (guidance and practice) | [NN/g inverted pyramid](https://www.nngroup.com/articles/inverted-pyramid/), [WCAG 1.4.1](https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html), `readability.md` in this folder |
| A lot going on: many parts, or something to come back to | A page (a task document) with headed sections, one picture or table per section; the chat reply keeps the answer and the link | It fits one screen. The reader must act on it now (keep that part in the chat). It takes longer to make than the question deserves | Weak to medium | [Mayer](https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-research-based-principles-for-designing-multimedia-instruction-mayer.pdf) (segmenting), [Google 2026](https://arxiv.org/abs/2604.09577), [Shihipar 2026](https://claude.com/blog/using-claude-code-the-unreasonable-effectiveness-of-html) |
| One fact, a yes or no, a cause | 1 to 3 plain sentences, answer first | Never dress it up: no table for one item, no headings over three lines | Medium | [NN/g 2025](https://www.nngroup.com/articles/genai-write-for-the-web/), [Mayer](https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-research-based-principles-for-designing-multimedia-instruction-mayer.pdf) (coherence) |

## 2. Guidelines for each form

Numbers from Mayer are the median effect from his own lab's experiments ("d", where 0.4 counts as worth having), as he summarises them from his 2021 meta-analysis. They come from short lessons for students. See section 5 for how far they carry.

### A page (HTML page or task document)

| Guideline | Size a reader can take | Tied to |
|---|---|---|
| Use it when the answer is longer than a screen, has three or more parts that each need their own picture or table, or will be opened again (a plan, a comparison, how something works) | One idea per section | Segmenting: a lesson in parts the reader steps through beat one continuous run in 7 of 7 tests (d = 0.67); an independent meta-analysis of 56 studies found a small to medium effect ([Rey 2019](https://is.tuebingen.mpg.de/publications/rey2018segmenting)) |
| The answer, or a summary, sits at the top of the page | A few lines | NN/g 2023: a summary at the start lets a reader judge the page; one at the end is rarely found ([NN/g 2023](https://www.nngroup.com/articles/formatting-long-form-content/)) |
| Headings say what the section shows; the order of sections is visible (a list of sections) | About 7 sections before grouping them (my judgement, from the memory limit of about 4) | Signalling: headings and an outline helped in 26 of 28 tests (d = 0.70); an independent meta-analysis found d = 0.38 ([Alpizar 2020](https://bohrium.dp.tech/paper/arxiv/812517839771533313), summary) |
| Each section: one picture or table, plus 2 to 3 lines beside it | | Words placed next to the picture they describe: 9 of 9 tests (d = 0.82) |
| The chat reply still carries the answer and what is needed from the user. Never only "see the page" | 3 or so lines and the link | Same finding (the answer and its question belong together). NN/g on folds: content one click away "may be missed altogether" ([NN/g 2023](https://www.nngroup.com/articles/accordions-on-desktop/)) |
| Do not make one for a short answer | | A generated page can take "a minute or more" ([Google 2025](https://research.google/blog/generative-ui-a-rich-custom-visual-interactive-user-experience-for-any-prompt/)); it costs a click and a change of place |

Two practice sources, both weak as evidence. Google's raters "overwhelmingly preferred" generated pages to the usual Markdown reply when speed was ignored, though the pages were worse than ones made by people. An Anthropic engineer reports he stops reading a Markdown file past about 100 lines and now asks for HTML pages for plans, comparisons, reviews and explainers. Both report what people like, not what they understood.

### A diagram

| Guideline | Size a reader can take | Tied to |
|---|---|---|
| Use it when the content is about how things connect: parts that call each other, a flow that branches or loops, where something sits | | Larkin and Simon: a diagram wins when it puts side by side what is used together, so the reader finds and infers by looking. The same information as text has to be searched and worked out. The title says "(sometimes)": only when drawn to do this |
| Use it first for someone new to the thing | | Words plus pictures against words alone: d = 1.35. Naming the parts before explaining how they work together: 10 of 10 tests (d = 0.78), but "may not apply to high prior knowledge learners" |
| Keep it small | About 5 to 8 boxes, about 10 arrows, labels of about 4 words. One diagram answers one question | Performance fell as the number of elements in a diagram grew, and a poor layout hurt more in bigger diagrams: the 2014 study's claim from 78 participants, which the 2016 study of 156 says it confirmed ([Störrle 2014](https://orbit.dtu.dk/en/publications/on-the-impact-of-layout-quality-to-understanding-uml-diagrams/), [2016](https://orbit.dtu.dk/en/publications/diagram-size-vs-layout-flaws-understanding-quality-factors-of-uml/); abstracts read, not the papers). About 4 things held in mind ([Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/)). ai_sloth's own picture check already uses 3 to 8 boxes |
| Bigger than that: split into two diagrams, or an overview diagram plus a table of the parts | | Box-and-arrow drawings suit small, sparse networks (about 20 nodes or fewer; [Ghoniem 2004](https://dblp1.uni-trier.de/rec/conf/infovis/GhoniemFC04.html), summary). Finding a path gets hard past about 50 nodes when dense ([Yoghourdjian 2020](https://arxiv.org/pdf/2008.07944)). These are far above 8: the 8 is for a glance, not the edge of what eyes can do |
| Plain boxes and arrows with words. No symbols that need training (class, entity or sequence notation) unless the user uses them | | Reading a graphical notation is a learned skill; its readers are closer to readers of a text than to viewers of a picture ([Petre 1995](https://doi.org/10.1145/203241.203251), summary) |
| Labels on the diagram, not in a list beside it. The caption's first line says what to see, and does not repeat the steps | Caption of 1 to 2 lines | Words next to the picture (d = 0.82). Cutting extra material: 18 of 19 tests (d = 0.86) |
| Not for: a straight list of steps, looking up values, fewer than 3 boxes | | Vessey: a spatial form for a look-up task makes the reader translate. ai_sloth's picture check says the same: "say this in a sentence instead" |
| Movement only when the order or the rate is the lesson, in steps the reader controls | | `charts-and-animation.md` in this folder ([Tversky 2002](https://hci.stanford.edu/courses/cs448b/papers/Tversky_AnimationFacilitate_IJHCS02.pdf)) |

### A table

| Guideline | Size a reader can take | Tied to |
|---|---|---|
| Use it when three or more things share two or more details, or the reader will look up or compare values | | Vessey: tables fit tasks about single values; matching form to task was the main driver of performance, more than the reader's skill. About 80% against 70% understood in one registered trial (fact box) |
| Keep it in view | About 8 rows, about 5 columns, about 12 words a cell. More rows go in a fold or a page | `reading-budget.md`: every reply picked in the blind test had a table of 3 to 8 rows; the one with 22 rows lost. No experiment gives these numbers (section 5) |
| Most important row first | | A defect in the last file reviewed had 64% lower odds of being found than in the first ([Fregnan 2022](https://arxiv.org/abs/2208.04259)) |
| A status is an icon and a word | | Meaning by colour or sign alone fails some readers (WCAG 1.4.1) |
| Not for: a chain of causes or a sequence (a table hides the "because"), one item, cells that need sentences | | Vessey; Larkin and Simon |

### Bullets and numbered lists

| Guideline | Size | Tied to |
|---|---|---|
| Numbered list for steps in order. Bullets for separate items of the same kind | About 3 to 5 items, each a line or two | Bullets improved recall of the listed items, less so when the items were of mixed kinds, and lowered recall of the text around the list (five studies; [Information Design Journal](https://benjamins.com/catalog/idj.21.2.06jan), summary) |
| A long bullet gets its first words in bold | | "When the content presented in each bullet point is lengthy, it can still result in an undesirable wall of text" (NN/g 2023) |
| Not for reasoning. Sentences joined by "because", "so" and "but" stay as 2 to 3 sentences | | Weak: no good experiment found (section 5) |

### Formatted text (bold, headings)

| Guideline | Size | Tied to |
|---|---|---|
| Bold only the words that carry the answer | Well under a third of the text | NN/g 2023: "Do not bold just to strengthen your tone, as it can slow down scanning"; highlighted text "no more than 30%". Mayer: signals work "when … used sparingly" |
| Headings only when the reply is longer than a screen or has three or more parts; a heading says the result | | Signalling (above). Scannable text tested 47% more usable, concise text 58% ([Morkes and Nielsen 1997](https://www.nngroup.com/articles/concise-scannable-and-objective-how-to-write-for-the-web/)) |

### Plain text

| Guideline | Size | Tied to |
|---|---|---|
| The right form for one fact, a yes or no, or one cause and its effect | 1 to 3 sentences, answer first, about 25 words a sentence | NN/g 2025, a participant on a chatbot's answer: "That's a lot of info for just yes or no." Participants wanted "the answer right away" |
| Judge it by whether the reader can use it | | The plain-language standard ([ISO 24495-1:2023](https://www.iso.org/standard/78907.html)): readers get what they need, can find it, understand it and use it. It measures success by use, not by readability formulas. Experts prefer plain text too ([NN/g](https://www.nngroup.com/articles/plain-language-experts/)) |

### What makes text slop, in any form

| Sign | What the evidence says | Strength |
|---|---|---|
| Longer than the question | 77% of ChatGPT answers to programming questions were verbose ([Kabir 2024](https://arxiv.org/abs/2308.02312)). Product chatbots gave long answers to yes-or-no questions (NN/g 2025) | Medium |
| Filler: restating the question, an opening that says nothing, a closing summary of what was just said | Removing extra material helped in 18 of 19 tests (d = 0.86); 58 studies with over 7,500 students found interesting but unneeded detail lowers learning ([Sundararajan and Adesope 2020](https://news.wsu.edu/2020/03/19/seductive-details-inhibit-learning/)) | Strong in lessons; medium carried to chat |
| Little in it for its length; off the point; the wrong tone | These three best predicted when experts called a text slop ([Shaib 2025](https://arxiv.org/abs/2509.19163)) | Medium: one preprint |
| Terms not explained | NN/g 2025: "all those technical terms go over their heads". In this project, 16 of the 45 moments the user was lost (`evidence-confusion.md`) | Medium; strong for this user |
| Hedging everything, or nothing | Hedging is not slop when it is true and specific. "I'm not sure, but…" made people rely less on wrong answers and answer more accurately (404 people; [Kim 2024](https://arxiv.org/abs/2405.00623)). Models seldom hedge even when wrong ([Zhou 2024](https://arxiv.org/abs/2401.06730)). So: say once, on the claim it belongs to, what was not checked | Medium: one experiment, medical questions |
| Format as decoration: bold everywhere, headings on a three-line reply, a table for one item | Slows scanning (NN/g 2023); signals work only when sparing (Mayer) | Medium (guidance) |

## 3. The user's ladder: where it holds, where to adjust

**Holds**

| Part of the ladder | Why it holds |
|---|---|
| "When confusing and too much is going on": a page or a diagram first | Picture plus words for a newcomer (d = 1.35); parts the reader steps through (d = 0.67); names of the parts before the flow (d = 0.78). People who got the topic or a picture before a hard passage understood and recalled more; given after, it did not help (Bransford and Johnson 1972, summary) |
| The general picture first: an example, a diagram | Same findings. Worked examples have a medium effect on learning across school and university studies ([Barbieri 2023](https://link.springer.com/content/pdf/10.1007/s10648-023-09745-1.pdf)) |
| Tables above prose | For comparing and looking up (Vessey; fact-box trial; the blind test) |
| Formatted text above a wall of text | Morkes and Nielsen 1997; NN/g 2023 and 2025 |

**Adjust**

| What to change | Why |
|---|---|
| Make it a chooser, not a ranking | Form matched to task was the main driver of performance (Vessey and Galletta 1991). A diagram is worth more than words only "sometimes" (Larkin and Simon) |
| The top of the ladder is for what is new to the reader | Help that lifts a newcomer slows someone who knows the thing: across 5,924 participants, assistance helped novices more than withholding it helped experts (Tetzlaff 2025, summary; first described by Kalyuga 2003). In chat: the first explanation of a thing gets the picture; the fifth message about it does not |
| Size beats rank | A diagram of 20 boxes is worse than a table of 6 rows (Störrle; Ghoniem) |
| Plain text is not the bottom, and not slop | Slop is about how much is in the text and whether it is on the point, not its form (Shaib 2025). One fact is best as one sentence |
| A page is not "a bigger reply" | It costs making time and a click. Use it for what is long or returned to; the answer stays in the chat |
| Add the missing forms | A **real example** sits beside the diagram as "the general picture". A **chart** when the shape of numbers is the point. A **checklist or status line** for where things stand. A **question card** for a decision |
| It is not a personal style | "Visual people" are not supported: people state preferences, but teaching to the preferred form has "virtually no evidence" ([Pashler 2008](https://pubmed.ncbi.nlm.nih.gov/26162104/)). The ladder works for everyone only where the content fits the form |
| Liking a form is not understanding it | Google's study and the blind test measure which reply people pick. In Vessey and Galletta's study people preferred tables to graphs, while what drove their results was whether the form matched the task. And a polished answer hides errors: readers missed wrong ChatGPT answers 39% of the time (Kabir 2024). So proof and "not checked" stay in view in every form |

## 4. What the agent's rules miss or contradict

File: `skill/roles/solo.md`, by line. Proposed text is a guideline with its purpose, in the spirit of `skill/app/instructions.md` section 9 ("Don't invent caps … Say the purpose instead").

| Lines | What it says | Finding | Proposed text |
|---|---|---|---|
| 30 | "Format order: diagram … > table > bullets and lists > formatted text > plain text." | Contradicts the evidence: a fixed order, where the studies say match the form to the task. It also leaves out the page, the chart, the example, sizes, and the cases where plain text is right. The shared guide `skill/roles/writing.md` (habit 3) already says "Use a table, heading or list only when the content has that shape", but the solo session does not get that guide (`group.sh` line 281) | See "Proposed rule 5" below |
| 31 | "The user goes straight to a table: when one carries the content, let it carry it, with little prose around it." | Holds. Misses when a table fits and how big | "A table fits three or more things with the same details. Keep about 8 rows and 5 columns in view, most important first; the rest goes in a fold or a document." |
| 27 to 29 | "When they have no idea what is happening, give the general picture first (an example or a diagram), then the detail." | Holds, strongly. Misses the other half: for a reader who knows the thing, the picture is extra | Add: "Once they use the thing's name themselves, skip the picture and answer." |
| 30 | "a Mermaid block or send_diagram" | No word on size or symbols. A Mermaid diagram is checked only for its type and 8,000 characters, so a 30-box diagram goes through | "A diagram is about 8 boxes, plain boxes and arrows with words on them, and answers one question. Bigger: split it." |
| 35 to 39 | "anything longer goes in a fold … or is offered in one line" | Misses the page. The card never says when to write a document, though the tool exists (write_report, listed in `skill/roles/activity.md` line 42) | "Longer than a screen, several parts, or something they will come back to: write it as a document (write_report) with a heading per part, and send the answer and its `doc:<slug>` link." |
| 38 | "No paragraph over three lines: break it, and **bold** the words that carry it." | Holds for scanning. Two risks: bold spreads until nothing stands out, and "break it" turns reasoning into bullets that lose the "because" | "Bold only the few words that carry the answer. Keep reasoning (because, so, but) as two or three sentences; use bullets for separate items." |
| 32 to 34 | "Only words the user used, or words you explain in the same message." | Holds. One addition from the research | "When a diagram or flow needs new names, say what each part is before showing how they connect." |
| 38 to 39 | "what was not checked go in a fold … titled **Scope**" | Already raised in `reading-budget.md`. This research adds the reason: the stated doubt is what stops a reader trusting a wrong answer (Kim 2024), so it has to be seen | "What was not checked stays in view, one line. Where the facts came from can go in the Scope fold." |
| Nowhere | | Missing: a chart for the shape of numbers (send_message `chart` exists); a checklist for status (`- [x]` is drawn); no line against decoration | "A trend or a big gap: a chart. What is done and not done: a checklist. No form used for looks: no table for one item, no headings on a short reply." |

**Proposed rule 5** (replaces lines 30 to 31):

```
5. **Pick the form by what the user has to do with it**, not by a fixed order.
   - New to them, or they say they are lost: one real example or a small diagram first, then the detail.
   - Things to compare or look up (three or more with the same details): a table, most important row first.
   - Steps in a straight line: a numbered list. A flow that branches or loops, or parts that call each
     other: a diagram (a Mermaid block or send_diagram).
   - One fact, a yes or no, a cause: one to three plain sentences. Don't dress it up.
   - Longer than a screen, several parts, or something they will come back to: a document
     (write_report), with the answer and its doc:<slug> link in the chat.
   Keep each one small enough for a glance: a diagram of about 8 boxes, a table of about 8 rows and
   5 columns. Bigger: split it or move it to a document. The user goes straight to a table: when one
   carries the content, let it carry it, with little prose around it.
```

Not checked: whether the solo session also receives `skill/app/instructions.md`. Its line 36 ("Draw a diagram … when the user asks, or when a flow is easier seen than read") agrees with the evidence and is narrower than solo.md line 30.

## 5. Weak or disputed evidence

| Claim | Status |
|---|---|
| Mayer's effect sizes | Medians from his own lab: short lessons, students, tests straight after. Independent meta-analyses find smaller effects (signalling d = 0.38; segmenting "small to medium"). Applying them to a chat reply read by a working developer is by analogy |
| Cognitive load theory as the explanation | Disputed. Its three kinds of load cannot be measured apart, and one of them is argued over ([de Jong 2010](https://ris.utwente.nl/ws/files/6597420/Jong10cognitive.pdf)). This file leans on the measured effects (examples, words beside pictures, parts), not on the theory |
| Dual coding ("words and pictures are stored twice") | Not researched in this session. The claim here rests on Mayer's tested words-plus-pictures result |
| "Visual learners" | Not supported (Pashler 2008) |
| "About 8 boxes" in a diagram | No experiment gives this number. A notation design rule says 7 ± 2 elements ([Moody 2009](https://ieeexplore.ieee.org/document/5353439), from a secondary summary; paper not opened). Network studies show trouble only at 20 to 50 nodes and more. The 8 is the memory limit of about 4, ai_sloth's existing check, and a margin |
| Table rows, columns and cell words | No experiment found. The numbers come from the blind test (one reader) and the memory limit. Later tests of Vessey's theory are described as "often … inconclusive and conflicting"; no meta-analysis found |
| Diagram against text for programmers | Mixed. Flowcharts were faster and more accurate than pseudocode for conditions (Scanlan 1989, from a review's summary), but a review concludes they win "for certain tasks but not for the entire programming process". With diagram documentation, professional developers' changes were 54% more often functionally correct, most on the first task, at some cost in upkeep ([Dzidek 2008](https://pure.ul.ie/en/publications/a-realistic-empirical-evaluation-of-the-costs-and-benefits-of-uml/)); other studies disagree |
| Concrete example first | Disputed in one well-known case: a 2008 study in Science found abstract examples taught better; later work found the gap vanished with better concrete examples ([Trninic 2020](https://escholarship.org/uc/item/7w94f25g)). "Start concrete, then state the general rule" ([Fyfe 2014](https://scholarworks.iu.edu/dspace/items/f1ea5994-0d9f-4215-abec-152a03149277/full)) is a theory with supporting studies; no meta-analysis found |
| Bullets against prose | Thin: one set of five studies, read from a summary. No study found of bullets against connected reasoning |
| "A chart makes a claim more believable" | Failed to replicate: four replications, 623 people, found the chart no more persuasive, and a very small gain in understanding ([Dragicevic and Jansen 2018](https://hal.sorbonne-universite.fr/hal-01580259)). Not used here |
| A page against an inline reply | No controlled study of understanding found. Google's result is preference, speed ignored. The Anthropic post is one practitioner who calls himself "far on the HTML maximalist side" and names no case where Markdown is better |
| NN/g studies | Qualitative usability studies; the articles do not report how many participants |
| What makes slop | One preprint; its annotators agreed least on the two signs that matter most here (how much is in the text, and relevance) |
| Hedging | One experiment, medical questions, a made-up search engine |
| The blind test | 5 pairs, 4 decided, one reader (see `reading-budget.md`) |
| Sources read as summaries | Marked "(summary)": the search result was read, the paper was not opened. Bransford and Johnson, Ghoniem, Petre, Scanlan, Tetzlaff, Alpizar, the bullet studies. The Bransford and Johnson link is the paper's DOI as recalled, and the bullet-studies link is the search's most likely page; neither was opened. Mayer's numbers were read from the chapter's own text |

## 6. What the ai_sloth chat can draw today

Read only, by reading the code in the cleanup worktree (commit 40a621c plus uncommitted changes). Nothing was run.

| Form | Available? | How the agent produces it | Limits found in the code |
|---|---|---|---|
| HTML page | **Not to the agent.** The window shows a task document whose file ends in `.html`, in a frame where nothing runs (`desktop/renderer/pad.js` line 186, `taskdocs.js` line 245). Only the user can create one (New document, kind HTML: `taskdocs.js` line 117) | The agent's tools (add_doc, write_report) end in `task_docs.py add`, which names the file from the title with no ending (line 313), so it is always Markdown | No scripts in the frame: no sliders, no stepped animation, no Mermaid inside the HTML. Not checked: how inline SVG and CSS look there |
| Page as a Markdown document | Yes | write_report (a report or plan) or add_doc; `doc:<slug>` in the message becomes a link that opens it | 200,000 characters. Tables, folds and Mermaid blocks are drawn; the user can comment line by line; a report's text passes the readability checks (`group.sh` lines 1087 to 1101) |
| Diagram (Mermaid) | Yes, two ways | A ` ```mermaid ` block in send_message text (`md.js` line 82), or send_diagram with a caption (`window.py` line 96) | The usual Mermaid types (flowchart, state, class, entity, sequence, gantt, pie, journey, mindmap, timeline), 8,000 characters, **no check on the number of boxes** (`window.py` lines 25 to 29). Flowchart, state, class and entity diagrams can open as a whiteboard (`figure.js` line 135) |
| Diagram (checked picture) | Yes | send_message's `chart` field with a picture of type "flow" (`window.py` lines 86 to 93) | 3 to 8 boxes, 2 to 10 arrows, labels of 4 words (`desktop/viz.py` lines 178 to 215) |
| Chart | Yes | send_message's `chart` field: bars or a line, tagged measured, inferred or illustrative | `desktop/viz.py` lines 74 on |
| Screenshot | Partly | `group.sh note … --image <file>`, up to 4 (`group.sh` lines 701 to 709). send_message has no picture field, and solo.md names only send_message | png, jpg, gif, webp; 10 MB each |
| Table | Yes | A Markdown table in the message (`md.js` lines 53 to 60) | Scrolls sideways; number columns line up right; a cell saying Passed, Failed, Waiting, Blocked, Done or Skipped becomes a status badge. No check on rows or columns for chat |
| Checklist | Yes | `- [x]` and `- [ ]` (`md.js` lines 42, 62 to 65) | |
| Fold | Yes | `+++ <title>`, the detail, `+++` (`md.js` lines 73 to 78; `components/chat.js` lines 183 to 188) | Closed by default. A fold inside a fold is allowed; one left open runs to the end |
| Formatted text | Yes | Headings, bold, numbered and bulleted lists, quotes, code blocks, links | Indented (nested) list items are drawn as one flat list (`md.js` lines 40, 88 to 93) |
| Question card | Yes | send_message's `ask` | 2 to 6 choices of 1 to 12 words |
| Animation, anything the reader can move | No | | The picture check keeps "steps", "before" and "after" for later (`desktop/viz.py`, LATER) |

So the ladder's top step, the HTML page, is the one the agent cannot produce today; a Markdown document with a diagram and a table per section is the nearest thing. Every other step is available.

## Sources read first (not redone)

- `reading-budget.md`, `research-alignment.md`, `evidence-confusion.md` (this folder), and the 14 Dec direction and reply rules (since replaced by `GOALS.md`)
- `readability.md`, `visualization.md`, `charts-and-animation.md` (copied into this folder unchanged from `~/.claude/readable/research/`; written for Linear, Slack and HTML pages, not chat)
- `skill/roles/solo.md`, `skill/roles/writing.md`, `skill/app/instructions.md`
