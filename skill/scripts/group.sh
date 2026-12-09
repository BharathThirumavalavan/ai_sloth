#!/usr/bin/env bash
set -euo pipefail

SKILL="$(cd "$(dirname "$0")/.." && pwd)"
. "$SKILL/scripts/paths.sh"
PY="$AI_SLOTH_PY"
if [[ $SKILL == "${APPDIR:-/nowhere}"/* ]]; then SKILL="$CLAUDE_GROUP_SKILL"; fi
if [ -z "${SHARED_SPACE_ROOT:-}" ] && [ ! -e "$HOME/.claude/shared-spaces" ] && [ ! -L "$HOME/.claude/shared-spaces" ]; then
  mkdir -p "$HOME/.local/share/claude-shared-spaces" "$HOME/.claude"
  ln -s "$HOME/.local/share/claude-shared-spaces" "$HOME/.claude/shared-spaces" 2>/dev/null || true
fi
ROOT="$(readlink -m "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")"
READABLE="${READABLE_PY:-$HOME/.claude/readable/readable.py}"
USER_SETTINGS="${CLAUDE_USER_SETTINGS:-$HOME/.claude/settings.json}"
RULES="${READABLE_RULES:-$HOME/.claude/readable/rules.md}" SHORTHAND="${READABLE_SHORTHAND:-$HOME/.claude/readable/shorthand.md}"
CHECK_CMD="${CLAUDE_GROUP_CHECK_CMD:-claude}" CHECK_TIMEOUT="${CLAUDE_GROUP_CHECK_TIMEOUT:-20}"
CHECK_MODE="${CLAUDE_GROUP_CHECK_MODE:-advise}"
die() { echo "error: $*" >&2; exit 1; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

cmd="${1:-}"; shift || true
[ -z "$cmd" ] || [ "$cmd" = check-report ] || { issue="${1:-}"; [ -n "$issue" ] || die "issue required, for example pla-1983"; shift; }
G="$ROOT/${issue:-none}"
case "$cmd" in team|restart) command -v claude >/dev/null \
  || die "Claude Code (the claude program) is not installed here, and every session runs it. Install it from https://claude.com/claude-code, log in once by running claude, then start again. Nothing was started." ;; esac
cfg() { jq -r ".$1" "$G/group.json"; }
sloth() { [ "$(jq -r '.front // empty' "$G/group.json" 2>/dev/null)" = ai_sloth ]; }
CARDS="$SKILL/scripts/cards.py"
VIZ="${AI_SLOTH_VIZ:-$AI_SLOTH_DESKTOP/viz.py}"
SETTINGS="$SKILL/scripts/settings.py"
SC=()
session_cmd() {
  local c; c="$("$PY" "$SETTINGS" command)" || exit 1
  SC=(claude); CCS_ENV=()
  [ "$c" = claude ] && return
  c="$(command -v ccs)" || { c="$(printf '%s\n' "$HOME"/.nvm/versions/node/*/bin/ccs | sort -V | tail -1)"
    [ -x "$c" ] || die "\"Sessions start with\" (Settings, Tasks) is ccs claude, but ccs is not on PATH or in ~/.nvm; nothing was started."; }
  local line k v out; out="$(PATH="${c%/*}:$PATH" "$c" env claude --format raw --shell bash 2>/dev/null)" \
    || die "\"Sessions start with\" is ccs claude, but ccs could not give its proxy settings (ccs env claude); nothing was started."
  while IFS= read -r line; do
    [[ $line =~ ^(export[[:space:]]+)?([A-Z_][A-Z0-9_]*)=(.*)$ ]] || continue
    k="${BASH_REMATCH[2]}"; v="${BASH_REMATCH[3]}"; [[ $v =~ ^\"(.*)\"$ || $v =~ ^\'(.*)\'$ ]] && v="${BASH_REMATCH[1]}"
    case "$k" in ANTHROPIC_*|DISABLE_*|CLAUDE_CODE_USE_*|API_TIMEOUT_MS) CCS_ENV+=("$k=$v") ;; esac
  done <<<"$out"
  printf '%s\n' "${CCS_ENV[@]}" | grep -q '^ANTHROPIC_BASE_URL=.' \
    || die "\"Sessions start with\" is ccs claude, but ccs gave no proxy address; nothing was started."
}
case "$cmd" in team|restart|member) session_cmd ;; esac
roles() { jq -r '.roles // ["coordinator", "builder", "tester"] | .[]' "$G/group.json" 2>/dev/null || printf '%s\n' coordinator builder tester; }
kind() {
  local k; k="$(jq -r --arg n "$1" '.agents[$n].role // $n' "$G/group.json" 2>/dev/null)" || k="$1"
  [ "$k" != solo ] || k=coordinator; echo "${k:-$1}"
}
is_role() {
  local all; all="$(roles | tr '\n' ' ')"
  case " $all " in *" ${1:-} "*) ;; *) die "role must be one of: ${all% }" ;; esac
}
taken() { jq -e --arg n "$1" '(.roles // ["coordinator", "builder", "tester"]) | index($n)' "$G/group.json" >/dev/null; }
running_step() { jq -r '(.roles // []) as $r | [(.agents // {}) | to_entries[] | select(.value.step and ([.key] | inside($r)))] | last | .key // empty' "$G/group.json"; }
helpers() { jq -r '(.agents // {}) | to_entries[] | select(.value.helper == true) | .key' "$G/group.json" 2>/dev/null; }
is_helper() { jq -e --arg n "${1:-}" '.agents[$n].helper == true' "$G/group.json" >/dev/null 2>&1; }
is_worker() {
  case " $(roles | tr '\n' ' ') " in *" ${1:-} "*) return 0 ;; *) is_helper "${1:-}" ;; esac
}
end_helper() {
  jq --arg n "$1" 'del(.agents[$n], .cwd[$n], .sessions[$n], .models[$n])' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
  if [ -n "${CLAUDECODE:-}" ]; then setsid bash -c '"$0" kill "$1"; "$0" rm "$1"' "$HC" "$issue-$1" </dev/null >/dev/null 2>&1 &
  else "$HC" kill "$issue-$1" >/dev/null 2>&1 || true; "$HC" rm "$issue-$1" >/dev/null 2>&1 || true; fi
}
PROJECTS="${CLAUDE_PROJECTS:-$HOME/.claude/projects}"
need_parts() { [ -n "${PJ:-}" ] || PJ="$("$PY" "$SETTINGS" parts "$G")" || die "the preset of ${issue:-this task} cannot be used (said above); nothing was started"; }
has() { need_parts; jq -e "$1" <<<"$PJ" >/dev/null; }
launch() {
  local role="$1" msg="$2" sid cwd args=() v
  sid="$(jq -r --arg r "$role" '.sessions[$r] // empty' "$G/group.json")"; cwd="$(cfg "cwd.$role")"; need_parts
  [ -n "$sid" ] || sid="$("$PY" "$SKILL/scripts/db.py" step-session "$G" "$role")" || die "$role: the task database could not be read (said above)"
  [ "${#SC[@]}" -gt 0 ] || session_cmd
  args=("${SC[@]}" --name "$role-$issue" --append-system-prompt-file "$(build_prompt "$role")")
  if sloth; then
    local sd; sd="$("$PY" "$SKILL/scripts/skills.py" dirs)" || die "the skills folder could not be read (said above); $role was not started"
    args+=(--setting-sources project,local)
    while IFS= read -r v; do [ -z "$v" ] || args+=(--plugin-dir "$v"); done <<<"$sd"
    if [ -n "$(jq -r --arg r "$role" '.agents[$r].step // empty' "$G/group.json")" ]; then args+=(--plugin-dir "$SKILL/plugin")
      [ ! -d "$G/prompts/user-skills-$role" ] || args+=(--plugin-dir "$G/prompts/user-skills-$role")
      v="$("$PY" "$SKILL/scripts/steps.py" tools "$(jq -r --arg r "$role" '.agents[$r].step' "$G/group.json")")" \
        || die "the tools of $role's step could not be read (said above); $role was not started"
      args+=(--tools "$v")
    elif [ "$role" = qa ]; then args+=(--tools "Read,Grep,Glob")
    elif [ "$role" = coordinator ]; then
      v="$("$PY" "$SKILL/scripts/skills.py" mine)" || die "the chat's own-skills folder could not be made (said above); $role was not started"
      args+=(--plugin-dir "$v")
    fi
  fi
  if compgen -G "$PROJECTS/*/$sid.jsonl" >/dev/null; then args+=(--resume "$sid")
    local mv="CLAUDE_GROUP_MODEL_${role^^}" ev="CLAUDE_GROUP_EFFORT_${role^^}" m e
    if [ -n "${!mv:-}" ] || [ -n "${!ev:-}" ]; then
      m="${!mv:-$(jq -r --arg r "$role" '.models[$r].model // empty' "$G/group.json")}"; e="${!ev:-$(jq -r --arg r "$role" '.models[$r].effort // empty' "$G/group.json")}"
      [ -z "$m" ] || args+=(--model "$m"); [ -z "$e" ] || args+=(--effort "$e")
      jq --arg r "$role" --arg m "$m" --arg e "$e" '.models[$r] = {model: $m, effort: $e}' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    fi
  else
    local model effort
    case "$(kind "$role")" in
      coordinator) model=opus effort=high ;;
      builder) model=opus effort=medium ;; *) model=sonnet effort=medium ;;
    esac
    model="$(jq -r --arg r "$role" --arg d "$model" '.agents[$r].model // $d' "$G/group.json")"
    effort="$(jq -r --arg r "$role" --arg d "$effort" '.agents[$r].effort // $d' "$G/group.json")"
    v="CLAUDE_GROUP_MODEL_${role^^}"; model="${!v:-$model}"; v="CLAUDE_GROUP_EFFORT_${role^^}"; effort="${!v:-$effort}"
    args+=(--session-id "$sid" --model "$model" --effort "$effort"); msg="$(first_message "$role")"
    jq --arg r "$role" --arg m "$model" --arg e "$effort" '.models[$r] = {model: $m, effort: $e}' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
  fi
  if sloth || has '.mcp.mcpServers // {} | length > 0'; then
    jq -n --arg s "$SKILL/scripts/notepad_mcp.py" --arg g "$SKILL/scripts/group.sh" --arg i "$issue" --arg r "$role" --arg root "$ROOT" \
      --argjson own "$(jq -c '.mcp.mcpServers // {}' <<<"$PJ")" --argjson pad "$(sloth && echo true || echo false)" \
      --arg py "$PY" '{mcpServers: ($own + (if $pad then {notepad: {command: $py, args: [$s, $g, $i, $r], env: {SHARED_SPACE_ROOT: $root}}} else {} end))}' >"$G/prompts/mcp-$role.json"
    args+=(--mcp-config "$G/prompts/mcp-$role.json")
  fi
  args+=(--permission-mode default --settings "$(permissions "$role")")
  args+=("$msg")
  local parent=(--no-parent)
  [ "$(kind "$role")" = coordinator ] || parent=(--parent "$issue-coordinator" --outlive-parent)
  local clean=(CLAUDECODE CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_SESSION_ID CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_EXECPATH \
    CLAUDE_CODE_MESSAGING_SOCKET CLAUDE_CODE_MESSAGING_TOKEN CLAUDE_CODE_SESSION_ATTENDED CLAUDE_CODE_CHILD_NOTES_DIR CLAUDE_PID \
    CLAUDE_EFFORT ${CLAUDECODE:+ANTHROPIC_BASE_URL ANTHROPIC_AUTH_TOKEN})
  [ "${args[0]}" = claude ] && [[ " ${args[*]} " == *" --settings {"* ]] || die "$role would start without its settings; nothing was started."
  ( unset "${clean[@]}"; for v in "${CCS_ENV[@]}"; do export "$v"; done; ! sloth || export MCP_TOOL_TIMEOUT=86400000
    exec "$HC" run --bg "${parent[@]}" --name "$issue-$role" --label "group=$issue" --label "role=$role" --cwd "$cwd" "${args[@]}" ) >/dev/null \
    || die "$role could not be started."
  echo "started $issue-$role"
}

permissions() {
  local role="$1" k b t ed=() extra=() deny=() x
  k="$(kind "$role")"
  b="$(jq -r '.cwd.builder // .cwd.coordinator' "$G/group.json")"; t="$(jq -r '.cwd.tester // .cwd.builder // .cwd.coordinator' "$G/group.json")"
  need_parts
  local common=(Bash Read Glob Grep WebFetch WebSearch Skill Agent TodoWrite ToolSearch ListAgents SendMessage)
  while IFS= read -r x; do common+=("mcp__$x"); done < <(jq -r '.connections.tools[]' <<<"$PJ")
  case "$k" in
    coordinator)
      ed=("$G/points/**" "$G/reports/**" "$G/decisions.md" "$G/notes/**" "$G/members/**" "$G/group.json" "$G/board.html" "$G/scratch.html" "$G/plan.html" "$G/done.html")
      [ "$(jq -r '.card // empty' "$G/group.json")" != solo ] || ed+=("$b/**")
      extra=(Artifact ArtifactData ArtifactComments) ;;
    builder)
      ed=("$b/**" "$G/points/*-plan.md" "$G/points/*-approach.json" "$G/reports/**" "$G/notes/**" "$G/members/**") ;;
    helper)
      ed=("$b/**" "$G/docs/handoffs/$role.md" "$G/reports/**" "$G/notes/**") ;;
    readonly)
      ed=("$G/reports/**" "$G/notes/**" "$G/members/**") ;;
    tester)
      ed=("$G/reports/**" "$G/notes/**" "$G/members/**" "$t/references/**") ;;
    qa)
      common=(Read Glob Grep mcp__notepad) ;;
  esac
  { [ "$k" = coordinator ] && ! sloth; } || deny=("Bash(git commit*)" "Bash(git push*)" "Bash(gh pr create*)" "Bash(gh pr merge*)")
  [ "$k" != qa ] || deny+=(Bash Edit Write MultiEdit NotebookEdit)
  if sloth && [ "$k" = coordinator ]; then
    local x keep=(); for x in "${extra[@]}"; do [ "$x" = ArtifactComments ] || keep+=("$x"); done
    extra=("${keep[@]}"); deny+=(ArtifactComments)
  fi
  ! sloth || common+=(mcp__notepad)
  if sloth; then
    local ef
    for ef in '**/.env' '**/.env.*' '**/*.env' '**/env.yml' '**/env.yaml' '**/env.json' '**/env.toml' '**/env.ini' '**/credentials/**' \
      '**/*.pem' '**/*.key' '**/id_rsa*' '**/id_dsa*' '**/id_ecdsa*' '**/id_ed25519*' '**/*.p12' '**/*.pfx' '**/*.jks' '**/*.keystore' \
      '**/.npmrc' '**/.netrc' '**/.pgpass' '**/*.tfvars' '**/kubeconfig' '**/.ssh/**' '**/.aws/**' '**/.gnupg/**'; do
      deny+=("Read($ef)" "Edit($ef)")
    done
  fi
  deny+=(SendMessage AskUserQuestion)
  local p edits=()
  for p in "${ed[@]}"; do edits+=("Edit(/$p)"); done
  local own=(); while IFS= read -r x; do own+=("$x"); done < <(jq -r '.allow[]' <<<"$PJ")
  while IFS= read -r x; do deny+=("$x"); done < <(jq -r '.deny[]' <<<"$PJ")
  local allow=("${common[@]}" "${extra[@]}" "${edits[@]}" ${own[@]+"${own[@]}"})
  local fwd=""; case "$k" in builder|tester|readonly) fwd="$SKILL/scripts/forward-reply.sh $issue $role" ;; esac
  local stopt=0 dev="" act="" nudge=""
  if sloth; then
    stopt=330; act="$PY $SKILL/scripts/activity.py hook $G $issue $role"
    [ "$k" != coordinator ] || { dev="$PY $SKILL/scripts/deviation.py check $G --hook"; nudge="$act"; }
  fi
  local gate=""; ! sloth || gate="$PY $CARDS gate $G $issue $SKILL/scripts/group.sh $k"
  local perm=""; ! sloth || perm="$PY $CARDS permission $G $role"
  local seen="Bash|Read|Grep|Edit|Write|MultiEdit|NotebookEdit|mcp__notepad__use_secret|mcp__notepad__open_terminal"
  local user='{"hooks": {}, "deny": []}' skoff='{}'
  if sloth; then
    [ ! -e "$USER_SETTINGS" ] || user="$(jq -ce '{hooks: (.hooks // {}), deny: (.permissions.deny // [])}' "$USER_SETTINGS" 2>&1)" \
      || die "$USER_SETTINGS is not valid JSON (${user#jq: }; a comma before ] or } is a common cause), so its hooks and deny rules cannot be carried into $role's settings; nothing was started for $role"
    skoff="$("$PY" "$SKILL/scripts/skills.py" overrides "$G" "$role")" || die "the skills to turn off for $role could not be worked out (said above)"
  fi
  jq -nc --argjson n "${#allow[@]}" --argjson user "$user" --argjson skoff "$skoff" --arg g "$G" --arg f "$fwd" --arg gate "$gate" --arg perm "$perm" --arg seen "$seen" \
    --arg dev "$dev" --arg nudge "$nudge" --arg act "$act" --argjson stopt "$stopt" \
    --argjson own "$(jq -c '.hooks' <<<"$PJ")" '$ARGS.positional as $a | ([$f, $dev, $nudge] | map(select(. != "")
      | {type: "command", command: .} + (if $stopt > 0 then {timeout: $stopt} else {} end))) as $stop
    | {permissions: {allow: $a[:$n], deny: ($a[$n:] + $user.deny | reduce .[] as $x ([]; if any(.[]; . == $x) then . else . + [$x] end)), additionalDirectories: [$g]},
    hooks: (({PreToolUse: (if $gate == "" then [] else [{matcher: $seen,
      hooks: [{type: "command", command: $gate}]}] end)} + (if $act == "" then {} else {PostToolUseFailure: [{hooks: [{type: "command", command: $act}]}]} end) + (if $stop == [] then {} else {Stop: [{hooks: $stop}]} end)
      + (if $act == "" then {} else {PostToolUse: [{hooks: [{type: "command", command: $act}]}], UserPromptSubmit: [{hooks: [{type: "command", command: $act}]}]} end)
      + (if $perm == "" then {} else {PermissionRequest: [{hooks: [{type: "command", command: $perm, timeout: 60}]}]} end))
      | reduce ($own, $user.hooks | to_entries[]) as $e (.; .[$e.key] = ((.[$e.key] // []) + $e.value)))}
    + (if $skoff == {} then {} else {skillOverrides: $skoff} end)' \
    --args "${allow[@]}" "${deny[@]}"
}

build_check() {
  local rc=0; "$PY" "$SKILL/scripts/rules.py" build-check "$G" || rc=$?
  [ "$rc" -le 1 ] || echo "The build check could not run (said above)." >&2
  return "$rc"
}

step_handoff() {
  local prev mine hs; hs="$("$PY" "$SKILL/scripts/steps.py" headings)" || return 1
  prev="$(jq -r --arg r "$1" '.agents[$r].after // empty' "$G/group.json")"; mine="$(jq -r --arg r "$1" '.agents[$r].handoff' "$G/group.json")"
  [ -z "$prev" ] || printf '\n## Before any work\n\nRead the last step'"'"'s handoff file in full, and every file it links: %s\nCompare its header with git log and git diff, run its checks and mark each claim verified, missing or changed. Tell the user in a note what does not match.\n' "$prev"
  printf '\n## When your step ends\n\nWrite your handoff file %s with these headings:\n%s\nThe stage sign-off is refused until every heading is there.\n' "$mine" "$(sed 's/^/- /' <<<"$hs")"
}

build_prompt() {
  local role="$1" out="$G/prompts/$1.md" k sec card inc
  card="$(kind "$role")"
  [ "$role" != coordinator ] || card="$(jq -r '.card // "coordinator"' "$G/group.json")"
  need_parts
  mkdir -p "$G/prompts"; : >"$out"
  if sloth; then cat >>"$out" <<ENVIRONMENT
## Your environment (set by ai_sloth; settings and presets do not change this part)

- You are the session named $role (role card: $card) of an ai_sloth task ($issue), one of these sessions: $(jq -r '(.roles // ["coordinator"]) | join(", ")' "$G/group.json").
  The user talks to the team through the ai_sloth window: its chat, plan, steps, changed files with their
  diffs and code review, each session's screen, the task's documents and the Secrets screen.
  Where your role card speaks of a terminal app, in this task that is the ai_sloth window.
- Your folder (the code): $(cfg "cwd.$role"). The task's group folder: $G (notes/, reports/, points/, the plan,
  decisions.md). Nothing else on this machine is the task's.
- Each session runs in its own terminal, kept by the app. Message another one with
  \`$HC send $issue-<name> "<message>"\`, read its screen with \`$HC read --lines 80 $issue-<name>\`, and see which
  are running with \`$HC ls --label group=$issue\`. One that stopped is missing there: bring it back with
  \`$SKILL/scripts/group.sh restart $issue <name>\` (it keeps its history).
- Task documents: the user reads them in the window. Use your tools mcp__notepad__read, mcp__notepad__write and
  mcp__notepad__edit for every report and anything to come back to (details further down).
- Guidelines, the user's rules for every task: $("$PY" "$SKILL/scripts/rules.py" names 2>/dev/null || echo "none (they could not be read)").
  Read each one in full with mcp__notepad__guidelines (its name) before you plan or write code, and follow them.
  Only the user changes them, in the window; no session writes their folder. A line that ends in a \`check:\` tag is
  also checked by machine: an edit that breaks a code rule is refused before it is written, the check after each
  build step flags one made any other way, and a plan or approach card that breaks a plan rule is refused. A false
  alarm is never worked around: the builder sends \`QUESTION Point <n> — rule <id> at <file>:<line> is a false alarm
  because <why>\` with the lines word for word, and the coordinator puts a waiver card to the user.
- Secrets: the user saves them in the window's Secrets screen; they stay saved through every restart and stop, and
  only the user removes them. Use one only with your tool mcp__notepad__use_secret (names, and a command using
  \$NAME); mcp__notepad__list_secrets gives the names. You never see a value (details further down).
- Terminals the user sees too: mcp__notepad__open_terminal (name, command) opens a tab in the window's panel; mcp__notepad__close_terminal ends it.
- After a restart you keep your history: read $G/notes/$role.md, then carry on.
- Git (the guard enforces it): one task, one branch. Never make another branch or change to one (git branch <name>,
  checkout -b or <branch>, switch, worktree add); if one is needed, tell the user in a note. Free to use: status, diff,
  log, show and old commits, add, restore, stash, cherry-pick, rebase and pull --rebase. Never merge: rebase instead.
  A commit, a push and a pull request each run only for an approval card the user approved: nothing reaches GitHub
  without the user's yes. Git runs only in your folder's repositories.
- Nothing outside the task's folders, the group folder and the temp folder is changed (the guard enforces it). When
  something elsewhere needs changing, tell the user in a note and give the exact command for them to run.
- A picture goes with a note (\`group.sh note\`): a markdown table in the text, \`--with <spec.json>\` (a flow diagram,
  bar or line chart), \`--mermaid <file>\` or \`--image <file>\` (a screenshot).

ENVIRONMENT
  fi
  local st; st="$(jq -r --arg r "$role" '.agents[$r].step // empty' "$G/group.json")"
  if [ -n "$st" ]; then "$PY" "$SKILL/scripts/steps.py" prompt "$st" >>"$out" || die "step $st cannot be used (said above); $role was not started"
    "$PY" "$SKILL/scripts/session_tools.py" learnings "$G" >>"$out" || die "the learnings for $role could not be read (said above); $role was not started"
  else cat "$(jq -r --arg c "$card" --arg d "$SKILL/roles/$card.md" '.roles[$c] // $d' <<<"$PJ")" >>"$out"; fi
  while IFS= read -r inc; do
    k="$(jq -r .file <<<"$inc")"
    if jq -e '.sections | length > 0' <<<"$inc" >/dev/null; then
      while IFS= read -r sec; do
        grep -q "^$sec" "$k" || die "$(jq -r .name <<<"$inc") section '$sec' not found in $k"
        printf '\n' >>"$out"; awk -v h="^$sec" '$0 ~ h {on=1; print; next} /^## / {on=0} on' "$k" >>"$out"
      done < <(jq -r '.sections[]' <<<"$inc")
    else
      printf '\n' >>"$out"; awk 'NR==1 && /^---$/ {fm=1; next} fm && /^---$/ {fm=0; next} !fm' "$k" >>"$out"
    fi
  done < <(jq -c --arg c "$card" '.includes[$c] // [] | .[]' <<<"$PJ")
  printf '\n' >>"$out"; cat "$(jq -r --arg d "$SKILL/roles/approvals.md" '.roles.approvals // $d' <<<"$PJ")" >>"$out"
  printf '\n' >>"$out"; cat "$SKILL/roles/writing.md" >>"$out"
  ! sloth || { printf '\n'; "$PY" "$SKILL/scripts/window.py" guide "$issue" "$role" "$(cfg "cwd.$role")"; } >>"$out"
  if [ "$(jq -r '.front // empty' "$G/group.json")" = ai_sloth ]; then
    { printf '\n## Secrets and ai_sloth (every role)\n\n'
      cat <<SECRETS
- The user saves tokens, passwords and API keys for this task in the ai_sloth window (Secrets, in its side bar) or
  with \`ai_sloth secret add NAME\`. They live in the desktop keyring. Use one only with mcp__notepad__use_secret:
  names ["API_TOKEN"] and command \`curl -H "Authorization: Bearer \$API_TOKEN" ...\` run in the task's folder with
  only those secrets loaded, and the output comes back with every value masked as [secret]. The first use of a
  secret with a program asks the user with an approval card; call it again once they approve. Loading secrets in
  your own shell, printing, tracing (set -x, -v), listing the environment, writing one to a file and reading the
  keyring or decrypting one are refused.
- Which names are saved: mcp__notepad__list_secrets, or \`ai_sloth secrets ${issue#sloth-}\` (names and dates, never values).
- A secret is missing, refused or expired: say so in a note and ask the user to add it in the window's Secrets
  screen. Never ask for a value in the chat, never print, echo or copy one, and never open the files under
  $G/credentials.
- Environment files are closed to every session of this task: .env, .env.local, prod.env, env.yml, env.yaml and the
  like, in any folder and in git. So are key files: .pem, .key, id_rsa and the like, and anything in .ssh, .aws or
  .gnupg; the user sees them in the window, you never do. A guard refuses reading, searching, printing, copying or editing one. You may check
  that such a file is there (\`ls\`, \`test -e\`), nothing more; a file that only lists the names (.env.example) is
  open. A value you need is one the user saves in the window's Secrets screen: ask for it by name in a note.
  The guard goes by what a command could open, so it also refuses a wildcard that reaches such a file (\`cat *\`) and
  a search of a folder that holds one. Search a sub-folder, or say which files: a file pattern on the Grep tool
  (\`*.ts\`), \`grep -r --include='*.ts'\`, \`rg -g '*.ts'\`.
- This group has one shared working folder: builder and tester work in the same files, and there is no separate
  tester copy. It is managed with ai_sloth, not claude-group.
- The task has documents the user sees in the window and every session can use. You have three tools for them:
  mcp__notepad__read, mcp__notepad__write (a title and the text, as markdown) and mcp__notepad__edit (the id of a
  document of your own and its whole new text). You change only documents you wrote; only the user removes one. The same from the shell: \`$SKILL/scripts/group.sh pad $issue\` reads them,
  \`... pad $issue <your role> "<title>" "<text>"\` writes, \`... pad $issue <your role> edit <id> "<title or
  empty>" "<text>"\` changes a document, \`... pad $issue <your role> pin last\` keeps a note you sent.
  A remark on one line of code is an info comment (mcp__notepad__add_comment with kind info), not a document.
- Every report is a task document, so the user can read it in the window: a build report, a test report, a review,
  a full run, an investigation, any answer too long for a note. Write it there as it is (change the same document when
  the report changes; do not add a second one), then send a short note that names it. A report file that a
  note names is made a document by the note command itself. The documents also keep what is worth coming back to:
  a decision and its reason, a command that works, a finding. They are not a way to tell the user something happened:
  that is still a note. The user writes and pins there too: read them when they point to one.
- One web page only: the progress board (your role card calls it the issue board or the Tracker). Publish it as
  your role card says and save its link in group.json as "board". Change it only when a step of the task changes
  (plan agreed, built, tested, reviewed, done) or the list of points changes, never for a single note: every change
  costs model calls. Finished work is recorded on the board.
- No Plan page, no Things done page and no Scratchpad. The ai_sloth window shows the plan, every note and every
  report, and an answer too long for a note goes in a task document or a report file, with a short note that names
  it. Skip every step of your role card that makes or fills those three pages; the tool for page comments is switched
  off; \`group.sh checked\` asks for no Things done entry.
- A picture with a note (\`--with <file.json>\`, drawn under the note's text) when words are hard to follow: how
  something moves or fails, numbers that compare or change, or the user asks for a diagram or to be walked through
  something. Answer those with a note picture, never a web page. The note's text still says the result. One question
  per picture, labels of 4 words at most. A spec over a limit is refused with the reason: fix it and send again.
  Two kinds:
  - {"type": "flow", "question": "<ends with ?, 12 words at most>", "title": "<the answer, 12 words at most>",
    "summary": "<the same, 40 words at most>", "direction": "TB" or "LR", "nodes": [{"id": "job", "label": "Job record", "mark": "good" or "bad"}],
    "edges": [{"from": "job", "to": "tpl", "label": "2 fills", "dashed": true}]}. 3 to 8 nodes, 2 to 10 edges;
    direction, mark, an edge's label and dashed are optional.
  - {"type": "chart", question, title, summary as above, "tag": "measured", "inferred" or "illustrative", "source":
    "<needed with measured>", "mark": "bar" or "line", "data": {"values": [{"jobs": 10, "steps": 9, "when":
    "After"}]}, "encoding": {"x": {"field": "jobs", "type": "quantitative", "nominal", "ordinal" or "temporal",
    "title": "Jobs"}, "y": {"field": "steps", "type": "quantitative", "title": "Steps"}, "color": {"field":
    "when"}}, "rule": {"y": 60, "label": "limit 60"}, "note": {"x": 31, "series": "After", "text": "22 steps"}}.
    Bar: 3 to 12 rows, no color. Line: 3 to 30 points a line; color only for 2 lines, and then note needs series.
    rule and note are optional. Say "measured" only for numbers you measured.
- A screenshot or other picture file with a note: add \`--image <file>\` (png, jpg, gif or webp; 4 at most). The
  window shows it under the note's text, and the user can open it large.
- Answer in the chat, not on a web page. The window draws a note's text, its tables, a note picture, attached
  screenshots and the task's documents, so use those. Make a web page (an Artifact) only when the user asks for one, or when
  the answer cannot be shown that way (say why in the note that links to it). The progress board is the one
  standing page.

## Approval cards (this outranks every other rule in this prompt about asking for or receiving a yes)

In this task the user's yes is never a typed word. Typing "go" or "yes" approves nothing; a note or a plan that asks
for a yes is refused.
- Two levels of yes. The plan (WHAT): \`group.sh plan\` publishes it and puts its approval card on the user's screen
  by itself. The card shows the plan's table as it is (what changes, why, what else it changes), so a plan lists only
  work still to do, in the user's words: never a row that is already done, and never which session or which code does
  it. Approving the plan builds nothing. The approach (HOW), one card per point: the builder writes
  points/<n>-approach.json (kind approach, below), the coordinator issues it unchanged with \`group.sh card\`, and no
  code changes and no data is written for that point before the user approves that card. The user may approve or
  reject single steps of it: a rejected step's files stay closed until a new version of the card is approved.
- A guard keeps the code closed: only the builder writes in the task's folder, and only the files of the approved
  steps of an approach card. Anything else is refused before it runs; the builder asks with
  \`QUESTION Point <n> — need <file> because <why>\`, and the answer is a new version of the approach card for the
  user (\`--replaces c<n>\`), never a yes from the coordinator.
- After every turn two models check what really changed against the approved approach. Any difference, however small,
  puts a deviation card on the user's screen (the engine issues it; nobody writes one). Work goes on; the builder
  gives its reason per item (REASON). Approve (keep it): \`group.sh do\`. Reject: the builder puts back only what the
  card lists and changes nothing else until the next clean check.
- To commit or push (coordinator only): write the card as JSON to a file
  in the group folder and run \`$SKILL/scripts/group.sh card $issue <file>\` (add re:N when it answers the user's
  message N; \`--replaces c<n>\` for a changed card). One exact action per card; a push always has its own card.
- A pull request is never opened or changed without a card. After the push is done, write a pull-request card (the
  pushed branch into the base branch, with the exact title and description); to change an open pull request's title
  or description, a pull-request-edit card. \`group.sh do\` opens or changes it, as the user's own GitHub account.
- The user's answer arrives as "[from the user, card c<n> version <v> (<kind>)] Approve", "... Change: <their
  words>" or "... Reject: <their words>".
  - Approve: run \`$SKILL/scripts/group.sh do $issue c<n>\`, typed exactly so, as a command of its own. It makes the
    commit, the push or the pull request itself, records the plan as agreed, saves an approach's starting point
    (building may start on it; it says which rejected steps stay closed), or keeps a deviation.
  - Change: issue the changed card with \`--replaces c<n>\`. Reject: do not do it; carry on with what needs no yes.
- A guard refuses, from the shell, every git command that can create a commit, move a branch or change a remote
  (commit, push, merge, pull, rebase, revert, cherry-pick, a reset to another commit, deleting or forcing a branch),
  and every GitHub command (\`gh\`) that does more than read. Reading, \`git fetch\`, staging, stashing and changing
  branch run as usual. A commit, a push, and opening a pull request or changing its title and description run only
  through \`group.sh do\`; the others (merge, close, comment, review) have no card, so say what is
  needed in a note and the user does it.
- The user's answers and settings are theirs alone: the card files, the plan's approvals, the settings file and this
  task's own record are never written by a session, and ai_sloth's own scripts are never run or changed by one.
  Use the \`group.sh\` commands this prompt names, run as written here; with \`ai_sloth\`, only ls, status, logs and
  secrets.
- A question from the user such as "commit it?" is answered with the card (or a note saying why not), never by
  doing it.
- Words the user may not know: a name the team coined, an internal label, an abbreviation. Give each its meaning for
  this task on the note itself: \`--term "<the term, as the note writes it>=<what it is here, 25 words at most>"\`
  (repeat for each). The window underlines the term and shows the meaning on a click; there is no "Words:" line. A
  term explained once in this task needs no second explanation. A word the user dropped may not be used again.
- A question of yours (a question note) shows in the window with an answer box. Say how it is answered: add
  \`--answer one --choice "<first>" --choice "<second>"\` (2 to 6 choices, the user picks one), \`--answer many\` with
  choices (any number of them), or nothing (the user types). The answer arrives as "[from the user, message N] Q<n>:
  <what they picked or typed>".
- The card file: {"type": "approval", "kind": <one of the kinds below>, "title": <12 words at most>, "why": <25 words
  at most>, "scope": "main issue" or "side work", "what_will_happen": [1 to 4 lines], "what_else_changes": [0 to 3
  lines], "after_approve_you_will_be_asked": [what needs its own card next], "exact": {...}}. \`exact\` per kind:

| kind | exact |
|---|---|
| commit | "repo" (folder), "branch", "tree" (\`git write-tree\` of the staged files), "files": [{"path", "add", "del"}] (\`git diff --cached --numstat\`), "message" (the whole commit message) |
| push | "repo", "remote", "commit" (full id), "branch" (the branch on the remote) |
| pull-request | "repo", "base" (the branch it goes into), "head" (the pushed branch it comes from, on origin), "title", "body" (the whole description), optional "draft": true |
| pull-request-edit | "repo", "number" (the open pull request), "title", "body" (the new title and the whole new description) |
| approach | "plan_version", "point", "rows" (plan rows it covers), "steps": [{"step", "what", "how"}], "files": [{"repo", "path", "change": edit/new/delete, "why", "step"}], "commands": [{"cmd", "where", "effect": write/delete/migrate/start, "count"}] or "none", "systems": [{"name", "shared_with", "access"}] or "none", "constants": [{"name", "old", "new"}] or "none", "data_changed" and "data_deleted" (lines with counts, or "none"), "test_data": keep or delete, "undo", "check": [{"case", "input", "expected"}] (one per step at least: how the code will be confirmed), "effort" ("S, M or L: why"), "blast_radius" ("who: what"), "untouched" |
| waiver | "rule" (its id), "repo", "path" (inside the repo), "text" (the lines the rule refused, word for word), "why" (why it is a false alarm) |
| lint-rule | "words" (the user's rule as they said it), "scope" ("global", or the framework it is for: react, vue, next, django, fastapi), "enforce": per language it is for, {"javascript": {"linter": "eslint", "rule", "plugin" (its npm package, when not core), "options" (a list)}} or {"python": {"linter": "ruff", "rule" (a code or a list)}} |

The ai_sloth commands, for reference:
SECRETS
      printf '\n```\n'; "${AI_SLOTH_BIN:-$AI_SLOTH_DESKTOP/ai_sloth}" help 2>/dev/null || true; printf '```\n'; } >>"$out"
  fi
  team_section "$role" >>"$out"
  local f; while IFS= read -r f; do printf '\n' >>"$out"; cat "$f" >>"$out"; done < <(jq -r '.sections[]' <<<"$PJ")
  if sloth; then
    local sr; sr="$("$PY" "$SKILL/scripts/rules.py" read "Session rules" 2>/dev/null | jq -r '.text // empty')" || sr=""
    [ -z "$sr" ] || printf '\n## Session rules (the user'"'"'s guideline of that name, in full; they bind you in every task)\n\n%s\n' "$(sed '1{/^# /d}' <<<"$sr" | sed '/./,$!d')" >>"$out"
  fi
  [ -z "$st" ] || step_handoff "$role" >>"$out" || die "the handoff headings cannot be read (said above); $role was not started"
  echo "$out"
}

team_section() {
  local me="$1" usual extra
  jq -e 'has("agents")' "$G/group.json" >/dev/null 2>&1 || return 0
  usual="$(jq -r '((.roles // []) == ["coordinator"]) or ([(.roles // []) == ["coordinator", "builder", "tester"], ([.agents // {} | to_entries[] | .value.role == .key] | all)] | all)' "$G/group.json")"
  if [ "$usual" != true ] && [ "$(jq -r '.card // empty' "$G/group.json")" != solo ]; then
    printf '\n## Your team in this task (this outranks what your role card says about who is in the team)\n\n'
    printf 'The user chose the preset "%s" for this task. Its sessions, each reached with `%s send %s-<name> "<message>"`:\n\n' \
      "$(jq -r '.preset // "custom"' "$G/group.json")" "$HC" "$issue"
    printf '| Name | Role card | You |\n|---|---|---|\n'
    jq -r --arg me "$me" '.roles[] as $n | "| \($n) | \(.agents[$n].role // $n) | \(if $n == $me then "this is you" else "" end) |"' "$G/group.json"
    printf '\n- "The builder" and "the tester" in your role card mean every session with that role card here. A message for one of several names it: `[group %s] BUILD Point 2 (topic)` goes to the session meant to build it.\n' "$issue"
    printf -- '- Notes, reports and member files carry your own name (%s), for example `group.sh note %s %s ...` and notes/%s.md.\n' "$me" "$issue" "$me" "$me"
    if [ -z "$(jq -r '[.roles[] as $n | (.agents[$n].role // $n)] | map(select(. == "tester")) | .[0] // empty' "$G/group.json")" ]; then
      printf -- '- This team has no tester. Where the role card sends work to the tester (TEST, the full run), the coordinator sends it to a builder, who runs the cases and reports as the tester would. Say so in the note that reports a result.\n'
    fi
    [ "$(jq -r '[.roles[] as $n | (.agents[$n].role // $n)] | map(select(. == "builder")) | length' "$G/group.json")" -le 1 ] \
      || printf -- '- Several builders share one working folder. The coordinator gives each its own files in the brief ("## May touch"); a builder never edits a file given to another.\n'
  fi
  local sk="" s; while IFS= read -r s; do grep -qiF -- "$s" "$G/prompts/$me.md" 2>/dev/null || sk+="${sk:+, }$s"; done < <(jq -r --arg r "$me" '.agents[$r].skills // [] | .[]' "$G/group.json")
  [ -z "$sk" ] || printf '\n## Skills for you in this task\n\nUse these skills when they fit: %s.\n' "$sk"
  extra="$(jq -r --arg r "$me" '.agents[$r].instructions // empty' "$G/group.json")"
  if [ "$(jq -r --arg r "$me" '.agents[$r].member // false' "$G/group.json")" = true ]; then
    printf '\n## Your role in this task (the user wrote this when adding you to the running task)\n\n'
    printf 'You were added to this task while it ran. You report to the coordinator: it hands you work (messages "[group %s] ..."), and each finished reply of yours reaches it by itself. Work within your role card; this text says what the user wants from you:\n\n%s\n' "$issue" "$extra"
    return 0
  fi
  [ -z "$extra" ] || printf '\n## Extra instructions for you in this task (the user wrote these in their settings)\n\n%s\n' "$extra"
}

words() {
  grep -vE '^(\*\*)?(What happened:|What I need from you:|Nothing needed)(\*\*)?$|^\| *Question *\| *Why I ask *\| *Answer changes *\| *Default *\|$' <<<"$1" \
    | sed -E 's/^[[:space:]]*[-*][[:space:]]+//; s/\*\*//g; s/\|/ /g; s/(^|[[:space:]])[-:]{3,}([[:space:]]|$)/ /g' | wc -w
}

unexplained() {
  local t tf
  [ -f "$READABLE" ] || return 0
  tf="$(mktemp)"; printf '%s\n' "$1" | sed -E 's/(^|[^[:alnum:]_])msg:[a-z][0-9]+/\1/g' >"$tf"
  t="$("$PY" "$READABLE" lint "$tf" 2>&1)" || p+=("Unexplained terms: ${t#labels a reader cannot look up: }. Say what each is where it first appears, for example 'ABC-12 (the login timeout bug)', or leave it out.")
  rm -f "$tf"
}

labels_back() {
  local found
  found="$(awk '/^[[:space:]]*```/{c=!c; next} !c && !/^[[:space:]]*\|/' <<<"$1" \
    | grep -oP "(?:(?<![Ii]n )\b(?:[Tt]est )?[Cc]ases? [0-9]+|\bTC-?[0-9]+|\b[Oo]ption [A-Z0-9]|\b[Ii]tems? [0-9]+|\b[Tt]he (?:first|second|third|fourth|fifth|last) (?:issue|option|case|item|question|finding|one))\b(?!\s*[(:—–])" \
    | sort -u | paste -sd, | sed 's/,/, /g' || true)"
  [ -z "$found" ] || p+=("$found may point back to something the user cannot see here. Often it reads better said in full ('the case where a reminder goes to the wrong technician') or spelled out beside the label: 'case 5 (a reminder goes to the wrong technician)'.")
}

readable() {
  local text="$1" lim="${2:-}" w
  if [ -n "$lim" ]; then
    w="$(words "$text")"
    [ "$w" -le "$lim" ] || p+=("It is $w words; the limit is $lim. Keep the outcome, drop how you got there; the user asks for more if they want it.")
    awk '/^[[:space:]]*[-*] [^:|]{1,40}: /{n++; if (n >= 3) f = 1; next} {n = 0} END {exit !f}' <<<"$text" \
      && p+=("Three or more bullets share one shape ('X: Y'). Put them in a small table, one row each.") || true
  fi
  ! grep -qiE '(see|as) above|as (discussed|mentioned|before)|mentioned earlier|(earlier|last|previous) note' <<<"$text" \
    || p+=("It points to something the user may not have seen ('above', 'as discussed', 'the earlier note'). Say that part again in a few words.")
  labels_back "$text"
  ! grep -qE '\|[[:space:]]*(✅|❌|⏳|➖|⚠️)[[:space:]]*\|' <<<"$text" || p+=("A table cell holds a status icon alone. Give every status an icon plus a word: ✅ passed, ❌ failed.")
  unexplained "$text"
  asks_yes "$text"
}

asks_yes() {
  local lines
  lines="$(grep -viE '\bcards?\b' <<<"$1" || true)"
  if sloth && [ -z "${ASK_OK:-}" ] && grep -qiE '\b(say|type|reply|answer)[[:space:]]+(go|yes|ok)\b|\b(need|needs|want|await|awaiting|waiting for|give me|send me|on) your (go|yes|ok|approval)\b|\b(ok|okay) to (commit|push|post|build|start)\b|\b(shall|should|can|may) I (commit|push|post|build|start|go ahead)\b|\bwant me to\b|\bapprove\b' <<<"$lines"; then
    p+=("It asks for a yes in words. An approval is asked only with an approval card: group.sh card $issue <spec.json>. Take the request out of this text.")
  fi
  return 0
}

filler() {
  ! grep -qiE "great question|i hope this helps|let me know if|feel free to|happy to help|certainly!" <<<"$1" \
    || p+=("It has filler ('Great question', 'I hope this helps', 'Let me know if', 'Feel free to', 'Happy to help', 'Certainly!'). Take it out; say only what the user needs.")
}

explained() {
  local text="$1" r cand; shift
  r="$(printf '%s' "$text" | "$PY" "$SKILL/scripts/terms.py" resolve "$G" "$@")"
  while IFS= read -r l; do [ -z "$l" ] || p+=("$l"); done < <(jq -r '.problems[]' <<<"$r")
  mapfile -t cand < <(jq -r '.candidates[]' <<<"$r")
  [ "${#p[@]}" -gt 0 ] || [ "${#cand[@]}" -eq 0 ] || term_check "$text" "${cand[@]}"
  tj="$(jq -c .terms <<<"$r")"
}

term_check() {
  local text="$1"; shift
  local out s0 log="$G/notes/model-check.log" title prompt c plain=() jargon=()
  mkdir -p "$G/notes"; s0=$(date +%s.%N); title="$(jq -r '.task_title // empty' "$G/group.json" 2>/dev/null || true)"
  prompt="A busy user reads the note below. They know the task (${title:-not named}), the product and everyday work words, but not the team's own names for things.
From the list of phrases taken from the note, name only those a newcomer could not understand without an explanation: coined names, nicknames, internal labels, unexplained abbreviations or codes ('the work list', 'scanner login', 'gate B', 'the v2 path').
Plain English is fine even when the note does not define it ('the reminder email', 'a test run', 'the booked visit'). When unsure, the phrase is plain.
Answer with JSON only, no prose: {\"jargon\": []} with phrases copied exactly from the list."
  out="$(timeout "$CHECK_TIMEOUT" "$CHECK_CMD" -p --model haiku --tools "" --strict-mcp-config --no-session-persistence \
    --setting-sources "" --system-prompt "$prompt" "Phrases: $(printf '%s; ' "$@")"$'\n\nThe note:\n'"$text" 2>/dev/null | sed -n '/{/,/}/p' | jq -c . 2>/dev/null)" || out=""
  if [ -z "$out" ] || ! jq -e '.jargon | type == "array"' <<<"$out" >/dev/null 2>&1; then
    printf '%s %.1fs terms not checked (the check failed or took over %ss); let through\n' "$(now)" "$(echo "$(date +%s.%N) - $s0" | bc)" "$CHECK_TIMEOUT" >>"$log"; return 0
  fi
  printf '%s %.1fs terms %s of %s phrases\n' "$(now)" "$(echo "$(date +%s.%N) - $s0" | bc)" "$out" "$#" >>"$log"
  for c in "$@"; do
    if jq -e --arg c "$c" '.jargon | map(ascii_downcase) | index($c | ascii_downcase)' <<<"$out" >/dev/null; then jargon+=("$c"); else plain+=(--plain "$c"); fi
  done
  [ "${#plain[@]}" -eq 0 ] || "$PY" "$SKILL/scripts/terms.py" judged "$G" "${plain[@]}"
  [ "${#jargon[@]}" -eq 0 ] || "$PY" "$SKILL/scripts/terms.py" flagged "$G" "${jargon[@]}"
}

words_for() {
  local t="$1"; shift
  printf '%s' "$t" | READABLE_RULES="$RULES" READABLE_SHORTHAND="$SHORTHAND" "$PY" "$SKILL/scripts/note_words.py" "$G" "$@" 2>/dev/null \
    || echo '{"line": "", "unresolved": []}'
}

model_check() {
  local text="$1" out s0 log="$G/notes/model-check.log" title prompt w flagged=()
  mkdir -p "$G/notes"; s0=$(date +%s.%N); title="$(jq -r '.task_title // empty' "$G/group.json" 2>/dev/null || true)"
  prompt="You check one short note shown to a busy user. The user knows the task (${title:-not named}), the product and everyday work words, but has only this note in front of them: not the code, not other notes, not the plan, not the team's own labels.
${4:-The note is free-form: a 'Task:' line and, when the note answers them, 'You asked:' with their own words; then the note, whose first line is its answer and title. A last line 'Words:' gives the meaning of the team's own words.}
A term the note explains, in its 'Words:' line or in brackets right after the term, is known.
List only terms a stranger could not look up or guess: coined labels, nicknames, internal names, unexplained abbreviations or codes. Plain English and the task's own words are fine, even if the note does not define them.
Examples. Unknown: 'the TRX flow', 'the work list' (which list?), 'gate B', 'the v2 path', 'PLA-12' with no description. Known: 'reminder emails', 'technician', 'the booked visit', 'text reminders', 'the shared code', 'a test'.
When unsure, the term is known: list only clear cases.
stands_alone is false only if the user could not tell what happened or what is asked of them.
Answer with JSON only, no prose: {\"unknown_terms\": [], \"stands_alone\": true, \"missing\": \"what context is missing, or empty\"}"
  out="$(timeout "$CHECK_TIMEOUT" "$CHECK_CMD" -p --model haiku --tools "" --strict-mcp-config --no-session-persistence \
    --setting-sources "" --system-prompt "$prompt" "${3:-}$text${2:+$'\n'$2}" 2>/dev/null | sed -n '/{/,/}/p' | jq -c . 2>/dev/null)" || out=""
  if [ -z "$out" ] || ! jq -e 'has("stands_alone")' <<<"$out" >/dev/null 2>&1; then
    printf '%s %.1fs not checked (the check failed or took over %ss); let through\n' "$(now)" "$(echo "$(date +%s.%N) - $s0" | bc)" "$CHECK_TIMEOUT" >>"$log"; return 0
  fi
  printf '%s %.1fs %s\n' "$(now)" "$(echo "$(date +%s.%N) - $s0" | bc)" "$out" >>"$log"
  local terms
  mapfile -t flagged < <(jq -r '.unknown_terms // [] | .[] | select(type == "string" and length > 0)' <<<"$out")
  w="$(words_for "$text" "${flagged[@]}")"; WORDS="$(jq -r .line <<<"$w")"; terms="$(jq -r '.unresolved | join(", ")' <<<"$w")"
  [ -z "$terms" ] || p+=("A reader who saw nothing else would not know: $terms. Say what each is in brackets right after its first use, for example 'ABC-12 (the login timeout bug)'; the check accepts that form. Or leave it out.")
  jq -e '.stands_alone != false' <<<"$out" >/dev/null || p+=("It does not make sense on its own. Missing: $(jq -r '.missing // "context"' <<<"$out")")
}

first_message() {
  local st; st="$(jq -r --arg r "$1" '.agents[$r].step // empty' "$G/group.json")"
  if [ "$1" = qa ]; then
    printf 'You are the Q&A agent of task %s. Your role card is in your system prompt; follow it.\nGroup folder: %s\nWorking folder: %s\n\n%s\n' \
      "$issue" "$G" "$(cfg cwd.qa)" "${QA_ASK:-Wait for the first question from the user.}"; return
  fi
  if is_helper "$1"; then
    printf 'You are %s, a helper chat of task %s. Your role card is in your system prompt; follow it.\nGroup folder: %s\nWorking folder: %s\nHelper: %s\nYour handoff file: %s\n\nWait for the first message from the user.\n' \
      "$1" "$issue" "$G" "$(cfg "cwd.$1")" "$SKILL/scripts/group.sh" "$(jq -r --arg n "$1" '.agents[$n].handoff' "$G/group.json")"; return
  fi
  if [ -n "$st" ]; then
    printf 'You are %s, the session for step %s of task %s. Your step is in your system prompt; follow it.\nGroup folder: %s\nWorking folder: %s\nHelper: %s\n%s\n' \
      "$1" "$st" "$issue" "$G" "$(cfg "cwd.$1")" "$SKILL/scripts/group.sh" \
      "$(jq -r --arg r "$1" 'if .agents[$r].after then "Read the last step'"'"'s handoff file now: \(.agents[$r].after)" else "Begin your step now." end' "$G/group.json")"; return
  fi
  if [ "$(jq -r '.card // empty' "$G/group.json")" = solo ]; then
    printf 'You are the solo session of %s: planner and builder in one. Your role card is in your system prompt; follow it.\nGroup folder: %s\nWorking folder: %s\nHelper: %s\nDo your role card'"'"'s "On start" steps now.\n' \
      "$issue" "$G" "$(cfg cwd.coordinator)" "$SKILL/scripts/group.sh"; return
  fi
  cat <<EOF
You are the $(kind "$1")$([ "$(kind "$1")" = "$1" ] || echo " named $1") of the session group for issue $issue. Your role card is in your system prompt; follow it.
Group folder: $G (group.json holds the folders and session ids).
Builder worktree: $(cfg cwd.builder)
Tester worktree: $(cfg cwd.tester)
Helper: $SKILL/scripts/group.sh
Do your role card's "On start" steps now.
EOF
}

plan_ok() {
  local f="$1" h
  [ -s "$f" ] || die "$(basename "$f") is missing: send the builder 'PLAN Point N' first (read only, no edits)"
  for h in '## Approach' '## Critique of the brief' '## Could break'; do
    grep -q "^$h" "$f" || die "$(basename "$f") needs '$h'"
  done
}

case "$cmd" in

  restart)
    role="${1:-}"; is_helper "$role" || is_role "$role"
    "$HC" kill "$issue-$role" >/dev/null 2>&1 || true
    "$HC" rm "$issue-$role" >/dev/null 2>&1 || true
    launch "$role" "You were restarted. Read $G/notes/$role.md, then carry on with your role card." ;;

  checked)
    n="${1:-}"; [[ "$n" =~ ^[0-9]+$ ]] || die "point number required"
    printf -- '- %s [coordinator] point %s checked and recorded in Things done\n' "$(now)" "$n" >>"$G/decisions.md"
    echo ok ;;

  check-report)
    f="${1:-}"; [ -s "$f" ] || die "report $f is missing or empty"
    form=""; [ "${2:-}" != --form ] || form="${3:-}"
    case "$form" in ""|detail|again|how) ;; *) die "check-report: --form is detail, again or how" ;; esac
    case "$(basename "$f")" in [0-9]*-plan.md) plan_ok "$f"; echo ok; exit 0 ;; esac
    grep -q '^## For the human' "$f" || die "$(basename "$f") needs '## For the human' first: point and topic, outcome, decision needed (60 words at most)"
    w="$(awk '/^## For the human/{on=1;next} /^## /{on=0} on' "$f" | wc -w)"; [ "$w" -le 60 ] || die "'For the human' is $w words; keep it to 60"
    cap=300; [ -z "$form" ] || cap=1200
    w="$(awk '/^## Appendix/{exit} !/^[[:space:]]*\|/' "$f" | wc -w)"; [ "$w" -le "$cap" ] || die "$w words above '## Appendix' (tables not counted); keep it to $cap"
    if [ -n "$form" ]; then
      rg="$(cd "$(dirname "$f")/.." && pwd)"
      r="$( set +eu; if [ -f "$rg/group.json" ] && [ -e "$rg/secrets.sh" ]; then . "$rg/secrets.sh" >/dev/null 2>&1; fi
        "$PY" "$SKILL/scripts/report_form.py" "$f" "$form" "$rg")" || die "the report's form could not be checked: $r"
      [ -z "$r" ] || die "$(basename "$f") as a $form report:"$'\n'"$r"
    fi
    case "$(basename "$f")" in *-test.md|*-check.md|full-run.md)
      grep -qE '^\| *Behaviour *\|' "$f" \
        || die "test report: results go in the matrix, header row '| Behaviour |' then the conditions that apply (see section 2 of ${READABLE%/*}/standard.md)" ;;
    esac
    grep -q '^## Skills used' "$f" || die "$(basename "$f") needs a '## Skills used' section (it may sit under the Appendix)"
    skills="$(awk '/^## Skills used/{on=1;next} /^## /{on=0} on' "$f")"
    d="$(cd "$(dirname "$f")" && pwd)"; while [ "$d" != / ] && [ ! -f "$d/group.json" ]; do d="$(dirname "$d")"; done
    if [ -f "$d/group.json" ]; then
      G="$d"; need_parts
      while IFS=$'\t' read -r glob pat say; do
        [[ $(basename "$f") == $glob ]] || continue
        grep -qE "$pat" <<<"$skills" || die "$say"
      done < <(jq -r '.report_rules[] | .reports[] as $g | [$g, .pattern, .say] | @tsv' <<<"$PJ")
    fi
    case "$(basename "$f")" in
      *-build.md) grep -q '^## Differs from plan' "$f" || die "build report needs '## Differs from plan': what the build changed from the acknowledged plan and why, or 'None'" ;;
    esac
    [ ! -f "$READABLE" ] || "$PY" "$READABLE" lint "$f" "For the human" >&2 || die "fix the 'For the human' section"
    p=(); unexplained "$(awk '/^[[:space:]]*```/{c=!c; next} !c' "$f")"; [ "${#p[@]}" -eq 0 ] || die "$(basename "$f"): ${p[0]}"
    echo ok ;;

  prompt) build_prompt "${1:?role}" ;;

  workspace)
    copy() {
      local role="$1" dir repos d
      dir="$(cfg "cwd.$role")"
      repos="$(for d in "$dir"/*/; do [ -e "$d/.git" ] || continue
        read -r add del < <(git -C "$d" diff --numstat HEAD 2>/dev/null | awk '{a += $1; r += $2} END {print a + 0, r + 0}')
        jq -nc --arg r "$(basename "$d")" --arg p "${d%/}" --arg b "$(git -C "$d" branch --show-current 2>/dev/null)" \
          --argjson c "$(git -C "$d" status --porcelain 2>/dev/null | wc -l)" --argjson a "$add" --argjson x "$del" \
          '{repo: $r, path: $p, branch: $b, changed: $c, added: $a, removed: $x}'
      done | jq -s .)"
      jq -nc --arg role "$role" --arg dir "$dir" --argjson r "$repos" '{role: $role, folder: $dir, repos: $r}'
    }
    jq -n --arg i "$issue" --argjson b "$(copy builder)" --argjson t "$(copy tester)" --arg at "$(now)" \
      --arg sc "$(jq -r '.scratch // empty' "$G/group.json")" --arg bd "$(jq -r '.board // empty' "$G/group.json")" \
      --arg pl "$(jq -r '.plan // empty' "$G/group.json")" --arg dn "$(jq -r '.done // empty' "$G/group.json")" \
      '{issue: $i, plan: $pl, done: $dn, scratch: $sc, board: $bd, copies: [$b, $t], updated: $at}' ;;

  note)
    from="${1:-}"; kind="${2:-}"; text="${3:-}"; rep="" re="" asked="" pic="" mmd=""; imgs=()
    atype=""; choices=(); targs=(); fform="" fwhy="" aq="" awhy="" achanges="" adefault=""; set -- "${@:4}"
    while [ $# -gt 0 ]; do
      case "$1" in
        --answer) atype="${2:-}"; shift || true ;;
        --question) aq="${2:-}"; shift || true ;;
        --why) awhy="${2:-}"; shift || true ;;
        --changes) achanges="${2:-}"; shift || true ;;
        --if-no-answer|--default) adefault="${2:-}"; shift || true ;;
        --form) fform="${2:-}"; fwhy="${3:-}"; shift 2 || shift || true ;;
        --choice) choices+=("${2:-}"); shift || true ;;
        --term) targs+=(--term "${2:-}"); shift || true ;;
        --with) pic="${2:-}"; shift || true ;;
        --mermaid) mmd="${2:-}"; shift || true ;;
        --image) imgs+=("${2:-}"); shift || true ;;
        *) if [[ $1 =~ ^re:([0-9]+)$ ]]; then re="${BASH_REMATCH[1]}"; else rep="$1"; fi ;;
      esac
      shift || true
    done
    [ "${#targs[@]}" -eq 0 ] || sloth || die "note: --term is for tasks started with ai_sloth"
    [ -z "$pic" ] || sloth || die "note: --with (a picture) is for tasks started with ai_sloth"
    [ -z "$mmd" ] || sloth || die "note: --mermaid (a diagram) is for tasks started with ai_sloth"
    if [ "${#imgs[@]}" -gt 0 ]; then
      sloth || die "note: --image is for tasks started with ai_sloth"
      [ "${#imgs[@]}" -le 4 ] || die "note: 4 pictures at most with one note"
      for i in "${imgs[@]}"; do
        [ -f "$i" ] || die "note: picture file $i not found"
        case "${i,,}" in *.png|*.jpg|*.jpeg|*.gif|*.webp) ;; *) die "note: --image takes a png, jpg, gif or webp file: $i" ;; esac
        [ "$(stat -c %s "$i")" -le 10485760 ] || die "note: $i is larger than 10 MB"
      done
    fi
    ans=null
    if [ -n "$atype" ] || [ "${#choices[@]}" -gt 0 ]; then
      sloth || die "note: --answer and --choice are for tasks started with ai_sloth"
      [ "$kind" = question ] || die "note: --answer and --choice belong to a question note"
      atype="${atype:-one}"
      case "$atype" in
        text) [ "${#choices[@]}" -eq 0 ] || die "note: --answer text takes no choices (the user types the answer)" ;;
        one|many) [ "${#choices[@]}" -ge 2 ] && [ "${#choices[@]}" -le 6 ] || die "note: --answer $atype needs 2 to 6 --choice lines" ;;
        *) die "note: --answer is text (the user types), one (one choice) or many (any number of the choices)" ;;
      esac
      for c in ${choices[@]+"${choices[@]}"}; do
        [ -n "${c// }" ] && [ "$(wc -w <<<"$c")" -le 12 ] || die "note: a choice is 1 to 12 words: $c"
      done
      ans="$(jq -nc --arg t "$atype" '{type: $t, choices: $ARGS.positional}' --args ${choices[@]+"${choices[@]}"})"
    fi
    if [ -n "$re" ]; then
      asked="$(jq -rs --argjson n "$re" '.[$n - 1].text // empty' "$G/talk-sent.jsonl" 2>/dev/null || true)"
      [ -n "$asked" ] || die "note: there is no user message $re (the number comes from '[from the user, message N]')"
    fi
    form=""
    if [ -n "$fform" ]; then
      sloth && [ -n "$re" ] || die "note: --form goes with re:N, in a task started with ai_sloth"
      case "$fform" in how|fix|again|detail|status|plain) ;; *) die "note: --form is one of how, fix, again, detail, status, plain" ;; esac
      [ -n "${fwhy// }" ] || die "note: --form $fform \"<why>\": say why the user's words call for this form"
    fi
    if sloth && [ -n "$re" ]; then
      pk=""; [ "$re" -le 1 ] || pk="$("$PY" "$SKILL/scripts/ask_kind.py" "$(jq -rs --argjson n "$re" '.[$n - 2].text // empty' "$G/talk-sent.jsonl")")"
      form="$("$PY" "$SKILL/scripts/ask_kind.py" "$asked" ${pk:+"$pk"})"
      if [ -n "$fform" ]; then
        mkdir -p "$G/notes"
        jq -nc --arg at "$(now)" --argjson n "$re" --arg r "$form" --arg f "$fform" --arg w "$fwhy" '{at: $at, re: $n, rule: $r, form: $f, why: $w}' >>"$G/notes/form-overrides.jsonl"
        form="$fform"
      fi
    fi
    task="$(jq -r '.task_title // empty' "$G/group.json" 2>/dev/null || true)"
    frame="${task:+Task: $task$'\n'}${asked:+You asked: \"$asked\"$'\n'}"
    is_worker "$from" || die "note: who it is from must be one of this task's sessions: $(roles | tr '\n' ' ')"
    [ -n "$text" ] || die "note: the text is missing (full plain sentences, in quotes)"
    [ "$kind" != approve ] || die "note: an approval is asked with a card, not a note: group.sh card $issue <spec.json>"
    case "$kind" in info|question|status) ;;
      *) die "note: the kind must be info (a result or progress), question (a decision for the user) or status (where things stand; the script builds it)" ;; esac
    [ -z "$rep" ] || [ -e "$rep" ] || [ -e "$G/$rep" ] || die "note refused: report file $rep not found"
    [ -z "$rep" ] || [ -e "$rep" ] || rep="$G/$rep"
    if [ "$kind" = status ]; then
      [ "$from" = coordinator ] || die "note: a status note is the coordinator's"
      p=(); readable "$text"
      [ "$(tail -n +2 <<<"$text" | grep -cvE '^[[:space:]]*-[[:space:]]+[^[:space:]]|^[[:space:]]*$')" = 0 ] \
        || p+=("A status note's text is one line (what is going on, in plain words), then up to 3 bullets ('- ...') of your own; the script adds the table.")
      [ "$(grep -cE '^[[:space:]]*-[[:space:]]' <<<"$text")" -le 3 ] || p+=("More than 3 bullets: keep 3; the table says the rest.")
      if [ "${#p[@]}" -gt 0 ]; then
        { echo "note refused; the user has not seen it. Fix every point below and run the same note command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
        exit 1
      fi
      st="$("$PY" "$SKILL/scripts/note_words.py" "$G" --state)"; plan="$(jq -r .plan <<<"$st")"
      l1="$(head -1 <<<"$text")"
      t="**${task:-This task}: ${l1%.}**"$'\n'
      bl="$(tail -n +2 <<<"$text" | grep -E '^[[:space:]]*-' || true)"; [ -z "$bl" ] || t+="$bl"$'\n'
      t+="$("$PY" "$SKILL/scripts/note_words.py" "$G" --status)"$'\n'
      if [ -z "$plan" ]; then t+="| The plan | Not written yet | — | — |"
      elif jq -e .agreed <<<"$st" >/dev/null; then t+="| The plan | ✅ ${plan#*, } | — | — |"
      else t+="| The plan | ⏳ ${plan#*, } | — | — |"$'\n'"⏳ waiting for your yes on the plan's approval card"; fi
      jq -nc --arg at "$(now)" --arg t "$t" --arg a "$asked" --arg n "$re" --arg form "$form" \
        '{at: $at, from: "coordinator", kind: "info", text: $t, report: null, by: "script"} + (if $a == "" then {} else {re: ($n | tonumber), asked: $a} end)
         + (if $form == "" then {} else {form: $form} end)' >>"$G/inbox.jsonl"
      echo ok; exit 0
    fi
    p=()
    hint='Only these hold a message back; everything else the script finds comes back as a hint after "ok".\n'
    [ "$kind" = info ] || form=""
    asktext="$(printf '%s\n' "$aq" "$awhy" "$achanges" "$adefault" ${choices[@]+"${choices[@]}"})"
    [ "$kind" = question ] || [ -z "${asktext//[[:space:]]/}" ] || die "note: --question, --why, --changes and --if-no-answer belong to a question note"
    ASK_OK=1 readable "$text"$'\n'"$asktext"
    ids="$(grep -oiE "\b(card|msg|message|note|comment)s? [a-z][0-9]+\b|\bstep[0-9]+\b" <<<"$text"$'\n'"$asktext" | sort -u | paste -sd, | sed 's/,/, /g' || true)"
    [ -z "$ids" ] || p+=("Ids the user cannot read: $ids. Name the thing in words ('the cases card', 'Step 1 (Brainstorm)'), or link it in words: [your question about staging](msg:u12).")
    tj=null
    if sloth; then
      WORDS=""
      explained "$text" ${targs[@]+"${targs[@]}"}
    else
    WORDS="$(words_for "$text" | jq -r .line)"
    [ "${#p[@]}" -gt 0 ] || [ "$CHECK_MODE" != refuse ] || model_check "$text" "$WORDS" "$frame"
    fi
    hints=(${p[@]+"${p[@]/#/Hint: }"}); p=()
    asks_yes "$text"
    askj=null
    if [ "$kind" = question ]; then
      [ -n "${aq// }" ] || p+=("A question for the user goes on the question card: add --question \"<the question>\" (send_message: ask {question, ...}). Nothing is lost: send the same text again with it.")
      missing=""
      [ -n "${awhy// }" ] || missing+=" --why"
      [ -n "${achanges// }" ] || missing+=" --changes"
      [ -n "${adefault// }" ] || missing+=" --if-no-answer"
      [ -z "$missing" ] || hints+=("Hint: the card has no$missing. The user often decides faster seeing why you ask, what each answer changes and what happens with no answer.")
      ! grep -qiE "\b(commit|commits|committed|committing|push|pushes|pushed|pushing|pull requests?|PR|merge|merges|merged)\b|\b(past|around|despite|bypass|bypasses|bypassing) the guard\b" <<<"$adefault" \
        || grep -qiE "\b(wait|waits|waiting|hold|holds|held|nothing|not|no|never|until|stays?)\b|n't" <<<"$adefault" \
        || p+=("With no answer, the card would commit, push, open a pull request or edit past the guard: \"$adefault\". Only the user may approve those, so with no answer they wait. Say so in if_no_answer (--if-no-answer), as \"Nothing is pushed; it waits for your answer\".")
      askj="$(jq -nc --arg q "$aq" --arg w "$awhy" --arg c "$achanges" --arg d "$adefault" '{question: $q, why: $w, changes: $c, if_no_answer: $d}')"
    else
      ! awk '/^[[:space:]]*```/{c=!c; next} !c && !/^[[:space:]]*(>|#)/' <<<"$text" | grep -qE '\?(\**)([[:space:]]|$)' \
        || p+=("It asks the user a question. A question for the user goes on the question card, so it reaches the 'waiting for you' pin: send_message with ask {question, why, changes, if_no_answer, choices}, or group.sh note $issue $from question \"<text>\" --question \"...\". Nothing is lost: send the same text with the question on its card.")
    fi
    claims="$(grep -iE "\b(server|service|app|site|frontend|backend|api|port|localhost)" <<<"$text" | grep -iE "\b(is|are|it.?s|now|stays?) (up|running|live|listening)\b|\b(up|running|listening) (at|on)\b|\bstarted\b" || true)"
    if [ -n "$claims" ]; then
      addrs="$(grep -oE "(https?://)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):[0-9]+[^[:space:]|)*]*" <<<"$claims" | sed -E 's/[.,;:]+$//' | sort -u || true)"
      [ -n "$addrs" ] || p+=("It says a service is up or running but names no address. Give the address (for example http://localhost:<port>); the gate checks that it answers.")
      for a in $addrs; do
        [[ $a == http* ]] || a="http://$a"
        curl -s -o /dev/null -m 2 "$a" || p+=("It says $a is up, but $a does not answer now. Check that it runs first.")
      done
    fi
    pj=null
    if [ -n "$pic" ]; then
      [ -e "$pic" ] || [ ! -e "$G/$pic" ] || pic="$G/$pic"
      r="$("$PY" "$VIZ" check "$pic" 2>/dev/null || true)"
      if [ "$(jq -r '.ok // false' <<<"$r" 2>/dev/null)" = true ]; then pj="$(jq -c . "$pic")"
      else
        n0="${#p[@]}"
        while IFS= read -r l; do [ -z "$l" ] || p+=("The picture ($(basename "$pic")): $l"); done < <(jq -r '.problems[]?' <<<"$r" 2>/dev/null)
        [ "${#p[@]}" -gt "$n0" ] || p+=("The picture ($(basename "$pic")) could not be checked: give --with a JSON file.")
      fi
    fi
    mj=null
    if [ -n "$mmd" ]; then
      while IFS= read -r l; do [ -z "$l" ] || p+=("The diagram: $l"); done < <("$PY" "$SKILL/scripts/window.py" mermaid <"$mmd")
      mj="$(jq -Rs . <"$mmd")"
    fi
    if [ "${#p[@]}" -gt 0 ]; then
      mkdir -p "$G/notes"
      jq -nc --arg at "$(now)" --arg f "$from" --arg k "$kind" --arg t "$text" '{at: $at, from: $f, kind: $k, text: $t, problems: $ARGS.positional}' \
        --args "${p[@]}" >>"$G/notes/refused.jsonl"
      { echo "note refused; the user has not seen it. Fix every point below and run the same note command again:"
        printf -- '- %s\n' "${p[@]}"
        printf "$hint"; } >&2
      exit 1
    fi
    fj='[]'
    for i in ${imgs[@]+"${imgs[@]}"}; do
      mkdir -p "$G/attachments"; d="$G/attachments/$(date +%s%N)-$(basename "$i" | tr -c 'A-Za-z0-9._-' '_')"; cp "$i" "$d"
      fj="$(jq -c --arg n "$(basename "$i")" --arg p "$d" '. + [{name: $n, path: $p, kind: "image"}]' <<<"$fj")"
    done
    jq -nc --arg at "$(now)" --arg f "$from" --arg k "$kind" --arg t "$text${WORDS:+$'\n'$WORDS}" --arg r "$rep" --arg a "$asked" --arg n "$re" --argjson ans "$ans" --argjson terms "$tj" --argjson pic "$pj" --argjson files "$fj" --arg form "$form" --argjson mmd "$mj" --argjson ask "$askj" \
      '{at: $at, from: $f, kind: $k, text: $t, report: (if $r == "" then null else $r end)} + (if $ask == null then {} else {ask: $ask} end) + (if $pic == null then {} else {picture: $pic} end)
       + (if $mmd == null then {} else {mermaid: $mmd} end)
       + (if $form == "" then {} else {form: $form} end)
       + (if $files == [] then {} else {files: $files} end)
       + (if $a == "" then {} else {re: ($n | tonumber), asked: $a} end) + (if $ans == null then {} else {answer: $ans} end)
       + (if $terms == null or $terms == {} then {} else {terms: $terms} end)' >>"$G/inbox.jsonl"
    echo ok
    [ "${#hints[@]}" -eq 0 ] || printf '%s\n' "${hints[@]}"
    if sloth && [ -n "$rep" ] && [ -s "$rep" ]; then
      rt="$(basename "$rep")"
      rid="$("$0" pad "$issue" json 2>/dev/null | jq -r --arg t "$rt" 'map(select(.title == $t)) | .[0] | [.id, (.by | if . == "user" then "you" else ltrimstr("agent:") end)] | @tsv' 2>/dev/null || true)"
      if [ -n "${rid%%$'\t'*}" ]; then "$0" pad "$issue" "${rid#*$'\t'}" edit "${rid%%$'\t'*}" "" "$(cat "$rep")" >/dev/null || true
      else "$0" pad "$issue" "$from" "$rt" "$(cat "$rep")" >/dev/null || true; fi
    fi
    adv="$G/notes/advice-$from.txt"
    if [ "$CHECK_MODE" != refuse ] && ! sloth; then
      [ ! -s "$adv" ] || { echo "A reader with only your previous note in front of them (the user already has it; do not send it again):"; sed 's/^/- /' "$adv"; rm -f "$adv"; }
      ( p=(); model_check "$text" "$WORDS" "$frame"; [ "${#p[@]}" -eq 0 ] || printf '%s\n' "${p[@]}" >"$adv" ) </dev/null >/dev/null 2>&1 &
      disown
    fi ;;

  title)
    [ -n "${1:-}" ] || die "title: give a plain task name, for example \"Wrong technician in reminder emails\""
    [ "$(wc -w <<<"$1")" -le 10 ] || die "title: keep it to 10 words"
    jq --arg t "$1" '.task_title=$t' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    echo ok ;;

  plan)
    v="$(sed -n 's/^version: //p;/^---$/q' "$G/plan.md" 2>/dev/null || true)"; v="${v:-0}"
    a="$(jq -r --argjson v "$v" 'select(.version == $v) | "\(.at) \"\(.text)\""' "$G/plan-approvals.jsonl" 2>/dev/null | tail -1 || true)"
    src="${1:-}"
    if [ -z "$src" ]; then
      [ "$v" != 0 ] || die "no plan yet: write one and run group.sh plan $issue <file>"
      [ -n "$a" ] && { echo "version $v agreed: $a"; exit 0; }
      echo "version $v waits for the user's yes: do nothing it covers yet"; exit 1
    fi
    [ -s "$src" ] || [ -s "$G/$src" ] || die "plan file $src is missing or empty"
    [ -s "$src" ] || src="$G/$src"
    text="$(cat "$src")"; p=()
    details="$(sed -n '/^\*\*Row details:\*\*/,$p' <<<"$text" | tail -n +2)"
    text="$(sed '/^\*\*Row details:\*\*/,$d' <<<"$text")"
    readable "$text" 200
    for h in 'What I understood' 'Main issue or side work' 'Side effects' 'Rules'; do
      grep -qE "^\*\*$h:\*\*" <<<"$text" || p+=("Add the line '**$h:**' followed by its answer.")
    done
    ! grep -iE "(yes|approv|\bgo\b|permission)" <<<"$text" | grep -qiE "\b(start|stop|restart|run)[a-z]* (the |your |its |my |local |own )*(server|service|tests?)\b|\bstatus check" \
      || p+=("It puts a routine action behind a yes. Starting or stopping local servers, status checks and local test runs need no approval; only changing code, commits, pushes, posts and anything outside this machine do.")
    grep -qE '^\| *What changes *\| *Why *\| *Side effect *\|' <<<"$text" || p+=("Add the plan table: | What changes | Why | Side effect |, one row per change.")
    rows="$(awk '/^\| *What changes/{on=1;next} on && /^\|/{n++} on && !/^\|/{on=0} END{print n - 1}' <<<"$text")"
    [ "$rows" -le 5 ] || p+=("The plan table has $rows rows; keep 5 at most (split the work into points).")
    if [ -n "${details// }" ]; then
      readable "$details" $((rows * 60))
      while IFS= read -r l; do
        [ -n "${l// }" ] || continue
        [[ $l =~ ^([0-9]+)\.\ (.+)$ ]] || { p+=("Row details: each line is '<row number>. <why, longer> Touches: <files or areas>'; not: $l"); continue; }
        n="${BASH_REMATCH[1]}"
        [ "$n" -ge 1 ] && [ "$n" -le "$rows" ] || p+=("Row details: row $n does not exist; the table has $rows rows.")
        [[ $l == *"Touches: "* ]] || p+=("Row details: row $n needs 'Touches: <files or areas it changes>'.")
        [ "$(wc -w <<<"${BASH_REMATCH[2]}")" -le 60 ] || p+=("Row details: row $n is over 60 words; keep the why and what it touches.")
      done <<<"$details"
    fi
    [ "${#p[@]}" -gt 0 ] || model_check "$text${details:+$'\n'Row details:$'\n'$details}" "" "" "The text is a plan the user must agree to, in a fixed form: four labelled lines (What I understood, Main issue or side work, Side effects, Rules), a table of changes, and a detail line per row."
    [ -z "${details// }" ] || text="$text"$'\n**Row details:**\n'"$details"
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "plan refused; the user has not seen it. Fix every point below and run the same plan command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    v=$((v + 1)); mkdir -p "$G/plans"
    { printf 'version: %s\nwritten: %s\n---\n' "$v" "$(now)"; printf '%s\n' "$text"; } >"$G/plan.md.tmp" && mv "$G/plan.md.tmp" "$G/plan.md"
    cp "$G/plan.md" "$G/plans/$v.md"
    printf -- '- %s [coordinator] plan version %s shown to the user, waiting for their yes\n' "$(now)" "$v" >>"$G/decisions.md"
    open="$("$PY" "$CARDS" list "$G" | jq -r '[.[] | select(.kind == "implement" and .newest and (.state | IN("waiting", "approved", "change")))][0].id // empty')"
    "$PY" "$CARDS" plan-spec "$G" >"$G/cards.plan.json"
    c="$("$PY" "$CARDS" new "$G" "$G/cards.plan.json" ${open:+--replaces "$open"})" || die "the plan's approval card could not be made: $(jq -r '.problems | join(" ")' <<<"$c")"
    rm -f "$G/cards.plan.json"
    jq -nc --arg at "$(now)" --argjson c "$c" '{at: $at, from: "coordinator", kind: "card", card: $c.id, version: $c.version}' >>"$G/inbox.jsonl"
    echo "plan version $v is on the user's screen with its approval card $(jq -r .id <<<"$c"). Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...] Approve', then run: $0 do $issue $(jq -r .id <<<"$c")" ;;

  inbox|inbox-new)
    f="$G/inbox.jsonl"; total=0; [ ! -f "$f" ] || total="$(wc -l <"$f")"
    if [ "$cmd" = inbox-new ]; then
      from="$(cat "$G/inbox.seen" 2>/dev/null || echo 0)"
      [ "$total" -gt "$from" ] || exit 0
      echo "$total" >"$G/inbox.seen"
      echo "New notes from the group for the user ($((total - from))). Tell the user each one; group.sh inbox $issue shows earlier ones."
    elif [ "${1:-}" = --all ] || [ "$total" -le 10 ]; then from=0
    else from=$((total - 10)); fi
    [ "$total" -gt 0 ] || { echo "no notes yet"; exit 0; }
    sed -n "$((from + 1)),${total}p" "$f" | jq -r '{info: "Result", question: "Decision needed", approve: "Waiting for your yes"}[.kind] as $k
      | "- \($k), from the \(.from), \(.at):\n  " + (if .asked then "You asked: \"\(.asked)\"\n  " else "" end)
        + "\(.text | gsub("\n"; "\n  "))" + (if .report then "\n  Full report: " + .report else "" end)
        + (if .ask then "\n  Question: \(.ask.question)\n  Why I ask: \(.ask.why)\n  What each answer changes: \(.ask.changes)\n  With no answer: \(.ask.if_no_answer // .ask.default)" else "" end)' ;;

  card)
    sloth || die "card: approval cards are for tasks started with ai_sloth"
    spec="${1:-}"; shift || true
    [ -s "$spec" ] || [ -s "$G/$spec" ] || die "card: give the card's JSON file (see 'Approval cards' in your prompt)"
    [ -s "$spec" ] || spec="$G/$spec"
    re=""; rep=()
    while [ $# -gt 0 ]; do
      case "$1" in re:[0-9]*) re="${1#re:}" ;; by:?*) rep+=(--by "${1#by:}") ;; --replaces) rep+=(--replaces "${2:-}"); shift ;; *) die "card: unknown argument $1" ;; esac
      shift || true
    done
    text="$(jq -r '[.title, .why, (.what_will_happen // [])[], (.what_else_changes // [])[], (.after_approve_you_will_be_asked // [])[],
      (if .kind == "approach" then (.exact.steps // [])[] | .what? else empty end)] | map(select(type == "string")) | .[]' "$spec" 2>/dev/null)" \
      || die "card: $spec is not JSON"
    p=(); ASK_OK=1 readable "$text" $((120 + 20 * $(jq '[.exact.steps? // [] | .[]?] | length' "$spec" 2>/dev/null || echo 0)))
    if [ "${#p[@]}" -eq 0 ]; then
      c="$("$PY" "$CARDS" new "$G" "$spec" "${rep[@]}")" || mapfile -t p < <(jq -r '.problems[]' <<<"$c")
    fi
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "card refused; the user has not seen it. Fix every point below and run the same card command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    jq -nc --arg at "$(now)" --argjson c "$c" --arg n "$re" \
      '{at: $at, from: "coordinator", kind: "card", card: $c.id, version: $c.version} + (if $n == "" then {} else {re: ($n | tonumber)} end)' >>"$G/inbox.jsonl"
    printf -- '- %s [coordinator] card %s version %s (%s) shown to the user, waiting for their answer\n' "$(now)" "$(jq -r .id <<<"$c")" "$(jq -r .version <<<"$c")" "$(jq -r .kind <<<"$c")" >>"$G/decisions.md"
    echo "card $(jq -r .id <<<"$c") version $(jq -r .version <<<"$c") is on the user's screen. Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...]': Approve → $0 do $issue $(jq -r .id <<<"$c"); Change → a new version with --replaces $(jq -r .id <<<"$c"); Reject → do not do it." ;;

  doing)
    role="${1:-}" n="${2:-}" st="${3:-}" what="${4:-}"
    is_worker "$role" || die "doing: who it is must be one of this task's sessions: $(roles | tr '\n' ' ')"
    [[ $n =~ ^[0-9]+$ ]] || die "doing: give the point's number"
    [[ $st =~ ^([0-9]+)/([0-9]+)$ ]] && [ "${BASH_REMATCH[1]}" -ge 1 ] || die "doing: the step is <step>/<total>, for example 3/5"
    s="${BASH_REMATCH[1]}" tot="${BASH_REMATCH[2]}"
    [ "$s" -le "$tot" ] || die "doing: step $s is past $tot"
    [ -n "${what// }" ] && [ "$(wc -w <<<"$what")" -le 10 ] || die "doing: say what you are doing in 10 words at most, in quotes"
    steps="$("$PY" "$CARDS" list "$G" 2>/dev/null | jq --argjson n "$n" '[.[] | select(.kind == "approach" and .exact.point == $n)] | last | .exact.steps // empty | length' 2>/dev/null || true)"
    if [ -z "$steps" ] && [ -f "$G/points/$n-plan.md" ]; then
      steps="$(awk '/^## Approach/{on=1;next} /^## /{on=0} on && /^\|/ && !/^\|[-: |]+$/' "$G/points/$n-plan.md" | tail -n +2 | wc -l)"
      [ "$steps" -gt 0 ] || steps=""
    fi
    [ -f "$G/points/$n.md" ] || [ -n "$steps" ] || die "doing: there is no point $n (no brief points/$n.md and no approach card for it)"
    [ "$(kind "$role")" != builder ] || [ -z "$steps" ] || [ "$tot" = "$steps" ] || die "doing: point $n has $steps steps on its approach; the total is $steps, not $tot"
    mkdir -p "$G/doing"
    jq -nc --arg at "$(now)" --arg r "$role" --argjson p "$n" --argjson s "$s" --argjson t "$tot" --arg w "$what" \
      '{at: $at, role: $r, point: $p, step: $s, total: $t, what: $w}' >"$G/doing/$role.json.tmp" && mv "$G/doing/$role.json.tmp" "$G/doing/$role.json"
    echo ok ;;

  unanswered)
    [ -f "$G/group.json" ] && sloth || die "unanswered: for tasks started with ai_sloth"
    "$PY" "$SKILL/scripts/note_words.py" "$G" --unanswered \
      | jq -r 'if length == 0 then "every message of the user has a reply" else .[] | "message \(.n): no reply yet, waiting \(.waited / 60 | floor) min" end' ;;

  cards)
    sloth || die "cards: approval cards are for tasks started with ai_sloth"
    "$PY" "$CARDS" list "$G" | jq -r '(["CARD", "VERSION", "KIND", "STANDS", "TITLE"]), (.[] | [.id, .version, (.kind // "?"), .state, (.title // "")]) | @tsv' | column -t -s $'\t' ;;

  do)
    sloth || die "do: approval cards are for tasks started with ai_sloth"
    [[ "${1:-}" =~ ^c[0-9]+$ ]] || die "do: name the card, for example c3 (group.sh cards $issue lists them)"
    was="$(jq -r '.stage // empty' "$G/stage.json" 2>/dev/null || true)"
    "$PY" "$CARDS" do "$G" "$1" || exit 1
    to="$(jq -r '.stage // empty' "$G/stage.json" 2>/dev/null || true)"
    if [ -n "$to" ] && [ "$to" != "$was" ]; then
      id="$(jq -r '.steps[.stage - 1] // empty' "$G/stage.json")"
      [ -z "$id" ] || "$0" step-start "$issue" "$id"
    fi ;;

  flow)
    sloth || die "flow: only an ai_sloth task runs a flow"
    "$PY" "$SKILL/scripts/stages.py" start "$G" "${1:-}" "${2:-}" >/dev/null || exit 1
    id="$(jq -r '.steps[.stage - 1]' "$G/stage.json")"
    if [ -z "$(jq -r '[(.agents // {})[] | select(.step)] | last | .step // empty' "$G/group.json")" ]; then "$0" step-start "$issue" "$id"
    else echo "$issue already runs its steps (step $id now)"; fi ;;

  back)
    sloth || die "back: only an ai_sloth task runs steps"
    "$PY" "$SKILL/scripts/stages.py" back "$G" "${1:-}" "${2:-}" || exit 1
    "$0" step-start "$issue" "$1" ;;

  glance)
    h="$(jq -r --arg c "$(running_step)" '.agents[$c].handoff // ([(.agents // {})[] | select(.step)] | last | .handoff) // empty' "$G/group.json" 2>/dev/null)"
    [ -n "$h" ] || die "glance: no step of this task has run yet"
    exec "$PY" "$SKILL/scripts/steps.py" glance "$h" ;;

  build-check)
    sloth || die "build-check: only an ai_sloth task has one"
    build_check ;;

  end-step)
    sloth || die "end-step: only an ai_sloth task runs one session per step"
    cur="$(running_step)"; [ -n "$cur" ] || { echo "no step session runs in $issue"; exit 0; }
    "$HC" kill "$issue-$cur" >/dev/null 2>&1 || true
    jq --arg p "$cur" '.roles -= [$p]' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    "$PY" "$SKILL/scripts/db.py" end-step "$G" "$cur" || die "end-step: $cur stopped, but the task database could not record it (said above)"
    echo "ended $cur of $issue" ;;

  step-start)
    sloth || die "step-start: only an ai_sloth task runs one session per step"
    id="${1:-}"; "$PY" "$SKILL/scripts/steps.py" field "$id" id >/dev/null || exit 1
    prev="$(running_step)"
    name="$(jq -r --arg id "$id" '[(.agents // {}) | to_entries[] | select(.value.step == $id)] | last | .key // empty' "$G/group.json")"
    [ -z "$name" ] || [ "$name" != "$prev" ] || { echo "$name already runs step $id of $issue"; exit 0; }
    model="$(jq -r --arg i "$id" '.models[$i] // empty' "$G/stage.json" 2>/dev/null || true)"
    [ -n "$model" ] || model="$("$PY" "$SKILL/scripts/steps.py" field "$id" model)"
    effort="$(jq -r --arg i "$id" '.efforts[$i] // empty' "$G/stage.json" 2>/dev/null || true)"
    [ -n "$effort" ] || effort="$("$PY" "$SKILL/scripts/steps.py" field "$id" effort)"
    k="$("$PY" "$SKILL/scripts/steps.py" field "$id" kind)"; k="${k:-builder}"
    case "$k" in builder|tester|app) ;; *) die "step-start: step $id has kind $k, which is not builder, tester or app" ;; esac
    mkdir -p "$G/docs/handoffs"
    [ -z "$prev" ] || "$0" end-step "$issue" >/dev/null
    if [ "$k" = app ]; then
      [ -f "$SKILL/scripts/$id.py" ] || die "step-start: step $id is done by the app itself, and its script $id.py is not there yet"
      "$PY" "$SKILL/scripts/$id.py" card "$G" || die "step-start: the $id card could not be made (said above)"
      exit 0
    fi
    after="$(jq -r --arg p "$prev" 'if $p == "" then "" else .agents[$p].handoff end' "$G/group.json")"
    n="$(jq '[(.agents // {})[] | select(.step)] | length + 1' "$G/group.json")"
    if [ -n "$name" ]; then
      sid="$("$PY" "$SKILL/scripts/db.py" step-session "$G" "$name")"; [ -n "$sid" ] || die "step-start: the task database has no session for $name"
      jq --arg n "$name" --arg a "$after" '.roles += [$n] | if $a == "" then . else .agents[$n].after = $a end' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    else
      name="step$n"; sid="$(uuidgen)"
      ! taken "$name" || die "step-start: $name is taken in this task"
      jq --arg n "$name" --arg id "$id" --arg k "$k" --arg m "$model" --arg e "$effort" --arg h "$G/docs/handoffs/$name.md" --arg a "$after" '
        .roles = ((.roles // ["coordinator", "builder", "tester"]) + [$n])
        | .agents[$n] = ({role: $k, step: $id, handoff: $h} + (if $m == "" then {} else {model: $m} end)
            + (if $e == "" then {} else {effort: $e} end) + (if $a == "" then {} else {after: $a} end))
        | .cwd[$n] = (.cwd.builder // .cwd.coordinator)' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    fi
    "$PY" "$SKILL/scripts/db.py" start-step "$G" "$name" "$id" "$n" "$sid" "$k" "$model" "$effort" \
      || die "step-start: the task database could not record $name (said above); nothing was started"
    again="Your step runs again."; [ -z "$after" ] || again+=" Read the handoff file of the step before now: $after"
    "$PY" "$SKILL/scripts/user_skills.py" check "$G" "$name" "$id" >/dev/null || die "step-start: the user skill check for $id failed (said above)"
    launch "$name" "$again"
    echo "started $name for step $id of $issue" ;;

  doc)
    sloth || die "doc: the task's documents are for tasks started with ai_sloth"
    exec "$PY" "$SKILL/scripts/task_docs.py" "${1:-}" "$G" "${@:2}" ;;

  report)
    sloth || die "report: reports are for tasks started with ai_sloth"
    by="${1:-}"; kind="${2:-}"; title="${3:-}"; f="${4:-}"; summary="${5:-}"
    case "$kind" in report|plan|doc) ;; *) die "report: the kind is report, plan or doc" ;; esac
    [ -f "$f" ] || die "report: give the markdown in a file"
    text="$(cat "$f")"; prose="$(awk '/^```mermaid/{m=1; next} m && /^```/{m=0; next} !m' <<<"$text")"
    [ -n "$summary" ] || summary="$(grep -m1 '[^[:space:]]' <<<"$prose" | sed -E 's/^#+[[:space:]]*//')"
    p=(); ASK_OK=1 readable "$prose" 1000000; filler "$prose"; explained "$prose"
    while IFS= read -r l; do [ -z "$l" ] || p+=("A diagram: $l"); done < <(awk '/^```mermaid/{m=1; print "%%next"; next} m && /^```/{m=0; next} m' <<<"$text" \
      | "$PY" "$SKILL/scripts/window.py" mermaid --blocks)
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "report refused; the user has not seen it. Fix every point below and write it again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    exec "$PY" "$SKILL/scripts/task_docs.py" add "$G" "$by" "$title" "$text" "$summary" "$kind" ;;

  comment)
    sloth || die "comment: review comments are for tasks started with ai_sloth"
    exec "$PY" "$SKILL/scripts/comments.py" "${1:-}" "$G" "${@:2}" ;;

  pad)
    exec "$PY" "$SKILL/scripts/task_pad.py" "$G" "$@" ;;

  team)
    d="${1:-}"; [ -d "$d" ] || die "team: the working folder must exist"; d="$(cd "$d" && pwd)"
    "$HC" get "$issue-coordinator" >/dev/null 2>&1 && die "$issue is already running (group.sh stop $issue)"
    if [ ! -f "$G/group.json" ]; then
      lp="$("$PY" "$SETTINGS" launch ${2:+"$2"})" || die "team: nothing started"
    fi
    mkdir -p "$G"/{points,reports,notes,members}
    [ -f "$G/decisions.md" ] || printf '# Decisions for %s (coordinator writes, everyone reads)\n\n' "$issue" >"$G/decisions.md"
    [ -f "$G/group.json" ] || jq -n --arg d "$d" --arg at "$(now)" --argjson lp "$lp" \
      --arg s1 "$(uuidgen)" \
      '($lp.agents | map(.name)) as $names
       | {created: $at, front: "ai_sloth", preset: $lp.preset, roles: ["coordinator"],
          agents: ($lp.agents | map({key: .name, value: {role, model, effort, instructions, skills}}) | from_entries),
          board: null,
          cwd: ((["builder", "tester"] + $names) | map({key: ., value: $d}) | from_entries),
          sessions: {coordinator: $s1}}
       | if ($lp.agents | map(.role) | index("solo")) then .card = "solo" else . end' >"$G/group.json"
    [ -f "$G/build-baseline.json" ] || { "$PY" "$SKILL/scripts/rules.py" baseline "$G" >/dev/null 2>&1 & }
    for r in $(roles); do launch "$r" "$(first_message "$r")"; done
    echo "group folder: $G" ;;

  stage)
    sloth && [ -f "$G/stage.json" ] || die "stage: this task has no stages (an ai_sloth task started before them)"
    case "${1:-}" in
      ""|show) "$PY" "$SKILL/scripts/stages.py" show "$G" | jq -r .line ;;
      sign) [ -n "${2:-}" ] || die "stage: group.sh stage $issue sign \"<what you checked>\""
            cur="$(running_step)"; h="$(jq -r --arg c "$cur" '.agents[$c].handoff // empty' "$G/group.json")"
            [ -z "$h" ] || "$PY" "$SKILL/scripts/steps.py" check-handoff "$h" || die "stage: the step's handoff file comes first (said above); not signed off"
            if [ "$(jq -r '.steps[.stage - 1] // empty' "$G/stage.json")" = implement ] && ! [ "$G/build-check.json" -nt "$G/prompts/${cur:-none}.md" ]; then
              rc=0; build_check >/dev/null || rc=$?
              case "$rc" in 0) echo "build check: passed" ;; 1) echo "build check: problems, listed in $G/build-check.json; put them under Not verified" ;;
                *) echo "build check: it could not run; say so under Not verified" ;; esac
            fi
            "$PY" "$SKILL/scripts/stages.py" sign "$G" "$2" ;;
      *) die "stage: group.sh stage $issue [show | sign \"<what you checked>\"]" ;;
    esac ;;

  qa)
    sloth || die "qa: the Q&A agent is for tasks started with ai_sloth"
    [ -n "${1// }" ] || die "qa: give the user's question: group.sh qa $issue \"[from the user, message N] <question>\""
    if ! taken qa; then
      jq --arg s "$(uuidgen)" '.roles = ((.roles // ["coordinator"]) + ["qa"])
        | .agents.qa = {role: "qa", model: "sonnet", effort: "medium", label: "Q&A agent"} | .cwd.qa = .cwd.coordinator | .sessions.qa = $s' \
        "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    fi
    if ! { "$HC" get "$issue-qa" >/dev/null 2>&1 && "$HC" send "$issue-qa" "$1" >/dev/null 2>&1; }; then
      "$HC" rm "$issue-qa" >/dev/null 2>&1 || true
      QA_ASK="$1" launch qa "$1" >/dev/null
    fi
    echo "asked the Q&A agent" ;;

  helper)
    use='group.sh helper <issue> new <opus|sonnet|haiku> [low|medium|high|xhigh|max] | ask <name> "<line>" | label <name> "<title>" | end <name> [--handoff]'
    sloth || die "helper: helper chats are for tasks started with ai_sloth"
    sub="${1:-}" name="${2:-}"
    [ "$sub" = new ] || is_helper "$name" || die "helper: this task has no helper chat named '$name'"
    case "$sub" in
      new)
        case "$name" in opus|sonnet|haiku) ;; *) die "helper: the model is opus, sonnet or haiku (got '$name')" ;; esac
        effort="${3:-medium}"
        case "$effort" in low|medium|high|xhigh|max) ;; *) die "helper: the effort is low, medium, high, xhigh or max (got '$effort')" ;; esac
        "$HC" get "$issue-coordinator" >/dev/null 2>&1 || die "helper: $issue is not running; resume it first"
        n=1; while jq -e --arg n "chat$n" '.agents[$n]' "$G/group.json" >/dev/null || [ -e "$G/docs/handoffs/chat$n.md" ]; do n=$((n + 1)); done
        h="$G/docs/handoffs/chat$n.md"; mkdir -p "$G/docs/handoffs"
        printf '# Chat\n\n## Decisions\n\n## Not verified\n\n## Next\n' >"$h"
        jq --arg n "chat$n" --arg m "$name" --arg e "$effort" --arg h "$h" --arg s "$(uuidgen)" \
          '.agents[$n] = {role: "helper", helper: true, model: $m, effort: $e, label: "Chat \($n | ltrimstr("chat"))", handoff: $h} | .cwd[$n] = .cwd.coordinator | .sessions[$n] = $s' \
          "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
        launch "chat$n" "" >/dev/null || { end_helper "chat$n"; die "helper: chat$n could not be started"; }
        echo "chat$n" ;;
      ask)
        [ -n "${3// }" ] || die "helper: $use"
        "$HC" send "$issue-$name" "$3" >/dev/null 2>&1 || die "helper: $name is not running"
        echo "sent to $name" ;;
      label)
        title="$(tr -s '[:space:]' ' ' <<<"${3:-}" | sed 's/^ //; s/ $//')"; title="${title:-Chat ${name#chat}}"
        [ "${#title}" -le 60 ] || die "helper: a title is 60 characters at most, on one line"
        jq --arg n "$name" --arg t "$title" '.agents[$n].label = $t' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
        echo "$name is now called $title" ;;
      end)
        if [ "${3:-}" = --handoff ]; then
          h="$(jq -r --arg n "$name" '.agents[$n].handoff' "$G/group.json")"
          "$HC" send "$issue-$name" "[from the user] I am ending this chat. Fill in your handoff file $h now, keeping its headings (## Decisions, ## Not verified, ## Next). Then run: $SKILL/scripts/group.sh helper $issue end $name" >/dev/null 2>&1 \
            || { end_helper "$name"; echo "ended $name; it was not running, so no handoff was written"; exit 0; }
          jq --arg n "$name" '.agents[$n].ending = true' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
          echo "asked $name to write its handoff; it ends itself after"; exit 0
        fi
        [ -z "${3:-}" ] || die "helper: $use"
        end_helper "$name"; echo "ended $name" ;;
      *) die "helper: $use" ;;
    esac ;;

  member)
    use="group.sh member <issue> add <name> <readonly|tester|builder> <opus|sonnet|haiku> [role-file]  (no file: the text on stdin), or member <issue> remove <name>"
    sloth || die "member: only an ai_sloth task takes a new member"
    if [ "${1:-}" = remove ]; then
      name="${2:-}"
      jq -e --arg n "$name" '.agents[$n].member == true' "$G/group.json" >/dev/null 2>&1 || die "member: this task has no member named '$name' that you added (coordinator, builder and tester stay)"
      "$HC" kill "$issue-$name" >/dev/null 2>&1 || true; "$HC" rm "$issue-$name" >/dev/null 2>&1 || true
      jq --arg n "$name" '.roles -= [$n] | del(.agents[$n], .cwd[$n], .sessions[$n])' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
      ! "$HC" get "$issue-coordinator" >/dev/null 2>&1 || "$HC" send "$issue-coordinator" "[from the user] I removed the team member $name from this task: its session is stopped; send it no more work." >/dev/null || true
      echo "removed $name from $issue"; exit 0
    fi
    [ "${1:-}" = add ] || die "member: $use"
    name="${2:-}" base="${3:-}" model="${4:-}"
    [[ $name =~ ^[a-z][a-z0-9]{0,10}$ ]] || die "member: a name is 1 to 11 small letters and digits, starting with a letter (got '$name')"
    ! taken "$name" || die "member: $name is taken in this task; pick another name"
    case "$base" in readonly|tester|builder) ;; *) die "member: it starts from readonly, tester or builder (got '$base')" ;; esac
    case "$model" in opus|sonnet|haiku) ;; *) die "member: the model is opus, sonnet or haiku (got '$model')" ;; esac
    "$HC" get "$issue-coordinator" >/dev/null 2>&1 || die "member: $issue is not running; resume it first, then add the member"
    if [ -n "${5:-}" ]; then text="$(cat -- "$5")" || die "member: cannot read $5"; else text="$(cat)"; fi
    [ -n "${text//[[:space:]]/}" ] || die "member: the role text is empty; say what this member is for"
    [ "${#text}" -le 4000 ] || die "member: the role text is ${#text} characters; 4000 at most"
    jq --arg n "$name" --arg b "$base" --arg m "$model" --arg x "$text" --arg s "$(uuidgen)" \
      '.roles += [$n] | .agents[$n] = {role: $b, model: $m, instructions: $x, member: true} | .cwd[$n] = .cwd.coordinator | .sessions[$n] = $s' \
      "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    launch "$name" ""
    "$HC" send "$issue-coordinator" "[from the user] I added a team member to this task: $name (starts from the $base card, model $model). It reports to you; hand it work with: $HC send $issue-$name \"[group $issue] <the work>\". Its role, in my words: $(tr -s '[:space:]' ' ' <<<"$text")" >/dev/null
    echo "added $name ($base, $model) to $issue" ;;

  status)
    for r in $(roles); do
      "$HC" get "$issue-$r" 2>/dev/null | jq -r --arg r "$r" '"\($r)\t\(.state // "?")\t\(.status // "?")"' || echo -e "$r\tnot running"
    done
    [ ! -f "$G/stage.json" ] || "$PY" "$SKILL/scripts/stages.py" show "$G" | jq -r .line ;;

  stop)
    for r in $({ roles | grep -vx coordinator; printf '%s\n' builder tester; } | awk '!seen[$0]++') coordinator; do
      "$HC" kill "$issue-$r" >/dev/null 2>&1 && echo "stopped $issue-$r" || true
    done
    for r in $(helpers); do end_helper "$r"; echo "ended the helper chat $r"; done
    for r in $(jq -r '.terminals // [] | .[]' "$G/group.json" 2>/dev/null); do "$HC" rm "$issue-$r" >/dev/null 2>&1 && echo "stopped $issue-$r" || true; done ;;

  archive)
    [ -f "$G/group.json" ] || die "archive: there is no task $issue"
    case "${1:-}" in
      "") "$0" stop "$issue" >/dev/null
          jq --arg at "$(now)" '.archived_at = $at' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
          echo "archived $issue, its sessions stopped; group.sh archive $issue --undo brings it back" ;;
      --undo) jq 'del(.archived_at)' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
          echo "$issue is no longer archived" ;;
      *) die "archive: group.sh archive $issue [--undo]" ;;
    esac ;;

  *) cat <<'USAGE'
Session group helper: starts, refreshes, restarts and stops the herder sessions of one issue.
  group.sh team    <issue> <folder> [preset]                       start an ai_sloth task's sessions in that folder  group.sh restart <issue> <coordinator|builder|tester>   bring one session back with its history
  group.sh note    <issue> <role> <info|question> "<text>" [report-file] [re:N]   leave a note for the user (the only way up); re:N = it answers the user's message N
  group.sh note    <issue> coordinator status "<text>" [re:N]       where things stand: your line, then a table the script builds (each session, its plan row and progress)
  group.sh note    <issue> <role> question "<text>" --question "<q>" --why "<why>" --changes "<what each answer changes>" --if-no-answer "<what happens>" [--choice "<c>" ...]   the question card
  group.sh note    ... re:N [--form <kind> "<why>"]                ai_sloth: the user's words hint at a form (ask_kind.py); --form overrides the hint, logged
  group.sh doing   <issue> <role> <point> <step>/<total> "<what>"   say which step you are on (the window's and the status note's "3 of 5")
  group.sh unanswered <issue>                                      the user's messages no note answers yet
  group.sh report  <issue> <by> <report|plan|doc> "<title>" <file.md> [summary]   ai_sloth: a page, checked like a note; Mermaid blocks drawn
  group.sh inbox   <issue> [--all]                                  print the last ten notes, or all of them
  group.sh inbox-new <issue>                                       print the notes not shown yet
  group.sh plan    <issue> [file]                                   publish the plan (new version, waiting for the user's yes); no file: is it agreed?
  group.sh title   <issue> "<plain task name>"                     the task name shown above every note
USAGE
     ;;
esac
