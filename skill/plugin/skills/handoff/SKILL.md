---
name: handoff
description: Write the handoff at the end of an ai_sloth step, or read and check it at the start of the next step. Shipped with ai_sloth. Use at the start of every step (read and check) and before the step's last approval (write).
---

# Handoff

A step ends by leaving one handoff for the next step: a full file for the next session, and a glance for the user. The headings and glance fields come from `schema/handoff.json`; the app checks them.

## Writing (end of a step)
1. Gather from the task, not from memory: `list` progress, decisions, comments, words and learnings for this step; the files this step changed (the app records them).
2. Fill every section of `schema/handoff.json` `file_sections`, in order. A section with nothing in it says None.
   - Header: task, step, size, flow, date; for each repository its branch and last commit (run `git rev-parse --abbrev-ref HEAD` and `git rev-parse --short HEAD` in it).
   - Agreed: what you and the user agreed in this step, in the user's words.
   - Your words: the user's exact words, quoted. Never shortened, never paraphrased.
   - State: each case, slice or plan item with its address and state; changed items say "Plan said X, I did Y because Z".
   - Decisions: each with its reason; where the user chose against your advice, "You chose X over my advice Y, because Z".
   - Changes: each as `file:<repo>/<path>#L<n>` and what it does.
   - Learnings, Words we use, Linked: addresses, not copies.
   - Not verified: everything claimed but not proved; every check that failed or did not run. Be honest: this is what the user relies on.
   - How to check: commands or clicks that prove State.
   - Next: what the next step does first.
3. No length limit. Write what the next session needs to continue without asking the user again; leave out what it can read from an address.
4. The glance (`glance_fields`) is copied from the file: each field's `from` names its section.
5. Call `handoff_write` with both. It raises the step's last approval; the user's yes ends the step.

## Reading (start of a step)
1. Call `handoff_read`. It returns the previous handoff and the result of the resume check (`schema/handoff.json` `resume_check`).
2. If anything does not match (another branch, another last commit, a changed line missing), tell the user in the chat in plain words before any work, and ask how to go on.
3. Say back to the user in a few plain lines what you are about to do, using their words from the handoff. Then start.
