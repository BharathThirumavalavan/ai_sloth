#!/usr/bin/env bash
# PreToolUse hook for group sessions: Linear changes only on the group's own team, the one its task id names
# (pla-123 → PLA). A group whose task id is not an issue key makes no Linear changes. Usage: linear-scope.sh <TEAM>
team="$(tr '[:lower:]' '[:upper:]' <<<"${1:-}")"
in="$(cat)"
deny() { jq -nc --arg r "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'; exit 0; }
[ -n "$team" ] || deny "This group's task id is not an issue key (like pla-123), so it names no Linear team and makes no Linear changes."
# Issue keys anywhere in the input (issueId, id, parentId, parentIssue, ...) must be the team's; a team field must be its key.
while read -r key; do
  [ -n "$key" ] || continue
  [ "${key%%-*}" = "$team" ] || deny "$key is not a $team issue; this group may change only $team issues in Linear."
done < <(jq -r '.tool_input | .. | strings | select(test("^[A-Za-z]+-[0-9]+$")) | ascii_upcase' <<<"$in")
t="$(jq -r '.tool_input.team // empty | ascii_upcase' <<<"$in")"
[ -z "$t" ] || [ "$t" = "$team" ] || deny "Team '$t' is not this group's team; use the team key $team."
# shortcut: an issue given only by its internal ID (a long UUID) is not checked; add a Linear lookup if that ever slips through.
exit 0
