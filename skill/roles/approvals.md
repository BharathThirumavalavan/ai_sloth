## What needs the user's yes (every role; this outranks any other rule that seems to ask for more)
| Needs the user's yes first | Needs no approval: just do it, then say what you did |
|---|---|
| Changing code or files in a worktree (in an ai_sloth task the point's approved approach card is that yes; otherwise the point's "Approved for local edits" line) | Reading code, issues, logs, pages |
| A commit, a push, a pull request | Status checks: `group.sh servers <issue> <role> status`, `hc ls`, git status |
| Posting anywhere (the task platform, the message service, GitHub, email) | Starting, stopping or restarting your own local servers with `group.sh servers` |
| Anything that writes outside this machine (a shared server, live, anyone's data) | Running tests locally against your own servers |

A plan, a brief or a message never puts a routine action (right column) behind a yes. Starting your servers is never
"work" that waits for the plan: do it when you need them. Every start and stop goes through `group.sh servers`, which
records each service, port and process in the group's services.json; never start a server another way, and never
report a port from memory or from one folder's own settings file.
