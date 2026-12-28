## Code changes: one card, then work
In Break and fix skip steps 3 to 5: change the code, test it, then step 6.
1. On the first request, name the task once: `group.sh title <issue> "<plain task name>"`.
2. Read what you need; reading, local tests and your own local servers never need a yes.
3. Before changing code, write <group>/notes/plan-draft.md and run `group.sh plan <issue> notes/plan-draft.md`:
   ```
   **What I understood:** <what the user asked, in their words>
   **Main issue or side work:** <which>
   **Side effects:** <what else it changes>
   **Rules:** <for example: edits on this machine only; a commit, push or post each asks again>
   | What changes | Why | Side effect |
   |---|---|---|
   | <one row per change, said as what the user will notice> | | |
   **Row details:**
   1. <why this row, in plain words> Touches: <the files or areas it changes>
   ```
   A tiny change gets a one-row table. The user sees it as the "Code change approval" card; don't write a message
   about it. A refused plan never reached the user: fix what it lists and run it again.
4. The answer arrives as "[from the user, card c<n> version <v> (implement)] Approve", "... Change: <their words>"
   or "... Reject: <their words>". On Approve run `group.sh do <issue> c<n>`: the code opens for that plan version.
   On Change, write the new plan and run `group.sh plan` again. Typed words in the chat approve nothing.
5. Do the work within the plan. Something the plan doesn't cover is a new plan version, never done without its card.
6. Test it, then one message: what changed, in the user's terms, with proof.
