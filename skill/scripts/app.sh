# Application plug-in: an application is only settings in ~/.config/claude-group/apps/<name>.conf; these functions do
# the work from them. Sourced by claude-group, group.sh and task-closure's close.sh.
#
# Settings (all optional except ROOT_DIR):
#   ROOT_DIR      main checkouts live here; task folders go in $ROOT_DIR/worktree/<task>
#   REPOS         lines "folder git-url base-branch": each is cloned once, then one worktree per task
#   SETUP         a command that builds a task folder instead of REPOS
#   START STOP STATUS   commands for a task folder's servers; leave them out if the application runs none
#   URLS          a command printing one line per server of a task folder: "<name> <address>" (shown on the board)
#   E2E_DIR       the end-to-end suite folder; the tester may write there (it saves tests/<issue>.spec.ts)
#   NOTES         a markdown file added to every session's prompt (default: <name>.md beside the .conf)
# In commands, {task} is the task folder's name and {folder} its full path.

app_load() {  # app_load <conf file>
  [ -f "$1" ] || { echo "no application file $1 (copy example.conf.off)" >&2; return 1; }
  ROOT_DIR="" REPOS="" SETUP="" START="" STOP="" STATUS="" URLS="" E2E_DIR="" NOTES=""
  . "$1"
  [ -n "$ROOT_DIR" ] || { echo "$1 must set ROOT_DIR" >&2; return 1; }
  APP_CONF="$1"; NOTES="${NOTES:-${1%.conf}.md}"
}

app_do() {  # app_do <setup|start|stop|status|urls> <task folder>
  local act="$1" dir="$2" cmd
  case "$act" in setup) cmd="$SETUP" ;; start) cmd="$START" ;; stop) cmd="$STOP" ;; status) cmd="$STATUS" ;; urls) [ -n "$URLS" ] || return 0; cmd="$URLS" ;;
    *) echo "app_do: unknown action $act" >&2; return 1 ;; esac
  if [ -z "$cmd" ]; then
    [ "$act" = setup ] && { app_clone "$dir"; return; }
    echo "$(basename "$dir"): this application runs no servers"; return 0
  fi
  cmd="${cmd//\{folder\}/$(printf %q "$dir")}"; cmd="${cmd//\{task\}/$(printf %q "$(basename "$dir")")}"
  local rc=0; bash -c "$cmd" || rc=$?
  case "$act" in start|stop|status) app_record "$dir" || true ;; esac  # every start, stop and status updates the record
  return "$rc"
}

# app_record <task folder>: the one record of what runs where. Each service the application's URLS names for that
# folder, with its role (from the group whose builder or tester folder it is), port and listening process id, goes
# into that group's services.json. The talk app reads it and checks each port live.
app_record() {
  local dir="$1" root g="" role="" f entries
  [ -n "$URLS" ] || return 0
  root="$(readlink -f "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")"
  for f in "$root"/*/group.json; do
    role="$(jq -r --arg d "$dir" 'if .cwd.builder == $d then "builder" elif .cwd.tester == $d then "tester" else empty end' "$f" 2>/dev/null)"
    [ -z "$role" ] || { g="$(dirname "$f")"; break; }
  done
  [ -n "$g" ] || return 0
  entries="$(app_do urls "$dir" 2>/dev/null | awk 'NF >= 2' | while read -r line; do
      local addr="${line##* }" port pid
      port="$(sed -nE 's#^[a-z]+://[^/:]+:([0-9]+).*#\1#p; s#^[^/:]+:([0-9]+).*#\1#p' <<<"$addr" | head -1)"
      pid="$( [ -z "$port" ] || ss -ltnpH "sport = :$port" 2>/dev/null | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2)"
      jq -nc --arg r "$role" --arg s "${line% *}" --arg a "$addr" --arg p "$port" --arg pid "$pid" --arg at "$(date -u +%FT%TZ)" \
        '{role: $r, service: $s, address: $a, port: ($p | tonumber? // null), pid: ($pid | tonumber? // null), at: $at}'
    done | jq -s .)"
  f="$g/services.json"
  jq -n --argjson old "$(cat "$f" 2>/dev/null || echo '[]')" --argjson new "$entries" --arg r "$role" \
    '[$old[] | select(.role != $r)] + $new' >"$f.tmp" && mv "$f.tmp" "$f"
}

app_clone() {  # the plain setup: each REPOS line becomes a worktree on a branch named after the task
  local dir="$1" task folder url base main
  task="$(basename "$dir")"
  [ -n "$REPOS" ] || { echo "the application sets neither REPOS nor SETUP" >&2; return 1; }
  mkdir -p "$dir"
  while read -r folder url base; do
    [ -n "$folder" ] || continue
    main="$ROOT_DIR/$folder"
    [ -d "$main/.git" ] || git clone -q "$url" "$main"
    git -C "$main" fetch -q origin "$base"
    git -C "$main" worktree add -q -b "$task" "$dir/$folder" "origin/$base"
  done <<<"$REPOS"
}
