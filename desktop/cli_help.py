USAGE = r"""ai_sloth: a task in the folder you name, and the desktop window where you start its sessions and talk to them.
Each session has a type (Plan, Build, Review ...) and its own chat; you start one from + in the window's Sessions.

  ai_sloth start [id | --name <text>] [folder] [--preset <name>]
                                 make the task for the folder and open the window. No folder: the one you are in.
                                 Example: ai_sloth start abc-123
                                 A task already there: the window opens on it, and its stopped sessions come back.
                                 --name: always a new task with that name, any text; its id is made from it.
                                 The preset says which outside tools its sessions may use.
                                 No id, name or preset: the same as ai_sloth [folder]
  ai_sloth [folder]              open the folder's start page: its files, its tasks and a message box. No task is
                                 made until you send a message:  ai_sloth .   ai_sloth ~/work/abc-123
  ai_sloth --inspect [folder]    open the window to review it: ctrl+shift+i freezes the screen; point at a part or draw on
                                 it, and say what should change. Submit review saves one report
  ai_sloth --inspect list [--all]   your open notes, each with its place and its picture (--all: the done ones too)
  ai_sloth --inspect done <n> ...   mark notes as fixed
  ai_sloth --inspect tour [file] [part ...]   watch changes part by part and answer Right or Wrong; saves a report
                                 (a source copy only; desktop/inspector/README.md says how to write one)
  ai_sloth ls                    every task: its sessions' state and its folder
  ai_sloth status [id]           one task: each session's type, model, state and Claude session id
  ai_sloth open [id]             open the window again (quitting the app stops the sessions; start resumes them)
  ai_sloth stop [id]             stop the task's sessions; each keeps its history, and everything else is kept
  ai_sloth resume [id] [session] bring stopped sessions (or only that one) back, each with its history, and open the window
  ai_sloth restart [id] [session]   stop and start one session (by its name: chat1, chat2 ...) or all, with history
  ai_sloth logs <id> <session>   print a session's screen and history
  ai_sloth attach <id> <session> put this terminal on a session (ctrl+\ detaches)
  ai_sloth secrets [id]          the names of the task's saved secrets, never the values (add them in the window)
  ai_sloth secret add NAME [--shared]   save a secret for the task of this folder (--shared: for every task): you
                                 paste it hidden. Sessions use it with their use_secret tool and never see the value
  ai_sloth secret list           the names this task can use;  ai_sloth secret rm NAME [--shared]  delete one (asks first)
  ai_sloth env-add <id> [NAME]   save a token or setting for the task: you paste it hidden (NAME=value also works,
                                 but stays in your shell history). -g instead of <id>: saved for every task
  ai_sloth env-list <id> | -g    the names saved for the task (and for every task), never the values
  ai_sloth env-pull <id> [NAME]  copy one saved for every task into the task's own
  ai_sloth env-rm <id> NAME | -g NAME   delete one (asks first)
  ai_sloth rm [id]               stop the sessions and delete the task's notes, plan and secrets. Your folder and
                                 its repositories are not touched.
  ai_sloth preset                every preset and its connections; * marks the one new tasks start with
  ai_sloth preset show [name]    one preset in full: its connections
  ai_sloth preset save <name> [id]   keep a preset under that name: the one task <id> runs with, or (no id) a copy
                                 of the default one, ready for you to edit
  ai_sloth preset rm <name>      delete a preset you saved
  ai_sloth preset install <folder>   add a preset folder (preset.json, sections/); asks before replacing one
  ai_sloth settings              where the settings file is, and what it may hold
  ai_sloth version               the version of this copy
  ai_sloth help                  this text

No id: the task of the folder you are in. An id may be any short name (an issue key such as abc-123 works; nothing
is changed in the issue). Secrets are saved in the window or with secret add, kept in the desktop keyring, and used by
a task's sessions only through their use_secret tool, which masks every value in what it hands back. Each session runs in a terminal kept by the app; quitting the app stops them, and the next start
brings each back with its history."""

SETTINGS_HELP = """Settings file: {file}

  "preset"         the preset a new task starts with: default or a name you saved (default default)
  "presets"        your own presets, by name. Each may hold:
                     "connections"  the MCP servers its sessions may use: {{"tools": ["sentry"]}}
  "permissions"    what a task may be asked to approve, per kind of card (implement, commit, push, pull-request,
                   pull-request-edit): ask (default) | ask-each-time (never "Approve always") | deny (no such card)

One task's own changes go under "overrides" in <task id>.json in its notes folder (ai_sloth status <id> names it):
"permissions" may be set there. A task keeps the preset it started with.

Now:
{presets}"""
