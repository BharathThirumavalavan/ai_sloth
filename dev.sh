# zsh, the shell on macOS, has no BASH_SOURCE and names a sourced file in $0.
R="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
export AI_SLOTH_BIN="$R/desktop/ai_sloth"
