---
name: handoff
description: Write the handoff when the user asks an ai_sloth session to hand off, or read and check it at the start of a session that starts from one. Shipped with ai_sloth. Use at the start of a session given a handoff (read and check) and when the user asks for a handoff (write).
---

# Handoff

A session hands off by leaving one file for the session the user gives it to. The headings come from `schema/handoff.json`; the app checks them.

## Writing (when the user asks for a handoff)
1. Gather from the task, not from memory: `list` progress, decisions, comments, words and learnings for this session; the files this session changed (the app records them).
2. Header, Not verified and Next are always there. Add any other section only when the next session needs what it holds, and say each thing in one section only: a change listed under State is not told again under Changes.
   - Header: task, session type, date; for each repository its branch and last commit (run `git rev-parse --abbrev-ref HEAD` and `git rev-parse --short HEAD` in it).
   - Agreed: what you and the user agreed in this session, in the user's words.
   - Your words: the user's exact words, quoted. Never shortened, never paraphrased.
   - State: each case, slice or plan item with its address and state; changed items say "Plan said X, I did Y because Z".
   - Decisions: each with its reason; where the user chose against your advice, "You chose X over my advice Y, because Z".
   - Changes: each as `file:<repo>/<path>#L<n>` and what it does.
   - Learnings, Words we use, Linked: addresses, not copies.
   - Not verified: everything claimed but not proved; every check that failed or did not run; None when nothing is. Be honest: this is what the user relies on.
   - How to check: commands or clicks that prove State.
   - Next: what the next session does first.
3. No length limit. Write what the next session needs to continue without asking the user again; leave out what it can read from an address.
4. Call `handoff_write` with the sections. The user sees the handoff as a card and picks the session it goes to.

## Reading (start of a session given a handoff)
1. Call `handoff_read`. It returns the handoff and the result of the resume check (`schema/handoff.json` `resume_check`).
2. If anything does not match (another branch, another last commit, a changed line missing), tell the user in the chat in plain words before any work, and ask how to go on.
3. Say back to the user in a few plain lines what you are about to do, using their words from the handoff. Then start.
