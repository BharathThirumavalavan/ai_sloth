# ai_sloth

ai_sloth runs Claude Code sessions for one task in a folder you choose, and gives you an Electron window for chat,
steps, approval cards, Docs, files, source control and secrets. You talk to the coordinator; a task can then run in
steps, each step in its own session. A read-only Q&A agent answers side questions on demand.

```sh
. ./dev.sh
cd <the folder that holds your code> && "$AI_SLOTH_BIN" start .
```

The working folder and its Git repositories stay yours. ai_sloth keeps the task's records in a task folder of its own.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how chat, sessions, steps, the window and source control fit together.
- [Storage and record formats](docs/STORAGE.md): where task data lives and the record shapes.
- [Desktop development](desktop/README.md): Electron modules, commands and tests.
- [Backend guide](docs/BACKEND.md) and [Releasing](docs/RELEASING.md).
- [Role cards](skill/roles/) and [step files](skill/steps/): what each session is told at start.

## Local development

Build the bundled Python once, install the desktop packages, then source the development environment:

```sh
desktop/build-python.sh
cd desktop && npm install && cd ..
. ./dev.sh
"$AI_SLOTH_BIN" help
```

See [desktop/README.md](desktop/README.md) for test commands. Version history is in [CHANGELOG.md](CHANGELOG.md).
