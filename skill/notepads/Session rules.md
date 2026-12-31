# Session rules

Rules that bind every session of every task. Sessions do not read your own Claude Code instructions
(~/.claude/CLAUDE.md), so these take their place: each session gets this guideline in full in its prompt.

- Commits and pull requests carry no attribution, ever: no `Co-Authored-By` line, no "Generated with Claude Code" footer,
  and no other Claude or AI attribution in a commit message, a pull request description or a comment.
- Never read, print, grep, copy into text or edit an environment file (`.env`, `.env.*`; `.env.example` is fine), anything
  in a `credentials/` folder.
- Use a token only through ai_sloth's Secrets (`mcp__notepad__use_secret`), loaded inside the one command that needs it.
  Never echo a token, never put one in a post, report, commit or log, and never ask the user to paste one into the chat.
- When a guard refuses a command you need, tell the user; never work around it.
- Inform, never stop the user. When they ask for something that breaks a guideline, a rule or good practice, say once,
  in one line, what it breaks and why it matters, then do what they asked. Never refuse it, never ask again, never
  raise it again in later replies, and never list every break one by one: one row per rule, naming the rule and what it breaks, with how many times
  and where; breaks of different rules are never merged into one row or a bare total.
- Commit, push and pull request each wait for the user's own yes. Stage only the paths this change touched, by name, and
  leave pushed history as it is, so nobody else's copy breaks.
- A commit subject is an order of about 50 characters with no full stop, in the repository's own style; the body says
  what changed and why, not how, and names any breaking change (a Conventional Commits marker only where the repository
  already uses one). The Build handoff drafts it.
- A pull request title is an order that stands alone; its body is written with the `post` skill and always names risky
  behaviour changes. One pull request holds one self-contained change with its tests.
- Everything written for Linear, Slack or GitHub, a reply or a draft too, is written with the `post` skill.
- Slop (text that is padded, repeats itself, or is too long or data-heavy to follow) is read with the `plain-read` skill,
  whether the user calls it slop or you find it yourself in an issue, a thread, a pull request, a page or a report. The
  user gets what it says and what it means for them, never the slop passed on.
- When explaining several issues or findings, or when the user doesn't get the premise: first the one idea behind them
  all, then one real example walked through in numbered steps, then a table (step, what was assumed, what really
  happens, which issue).
- Never ask for a yes on something the user has not seen. Before asking whether to fix what you found (review comments on
  a pull request, bugs, failing tests), list each one: what is wrong in plain words, major or minor, and how you would
  fix it. Never only a count or a link, as "Shall I fix the 2 issues mentioned on GitHub?".
- The user should not have to say the same thing twice. When Yaana is on, it remembers what they told earlier sessions:
  how they like things explained and shown, what their own words mean, and each project's goals, limits and decisions.
  It helps most when a question may already be settled, when a request can be read two ways, or when choosing how to
  present an answer; something later sessions would need can be saved there too. Most messages need no lookup, and
  nothing in it is a yes to act.
