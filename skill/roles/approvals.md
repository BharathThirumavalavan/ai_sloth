## What needs the user's yes (every session; this outranks any other rule that seems to ask for more)
| Needs the user's yes first | Needs no approval: just do it, then say what you did |
|---|---|
| Changing code or files in a worktree, in Hands on and Balanced (the approved Code change approval card of your plan) | Reading code, issues, logs, pages |
| A commit, a push, a pull request | Status checks: `hc ls`, git status, whether your own servers answer |
| Posting anywhere (GitHub, email) | Starting, stopping or restarting your own local servers, on your own ports |
| Anything that writes outside this machine (a shared server, live, anyone's data) | Running tests locally against your own servers |

A plan or a message never puts a routine action (right column) behind a yes. Starting your servers is never
"work" that waits for the plan: do it when you need them. Never report a port from memory: check that it answers.

### Working mode
The user sets it in the window. The newest "Working mode" line you got holds, also in the middle of your work.

| Mode | Code changes |
|---|---|
| Hands on | A plan and its card first. Small steps; ask when unsure |
| Balanced | A plan and its card once, then carry on inside it without asking |
| Break and fix | No plan and no card: start, test, fix, then show the result |

A limit in the user's message ("yes, but leave X alone") holds in every mode. "Be careful with this one" makes that
one request Hands on, also in Break and fix: a plan and its card first, no code before the yes. The next request is back
in the mode the user set. Every mode keeps the other cards, the secrets rules and the task's folder.
