# ai_sloth

ai_sloth runs Claude Code sessions for one task in a folder you choose, and gives you an Electron window for chat,
approval cards, Docs, files, source control and secrets. A task starts with no session. The + in Sessions starts one
of a type: Normal, Brainstorm, Research, Root cause, Plan, Build, Test, Review or Write-up. You talk to each session
directly, and a session's handoff can start the next one.

The chat is the heart of ai_sloth: you and each session agree there on what is being done and why. Every other part
of the window is there to help that conversation.

```sh
. ./dev.sh
cd <the folder that holds your code> && "$AI_SLOTH_BIN" start .
```

The working folder and its Git repositories stay yours. ai_sloth keeps the task's records in a task folder of its own.

## Documentation

- [Goals](GOALS.md): what ai_sloth is for, and the chat, prompt, design and code rules every choice is checked against.
- [Architecture](docs/ARCHITECTURE.md): how chat, sessions, the window and source control fit together.
- [Storage and record formats](docs/STORAGE.md): where task data lives and the record shapes.
- [Desktop development](desktop/README.md): Electron modules, commands and tests.
- [Backend guide](docs/BACKEND.md) and [Releasing](docs/RELEASING.md).
- [Role cards](skill/roles/) and [session types](skill/steps/): what each session is told at start.

## Local development

Build the bundled Python once, install the desktop packages, then source the development environment:

```sh
desktop/build-python.sh
cd desktop && npm install && cd ..
. ./dev.sh
"$AI_SLOTH_BIN" help
```

See [desktop/README.md](desktop/README.md) for test commands. Version history is in [CHANGELOG.md](CHANGELOG.md).
