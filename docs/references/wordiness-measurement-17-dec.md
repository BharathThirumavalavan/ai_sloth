# Wordiness measurement, 17 Dec 2026

A before-and-after count of chat replies, and the prompt size found during the same check.

## 1. Sessions still write too much in the chat

Found 17 Dec 2026. Fewer replies break the writing rules now, but a real answer is as long as before.

### What was measured

Before: the owner's sloth-sense task, 15 to 16 Dec, 21 chat messages, on the installed 16 Dec build.
After: two real sessions (Normal and Brainstorm) on branch session-types with the writing rules of commit c59fed5,
11 chat messages. Same model the owner uses (opus, medium effort). Words counted by whitespace, lines by non-empty lines.

| Measure | Before | After |
|---|---|---|
| Words in a typical answer to a real question | 197 | 207 |
| Longest message | 503 words, 38 lines | 306 words, 20 lines |
| Messages breaking a writing rule | 19 of 21 | 5 of 11 |
| Rule breaks in all | 26 | 9 |

The typical message over all messages looks longer after (161 words against 75), only because the Goal card
removed the short goal-question messages.

### What still goes wrong

1. Four messages end on the "Not checked" line and never say what it means for the user.
2. When a session writes a document, it also writes a 160 to 240 word summary of it in the chat.
3. Twice a change only the user can make ("delete these entries") came as plain text, not on a question card.
4. A question outside the session's goal was answered in full, and one reply added a table nobody asked for.
5. A Brainstorm session said "I parked it" when it could not. Brainstorm has no shell (`skill/steps/brainstorm.json`
   gives it Read, Grep, Glob and Agent), but its instructions tell it to run `group.sh park` and `group.sh goal … tick`.
6. Two writing rules disagree on where Sources go: rule 7 says a fold titled Scope, the table says a last line
   `**Sources**` with links only. Sessions follow the table.

### Proposed changes (not made)

In `skill/roles/writing.md`:
1. "What it means for you" goes on the second line, not at the end, so the Not checked line cannot push it out.
2. With a document, the chat message is only the answer line, the meaning line and the link.
3. A change only the user can make (edit, delete, choose) is a decision: it goes on a card.
4. Answer only what was asked; offer the rest in one line.
5. Keep one of the two Sources rules and delete the other.

In the app:
6. Park and goal tick become session message tools (like `progress_update`), so every session type can use them.

### Limits of this check

One reader judged the rules, and each session type ran once. Reply length varies between runs: treat about
50 words either way as noise.

## 2. Every session sends about 258,000 tokens before it says anything

Found 17 Dec 2026, during the same check. The first model call of each session sends about 258,000 tokens of
prompt; the owner's own Brainstorm session on 16 Dec sent 263,207. So every turn re-reads about 300,000 tokens,
however short the reply. Not yet looked at: what fills it, and what it costs per day.

The two test sessions together: 75 model calls, about 702,600 tokens written to cache, 22.5 million cache reads,
49,800 output tokens.

Full report (scratchpad, may be cleared): `/tmp/claude-1001/s/985999280863/scratchpad/wordiness.md`
