# Versions and stages

## The version

ai_sloth has one version, written as `major.minor.patch`, with a stage after it until it is a full release:

| Form | Example | Meaning |
|---|---|---|
| `x.y.z-alpha.n` | `0.1.0-alpha.1` | Alpha: works on the author's machine. Anything may still change |
| `x.y.z-beta.n` | `0.1.0-beta.1` | Beta: installs and runs on a second machine, and the real-session checks pass. Only fixes go in |
| `x.y.z` | `0.1.0` | Release: a beta that ran for a week without a new fault |

| Number | Goes up when |
|---|---|
| major | Something a user relies on stops working the old way (a command, a file's layout) |
| minor | Something new is added |
| patch | Only faults are fixed |
| the `n` after alpha or beta | Each new alpha or beta of the same version |

## Where it is kept

One place: `"version"` in `desktop/package.json`. `ai_sloth version` prints it.

The AppImage is built with `cd desktop && npm run appimage`, after `desktop/build-python.sh`: it carries the window, the
engine and that Python, and lands in `desktop/dist/ai_sloth-<version>.AppImage`. It needs FUSE 2 (`libfuse2t64` on
Ubuntu 24.04); without it, run it with `APPIMAGE_EXTRACT_AND_RUN=1`.

## Making a version

1. Run every test: `cd desktop && npm test`, then `bash skill/scripts/test_app.sh`. All must pass.
2. Set the new version in `desktop/package.json`.
3. Add its entry at the top of `CHANGELOG.md`: the date and what changed, in words a user understands.
4. Commit both with the message `Version <version>`.
5. Tag that commit `v<version>` and push the commit and the tag.

## Moving a stage on

| From | To | What must be true |
|---|---|---|
| alpha | beta | ai_sloth installs and starts on a machine that never had it (with the README's steps until an AppImage is built), a real task runs end to end there, and the checks in `CHANGELOG.md`'s "Known limits" that block others are gone or written down |
| beta | release | A week of use with no new fault, and every fault found in beta fixed or listed |

## Commit messages

One short line saying what changed for the user, then a blank line and the why. A commit that makes a version says
`Version <version>` and nothing else on its first line.
