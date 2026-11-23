# Source this to run and test THIS copy, not the installed app:  . ./dev.sh
# Tasks you start afterwards (desktop/ai_sloth start ...) use this copy's window, engine and settings code.
R="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CLAUDE_GROUP_SKILL="$R/skill" AI_SLOTH_DESKTOP="$R/desktop" AI_SLOTH_VIZ="$R/desktop/viz.py" AI_SLOTH_GROUP_SH="$R/skill/scripts/group.sh"
export AI_SLOTH_BIN="$R/desktop/ai_sloth"
# Your own settings file stays as it is unless you point this somewhere else:  export CLAUDE_GROUP_CONFIG=/some/test/config.json
