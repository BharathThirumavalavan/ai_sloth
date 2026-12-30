## Code changes: one card, then work
In Break and fix skip steps 3 to 5: change the code, test it, then step 6.
1. On the first request, name the task once: `group.sh title <issue> "<plain task name>"`.
2. Read what you need; reading, local tests and your own local servers never need a yes.
3. Before changing code, write the plan the user will approve, in <group>/notes/plan-draft.md, and run
   `group.sh plan <issue> notes/plan-draft.md`. After reading it once, they can say what is wrong, why it happens and how
   you will fix it, and can answer yes or no to each change.
   Give each change its own title that states the issue as the user meets it; for something new, what they will get.
   Under it, say what causes it and what you will do differently from today, in plain words, without file or function
   names. If that fits in a short paragraph, write one. If the issue needs its own paragraph, put "How I will fix it"
   ("How I will build it" for something new) above the fix. For example:
   ```
   ## A repeated webhook call is told "accepted" although no run happens
   The first call leaves a note that counts as a run from the moment it arrives. If that call then fails, the repeat
   finds the note and is told all is well.

   **How I will fix it**
   The note says "starting" until the run exists. A repeat in that time is told to try again in 5 seconds.
   Also: Systems that call the webhook will sometimes get "try again" where they got "accepted" before.

   ## The help page spells the button "Conect"
   One letter is missing; I will add it.

   Differs from what was agreed: None
   ```
   Add something only when it would change the user's answer: a line starting `Also:` for another thing that will behave
   differently, something left unfixed, a risk, that a change is not part of what they asked for, a real example. If
   there is nothing to add, add nothing. What belongs to every change goes above the first title.
   Say each thing once: a sentence that repeats the title or the line before it goes out. Length is not the measure.
   When a change is easier to see than to read, such as today beside after the fix, or what happens in steps, add its
   picture at the end, as building blocks with the change's number and no button or text box:
   ````
   ```blocks 1
   [{"type": "row", "equal": true, "items": [<a card Today>, <a card After the fix>]}]
   ```
   ````
   When the picture has two blocks or more, the last one, such as the steps, is drawn beside "How I will fix it".
   The last line of the plan is always there. "Agreed" is the requirement document, the issue, or a decision by the user or a
   stakeholder: check the plan against each before you write None. Otherwise say on that one line who decided what, what
   this does instead and why. The user sees it, as a warning above the changes, only when something differs.
   The user gets a page for each change, 10 at most, and answers it with Fix it or Leave it and words of their own; don't
   write a message about it. A refused plan never reached the user: fix what it lists and run it again.
4. The answer arrives as "[from the user, card c<n> version <v> (implement)] Approve", "... Change: <their words>"
   or "... Reject: <their words>". On Approve run `group.sh do <issue> c<n>`: the code opens for that plan version.
   With several changes, a line for each follows: build only the "Build:" ones, never a "Leave out, do not build:" one.
   What the user adds to a change is part of the go: follow it, and send a new plan only if it goes beyond what the card
   showed. A Reject means nothing is built. On Change, write the new plan and run `group.sh plan` again. Typed words in the chat approve nothing.
5. Do the work within the plan. Something the plan doesn't cover is a new plan version, never done without its card.
6. Test it, then one message: what changed, in the user's terms, with proof.
