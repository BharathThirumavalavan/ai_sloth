# Learnings

What we learned building ai_sloth, one line each: the lesson, then the evidence. Rules already in
[GOALS.md](../GOALS.md) are not repeated here. The research and measurements are in [references/](references/README.md).

## Chat and replies

- Rule wording cuts rule breaks but not length: breaks 19 of 21 → 5 of 11 messages, a real answer 197 → 207 words (17 Dec).
- Reply wording alone does not fix confusion: blind test new 4, old 3, neither 2; every miss was alignment, not wording (14 Dec).
- Put "what it means for you" on line two: placed last, the Not checked line pushed it out of 4 messages (17 Dec).
- A message with nothing new is not sent: a whole message ending "Nothing new for you" (17 Dec screenshot).
- A yes/no question gets one line: 150 words to ask "is this a test session?" was called "a bunch of nothing" (17 Dec).
- With a document, the chat keeps only the answer and the link: sessions added 160 to 240 word summaries (17 Dec).
- A change only the user can make (edit, delete, choose) goes on a card: twice it came as plain text (17 Dec).
- When two rules disagree, sessions follow the table row, not the prose: the two Sources rules (17 Dec).
- Replies that recovered a lost user were usually shorter than the one that lost them: 30 of 45 recovered (Dec sessions).
- Replies that got a fast answer were 400 to 2,500 characters; 6 confusion moments followed 3,300 to 15,800 (Dec sessions).
- End by saying what happens next and wait for one word ("I'll wait for your go"): 7 of 13 fast-answered replies.
- A picture helps on the first explanation of a thing, not the fifth: help that lifts a newcomer slows someone who knows it (Tetzlaff 2025).
- Folds: at most 3 per reply, no fold inside a fold, the title says what is inside and how many (NN/g, GOV.UK).
- A length control belongs on each reply, not in settings: under 5% of users ever change a setting (Spool 2011).
- A polished answer hides errors: readers missed wrong answers 39% of the time (Kabir 2024), so Not checked stays in view.
- Picking a reply is not understanding it: people prefer tables even where the form does not fit the task (Vessey 1991).
- Chat paragraphs need real gaps, like a terminal: 4 px between them read as one block (14 Dec).

## Tabs and layout

- A file dragged from Files opens as a tab; the code editor's own drop must be off, or it types the path (8 Dec).
- Drop zones are thirds: the left or right third splits, the centre opens a tab in that pane (8 Dec).
- A drop lands in the pane under the mouse; falling back to the focused pane picked the first pane (8 Dec).
- One tab strip shared by every pane makes a drop on its empty space ambiguous (8 Dec).
- Keep the 3-pane limit: the user's problem was the wrong pane being picked, not the limit (8 Dec).
- Many tabs shrink like Chrome and keep the start of the title, never hide it: "1234…" then "12…" (8 Dec).
- Opening a dropped file clears zoom and pair, or the view jumps to another pane (8 Dec, dd7e5a9).
- Before asking the user to pick a layout, show what each new pane holds: "what is this side panel?" (17 Dec).

## Sessions and steps

- A prompt must not tell a session to run a tool its type lacks: Brainstorm said "I parked it" with no shell (17 Dec).
- One prompt, one order of priority: ~64 KB of instructions with several sections each "outranking" the rest (14 Dec).
- Two sessions writing in one chat stack every confusion cause at once: anger, not a question, on sloth-pla-2586 (Dec).
- One approval at the point of intent beats one per action: people approve 93 to 97% of prompts unread (Anthropic).
- Check understanding by result: at a step's end, say what the user can now see or do (RIFTS 2025).
- Requirements spread over many turns cost about 39% of model performance: agree the whole goal first (Laban 2026).
- LLMs make about 77.5% fewer grounding acts than people and assume common ground (Shaikh 2024).

## Reviews

- Put the riskiest file first: a defect in the last file has 64% lower odds of being found (Fregnan 2022).
- One review sitting is about 200 to 400 lines and 60 to 90 minutes (weak: one vendor study, 2006).
- A reply-quality count needs a second reader: one reader judged all rule breaks (17 Dec).

## Building and testing

- Tests must copy the user's real setup: 15 steps passed with a real drag, the user still saw failures with 3 panes (8 Dec).
- When the user says "still broken", get one screen recording before changing code (8 Dec).
- With no ffmpeg, a screen recording plays frame by frame in Electron with `requestVideoFrameCallback` (8 Dec).
- Reply length varies about 50 words between runs of the same session: treat that as noise (17 Dec).
- A before-and-after check must include the cases the user complained about: plain question cards were missed (17 Dec).
- Two real sessions cost about 75 model calls and 22.5 million cache reads: say so before running (17 Dec).
- Real test sessions use a scratch task and scratch config; nothing writes to `~/.config/ai_sloth` (17 Dec).
- Auto mode refuses the folder-trust step while a scratch copy holds pre-approved permissions; move that file aside there (17 Dec).

## Open

- 8 Dec: dragging a file onto tabs was still broken after build dd7e5a9; which part failed was never said, not rechecked since.
- 17 Dec: each session's first model call sends about 258,000 tokens of prompt; what fills it is not looked at yet.

## Sources

Lessons above that cite outside research, with where to read it. The fuller notes are in [references/](references/README.md).

| Cited as | Source |
|---|---|
| Anthropic | [Claude Code auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode): users accept about 93% of permission prompts |
| Fregnan 2022 | [arxiv.org/abs/2208.04259](https://arxiv.org/abs/2208.04259): file order and review attention |
| Kabir 2024 | [arxiv.org/abs/2308.02312](https://arxiv.org/abs/2308.02312): readers miss wrong but polished answers |
| Laban 2026 | [arxiv.org/abs/2505.06120](https://arxiv.org/abs/2505.06120): LLMs lose about 39% when requirements arrive over many turns |
| RIFTS 2025 | [arxiv.org/abs/2503.13975](https://arxiv.org/abs/2503.13975): early grounding failures predict later breakdowns |
| Shaikh 2024 | [arxiv.org/abs/2311.09144](https://arxiv.org/abs/2311.09144): LLMs make about 77.5% fewer grounding acts |
| Spool 2011 | [Do users change their settings?](https://archive.uie.com/brainsparks/2011/09/14/do-users-change-their-settings/) |
| Tetzlaff 2025 | [Educational Psychology Review](https://link.springer.com/article/10.1007/s10648-025-10071-x): the expertise reversal effect |
