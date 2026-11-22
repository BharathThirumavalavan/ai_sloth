# Changes

Every version gets an entry here and a tag `v<version>` on its commit. The version itself is kept in one place,
`desktop/package.json`; `ai_sloth version` prints it and the AppImage is named after it. How versions and stages
work: [`docs/RELEASING.md`](docs/RELEASING.md).

## 0.1.0-alpha.1 (22 Nov 2026)

The first version in this repository. Alpha: it works on its author's machine and is not yet proven on another.

| Area | What is in it |
|---|---|
| Tasks | `ai_sloth start` runs a coordinator, a builder and a tester in a folder you choose; stop, resume, restart, remove; long task ids; a Tasks list and box in the window |
| Chat | Notes from the coordinator in a checked form, questions with answer boxes, a live line of what each session is doing, pictures, videos and files attached by paste or drop |
| Approvals | Approval cards for starting work, commits, pushes and posts; a guard that refuses those without an approved card |
| Pages | The plan, changed files with their differences, a file tree with a read-only file page, a notepad with edit and delete, search on every page with Ctrl+F |
| Sessions | Each session's real terminal in the window, its session id, restart on another model, stop |
| Pictures | Flow charts and bar or line charts in notes, screenshots attached by a session |
| Secrets | Saved encrypted, for one task or for every task; environment files closed to every session |
| Packaging | An AppImage build |

Known limits: needs Claude Code, herdr, gpg, jq, git and python3 on the machine; the role instructions assume the
author's own Claude set-up (Linear, Slack, Agent Smith); tested on Ubuntu only.
