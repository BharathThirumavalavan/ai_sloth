#!/usr/bin/env bash
# A task's folder, made the way init_worktree makes one: <root>/tasks/<ID>, a git worktree per repository on a branch
# named after the task, settings files copied in, each service on its own port. ai_sloth start runs it (the terminal
# asks its questions; the window's start form gives the answers), then starts the sessions in the folder.
#
#   worktree.sh create [--task <name or Linear link>] [--repos "<repos or groups>"] [--start yes|no] [--root DIR]
#                      [--answers -]    asks what it is not given: 1 task, 2 repositories or groups, 3 settings files
#                                       per repository, 4 start the services. --answers -: the settings files' answers
#                                       as JSON on stdin, {"<repo>/<file>": {"from": "<path>"} | {"text": "..."} | "skip"}
#                                       (the window's form). Its last line: "folder <the task folder>".
#   worktree.sh presets [--json]       the repositories and groups saved (each group is a preset the start form offers)
#   worktree.sh files <repos or groups>   JSON: each repository's settings files and where each is copied from by default
#   worktree.sh start|stop|status <task folder>   its services
#   worktree.sh config                 the folder the presets live in
#
# Presets live in the app's settings folder, worktree/: repos/<name>.conf, groups, owner. The first run copies
# ~/.config/init_worktree there once, when that folder exists (INIT_WORKTREE_CONFIG names another).
# Ports: a frontend repository gets the task number (QA-11327 -> 11327); the others +1000 each (12327, 13327 ...).
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
. "$HERE/paths.sh"

CONF="$("$AI_SLOTH_PY" "$HERE/settings.py" folders | cut -f1)/worktree"
OLD="${INIT_WORKTREE_CONFIG:-$HOME/.config/init_worktree}"
[ -d "$CONF" ] || [ ! -d "$OLD" ] || { mkdir -p "$(dirname "$CONF")"; cp -r "$OLD" "$CONF"; rm -f "$CONF/test.sh"; }  # once: init_worktree's presets
ROOT=$(pwd -P)
REPO_LIST=()
TTY=0; { : </dev/tty; } 2>/dev/null && TTY=1

die() { echo "error: $*" >&2; exit 1; }
ask() { local a=""; [ "$TTY" = 1 ] || { echo "${2:-}"; return; }; read -r -p "$1${2:+ [$2]}: " a </dev/tty || true; echo "${a:-${2:-}}"; }
abs() { [[ $1 == /* ]] && echo "$1" || echo "$ROOT/$1"; }

# Helpers a repository's WIRE snippet can use (it runs inside the repository folder, $PORT is its port).
set_kv() { local f=$1 k=$2 v=$3; [[ -f $f ]] || return 0
  if grep -qE "^$k=" "$f"; then sed -i "s#^$k=.*#$k=$v#" "$f"; else echo "$k=$v" >>"$f"; fi; }
set_yaml() { local f=$1 k=$2 v=$3; [[ -f $f ]] || return 0
  if grep -qE "^$k:" "$f"; then sed -i "s#^$k:.*#$k: $v#" "$f"; else echo "$k: $v" >>"$f"; fi; }
port_of() { local p; p=$(awk -v r="$1" '$1 == r {print $2}' "$DIR/ports" 2>/dev/null); [[ -n $p ]] && echo "$p"; }

repo_load() { URL="" BASE=main MAIN="" SECRETS="" INSTALL="" START="" WIRE="" FRONTEND=no; . "$1"; }
groups_names() { awk '{printf "%s%s", (NR > 1 ? ", " : ""), $1}' "$CONF/groups" 2>/dev/null; }

# A repository not saved yet: look it up on GitHub, ask how to run it, save it as a preset.
add_repo() { local spec=$1 json name f secrets s
  [ "$TTY" = 1 ] && command -v gh >/dev/null || die "no saved repository or group named $spec (worktree.sh presets lists them; add one in $CONF/repos)"
  [[ $spec == */* ]] || spec="$(cat "$CONF/owner" 2>/dev/null || gh api user -q .login)/$spec"
  json=$(gh repo view "$spec" --json name,sshUrl,defaultBranchRef 2>/dev/null) || die "no GitHub repository $spec"
  name=$(jq -r .name <<<"$json"); f=$CONF/repos/$name.conf
  [[ -f $f ]] && { echo "$name"; return; }
  echo "New repository $name, saving it as a preset:" >&2
  local base main inst start fe
  base=$(ask "  base branch" "$(jq -r .defaultBranchRef.name <<<"$json")")
  main=$(ask "  main checkout folder, relative to the root (cloned if missing)" "$name")
  secrets=$(ask "  settings files it needs, comma separated (blank for none)" "")
  inst=$(ask "  install command (blank for none)" "")
  start=$(ask "  start command, \$PORT is its port (blank if it runs no server)" "")
  fe=$(ask "  is it the frontend (its port is the task number)? y/n" n)
  mkdir -p "$CONF/repos"
  { printf 'URL=%q\nBASE=%q\nMAIN=%q\nINSTALL=%q\nSTART=%q\nFRONTEND=%q\n' \
      "$(jq -r .sshUrl <<<"$json")" "$base" "$main" "$inst" "$start" "$([[ $fe == y* ]] && echo yes || echo no)"
    printf 'SECRETS="\n'; IFS=, read -ra s <<<"$secrets"; for x in "${s[@]}"; do x=${x// /}; [[ -n $x ]] && echo "$x|"; done; echo '"'
    echo "WIRE=''"; } >"$f"
  echo "  saved $f (edit WIRE there to point it at other services)" >&2
  echo "$name"
}

# "sense, master_service" -> REPO_LIST: groups expanded, unknown names added from GitHub, no repeats.
expand() { local t r g parts
  IFS=, read -ra parts <<<"$1"
  for t in "${parts[@]}"; do
    t=${t// /}; [[ -n $t ]] || continue
    if g=$(awk -v n="$t" '$1 == n {$1 = ""; print}' "$CONF/groups" 2>/dev/null) && [[ -n $g ]]; then :
    elif [[ -f $CONF/repos/$t.conf ]]; then g=$t
    else g=$(add_repo "$t"); fi
    for r in $g; do [[ " ${REPO_LIST[*]-} " == *" $r "* ]] || REPO_LIST+=("$r"); done
  done
  (( ${#REPO_LIST[@]} )) || die "no repositories given"
}

wrap() { local p=$1; (( p > 65535 )) && p=$(( 1024 + (p - 1024) % 64512 )); echo "$p"; }
task_number() {  # the trailing number of the task; ports below 1024 need root, so those get +10000
  local n=3000  # shortcut: a task name with no number always starts at 3000; fine while such tasks are rare
  [[ $1 =~ ([0-9]+)$ ]] && n=$((10#${BASH_REMATCH[1]}))
  (( n < 1024 )) && n=$((n + 10000)); echo "$n"
}

# ports file: "repo port role". Ports already given are kept; a new repository takes the next one.
assign_ports() { local f=$DIR/ports n r k
  touch "$f"; n=$(task_number "$ID")
  for r in "${REPO_LIST[@]}"; do
    grep -q "^$r " "$f" && continue
    repo_load "$CONF/repos/$r.conf"
    if [[ $FRONTEND == yes ]] && ! grep -q ' frontend$' "$f"; then echo "$r $(wrap "$n") frontend" >>"$f"
    else k=$(( $(grep -vc ' frontend$' "$f" || true) + 1 )); echo "$r $(wrap $((n + 1000 * k))) other" >>"$f"; fi
  done
}

# 3: each settings file goes to secrets/<repo>/<file> now, into the repository after its worktree exists. With
# --answers, the window's form said for each: copy from a file, the pasted text, or skip.
ANSWERS='{}'
ask_secrets() { local r=$1 t src how out a
  repo_load "$DIR/.init_worktree/$r.conf"
  while IFS='|' read -r -u 3 t src; do  # fd 3, so the questions inside still read the keyboard
    [[ -n $t ]] || continue
    out=$DIR/secrets/$r/$t
    if [[ -f $out ]]; then echo "  $r/$t: already saved, keeping it" >&2; continue; fi
    mkdir -p "$(dirname "$out")"
    a="$(jq -c --arg k "$r/$t" '.[$k] // empty' <<<"$ANSWERS")"
    if [ -n "$a" ]; then
      if [ "$(jq -r 'type' <<<"$a")" = object ] && [ -n "$(jq -r '.from // empty' <<<"$a")" ]; then
        src="$(jq -r .from <<<"$a")"; [[ -f $(abs "$src") ]] || die "no file $src (for $r/$t)"; install -m 600 "$(abs "$src")" "$out"
      elif [ "$(jq -r 'type' <<<"$a")" = object ] && jq -e 'has("text")' <<<"$a" >/dev/null; then
        (umask 077; jq -j .text <<<"$a" >"$out")
      else echo "  $r/$t: skipped; add it later at $out" >&2; fi
      continue
    fi
    how=$(ask "  $r/$t: [c]opy from a file, [p]aste it, [s]kip" "$([[ -n $src && -f $(abs "$src") ]] && echo c || echo s)")
    case $how in
      c*) src=$(ask "    copy from" "$src"); [[ -f $(abs "$src") ]] || die "no file $src"
          install -m 600 "$(abs "$src")" "$out" ;;
      p*) echo "    paste it, then Ctrl-D on an empty line (input hidden)" >&2
          stty -echo </dev/tty; (umask 077; cat </dev/tty >"$out"); stty echo </dev/tty; echo >&2 ;;
      *)  echo "    skipped; add it later at $out" >&2 ;;
    esac
  done 3<<<"$SECRETS"
}

# The task branch: pulled from GitHub if it is there, reused if it exists locally, else cut from the base branch.
add_worktree() { local r=$1 dest=$DIR/$1 main
  repo_load "$DIR/.init_worktree/$r.conf"
  [[ -e $dest ]] && { echo "  $r: folder exists, keeping it"; return; }
  main=$(abs "${MAIN:-$r}")
  [[ -e $main/.git ]] || { echo "  cloning $URL into $main"; git clone -q "$URL" "$main"; }
  if git -C "$main" ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
    git -C "$main" fetch -q origin "$BRANCH"
    if git -C "$main" show-ref -q --verify "refs/heads/$BRANCH"; then
      git -C "$main" worktree add -q "$dest" "$BRANCH"
      git -C "$dest" merge -q --ff-only "origin/$BRANCH" || echo "  WARN: $r: local $BRANCH has commits GitHub lacks; not pulled"
    else git -C "$main" worktree add -q --track -b "$BRANCH" "$dest" "origin/$BRANCH"; fi
    echo "  $r: pulled $BRANCH from GitHub"
  elif git -C "$main" show-ref -q --verify "refs/heads/$BRANCH"; then
    git -C "$main" worktree add -q "$dest" "$BRANCH"; echo "  $r: reusing local branch $BRANCH"
  else
    git -C "$main" fetch -q origin "$BASE"
    git -C "$main" worktree add -q --no-track -b "$BRANCH" "$dest" "origin/$BASE"; echo "  $r: new branch $BRANCH from $BASE"
  fi
}

setup_repo() { local r=$1 dest=$DIR/$1 t src
  repo_load "$DIR/.init_worktree/$r.conf"
  while IFS='|' read -r t src; do  # a file the repository already has is kept
    [[ -n $t && -f $DIR/secrets/$r/$t && ! -e $dest/$t ]] && install -D -m 600 "$DIR/secrets/$r/$t" "$dest/$t"
  done <<<"$SECRETS"
  PORT=$(port_of "$r")
  [[ -z $WIRE ]] || (cd "$dest" && eval "$WIRE") || echo "  WARN: $r: pointing its settings at this task's ports failed"
  [[ -z $INSTALL ]] || { echo "  $r: installing"; (cd "$dest" && eval "$INSTALL") || echo "  WARN: $r: install failed"; }
}

task_id() {  # a Linear link or an issue key becomes the key in capitals; any other name stays as it is
  if [[ $1 =~ /issue/([A-Za-z]+-[0-9]+) || $1 =~ ^([A-Za-z]+-[0-9]+)$ ]]; then echo "${BASH_REMATCH[1]^^}"; else echo "$1"; fi
}

cmd_create() { local input="" repos="" start="" s r have_repos=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --task) input="${2:-}"; shift 2 ;;
      --repos) repos="${2:-}"; have_repos=1; shift 2 ;;
      --start) start="${2:-}"; shift 2 ;;
      --root) ROOT="$(cd "${2:?--root needs a folder}" && pwd -P)"; shift 2 ;;
      --answers) [ "${2:-}" = - ] || die "--answers takes - (the JSON on stdin)"; ANSWERS="$(cat)"; jq -e 'type == "object"' <<<"$ANSWERS" >/dev/null || die "--answers: not a JSON object"; shift 2 ;;
      *) die "create: unknown option $1" ;;
    esac
  done
  [ -n "$input" ] || input=$(ask "1. Task name or Linear link")
  ID="$(task_id "$input")"
  [[ $ID =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || die "task name: letters, digits, . _ - only"
  BRANCH=${ID,,}; DIR=$ROOT/tasks/$ID
  [ "$have_repos" = 1 ] || repos=$(ask "2. Repositories or groups, comma separated ($(groups_names))")
  expand "$repos"
  mkdir -p "$DIR"/{secrets,references,screenshots,docs,logs,.init_worktree}; chmod 700 "$DIR/secrets"
  for r in "${REPO_LIST[@]}"; do [ -e "$DIR/.init_worktree/$r.conf" ] || cp "$CONF/repos/$r.conf" "$DIR/.init_worktree/"; done  # the task keeps its own copy
  assign_ports
  echo "3. Settings files" >&2
  for r in "${REPO_LIST[@]}"; do ask_secrets "$r"; done
  s="${start:-$(ask "4. Start the services when ready? y/n" y)}"
  echo "Setting up $DIR (branch $BRANCH)"
  for r in "${REPO_LIST[@]}"; do add_worktree "$r"; done
  for r in "${REPO_LIST[@]}"; do setup_repo "$r"; done
  [[ $s == y* ]] && cmd_start "$DIR"
  cmd_status "$DIR"
  echo "folder $DIR"
}

load() { DIR="$(cd "${1:?task folder}" && pwd -P)"; ID="$(basename "$DIR")"; [[ -f $DIR/ports ]] || die "$DIR has no services (it was not made by ai_sloth start with repositories)"; }

holder() {  # "ours" when the program on the port runs from inside this task folder
  local pid cwd; pid=$(ss -ltnpH "sport = :$1" 2>/dev/null | grep -oP 'pid=\K[0-9]+' | head -1) || true
  [[ -n $pid ]] || { echo none; return; }
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || cwd=""
  if [[ $cwd == "$DIR" || $cwd == "$DIR"/* ]]; then echo ours; else echo "$(ps -o comm= -p "$pid") (pid $pid)"; fi
}

cmd_start() { load "$1"; local r p role h
  while read -r r p role; do
    repo_load "$DIR/.init_worktree/$r.conf"; [[ -n $START ]] || continue
    h=$(holder "$p")
    case $h in ours) echo "  $r already up on $p" ;; none)
      (cd "$DIR/$r" && PORT=$p setsid nohup bash -c "$START" </dev/null >>"$DIR/logs/$r.log" 2>&1 &)
      echo "  $r starting on $p, log: $DIR/logs/$r.log" ;;
      *) echo "  $r: port $p is held by $h; not started" ;; esac
  done <"$DIR/ports"
}

cmd_stop() { load "$1"; local r p role pid
  while read -r r p role; do
    [[ $(holder "$p") == ours ]] || continue
    pid=$(ss -ltnpH "sport = :$p" | grep -oP 'pid=\K[0-9]+' | head -1)
    kill -- -"$(ps -o pgid= -p "$pid" | tr -d ' ')" 2>/dev/null && echo "  stopped $r on $p"
  done <"$DIR/ports"; return 0
}

cmd_status() { load "$1"; local r p role h
  echo "$ID  $DIR"
  while read -r r p role; do
    repo_load "$DIR/.init_worktree/$r.conf"
    if [[ -z $START ]]; then h="no server"; else h=$(holder "$p"); h=${h/ours/up}; h=${h/none/down}; fi
    printf '  %-24s http://localhost:%-6s %s\n' "$r" "$p" "$h"
  done <"$DIR/ports"
}

cmd_presets() { local f n
  if [ "${1:-}" = --json ]; then
    { for f in "$CONF"/repos/*.conf; do [[ -f $f ]] || continue; repo_load "$f"
        jq -nc --arg n "$(basename "$f" .conf)" --arg u "$URL" --arg b "$BASE" --arg fe "$FRONTEND" '{repo: {name: $n, url: $u, base: $b, frontend: ($fe == "yes")}}'; done
      while read -r n rest; do [ -n "$n" ] && jq -nc --arg n "$n" --arg r "$rest" '{group: {name: $n, repos: ($r | split(" ") | map(select(. != "")))}}'; done <"$CONF/groups" 2>/dev/null || true
    } | jq -s '{config: $c, repos: [.[].repo // empty], groups: [.[].group // empty]}' --arg c "$CONF"
    return 0
  fi
  echo "groups ($CONF/groups):"; sed 's/^/  /' "$CONF/groups" 2>/dev/null || true
  echo "repositories ($CONF/repos):"
  for f in "$CONF"/repos/*.conf; do [[ -f $f ]] && { repo_load "$f"; printf '  %-24s %s (%s)\n' "$(basename "$f" .conf)" "$URL" "$BASE"; }; done
  return 0
}

cmd_files() { local r t src
  TTY=0; expand "${1:?repositories or groups}"
  for r in "${REPO_LIST[@]}"; do repo_load "$CONF/repos/$r.conf"
    while IFS='|' read -r t src; do [[ -z $t ]] || jq -nc --arg r "$r" --arg t "$t" --arg s "$src" '{repo: $r, file: $t, from: $s}'; done <<<"$SECRETS"
  done | jq -s .
}

case ${1:-} in
  create) shift; cmd_create "$@" ;;
  start|stop|status) c=$1; shift; "cmd_$c" "$@" ;;
  presets) shift; cmd_presets "$@" ;;
  files) shift; cmd_files "$@" ;;
  config) echo "$CONF" ;;
  *) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
