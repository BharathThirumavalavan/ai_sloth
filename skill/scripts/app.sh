app_load() {
  [ -f "$1" ] || { echo "no application file $1 (copy example.conf.off)" >&2; return 1; }
  ROOT_DIR="" REPOS="" SETUP="" START="" STOP="" STATUS="" URLS="" E2E_DIR="" NOTES=""
  . "$1"
  [ -n "$ROOT_DIR" ] || { echo "$1 must set ROOT_DIR" >&2; return 1; }
  APP_CONF="$1"; NOTES="${NOTES:-${1%.conf}.md}"
}

app_do() {
  local act="$1" dir="$2" cmd
  case "$act" in setup) cmd="$SETUP" ;; start) cmd="$START" ;; stop) cmd="$STOP" ;; status) cmd="$STATUS" ;; urls) [ -n "$URLS" ] || return 0; cmd="$URLS" ;;
    *) echo "app_do: unknown action $act" >&2; return 1 ;; esac
  if [ -z "$cmd" ]; then
    [ "$act" = setup ] && { app_clone "$dir"; return; }
    echo "$(basename "$dir"): this application runs no servers"; return 0
  fi
  cmd="${cmd//\{folder\}/$(printf %q "$dir")}"; cmd="${cmd//\{task\}/$(printf %q "$(basename "$dir")")}"
  local rc=0; bash -c "$cmd" || rc=$?
  case "$act" in start|stop|status) app_record "$dir" || true ;; esac
  return "$rc"
}

app_record() {
  local dir="$1" root g="" role="" f entries
  [ -n "$URLS" ] || return 0
  root="$(readlink -m "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")"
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

app_clone() {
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
