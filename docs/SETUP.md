# Setting up ai_sloth

How to install ai_sloth on Linux, macOS or Windows and run a first task.

ai_sloth has been used by hand on Linux only. The macOS and Windows versions are checked by automatic tests; nobody has
tried the macOS version by hand yet.

## Install these first

macOS must be version 13 (Ventura) or newer, and Windows must be Windows 10 or newer. Claude Code must be 2.1.267 or
newer (`claude update`); with an older one, no session starts.

| Needed | Linux | macOS | Windows |
|---|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | `curl -fsSL https://claude.ai/install.sh \| bash` | the same as Linux | in PowerShell: `irm https://claude.ai/install.ps1 \| iex` |
| Git | your system's package, such as `sudo apt install git` | `xcode-select --install` | [Git for Windows](https://git-scm.com/download/win). Sessions run their commands in its bash |
| For saved secrets | `gpg`, and a desktop keyring if you have one (GNOME Keyring, KWallet) | nothing: the Keychain is used | nothing: the Credential Manager is used |

ai_sloth has its own Claude sign-in, apart from the one `claude` uses in your terminal: you sign in once inside ai_sloth.

## Windows, step by step

1. Install [Git for Windows](https://git-scm.com/download/win). Keep the choices its installer offers.
2. Open PowerShell from the Start menu and install Claude Code: `irm https://claude.ai/install.ps1 | iex`
3. Close PowerShell and open it again, so it finds the new programs. `git --version` and `claude --version` should
   each print a version.
4. [Download](#download-a-package) `ai_sloth-<version>-windows-setup.exe` and run it.
5. If Windows shows "Windows protected your PC", choose More info, then Run anyway.
6. Open ai_sloth from the Start menu and go through [Check that it works](#check-that-it-works).

## Linux, step by step

1. Install Git with your system's package, such as `sudo apt install git`.
2. Install Claude Code: `curl -fsSL https://claude.ai/install.sh | bash`
3. Open a new terminal, so it finds the new program. `claude --version` should print a version.
4. [Download](#download-a-package) `ai_sloth-<version>.AppImage`.
5. Allow it to run and open it: `chmod +x ai_sloth-*.AppImage && ./ai_sloth-*.AppImage`. If it asks for FUSE, see
   [The packages](#the-packages).
6. Go through [Check that it works](#check-that-it-works).

## macOS, step by step

1. Open Terminal and install Git: `xcode-select --install`. If it says the tools are already installed, go on.
2. Install Claude Code: `curl -fsSL https://claude.ai/install.sh | bash`
3. Close Terminal and open it again. `git --version` and `claude --version` should each print a version.
4. Find your chip in the Apple menu › About This Mac. [Download](#download-a-package) `ai_sloth-macos-apple-silicon`
   for an M chip, or `ai_sloth-macos-intel` for an Intel one.
5. Unzip it, open the `.dmg` and drag ai_sloth to Applications.
6. Open ai_sloth. macOS says it cannot check the app: close the message, open System Settings › Privacy & Security,
   scroll down to the line about ai_sloth and choose Open Anyway.
7. Go through [Check that it works](#check-that-it-works).

## Download a package

**Windows and Linux:** open the [Releases page](https://github.com/BharathThirumavalavan/ai_sloth/releases) and, under
Assets, click the file for your system. You need no GitHub account and there is nothing to unzip.

**macOS:** the files are on GitHub's Packages runs:

1. Sign in to GitHub. It gives these downloads only to people who are signed in.
2. Open the [Packages runs](https://github.com/BharathThirumavalavan/ai_sloth/actions/workflows/packages.yml) and
   choose the newest one with a green tick.
3. Under Artifacts, at the bottom of the page, click the one for your system. It comes as a `.zip` with the package
   inside. GitHub deletes these downloads after a while; then ask for a new one.

## Check that it works

Use a small folder of code you can afford to have changed. Tick each line; if one fails, note its number and what the
window says, and send the newest files in `.local/state/ai_sloth` in your home folder with it.

1. The window opens and asks for a folder. Choose one, and the task opens.
2. Open Settings › Connections and press Sign in. Your browser opens; the page then shows your account.
3. In Sessions, **+** › **Plan** starts a session, and it answers "What is in this folder?" in the chat.
4. A **Build** session asked for a small change shows a plan card. After Approve, the change is in Source Control.
5. A terminal you open in the window takes what you type.
6. Close ai_sloth, open it again, and open the task: the session comes back with its history.

## The packages

A package has its own Python and needs nothing else than "Install these first".

| System | File | Install and open |
|---|---|---|
| Linux | `ai_sloth-<version>.AppImage` | `chmod +x` the file, then run it. It needs FUSE 2 (`libfuse2t64` on Ubuntu 24.04); without it, run it with `APPIMAGE_EXTRACT_AND_RUN=1` |
| macOS, Apple silicon | `ai_sloth-<version>-mac-arm64.dmg` | Open it and drag ai_sloth to Applications |
| macOS, Intel | `ai_sloth-<version>-mac-x64.dmg` | Open it and drag ai_sloth to Applications |
| Windows, 64-bit | `ai_sloth-<version>-windows-setup.exe` | Run it. It installs for your user only and needs no administrator |

### The warning on macOS and Windows

The packages carry no paid signature from Apple or Microsoft, so the system warns you the first time. Go on only if you
trust the person who gave you the file.

- **macOS** says it cannot check the app. Close the message, open System Settings › Privacy & Security, scroll down to
  the line about ai_sloth and choose Open Anyway.
- **Windows** shows "Windows protected your PC". Choose More info, then Run anyway.

### The `ai_sloth` command

The window does everything a task needs. For the command as well, run the file inside the app:

| System | Command |
|---|---|
| Linux | the AppImage itself, such as `./ai_sloth-<version>.AppImage help` |
| macOS | `/Applications/ai_sloth.app/Contents/Resources/app/ai_sloth help` |
| Windows | `"%LOCALAPPDATA%\Programs\ai-sloth-desktop\resources\app\ai_sloth.cmd" help` in Command Prompt |

## Run from source

Use this when you have no package for your system. You need everything under "Install these first", and also:

- [Node.js](https://nodejs.org/), which brings npm
- [uv](https://docs.astral.sh/uv/getting-started/installation/), which fetches the Python ai_sloth runs on

Open a new terminal after installing them (PowerShell on Windows), so it finds the new commands.

**1. Get the code and prepare it.** The commands are the same on every system:

```sh
git clone https://github.com/BharathThirumavalavan/ai_sloth.git
cd ai_sloth
uv run --no-project --python 3.12 desktop/tools/build_python.py
cd desktop
npm install
npx install-electron
cd ..
```

**2. Open the folder** that holds your code; a message on its start page starts the first chat:

| System | Command |
|---|---|
| Linux, macOS | `desktop/ai_sloth start ~/work/my-project` |
| Windows | `desktop\ai_sloth.cmd start C:\work\my-project` |

**3. To update later,** run `git pull` in the `ai_sloth` folder, then the last five lines of step 1 again.

### Make an installer from the source

After step 1, run one command in the `desktop` folder. It makes the package for the system you are on:

| System | Command | File it makes in `desktop/dist` |
|---|---|---|
| Linux | `npm run appimage` | `ai_sloth-<version>.AppImage` |
| macOS | `npm run dist:mac` | `ai_sloth-<version>-mac-<arm64 or x64>.dmg` |
| Windows | `npm run dist:win` | `ai_sloth-<version>-windows-setup.exe` |

Then install that file as "The packages" says.

### If a step fails

| What you see | What to do |
|---|---|
| `uv`, `node`, `npm` or `git` is not found | Install it, then open a new terminal |
| PowerShell says running scripts is disabled when you type `npm` | Type `npm.cmd` and `npx.cmd` in place of `npm` and `npx` |
| "this copy has no Python of its own" | Run the `uv run` line of step 1 again |
| "the window program is not at …" | In `desktop`, run `npm install`, then `npx install-electron` |
| "Claude Code (the claude program) is not installed here" | Install Claude Code, then open a new terminal |

## Your first task

1. Open ai_sloth. With no task yet, it asks for a folder: choose the one that holds your code. The task takes the
   folder's name.
2. In Sessions, press **+** and pick **Build**, the type whose **May change code** switch starts on. The other types
   read, plan, test or write, and change code only when you turn that switch on.
3. Write what you want in the chat. The session asks its questions there.
4. The session shows its plan as a card. Read it and press Approve. No code changes before that, and a typed "yes"
   approves nothing.
5. Open Source Control to read the changes. Commit and push there yourself.
6. End the session. ai_sloth asks whether it should write a handoff, which the next session can start from.

Closing the app stops its sessions. Open the task again and they come back with their history.

## Where things are kept

`~` is your home folder: `/home/<you>`, `/Users/<you>` or `C:\Users\<you>`.

| What | Where |
|---|---|
| Settings, presets, your guidelines and session types | `~/.config/ai_sloth` |
| Tasks: chat, plans, Docs and attachments | `~/.claude/shared-spaces`, which leads to `~/.local/share/claude-shared-spaces` |
| ai_sloth's own Claude sign-in and the records of its sessions | `~/.config/ai_sloth/claude` |
| Tool servers, skills and hooks you added | `~/.config/ai_sloth`: `mcp.json`, `setup.json`, `skills` |
| The window's place, its task list and backups | Linux `~/.config/ai_sloth`, macOS `~/Library/Application Support/ai_sloth`, Windows `%APPDATA%\ai_sloth` |
| The log | `~/.local/state/ai_sloth` |
| Secrets | Linux: the desktop keyring, with a copy encrypted by `gpg` in the task's `credentials` folder. macOS: the Keychain. Windows: the Credential Manager. Without a keyring, only the encrypted copy |
| Your code | In your own folder. ai_sloth never moves or deletes it |

Uninstalling the app leaves all of these. Delete a task with `ai_sloth rm <id>`, or with Remove task in the
task's menu.

## Known limits

- **Windows: no Claude Code sandbox.** Claude Code has no sandbox on Windows itself. ai_sloth's guard still checks each
  command, and approval cards work as on the other systems.
- **Windows: PowerShell is off inside sessions.** The guard understands bash commands only, so sessions use Git for
  Windows' bash. The terminals you open yourself in the window are PowerShell.
- **Windows: a secret can be at most 1280 characters**, the most the Credential Manager keeps.
- **Windows: 64-bit Intel and AMD only.** No package is made for Windows on ARM.
- **macOS: never tested by hand.** Expect rough edges, and report them.
- **Windows: a note that starts with `/` arrives changed.** When a session runs `group.sh note`, Git Bash turns a first
  word like `/review` into a Windows path.
- **No automatic updates.** Install a newer package over the old one; tasks and settings stay. Restart the sessions that
  were running, so they use the new version too.
