#!/usr/bin/env bash
# Stop hook for the builder and the tester: each finished reply goes to the coordinator, trimmed, so a result never
# stays on a worker's own screen. It goes to the coordinator only, never to the user's talk terminal: the user hears
# through the coordinator's checked notes.   forward-reply.sh <issue> <role>   (hook input JSON on stdin)
[ ! -f "$(dirname "$0")/../paths.conf" ] || . "$(dirname "$0")/../paths.conf"  # an installed copy names its own paths there
issue="$1" role="$2" HC="${HC:-$HOME/.local/bin/herdr-core}" max="${FORWARD_MAX_CHARS:-700}"
in="$(cat)"
[ "$(jq -r '.stop_hook_active // false' <<<"$in" 2>/dev/null)" = true ] && exit 0
msg="$(jq -r '.last_assistant_message // empty' <<<"$in" 2>/dev/null)"
if [ -z "$msg" ]; then
  tp="$(jq -r '.transcript_path // empty' <<<"$in" 2>/dev/null)"
  [ -f "$tp" ] && msg="$(tac "$tp" | jq -c 'select(.type == "assistant") | [.message.content[]? | select(.type == "text") | .text]
    | join("\n") | select(length > 0)' 2>/dev/null | head -1 | jq -r . 2>/dev/null)"
fi
msg="$(tr -s '[:space:]' ' ' <<<"$msg" | sed 's/^ //; s/ $//')"
[ -n "$msg" ] || exit 0
[ "${#msg}" -le "$max" ] || msg="${msg:0:$max}…"
# The line is typed into the coordinator's terminal and ends with Enter. While a question waits there (a permission
# prompt), that Enter would answer it: so the line waits for the question to go. One that cannot be sent is kept, and
# goes first the next time a reply is forwarded.
held="$(readlink -f "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")/$issue/notes/forwards-held.txt"
at_question() {
  "$HC" read "$issue-coordinator" 2>/dev/null | python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from group_read import at_prompt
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
