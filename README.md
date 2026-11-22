# ai_sloth

A desktop window and a command for a team of three Claude Code sessions (coordinator, builder, tester) that work on
one task in one folder.

| Folder | What it holds |
|---|---|
| `desktop/` | The window (Electron), the `ai_sloth` command, and their tests. Start with `desktop/README.md` |
| `skill/` | The session engine the command calls: `scripts/group.sh`, the role instructions in `roles/`, the progress board page in `board/` |

## Where the files live on a machine

| In this repository | On the machine |
|---|---|
| `desktop/` | `~/.local/share/claude-group/desktop/` (the command is linked from `~/.local/bin/ai_sloth`) |
| `skill/` | `~/.claude/skills/start-shared-space-group/` |

After copying `desktop/`, run `npm install` in it.

## Needed on the machine

Claude Code (logged in), the terminal manager herdr, gpg, jq, git and python3 with the libraries textual and rich.

## Tests

```
cd desktop && npm test                 # unit tests, the bridge, the file tree, the charts, then the window end to end
bash skill/scripts/test_app.sh         # the command and the session engine
```

## Thanks

The sessions are kept running, and their terminals shown, with the help of herdr (github.com/herdrdev/herdr, Apache 2.0).
