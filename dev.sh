# Source this to run and test THIS copy:  . ./dev.sh
# Every part (window, engine, Python, terminal host) is found from where it sits (skill/scripts/paths.sh), so nothing
# needs pointing here; this only names this copy's command. Build its Python once first: desktop/build-python.sh
R="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export AI_SLOTH_BIN="$R/desktop/ai_sloth"
# Your own settings file stays as it is unless you point this somewhere else:  export CLAUDE_GROUP_CONFIG=/some/test/config.json
