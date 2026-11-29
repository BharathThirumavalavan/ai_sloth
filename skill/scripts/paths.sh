# The app's own parts, found from where this file is: <root>/skill/scripts/paths.sh, where <root> is the source
# checkout or the packaged app's resources folder. Never this machine's other installs. Sourced by the app's command
# (desktop/ai_sloth), group.sh, forward-reply.sh and the terminal command (hc). A test may set any of these first.
#   AI_SLOTH_ROOT       <root>
#   AI_SLOTH_DESKTOP    the window's folder: <root>/desktop in a checkout, <root>/app in the packaged app
#   CLAUDE_GROUP_SKILL  the engine: <root>/skill
#   AI_SLOTH_PY         the app's Python: <root>/python (bundled, desktop/build-python.sh), else <root>/.venv
#   HC                  the terminal command the engine uses for every session's terminal (the pty host's, ptyctl.py)
#   AI_SLOTH_ELECTRON   the program that runs the window and the pty host: the AppImage itself, else Electron from npm
#   PATH                with the app's own jq (scripts/bin) first
_sloth_root="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
export AI_SLOTH_ROOT="${AI_SLOTH_ROOT:-$_sloth_root}"
if [ -z "${AI_SLOTH_DESKTOP:-}" ]; then
  if [ -d "$AI_SLOTH_ROOT/desktop" ]; then AI_SLOTH_DESKTOP="$AI_SLOTH_ROOT/desktop"; else AI_SLOTH_DESKTOP="$AI_SLOTH_ROOT/app"; fi
fi
export AI_SLOTH_DESKTOP
export CLAUDE_GROUP_SKILL="${CLAUDE_GROUP_SKILL:-$AI_SLOTH_ROOT/skill}"
if [ -z "${AI_SLOTH_PY:-}" ]; then
  for _sloth_py in "$AI_SLOTH_ROOT/python/bin/python3" "$AI_SLOTH_ROOT/.venv/bin/python"; do
    [ -x "$_sloth_py" ] && { AI_SLOTH_PY="$_sloth_py"; break; }
  done
fi
export AI_SLOTH_PY="${AI_SLOTH_PY:-$AI_SLOTH_ROOT/python/bin/python3}"  # missing: the caller's run says so
export HC="${HC:-$CLAUDE_GROUP_SKILL/scripts/hc}"
if [ -z "${AI_SLOTH_ELECTRON:-}" ]; then
  # APPIMAGE alone may be another AppImage's (a terminal app run as one): it counts only when this file is inside it
  if [ -n "${APPIMAGE:-}" ] && [ -n "${APPDIR:-}" ] && [[ $AI_SLOTH_ROOT == "$APPDIR"/* ]]; then AI_SLOTH_ELECTRON="$APPIMAGE"; else AI_SLOTH_ELECTRON="$AI_SLOTH_DESKTOP/node_modules/electron/dist/electron"; fi
fi
export AI_SLOTH_ELECTRON
# The app's own jq (bin/jq) comes first, so the scripts never depend on one installed here.
case ":$PATH:" in *":$CLAUDE_GROUP_SKILL/scripts/bin:"*) ;; *) export PATH="$CLAUDE_GROUP_SKILL/scripts/bin:$PATH" ;; esac
unset _sloth_root _sloth_py
