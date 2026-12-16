# Proposed direction for ai_sloth (14 Dec)

## The problem (from evidence)
The user can't follow what the AI says and can't see what progress is being made. Root causes found:
- A coordinator session rewrote the user's words into a technical brief for a second session; the brief invented
  topics (APPLY=1, "review watermark") that then appeared as questions to the user.
- Two sessions spoke in one chat; neither was told the user's chosen approval level; each session's instructions
  were ~64 KB with several sections claiming to "outrank" the rest; cards asked about things the user never raised.
- Across 45 real confusion moments (mostly in plain Claude Code too): unexplained names/labels (16), replies that
  start from code (6), answering a different question (5), tool failures / "done" without real proof (5), abstract
  with no example (4), questions the user never raised (3, angriest), too long (3), relayed from another agent (3).
- Blind test of reply wording alone: new 4, old 3, neither 2. The misses were alignment: the agent did not correct
  the user's wrong premise, filled gaps silently instead of asking, buried the answer, used fewer tables.

## The direction
1. **One session per task, talking to the user directly.** The user's exact words reach it. No coordinator, no
   per-step sessions, no handoffs between sessions. Helper agents may read and return evidence but never reword
   what the user wants.
2. **One mode.** Remove the approval slider (Babysit/LGTM/YOLO), the sizes (Speedrun/Quest/Boss fight) and the steps.
3. **Alignment before answering.** If the user's question rests on a wrong idea, say so first and correct it.
   On a new ask or direction, offer "What I understood" + side effects when it helps (not mandatory every reply).
   Gaps inside the user's direction become questions; topics the user never raised are decided quietly and listed
   under "Scope" at the bottom.
4. **Reply shape.** Answer first. Start from what the user did, saw or will see, with a real example from the task.
   When the user has no idea what is happening: general picture first (example, diagram). Format ladder: diagram >
   table > bullets > formatted text > text. No names the user hasn't used unless explained in the same message; no
   pointing back to earlier messages by label. Sources and "not checked" at the bottom under "Scope". Say where
   things stand (done, now, next).
5. **One approval before code changes**, as a card whose title says what it is (e.g. "Code change approval"):
   the changes in easy points (what the user will notice), side effects, then the user's go. Commit, push and posting
   each still need a yes. No cases card, no plan card. Friction is acceptable; verbosity and unclear text are not.
6. **"Done" only with proof**: what ran and what it showed; say plainly when something was not checked on the real thing.
7. **After a change**: plain summary + proof, diff link optional.
8. **Short instructions**: replace the ~64 KB prompt with one page built around points 3-7, plus the hard safety
   lines (one branch, no secrets, nothing outside the task folder).
9. **Chat spacing like a terminal**: real gaps between paragraphs and list items (today 4 px).
10. **Build order**: points 1, 2, 8 first (they remove the source of nonsense), then 5, 9; measure afterwards on real
    tasks by counting "I'm lost / what is this" moments against the current rate.

## What the user said, verbatim, that the direction must satisfy
- "Use … anything … make it easy. … there should be no gap."
- "I don't mind friction if I can understand what is that you're even asking."
- "Check if you're on the same page as the user, that is the fundamental."
- "When I give a direction, don't resolve the gaps" (ask instead).
- "Diagram > Tables > Well formatted text with bullets and list > Formatted text > text."
- "Don't just do what I say, cause I'm lost as you're here as well."
- Earlier must-haves (28 Nov / 11 Dec): easy chat, guardrails, see what agents do, track where a task stands,
  hands on with code, avoid context and decision fatigue, document decisions, reviewability at scale.
