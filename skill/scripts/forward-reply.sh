#!/usr/bin/env bash
# Stop hook for the builder and the tester: each finished reply goes to the coordinator, trimmed, so a result never
# stays on a worker's own screen. It goes to the coordinator only, never to the user's talk terminal: the user hears
# through the coordinator's checked notes.   forward-reply.sh <issue> <role>   (hook input JSON on stdin)
. "$(dirname "$0")/paths.sh"  # the app's own Python and terminal command (HC)
issue="$1" role="$2" max="${FORWARD_MAX_CHARS:-700}"
in="$(cat)"
[ "$(jq -r '.stop_hook_active // false' <<<"$in" 2>/dev/null)" = true ] && exit 0
G="$(readlink -m "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")/$issue"
tp="$(jq -r '.transcript_path // empty' <<<"$in" 2>/dev/null)"
# ai_sloth tasks: the deviation check first. A change the approved approach does not name opens a card and work goes on;
# it and a lint rule that could not be checked are told once, to the coordinator with the reply and to the builder by
# blocking its stop (the builder then gives its reason per item).
pause="" lint=""
if [ "$(jq -r '.front // empty' "$G/group.json" 2>/dev/null)" = ai_sloth ]; then
  dev="$("$AI_SLOTH_PY" "$(dirname "$0")/deviation.py" check "$G" ${tp:+--transcript "$tp"} 2>/dev/null)"
  pause="$(jq -r '.message // empty' <<<"$dev" 2>/dev/null)"; lint="$(jq -r '.lint_tell // empty' <<<"$dev" 2>/dev/null)"
fi
[ -z "$lint$pause" ] || [ "$role" != builder ] || jq -nc --arg r "${pause:+$pause }$lint" '{decision: "block", reason: $r}'
msg="$(jq -r '.last_assistant_message // empty' <<<"$in" 2>/dev/null)"
if [ -z "$msg" ]; then
  [ -f "$tp" ] && msg="$(tac "$tp" | jq -c 'select(.type == "assistant") | [.message.content[]? | select(.type == "text") | .text]
    | join("\n") | select(length > 0)' 2>/dev/null | head -1 | jq -r . 2>/dev/null)"
fi
msg="$(tr -s '[:space:]' ' ' <<<"$msg" | sed 's/^ //; s/ $//')"
[ -n "$msg$pause$lint" ] || exit 0
[ "${#msg}" -le "$max" ] || msg="${msg:0:$max}…"
msg="${pause:+$pause. Its reply: }$msg${lint:+ $lint}"
# The line is typed into the coordinator's terminal and ends with Enter. While a question waits there (a permission
# prompt), that Enter would answer it: so the line waits for the question to go. One that cannot be sent is kept, and
# goes first the next time a reply is forwarded.
held="$G/notes/forwards-held.txt"
at_question() {
  "$HC" read "$issue-coordinator" 2>/dev/null | "$AI_SLOTH_PY" -c 'import sys; sys.path.insert(0, sys.argv[1]); from group_read import at_prompt
sys.exit(0 if at_prompt(sys.stdin.read()) else 1)' "$(dirname "$0")" 2>/dev/null
}
for _ in $(seq "${FORWARD_TRIES:-6}"); do
  if ! at_question; then
    if [ -s "$held" ] && mv "$held" "$held.$$"; then
      while IFS= read -r line; do "$HC" send "$issue-coordinator" "$line" >/dev/null 2>&1 || true; done <"$held.$$"
      rm -f "$held.$$"
    fi
    "$HC" send "$issue-coordinator" "[from the $role, end of its turn] $msg" >/dev/null 2>&1 || true
    exit 0
  fi
  sleep "${FORWARD_WAIT:-5}"
done
mkdir -p "$(dirname "$held")" && printf '%s\n' "[from the $role, end of its turn] $msg" >>"$held"
exit 0
