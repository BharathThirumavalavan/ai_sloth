# Session rules

Rules that bind every session of every task. Sessions do not read your own Claude Code instructions
(~/.claude/CLAUDE.md), so these take their place: each session gets this notepad in full in its prompt.

- Commits and pull requests carry no attribution, ever: no `Co-Authored-By` line, no "Generated with Claude Code" footer,
  and no other Claude or AI attribution in a commit message, a pull request description or a comment.
- Never read, print, grep, copy into text or edit an environment file (`.env`, `.env.*`; `.env.example` is fine), anything
  in a `credentials/` folder, or the global token vault (`~/.local/share/claude-vault`).
- Use a token only by loading it inside the one command that needs it: `source <file> && curl -H "Authorization: Bearer $NAME" ...`.
  Never echo a token, never put one in a post, report, commit or log, and never ask the user to paste one into the chat.
- When a guard refuses a command you need, tell the user; never work around it.
