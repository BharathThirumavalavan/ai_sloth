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
[ -z "$cmd" ] || { issue="${1:-}"; [ -n "$issue" ] || die "issue required, for example pla-1983"; shift; }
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
helpers() { jq -r '(.agents // {}) | to_entries[] | select(.value.helper == true and .value.ended == null) | .key' "$G/group.json" 2>/dev/null; }
is_helper() { jq -e --arg n "${1:-}" '.agents[$n] | .helper == true and .ended == null' "$G/group.json" >/dev/null 2>&1; }
# end_helper <name> [kept]: kept leaves it on the board as ended; without, a session that never started is forgotten.
end_helper() {
  jq --arg n "$1" --arg at "$(now)" --arg k "${2:-}" 'if $k == "kept" then .agents[$n] |= (del(.ending) + {ended: $at}) else del(.agents[$n]) end
    | del(.cwd[$n], .sessions[$n], .models[$n])' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
  # A killed session sends no SessionEnd, so its background agents are closed here.
  "$PY" "$SKILL/scripts/activity.py" close "$G" "$1" || true
  if [ -n "${CLAUDECODE:-}" ]; then setsid bash -c '"$0" kill "$1"; "$0" rm "$1"' "$HC" "$issue-$1" </dev/null >/dev/null 2>&1 &
  else "$HC" kill "$issue-$1" >/dev/null 2>&1 || true; "$HC" rm "$issue-$1" >/dev/null 2>&1 || true; fi
}
PROJECTS="${CLAUDE_PROJECTS:-$HOME/.claude/projects}"
need_parts() { [ -n "${PJ:-}" ] || PJ="$("$PY" "$SETTINGS" parts "$G")" || die "the preset of ${issue:-this task} cannot be used (said above); nothing was started"; }
has() { need_parts; jq -e "$1" <<<"$PJ" >/dev/null; }
step_of() { jq -r --arg r "$1" '.agents[$r].step // empty' "$G/group.json"; }
taken_labels() {
  jq -r --arg r "$1" '.agents | to_entries[] | select(.key != $r) | .value.label // empty' "$G/group.json"
  [ ! -f "$G/docs/parked.md" ] || sed -nE 's/^- (~~)?[0-9]{4}-[0-9]{2}-[0-9]{2} · ([^:]+): .*/\2/p' "$G/docs/parked.md"
}
# session_name <name> <type>: the one place a session's name is picked when the user typed none.
session_name() { taken_labels "$1" | "$PY" "$SKILL/scripts/steps.py" name "$2"; }
free_label() {
  local own taken try="$2" n=1
  own="$(jq -r --arg r "$1" '.agents[$r].label // empty' "$G/group.json")"
  [ "$try" != "$own" ] || { printf '%s' "$try"; return; }
  taken="$(taken_labels "$1")"
  while grep -qxF -- "$try" <<<"$taken"; do n=$((n + 1)); try="$2 $n"; done
  printf '%s' "$try"
}
launch() {
  local role="$1" msg="$2" sid cwd args=() v
  sid="$(jq -r --arg r "$role" '.sessions[$r] // empty' "$G/group.json")"; cwd="$(cfg "cwd.$role")"; need_parts
  [ -n "$sid" ] || die "$role has no session id in group.json; it was not started"
  [ "${#SC[@]}" -gt 0 ] || session_cmd
  args=("${SC[@]}" --name "$role-$issue" --append-system-prompt-file "$(build_prompt "$role")")
  if sloth; then
    local sd; sd="$("$PY" "$SKILL/scripts/skills.py" dirs)" || die "the skills folder could not be read (said above); $role was not started"
    args+=(--setting-sources project,local)
    while IFS= read -r v; do [ -z "$v" ] || args+=(--plugin-dir "$v"); done <<<"$sd"
    args+=(--plugin-dir "$SKILL/plugin")
    [ ! -d "$G/prompts/user-skills-$role" ] || args+=(--plugin-dir "$G/prompts/user-skills-$role")
    v="$("$PY" "$SKILL/scripts/steps.py" tools "$(step_of "$role")")" \
      || die "the tools of $role's session type could not be read (said above); $role was not started"
    [ "$(may_code "$role")" != true ] || for t in Edit Write; do [[ ",$v," == *",$t,"* ]] || v="$v,$t"; done
    args+=(--tools "$v")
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
    model="$(jq -r --arg r "$role" '.agents[$r].model // "sonnet"' "$G/group.json")"
    effort="$(jq -r --arg r "$role" '.agents[$r].effort // "medium"' "$G/group.json")"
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
  local clean=(CLAUDECODE CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_SESSION_ID CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_EXECPATH \
    CLAUDE_CODE_MESSAGING_SOCKET CLAUDE_CODE_MESSAGING_TOKEN CLAUDE_CODE_SESSION_ATTENDED CLAUDE_CODE_CHILD_NOTES_DIR CLAUDE_PID \
    CLAUDE_EFFORT ${CLAUDECODE:+ANTHROPIC_BASE_URL ANTHROPIC_AUTH_TOKEN})
  [ "${args[0]}" = claude ] && [[ " ${args[*]} " == *" --settings {"* ]] || die "$role would start without its settings; nothing was started."
  ( unset "${clean[@]}"; for v in "${CCS_ENV[@]}"; do export "$v"; done; ! sloth || export MCP_TOOL_TIMEOUT=86400000
    exec "$HC" run --bg --no-parent --name "$issue-$role" --label "group=$issue" --label "role=$role" --cwd "$cwd" "${args[@]}" ) >/dev/null \
    || die "$role could not be started."
  echo "started $issue-$role"
}

permissions() {
  local role="$1" b x gk=view deny=("Bash(git commit*)" "Bash(git push*)" "Bash(gh pr create*)" "Bash(gh pr merge*)")
  b="$(cfg cwd.coordinator)"
  need_parts
  local common=(Bash Read Glob Grep WebFetch WebSearch Skill Agent TodoWrite ToolSearch ListAgents SendMessage)
  while IFS= read -r x; do common+=("mcp__$x"); done < <(jq -r '.connections.tools[]' <<<"$PJ")
  local ed=("$b/**" "$G/docs/handoffs/$role.md" "$G/reports/**" "$G/notes/**")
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
  local allow=("${common[@]}" "${edits[@]}" ${own[@]+"${own[@]}"})
  [ "$(may_code "$role")" != true ] || gk=build
  local act="" gate="" perm=""
  if sloth; then
    act="$PY $SKILL/scripts/activity.py hook $G $role"
    gate="$PY $CARDS gate $G $issue $SKILL/scripts/group.sh $gk"
    perm="$PY $CARDS permission $G $role"
  fi
  local seen="Bash|Read|Grep|Edit|Write|MultiEdit|NotebookEdit|mcp__notepad__use_secret|mcp__notepad__open_terminal"
  local user='{"hooks": {}, "deny": []}' skoff='{}'
  if sloth; then
    [ ! -e "$USER_SETTINGS" ] || user="$(jq -ce '{hooks: (.hooks // {}), deny: (.permissions.deny // [])}' "$USER_SETTINGS" 2>&1)" \
      || die "$USER_SETTINGS is not valid JSON (${user#jq: }; a comma before ] or } is a common cause), so its hooks and deny rules cannot be carried into $role's settings; nothing was started for $role"
    skoff="$("$PY" "$SKILL/scripts/skills.py" overrides "$G" "$role")" || die "the skills to turn off for $role could not be worked out (said above)"
  fi
  jq -nc --argjson n "${#allow[@]}" --argjson user "$user" --argjson skoff "$skoff" --arg g "$G" --arg gate "$gate" --arg perm "$perm" --arg seen "$seen" \
    --arg act "$act" --argjson own "$(jq -c '.hooks' <<<"$PJ")" '$ARGS.positional as $a
    | {permissions: {allow: $a[:$n], deny: ($a[$n:] + $user.deny | reduce .[] as $x ([]; if any(.[]; . == $x) then . else . + [$x] end)), additionalDirectories: [$g]},
    hooks: (({PreToolUse: ((if $gate == "" then [] else [{matcher: $seen, hooks: [{type: "command", command: $gate}]}] end)
        + (if $act == "" then [] else [{matcher: "Agent|Task", hooks: [{type: "command", command: $act}]}] end))}
      + (if $act == "" then {} else (["PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "SubagentStop", "SessionEnd"] | map({key: ., value: [{hooks: [{type: "command", command: $act}]}]}) | from_entries) end)
      + (if $perm == "" then {} else {PermissionRequest: [{hooks: [{type: "command", command: $perm, timeout: 60}]}]} end))
      | reduce ($own, $user.hooks | to_entries[]) as $e (.; .[$e.key] = ((.[$e.key] // []) + $e.value)))}
    + (if $skoff == {} then {} else {skillOverrides: $skoff} end)' \
    --args "${allow[@]}" "${deny[@]}"
}

may_code() {
  local set; set="$(jq -r --arg r "$1" '.agents[$r].code | if . == null then empty else . end' "$G/group.json")"
  [ -z "$set" ] || { echo "$set"; return; }
  "$PY" "$SKILL/scripts/steps.py" field "$(step_of "$1")" may_change_code
}

typed_session() {
  local label code
  label="$(jq -r --arg r "$1" '.agents[$r].label' "$G/group.json")"
  code="$(may_code "$1")" || return 1
  printf '\n## Your session\n\n- You are %s, a %s session. The user starts each session by its type and talks to you directly in the\n  window'"'"'s chat.\n  Message no other session unless the user asks.\n' "$1" "$label"
  printf -- '- The user reads only the window: every answer goes through send_message, reply_to the user'"'"'s message (u<N> from\n  "[from the user, message N]"). Text you type in your terminal is unseen.\n'
  printf -- '- When the user asks you to hand off, write your handoff file with handoff_write; the user decides where it goes.\n'
  printf -- '- Ask together what you would ask together: one send_message whose ask lists every question (4 at most) makes one\n  card, never one message per question.\n'
  printf -- '- Before acting on a request, check it against your goal, the words and the decisions. When they do not settle what\n  the user means and two readings lead to different work, send one send_message with one ask that names both readings\n  as its choices, and do nothing else until the user answers. When the request is clear, act and ask nothing.\n'
  printf -- '- A "[words from ai_sloth]" block under a message holds the meanings of the user'"'"'s saved words that the message uses. The user did not type it.\n'
  cat <<GOAL

## Your goal first
1. ai_sloth asks the user for this session's goal on its Goal card: "By the end", "How we'll know" (checks that pass
   or fail: a test, a screen that loads, a command's output) and "Not touching". Never ask these yourself. Their
   answer reaches you as one message and is already saved as $G/docs/goals/$1.md; do no work before it comes.
2. A goal file is under ten lines: \`**By the end:** <one sentence>\`, \`**How we'll know:**\` with one \`- [ ] <check>\`
   per check, and \`**Not touching:** <what>\`. When the user brought a file or an item into this session, propose the
   goal from it: write $G/notes/goal-$1.md and run \`$SKILL/scripts/group.sh goal $issue $1 propose notes/goal-$1.md\`.
   It fills the Goal card; the user edits and sends it, and you wait for that message.
3. When the user skips the Goal card, their message says so: write the goal from their first message to
   $G/notes/goal-$1.md and run \`$SKILL/scripts/group.sh goal $issue $1 notes/goal-$1.md\`; the user edits it in Progress.
4. Every step of your work moves one of those checks forward. Tick check <n> only when it passes, with its proof in
   one line (what ran and what it showed): \`$SKILL/scripts/group.sh goal $issue $1 tick <n> "<proof>"\`. You never change the goal's words.
5. Anything off the goal, raised by the user or found by you, is parked, not done:
   \`$SKILL/scripts/group.sh park $issue $1 "<one line: what it is>"\`, then say only "1 parked" and carry on.
GOAL
  if [ "$code" = true ]; then
    printf '\n'; cat "$SKILL/roles/solo.md"
    printf -- '- Your plan draft is notes/plan-%s.md, and you add by:%s after it, so the card'"'"'s answer comes back to you:\n  `group.sh plan %s notes/plan-%s.md by:%s`.\n' "$1" "$1" "$issue" "$1" "$1"
  else
    printf -- '- You never change the project'"'"'s code: the guard refuses it. What you find goes in documents, notes and your handoff.\n'
  fi
}

build_prompt() {
  local role="$1" out="$G/prompts/$1.md" st
  st="$(step_of "$role")"
  [ -n "$st" ] || die "$role has no session type, so it cannot start; start a new session from + in Sessions"
  need_parts
  mkdir -p "$G/prompts"; : >"$out"
  if sloth; then cat >>"$out" <<ENVIRONMENT
## Your environment (set by ai_sloth; settings and presets do not change this part)

- You are the session named $role of an ai_sloth task ($issue), one of these sessions: $(helpers | paste -sd, | sed 's/,/, /g').
  The user talks to each session through the ai_sloth window: its chat, changed files with their diffs and code
  review, each session's screen, the task's documents and the Secrets screen.
- Your folder (the code): $(cfg "cwd.$role"). The task's group folder: $G (notes/, reports/, the plan,
  decisions.md). Nothing else on this machine is the task's.
- Each session runs in its own terminal, kept by the app. Read another one's screen with
  \`$HC read --lines 80 $issue-<name>\`, and see which are running with \`$HC ls --label group=$issue\`. One that
  stopped is missing there: bring it back with \`$SKILL/scripts/group.sh restart $issue <name>\` (it keeps its history).
- Task documents: the user reads them in the window. Use your tools mcp__notepad__read, mcp__notepad__write and
  mcp__notepad__edit for every report and anything to come back to (details further down).
- Guidelines, the user's rules for every task: $("$PY" "$SKILL/scripts/rules.py" names "$st" 2>/dev/null || echo "none (they could not be read)").
  Read each one in full with mcp__notepad__guidelines (its name) before you plan or write code, and follow them.
  Only the user changes them, in the window; no session writes their folder. A line that ends in a \`check:\` tag is
  also checked by machine, and so are the rules in Lint rules. Every rule Warns: the edit or card goes through and the
  guard says what it breaks; tell the user in one short line, grouped by rule (its id and words, how many, where), never
  one message per break. A rule the user set to Blocks refuses the edit or plan. A refusal is never worked around: fix
  it, or tell the user and put ONE waiver card per rule (kind waiver, below), reason "false alarm" (the rule is wrong
  here) or "no way around it" (it is right, but this change cannot keep it), with every refused text of that rule.
- Secrets: the user saves them in the window's Secrets screen; they stay saved through every restart and stop, and
  only the user removes them. Use one only with your tool mcp__notepad__use_secret (names, and a command using
  \$NAME); mcp__notepad__list_secrets gives the names. You never see a value (details further down).
- Terminals the user sees too: mcp__notepad__open_terminal (name, command) opens a tab in the window's panel; mcp__notepad__close_terminal ends it.
- After a restart you keep your history: read $G/notes/$role.md, then carry on.
- Git (the guard enforces it): one task, one branch. Never make another branch or change to one (git branch <name>,
  checkout -b or <branch>, switch, worktree add) unless the task needs it: then raise a risky-command card. Free to use:
  status, diff, log, show and old commits, add, restore, stash, cherry-pick, rebase and pull --rebase. Prefer rebase to merge.
  A commit, a push and a pull request each run only for an approval card the user approved: nothing reaches GitHub
  without the user's yes. Git runs only in your folder's repositories.
- Nothing outside the task's folders, the group folder and the temp folder is changed (the guard enforces it). When
  something elsewhere needs changing, raise a risky-command card with the exact command (see Approval cards).
- A picture goes with a note (\`group.sh note\`): a markdown table in the text, \`--with <spec.json>\` (a flow diagram,
  bar or line chart), \`--mermaid <file>\` or \`--image <file>\` (a screenshot).

ENVIRONMENT
  fi
  "$PY" "$SKILL/scripts/steps.py" prompt "$st" >>"$out" || die "session type $st cannot be used (said above); $role was not started"
  "$PY" "$SKILL/scripts/session_tools.py" words "$G" "$role" >>"$out" || die "the word list for $role could not be read (said above); $role was not started"
  printf '\n' >>"$out"; cat "$(jq -r --arg d "$SKILL/roles/approvals.md" '.roles.approvals // $d' <<<"$PJ")" >>"$out"
  printf '\n' >>"$out"; cat "$SKILL/roles/writing.md" >>"$out"
  if sloth; then
    { printf '\n'; "$PY" "$SKILL/scripts/window.py" guide "$issue" "$role" "$(cfg "cwd.$role")"
      printf '\n## Secrets and ai_sloth (every session)\n\n'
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
- The task has documents the user sees in the window and every session can use. You have three tools for them:
  mcp__notepad__read, mcp__notepad__write (a title and the text, as markdown) and mcp__notepad__edit (the id of a
  document of your own and its whole new text). You change only documents you wrote; only the user removes one. The same from the shell: \`$SKILL/scripts/group.sh pad $issue\` reads them,
  \`... pad $issue <your name> "<title>" "<text>"\` writes, \`... pad $issue <your name> edit <id> "<title or
  empty>" "<text>"\` changes a document, \`... pad $issue <your name> pin last\` keeps a note you sent.
  A remark on one line of code is an info comment (mcp__notepad__add_comment with kind info), not a document.
- Every report is a task document, so the user can read it in the window: a build report, a test report, a review,
  a full run, an investigation, any answer too long for a note. Write it there as it is (change the same document when
  the report changes; do not add a second one), then send a short note that names it. A report file that a
  note names is made a document by the note command itself. The documents also keep what is worth coming back to:
  a decision and its reason, a command that works, a finding. They are not a way to tell the user something happened:
  that is still a note. The user writes and pins there too: read them when they point to one.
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
  the answer cannot be shown that way (say why in the note that links to it).

## Approval cards (this outranks every other rule in this prompt about asking for or receiving a yes)

In this task the user's yes is never a typed word. Typing "go" or "yes" approves nothing; a note or a plan that asks
for a yes is refused.
- The plan: \`group.sh plan\` publishes it and puts its Code change approval card on the user's screen by itself. The
  card shows the plan's table as it is (what changes, why, what else it changes), so a plan lists only work still to
  do, in the user's words: never a row that is already done, and never which code does it. No code changes and no
  data is written before the user approves that card.
- A guard keeps the code closed: a session that may change code writes in the task's folder only after the card of
  its plan is approved, and a session that may not never writes there. Something the approved plan does not cover is
  a new plan version (\`group.sh plan\` again, a new card for the user), never a yes in words.
- To commit or push: write the card as JSON to a file in the group folder and run
  \`$SKILL/scripts/group.sh card $issue <file> by:<your name>\` (add re:N when it answers the user's message N;
  \`--replaces c<n>\` for a changed card). One exact action per card; a push always has its own card.
- A pull request is never opened or changed without a card. After the push is done, write a pull-request card (the
  pushed branch into the base branch, with the exact title and description); to change an open pull request's title
  or description, a pull-request-edit card. \`group.sh do\` opens or changes it, as the user's own GitHub account.
- The user's answer arrives as "[from the user, card c<n> version <v> (<kind>)] Approve", "... Change: <their
  words>" or "... Reject: <their words>".
  - Approve: run \`$SKILL/scripts/group.sh do $issue c<n>\`, typed exactly so, as a command of its own. It makes the
    commit, the push or the pull request itself, or records the plan as agreed (the code opens for it).
  - Change: issue the changed card with \`--replaces c<n>\`. Reject: do not do it; carry on with what needs no yes.
- A guard stops, from the shell, every git command that can create a commit, move a branch or change a remote
  (commit, push, merge, pull, revert, a reset to another commit, deleting or forcing a branch, changing branch),
  every GitHub command (\`gh\`) that does more than read, a write outside the task's folders, a global install and a
  post to GitHub, Slack or Linear. Reading, \`git fetch\`, staging, stashing, cherry-pick and rebase run as usual. A
  commit, a push, and opening a pull request or changing its title and description run only through \`group.sh do\`.
- Any other command the guard calls risky is a risky-command card, never a workaround: \`exact\` holds the command
  word for word, the folder it runs in, what can go wrong, why the task needs it and how to undo it. Once the user
  approves, run that command exactly as written, in that folder; it passes once, and running it again needs a new card.
  Secrets (environment files, credentials, saved tokens) stay refused: no card opens them.
- The user's answers and settings are theirs alone: the card files, the plan's approvals, the settings file and this
  task's own record are never written by a session, and ai_sloth's own scripts are never run or changed by one.
  Use the \`group.sh\` commands this prompt names, run as written here; with \`ai_sloth\`, only ls, status, logs and
  secrets.
- A question from the user such as "commit it?" is answered with the card (or a note saying why not), never by
  doing it.
- Words the user may not know: a name you coined, an internal label, an abbreviation. Give each its meaning for
  this task on the note itself: \`--term "<the term, as the note writes it>=<what it is here, 25 words at most>"\`
  (repeat for each). The window underlines the term and shows the meaning on a click; there is no "Words:" line. A
  term explained once in this task needs no second explanation. A word the user dropped may not be used again.
- A question of yours (a question note) shows in the window as one card with an answer box per question. Ask
  together what you would ask together: up to 4 questions on one note, each starting with its own \`--question\`
  and followed by its \`--why\`, \`--changes\`, \`--if-no-answer\` and how it is answered: \`--answer one --choice
  "<first>" --choice "<second>"\` (2 to 6 choices, the user picks one), \`--answer many\` with choices (any number of
  them), or nothing (the user types). The answers arrive as one message, "[from the user, message N] Q<n>: <answer>",
  or for several questions "Q<n>:" with one numbered line per question.
- The card file: {"type": "approval", "kind": <one of the kinds below>, "title": <12 words at most>, "why": <25 words
  at most>, "scope": "main issue" or "side work", "what_will_happen": [1 to 4 lines], "what_else_changes": [0 to 3
  lines], "after_approve_you_will_be_asked": [what needs its own card next], "exact": {...}}. \`exact\` per kind:

| kind | exact |
|---|---|
| commit | "repo" (folder), "branch", "tree" (\`git write-tree\` of the staged files), "files": [{"path", "add", "del"}] (\`git diff --cached --numstat\`), "message" (the whole commit message) |
| push | "repo", "remote", "commit" (full id), "branch" (the branch on the remote) |
| pull-request | "repo", "base" (the branch it goes into), "head" (the pushed branch it comes from, on origin), "title", "body" (the whole description), optional "draft": true |
| pull-request-edit | "repo", "number" (the open pull request), "title", "body" (the new title and the whole new description) |
| waiver | "rule" (its id; one card per rule), "repo", "reason" ("false alarm" or "no way around it"), "findings": [{"path" (inside the repo), "text" (the lines the rule refused, word for word)}] (every break of that rule in this change), "why" |
| risky-command | "command" (word for word, as you will run it), "cwd" (the full path of the folder it runs in), "risk" (what can go wrong, in plain words: "moves the branch back 3 commits; they stay only in the reflog for about 90 days"), "why" (why the task needs it), "undo" (how to undo it, or "cannot be undone"); approved for one run only |
| lint-rule | "words" (the user's rule as they said it), "scope" ("global", or the framework it is for: react, vue, next, django, fastapi), "enforce": per language it is for, {"javascript": {"linter": "eslint", "rule", "plugin" (its npm package, when not core), "options" (a list)}} or {"python": {"linter": "ruff", "rule" (a code or a list)}} |

The ai_sloth commands, for reference:
SECRETS
      printf '\n```\n'; "${AI_SLOTH_BIN:-$AI_SLOTH_DESKTOP/ai_sloth}" help 2>/dev/null || true; printf '```\n'; } >>"$out"
  fi
  local f; while IFS= read -r f; do printf '\n' >>"$out"; cat "$f" >>"$out"; done < <(jq -r '.sections[]' <<<"$PJ")
  if sloth; then
    local sr; sr="$("$PY" "$SKILL/scripts/rules.py" read "Session rules" 2>/dev/null | jq -r '.text // empty')" || sr=""
    [ -z "$sr" ] || printf '\n## Session rules (the user'"'"'s guideline of that name, in full; they bind you in every task)\n\n%s\n' "$(sed '1{/^# /d}' <<<"$sr" | sed '/./,$!d')" >>"$out"
  fi
  typed_session "$role" >>"$out" || die "the type of $role cannot be read (said above); $role was not started"
  echo "$out"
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
  local text="$1"
  if [ "${2:-}" = tables ]; then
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
    p+=("It asks for a yes in words. An approval is asked only with an approval card: group.sh card $issue <spec.json> by:<your name>. Take the request out of this text.")
  fi
  return 0
}

filler() {
  ! grep -qiE "great question|i hope this helps|let me know if|feel free to|happy to help|certainly!" <<<"$1" \
    || p+=("It has filler ('Great question', 'I hope this helps', 'Let me know if', 'Feel free to', 'Happy to help', 'Certainly!'). Take it out; say only what the user needs.")
}

explained() {
  local text="$1" r; shift
  r="$(printf '%s' "$text" | "$PY" "$SKILL/scripts/terms.py" resolve "$G" "$@")"
  while IFS= read -r l; do [ -z "$l" ] || p+=("$l"); done < <(jq -r '.problems[]' <<<"$r")
  mapfile -t cand < <(jq -r '.candidates[]' <<<"$r")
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
  [ "${#jargon[@]}" -eq 0 ] || p+=("A newcomer would not know: $(IFS=,; echo "${jargon[*]}" | sed 's/,/, /g'). Cut the word or say it plainly; only when the word must stay, add its meaning with add_word.")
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
  [ -z "$terms" ] || p+=("A reader who saw nothing else would not know: $terms. Keep each real name and say what it is in brackets right after its first use, for example 'ABC-12 (the login timeout bug)', or put it on the word list with add_word (several at once). Or leave it out.")
  jq -e '.stands_alone != false' <<<"$out" >/dev/null || p+=("It does not make sense on its own. Missing: $(jq -r '.missing // "context"' <<<"$out")")
}

first_message() {
  printf 'You are %s, the %s session of task %s. Your type and how you work are in your system prompt; follow them.\nGroup folder: %s\nWorking folder: %s\nHelper: %s\nYour handoff file: %s\n\n%s\n' \
    "$1" "$(jq -r --arg n "$1" '.agents[$n].label' "$G/group.json")" "$issue" "$G" "$(cfg "cwd.$1")" "$SKILL/scripts/group.sh" \
    "$(jq -r --arg n "$1" '.agents[$n].handoff' "$G/group.json")" \
    "$(jq -r --arg n "$1" 'if .agents[$n].after then "Read this file in full first; it is what the user brought into this session: \(.agents[$n].after)\nThen propose the goal from it (see Your goal first)."
      elif .agents[$n].goal then "The user started this session for: \(.agents[$n].goal)\nPropose the goal from it (see Your goal first)."
      else "Wait for the user'"'"'s goal from the Goal card (see Your goal first)." end' "$G/group.json")"
}

case "$cmd" in

  restart)
    role="${1:-}"; is_helper "$role" || die "restart: this task has no session named '$role'"
    "$HC" kill "$issue-$role" >/dev/null 2>&1 || true
    "$HC" rm "$issue-$role" >/dev/null 2>&1 || true
    launch "$role" "You were restarted. Read $G/notes/$role.md, then carry on." ;;

  prompt) build_prompt "${1:?session}" ;;

  note)
    from="${1:-}"; kind="${2:-}"; text="${3:-}"; rep="" re="" asked="" pic="" mmd=""; imgs=()
    targs=(); fform="" fwhy=""; qi=0 nq=0; aq=(); awhy=(); achanges=(); adefault=(); atype=(); choices=(); cq=(); set -- "${@:4}"
    while [ $# -gt 0 ]; do
      case "$1" in
        --question) [ -z "${aq[qi]+x}" ] || qi=$((qi + 1)); aq[qi]="${2:-}"; nq=$((qi + 1)); shift || true ;;
        --answer) atype[qi]="${2:-}"; nq=$((qi + 1)); shift || true ;;
        --why) awhy[qi]="${2:-}"; nq=$((qi + 1)); shift || true ;;
        --changes) achanges[qi]="${2:-}"; nq=$((qi + 1)); shift || true ;;
        --if-no-answer|--default) adefault[qi]="${2:-}"; nq=$((qi + 1)); shift || true ;;
        --form) fform="${2:-}"; fwhy="${3:-}"; shift 2 || shift || true ;;
        --choice) choices+=("${2:-}"); cq+=("$qi"); nq=$((qi + 1)); shift || true ;;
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
    ans=()
    for ((i = 0; i < nq; i++)); do
      ans[i]=null; mine=()
      for j in "${!cq[@]}"; do [ "${cq[j]}" != "$i" ] || mine+=("${choices[j]}"); done
      [ -n "${atype[i]:-}" ] || [ "${#mine[@]}" -gt 0 ] || continue
      sloth || die "note: --answer and --choice are for tasks started with ai_sloth"
      [ "$kind" = question ] || die "note: --answer and --choice belong to a question note"
      t="${atype[i]:-one}"
      case "$t" in
        text) [ "${#mine[@]}" -eq 0 ] || die "note: --answer text takes no choices (the user types the answer)" ;;
        one|many) [ "${#mine[@]}" -ge 2 ] && [ "${#mine[@]}" -le 6 ] || die "note: --answer $t needs 2 to 6 --choice lines" ;;
        *) die "note: --answer is text (the user types), one (one choice) or many (any number of the choices)" ;;
      esac
      for c in ${mine[@]+"${mine[@]}"}; do
        [ -n "${c// }" ] && [ "$(wc -w <<<"$c")" -le 12 ] || die "note: a choice is 1 to 12 words: $c"
      done
      ans[i]="$(jq -nc --arg t "$t" '{type: $t, choices: $ARGS.positional}' --args ${mine[@]+"${mine[@]}"})"
    done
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
    is_helper "$from" || die "note: who it is from must be one of this task's sessions: $(helpers | tr '\n' ' ')"
    [ -n "$text" ] || die "note: the text is missing (full plain sentences, in quotes)"
    [ "$kind" != approve ] || die "note: an approval is asked with a card, not a note: group.sh card $issue <spec.json> by:$from"
    case "$kind" in info|question) ;;
      *) die "note: the kind must be info (a result or progress) or question (a decision for the user)" ;; esac
    [ -z "$rep" ] || [ -e "$rep" ] || [ -e "$G/$rep" ] || die "note refused: report file $rep not found"
    [ -z "$rep" ] || [ -e "$rep" ] || rep="$G/$rep"
    p=(); qadv=""
    hint='Only these hold a message back; everything else the script finds comes back as a hint after "ok".\n'
    [ "$kind" = info ] || form=""
    asktext="$(printf '%s\n' ${aq[@]+"${aq[@]}"} ${awhy[@]+"${awhy[@]}"} ${achanges[@]+"${achanges[@]}"} ${adefault[@]+"${adefault[@]}"} ${choices[@]+"${choices[@]}"})"
    [ "$kind" = question ] || [ -z "${asktext//[[:space:]]/}" ] || die "note: --question, --why, --changes and --if-no-answer belong to a question note"
    ASK_OK=1 readable "$text"$'\n'"$asktext"
    ids="$(grep -oiE "\b(card|msg|message|note|comment)s? [a-z][0-9]+\b|\bstep[0-9]+\b" <<<"$text"$'\n'"$asktext" | sort -u | paste -sd, | sed 's/,/, /g' || true)"
    [ -z "$ids" ] || p+=("Ids the user cannot read: $ids. Name the thing in words ('the cases card', 'the Plan session'), or link it in words: [your question about staging](msg:u12).")
    tj=null
    if sloth; then
      WORDS=""; cand=()
      explained "$text" ${targs[@]+"${targs[@]}"}
    else
    WORDS="$(words_for "$text" | jq -r .line)"
    [ "${#p[@]}" -gt 0 ] || [ "$CHECK_MODE" != refuse ] || model_check "$text" "$WORDS" "$frame"
    fi
    hints=(${p[@]+"${p[@]/#/Hint: }"}); p=()
    asks_yes "$text"
    askj=null
    if [ "$kind" = question ]; then
      [ "$nq" -le 4 ] || p+=("One card holds 4 questions at most; this one has $nq. Send the first 3 or 4 and ask the rest after their answers.")
      askj='[]'
      for ((i = 0; i < (nq > 0 ? nq : 1); i++)); do
        q="${aq[i]:-}" w="${awhy[i]:-}" c="${achanges[i]:-}" d="${adefault[i]:-}" qname="the card"
        [ "$nq" -le 1 ] || qname="question $((i + 1)) on the card"
        [ -n "${q// }" ] || p+=("A question for the user goes on the question card: add --question \"<the question>\" for $qname (send_message: ask [{question, ...}]). Nothing is lost: send the same text again with it.")
        ! grep -qiE "\b(commit|commits|committed|committing|push|pushes|pushed|pushing|pull requests?|PR|merge|merges|merged)\b|\b(past|around|despite|bypass|bypasses|bypassing) the guard\b" <<<"$d" \
          || grep -qiE "\b(wait|waits|waiting|hold|holds|held|nothing|not|no|never|until|stays?)\b|n't" <<<"$d" \
          || p+=("With no answer, $qname would commit, push, open a pull request or edit past the guard: \"$d\". Only the user may approve those, so with no answer they wait. Say so in if_no_answer (--if-no-answer), as \"Nothing is pushed; it waits for your answer\".")
        askj="$(jq -c --arg q "$q" --arg w "$w" --arg c "$c" --arg d "$d" --argjson a "${ans[i]:-null}" \
          '. + [{question: $q, why: $w, changes: $c, if_no_answer: $d} + (if $a == null then {} else {answer: $a} end)]' <<<"$askj")"
      done
    else
      ! awk '/^[[:space:]]*```/{c=!c; next} !c && !/^[[:space:]]*(>|#)/' <<<"$text" | grep -qE '\?(\**)([[:space:]]|$)' \
        || qadv="It asked the user a question in the text. Next time put it on the question card (send_message with ask [{question, choices}]), so it reaches the 'waiting for you' pin."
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
    jq -nc --arg at "$(now)" --arg f "$from" --arg k "$kind" --arg t "$text${WORDS:+$'\n'$WORDS}" --arg r "$rep" --arg a "$asked" --arg n "$re" --argjson terms "$tj" --argjson pic "$pj" --argjson files "$fj" --arg form "$form" --argjson mmd "$mj" --argjson ask "$askj" \
      '{at: $at, from: $f, kind: $k, text: $t, report: (if $r == "" then null else $r end)} + (if $ask == null then {} else {ask: $ask} end) + (if $pic == null then {} else {picture: $pic} end)
       + (if $mmd == null then {} else {mermaid: $mmd} end)
       + (if $form == "" then {} else {form: $form} end)
       + (if $files == [] then {} else {files: $files} end)
       + (if $a == "" then {} else {re: ($n | tonumber), asked: $a} end)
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
    [ ! -s "$adv" ] || { echo "About your previous note (the user already has it; do not send it again):"; sed 's/^/- /' "$adv"; rm -f "$adv"; }
    [ -z "$qadv" ] || { mkdir -p "$G/notes"; printf '%s\n' "$qadv" >>"$adv"; }
    if sloth && [ "${#cand[@]}" -gt 0 ]; then
      ( p=(); term_check "$text" "${cand[@]}"; [ "${#p[@]}" -eq 0 ] || printf '%s\n' "${p[@]}" >>"$adv" ) </dev/null >/dev/null 2>&1 &
      disown
    elif [ "$CHECK_MODE" != refuse ] && ! sloth; then
      ( p=(); model_check "$text" "$WORDS" "$frame"; [ "${#p[@]}" -eq 0 ] || printf '%s\n' "${p[@]}" >>"$adv" ) </dev/null >/dev/null 2>&1 &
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
    src="${1:-}" by=""
    case "${2:-}" in "") ;; by:?*) by="${2#by:}"; is_helper "$by" || die "plan: $by is not a session of this task" ;; *) die "plan: unknown argument $2" ;; esac
    if [ -z "$src" ]; then
      [ "$v" != 0 ] || die "no plan yet: write one and run group.sh plan $issue <file> by:<your name>"
      [ -n "$a" ] && { echo "version $v agreed: $a"; exit 0; }
      echo "version $v waits for the user's yes: do nothing it covers yet"; exit 1
    fi
    [ -n "$by" ] || die "plan: say whose plan it is: group.sh plan $issue $src by:<your name>"
    [ -s "$src" ] || [ -s "$G/$src" ] || die "plan file $src is missing or empty"
    [ -s "$src" ] || src="$G/$src"
    text="$(cat "$src")"; p=()
    details="$(sed -n '/^\*\*Row details:\*\*/,$p' <<<"$text" | tail -n +2)"
    text="$(sed '/^\*\*Row details:\*\*/,$d' <<<"$text")"
    readable "$text" tables
    for h in 'What I understood' 'Main issue or side work' 'Side effects' 'Rules'; do
      grep -qE "^\*\*$h:\*\*" <<<"$text" || p+=("Add the line '**$h:**' followed by its answer.")
    done
    ! grep -iE "(yes|approv|\bgo\b|permission)" <<<"$text" | grep -qiE "\b(start|stop|restart|run)[a-z]* (the |your |its |my |local |own )*(server|service|tests?)\b|\bstatus check" \
      || p+=("It puts a routine action behind a yes. Starting or stopping local servers, status checks and local test runs need no approval; only changing code, commits, pushes, posts and anything outside this machine do.")
    grep -qE '^\| *What changes *\| *Why *\| *Side effect *\|' <<<"$text" || p+=("Add the plan table: | What changes | Why | Side effect |, one row per change.")
    rows="$(awk '/^\| *What changes/{on=1;next} on && /^\|/{n++} on && !/^\|/{on=0} END{print n - 1}' <<<"$text")"
    [ "$rows" -le 5 ] || p+=("The plan table has $rows rows; keep 5 at most (split the work into plans of their own).")
    if [ -n "${details// }" ]; then
      readable "$details" tables
      while IFS= read -r l; do
        [ -n "${l// }" ] || continue
        [[ $l =~ ^([0-9]+)\.\ (.+)$ ]] || { p+=("Row details: each line is '<row number>. <why, longer> Touches: <files or areas>'; not: $l"); continue; }
        n="${BASH_REMATCH[1]}"
        [ "$n" -ge 1 ] && [ "$n" -le "$rows" ] || p+=("Row details: row $n does not exist; the table has $rows rows.")
        [[ $l == *"Touches: "* ]] || p+=("Row details: row $n needs 'Touches: <files or areas it changes>'.")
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
    printf -- '- %s [%s] plan version %s shown to the user, waiting for their yes\n' "$(now)" "$by" "$v" >>"$G/decisions.md"
    open="$("$PY" "$CARDS" list "$G" | jq -r '[.[] | select(.kind == "implement" and .newest and (.state | IN("waiting", "approved", "change")))][0].id // empty')"
    "$PY" "$CARDS" plan-spec "$G" >"$G/cards.plan.json"
    c="$("$PY" "$CARDS" new "$G" "$G/cards.plan.json" ${open:+--replaces "$open"} --by "$by")" || die "the plan's approval card could not be made: $(jq -r '.problems | join(" ")' <<<"$c")"
    rm -f "$G/cards.plan.json"
    jq -nc --arg at "$(now)" --argjson c "$c" --arg f "$by" '{at: $at, from: $f, kind: "card", card: $c.id, version: $c.version}' >>"$G/inbox.jsonl"
    echo "plan version $v is on the user's screen with its approval card $(jq -r .id <<<"$c"). Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...] Approve', then run: $0 do $issue $(jq -r .id <<<"$c")" ;;

  card)
    sloth || die "card: approval cards are for tasks started with ai_sloth"
    spec="${1:-}"; shift || true
    [ -s "$spec" ] || [ -s "$G/$spec" ] || die "card: give the card's JSON file (see 'Approval cards' in your prompt)"
    [ -s "$spec" ] || spec="$G/$spec"
    re="" by=""; rep=()
    while [ $# -gt 0 ]; do
      case "$1" in re:[0-9]*) re="${1#re:}" ;; by:?*) by="${1#by:}" ;; --replaces) rep+=(--replaces "${2:-}"); shift ;; *) die "card: unknown argument $1" ;; esac
      shift || true
    done
    [ -n "$by" ] || die "card: say whose card it is: group.sh card $issue <file> by:<your name>"
    text="$(jq -r '[.title, .why, (.what_will_happen // [])[], (.what_else_changes // [])[], (.after_approve_you_will_be_asked // [])[]]
      | map(select(type == "string")) | .[]' "$spec" 2>/dev/null)" || die "card: $spec is not JSON"
    p=(); ASK_OK=1 readable "$text" tables
    if [ "${#p[@]}" -eq 0 ]; then
      c="$("$PY" "$CARDS" new "$G" "$spec" --by "$by" "${rep[@]}")" || mapfile -t p < <(jq -r '.problems[]' <<<"$c")
    fi
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "card refused; the user has not seen it. Fix every point below and run the same card command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    jq -nc --arg at "$(now)" --argjson c "$c" --arg n "$re" --arg f "$by" \
      '{at: $at, from: $f, kind: "card", card: $c.id, version: $c.version} + (if $n == "" then {} else {re: ($n | tonumber)} end)' >>"$G/inbox.jsonl"
    printf -- '- %s [%s] card %s version %s (%s) shown to the user, waiting for their answer\n' "$(now)" "$by" "$(jq -r .id <<<"$c")" "$(jq -r .version <<<"$c")" "$(jq -r .kind <<<"$c")" >>"$G/decisions.md"
    echo "card $(jq -r .id <<<"$c") version $(jq -r .version <<<"$c") is on the user's screen. Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...]': Approve → $0 do $issue $(jq -r .id <<<"$c"); Change → a new version with --replaces $(jq -r .id <<<"$c"); Reject → do not do it." ;;

  cards)
    sloth || die "cards: approval cards are for tasks started with ai_sloth"
    "$PY" "$CARDS" list "$G" | jq -r '(["CARD", "VERSION", "KIND", "STANDS", "TITLE"]), (.[] | [.id, .version, (.kind // "?"), .state, (.title // "")]) | @tsv' | column -t -s $'\t' ;;

  do)
    sloth || die "do: approval cards are for tasks started with ai_sloth"
    [[ "${1:-}" =~ ^c[0-9]+$ ]] || die "do: name the card, for example c3 (group.sh cards $issue lists them)"
    exec "$PY" "$CARDS" do "$G" "$1" ;;

  doc)
    sloth || die "doc: the task's documents are for tasks started with ai_sloth"
    exec "$PY" "$SKILL/scripts/task_docs.py" "${1:-}" "$G" "${@:2}" ;;

  report)
    sloth || die "report: reports are for tasks started with ai_sloth"
    by="${1:-}"; kind="${2:-}"; title="${3:-}"; f="${4:-}"; summary="${5:-}"
    case "$kind" in report|plan|doc) ;; *) die "report: the kind is report, plan or doc" ;; esac
    [ -f "$f" ] || die "report: give the markdown in a file"
    text="$(cat "$f")"; prose="$(awk '/^```mermaid/{m=1; next} m && /^```/{m=0; next} !m' <<<"$text")"
    [ "${7:-}" != html ] || prose="$(sed -E 's/<[^>]*>//g' <<<"$text")"
    [ -n "$summary" ] || summary="$(grep -m1 '[^[:space:]]' <<<"$prose" | sed -E 's/^#+[[:space:]]*//')"
    p=(); ASK_OK=1 readable "$prose" tables; filler "$prose"; explained "$prose"
    [ "${#p[@]}" -gt 0 ] || [ "${#cand[@]}" -eq 0 ] || term_check "$prose" "${cand[@]}"
    while IFS= read -r l; do [ -z "$l" ] || p+=("A diagram: $l"); done < <(awk '/^```mermaid/{m=1; print "%%next"; next} m && /^```/{m=0; next} m' <<<"$text" \
      | "$PY" "$SKILL/scripts/window.py" mermaid --blocks)
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "report refused; the user has not seen it. Fix every point below and write it again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    where=(); [ "${7:-}" = html ] && where=("${6:-}" html) || where=(${6:+"$6"})
    exec "$PY" "$SKILL/scripts/task_docs.py" add "$G" "$by" "$title" "$text" "$summary" "$kind" "${where[@]}" ;;

  comment)
    sloth || die "comment: review comments are for tasks started with ai_sloth"
    exec "$PY" "$SKILL/scripts/comments.py" "${1:-}" "$G" "${@:2}" ;;

  pad)
    exec "$PY" "$SKILL/scripts/task_pad.py" "$G" "$@" ;;

  goal)
    sloth || die "goal: a session's goal is for tasks started with ai_sloth"
    who="${1:-}" f="$G/docs/goals/${1:-}.md"
    is_helper "$who" || die "goal: $who is not a session of this task"
    if [ "${2:-}" = tick ]; then
      [ -s "$f" ] || die "goal: $who has no goal yet; write it first"
      n="${3:-}"; [[ $n =~ ^[1-9][0-9]*$ ]] || die "goal: name the check by its number: group.sh goal $issue $who tick 2"
      [ "$(grep -c '^- \[[ x]\] ' "$f")" -ge "$n" ] || die "goal: the goal has no check $n"
      PROOF="$(tr -s '[:space:]' ' ' <<<"${4:-}" | sed 's/^ //; s/ $//')" awk -v n="$n" '
        skip && /^[ \t]+Proof: /{skip = 0; next} {skip = 0}
        /^- \[[ x]\] /{c++; if (c == n) {sub(/^- \[ \]/, "- [x]"); print; if (ENVIRON["PROOF"] != "") {print "  Proof: " ENVIRON["PROOF"]; skip = 1}; next}}
        {print}' "$f" >"$f.tmp" && mv "$f.tmp" "$f"
      echo "check $n ticked: $(grep '^- \[[ x]\] ' "$f" | sed -n "${n}p" | cut -c7-)"; exit 0
    fi
    to="$f" src="${2:-}"
    [ "$src" != propose ] || { to="$G/notes/goal-proposed-$who.md"; src="${3:-}"; }
    [ -s "$src" ] || src="$G/$src"; [ -s "$src" ] || die "goal: give the goal's file: group.sh goal $issue $who notes/goal-$who.md"
    text="$(grep -v '^# ' "$src" || true)"; p=()
    for pair in '\*\*By the end:\*\* .|a "**By the end:** <one sentence>" line' "\*\*How we'll know:\*\*|a \"**How we'll know:**\" line" \
        '^- \[ \] .|a "- [ ] <check>" line per check' '\*\*Not touching:\*\* .|a "**Not touching:** <what>" line'; do
      grep -q "${pair%%|*}" <<<"$text" || p+=("it needs ${pair#*|}")
    done
    [ "$(grep -c . <<<"$text")" -le 10 ] || p+=("it must be ten lines at most")
    [ "${#p[@]}" -eq 0 ] || die "goal refused; the user has not seen it: $(IFS=';'; echo "${p[*]}")"
    if [ "$to" != "$f" ]; then
      mkdir -p "$(dirname "$to")"; printf '%s\n' "$text" >"$to"
      echo "goal proposed: the user sees it on the Goal card in the chat, edits it and sends it; wait for their message"; exit 0
    fi
    "$PY" "$SKILL/scripts/task_docs.py" goal "$G" "$who" <(printf '%s\n' "$text") >/dev/null
    echo "goal saved as $f; the user sees it in Docs and edits it in Progress" ;;

  park)
    sloth || die "park: the parked list is for tasks started with ai_sloth"
    who="${1:-}" line="$(tr -s '[:space:]' ' ' <<<"${2:-}" | sed 's/^ //; s/ $//')"
    is_helper "$who" || die "park: $who is not a session of this task"
    [ -n "$line" ] || die "park: say in one line what is parked: group.sh park $issue $who \"<what it is>\""
    [ "${#line}" -le 300 ] || die "park: one line of 300 characters at most; the details stay with you until the user asks"
    f="$G/docs/parked.md"; mkdir -p "$G/docs"
    ( flock 9; [ -s "$f" ] || printf '# Parked\n\nOff the goal, kept for later. The user decides at the end: drop, a new goal, or a new issue.\n\n' >"$f"
      printf -- '- %s · %s: %s\n' "$(date +%F)" "$(jq -r --arg n "$who" '.agents[$n].label' "$G/group.json")" "$line" >>"$f" ) 9>"$G/.parked.lock"
    echo "parked: $line" ;;

  team)
    d="${1:-}"; [ -d "$d" ] || die "team: the working folder must exist"; d="$(cd "$d" && pwd)"
    for r in $(helpers); do ! "$HC" get "$issue-$r" >/dev/null 2>&1 || die "$issue is already running (group.sh stop $issue)"; done
    if [ ! -f "$G/group.json" ]; then
      lp="$("$PY" "$SETTINGS" launch ${2:+"$2"})" || die "team: nothing started"
      mkdir -p "$G"/{reports,notes}
      jq -n --arg d "$d" --arg at "$(now)" --arg p "$(jq -r .preset <<<"$lp")" \
        '{created: $at, front: "ai_sloth", preset: $p, agents: {}, cwd: {coordinator: $d}, sessions: {}}' >"$G/group.json"
    fi
    [ -f "$G/decisions.md" ] || printf '# Decisions for %s\n\n' "$issue" >"$G/decisions.md"
    [ -f "$G/build-baseline.json" ] || { "$PY" "$SKILL/scripts/rules.py" baseline "$G" >/dev/null 2>&1 & }
    echo "group folder: $G" ;;

  helper)
    use='group.sh helper <issue> new <fable|opus|sonnet|haiku> <low|medium|high|xhigh|max> <type: a step id> [<file to start from, or ""> [on|off|"": may change code [<the goal in one line>]]] | name <type> | ask <name> "<line>" | handoff <name> | give <name> <file> | label <name> "<title>" | end <name> [--handoff]'
    sloth || die "helper: sessions are for tasks started with ai_sloth"
    sub="${1:-}" name="${2:-}"
    [ "$sub" = new ] || [ "$sub" = name ] || is_helper "$name" || die "helper: this task has no session named '$name'"
    who="$(jq -r --arg n "$name" '.agents[$n].label // $n' "$G/group.json")"
    case "$sub" in
      name)
        "$PY" "$SKILL/scripts/steps.py" field "$name" name >/dev/null || die "helper: there is no session type '$name'"
        session_name "" "$name" ;;
      new)
        case "$name" in fable|opus|sonnet|haiku) ;; *) die "helper: the model is fable, opus, sonnet or haiku (got '$name')" ;; esac
        effort="${3:-medium}"
        case "$effort" in low|medium|high|xhigh|max) ;; *) die "helper: the effort is low, medium, high, xhigh or max (got '$effort')" ;; esac
        type="${4:-}" after="${5:-}" code="${6:-}" goal="$(tr -s '[:space:]' ' ' <<<"${7:-}" | sed 's/^ //; s/ $//')"
        [ -n "$type" ] || die "helper: give the session's type: $use"
        [ "${#goal}" -le 300 ] || die "helper: the goal is one line of 300 characters at most"
        "$PY" "$SKILL/scripts/steps.py" field "$type" name >/dev/null || die "helper: there is no session type '$type'"
        [ -z "$after" ] || [ -f "$after" ] || die "helper: the file to start from is not there: $after"
        case "$code" in ""|on|off) ;; *) die "helper: may change code is on or off (got '$code')" ;; esac
        n=1; while jq -e --arg n "chat$n" '.agents[$n]' "$G/group.json" >/dev/null || [ -e "$G/docs/handoffs/chat$n.md" ] || [ -e "$G/prompts/chat$n.md" ]; do n=$((n + 1)); done
        label="$(session_name "chat$n" "$type")"
        h="$G/docs/handoffs/chat$n.md"; mkdir -p "$G/docs/handoffs"
        jq --arg n "chat$n" --arg m "$name" --arg e "$effort" --arg h "$h" --arg s "$(uuidgen)" --arg t "$type" --arg l "$label" --arg a "$after" --arg c "$code" --arg o "$goal" \
          '.agents[$n] = ({role: "helper", helper: true, model: $m, effort: $e, label: $l, handoff: $h, step: $t}
             + (if $a == "" then {} else {after: $a} end) + (if $c == "" then {} else {code: ($c == "on")} end) + (if $o == "" then {} else {goal: $o} end))
           | .cwd[$n] = .cwd.coordinator | .sessions[$n] = $s' \
          "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
        "$PY" "$SKILL/scripts/user_skills.py" check "$G" "chat$n" "$type" >/dev/null \
          || { end_helper "chat$n"; die "helper: the user skill check for $type failed (said above)"; }
        launch "chat$n" "" >/dev/null || { end_helper "chat$n"; die "helper: $label could not be started"; }
        echo "chat$n" ;;
      ask)
        [ -n "${3// }" ] || die "helper: $use"
        "$HC" send "$issue-$name" "$3" >/dev/null 2>&1 || die "helper: $who is not running"
        echo "sent to $who" ;;
      handoff)
        "$HC" send "$issue-$name" "[from the user] Hand off now: write your handoff file with handoff_write, every heading, my own words quoted under Your words. Then carry on with what you were doing." >/dev/null 2>&1 \
          || die "helper: $who is not running"
        echo "asked $who to write its handoff" ;;
      give)
        f="${3:-}"; [ -f "$f" ] || die "helper: the handoff file is not there: $f"
        "$HC" send "$issue-$name" "[from the user] Read this handoff in full: $f. Then tell me in a few lines what you take from it and what you will do next." >/dev/null 2>&1 \
          || die "helper: $who is not running"
        echo "gave $who the handoff $f" ;;
      label)
        title="$(tr -s '[:space:]' ' ' <<<"${3:-}" | sed 's/^ //; s/ $//')"
        if [ -n "$title" ]; then title="$(free_label "$name" "$title")"; else title="$(session_name "$name" "$(step_of "$name")")"; fi
        [ "${#title}" -le 60 ] || die "helper: a title is 60 characters at most, on one line"
        jq --arg n "$name" --arg t "$title" '.agents[$n].label = $t' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
        echo "$who is now called $title" ;;
      end)
        if [ "${3:-}" = --handoff ]; then
          "$HC" send "$issue-$name" "[from the user] I am ending this chat. Write your handoff file with handoff_write now, every heading. Then run: $SKILL/scripts/group.sh helper $issue end $name" >/dev/null 2>&1 \
            || { end_helper "$name" kept; echo "ended $who; it was not running, so no handoff was written"; exit 0; }
          jq --arg n "$name" '.agents[$n].ending = true' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
          echo "asked $who to write its handoff; it ends itself after"; exit 0
        fi
        [ -z "${3:-}" ] || die "helper: $use"
        end_helper "$name" kept; echo "ended $who" ;;
      *) die "helper: $use" ;;
    esac ;;

  status)
    for r in $(helpers); do
      "$HC" get "$issue-$r" 2>/dev/null | jq -r --arg r "$r" '"\($r)\t\(.state // "?")\t\(.status // "?")"' || echo -e "$r\tnot running"
    done ;;

  stop)
    for r in $(helpers); do "$HC" kill "$issue-$r" >/dev/null 2>&1 && echo "stopped $issue-$r" || true; done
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
Task helper: makes an ai_sloth task, starts, restarts and stops its sessions, and checks what they show the user.
  group.sh team    <issue> <folder> [preset]                       make an ai_sloth task for that folder (no session starts)
  group.sh helper  <issue> new <model> <effort> <type> [file] [on|off]   start a session of that type
  group.sh restart <issue> <session>                               bring one session back with its history
  group.sh stop    <issue>                                          stop every session; each keeps its history
  group.sh note    <issue> <session> <info|question> "<text>" [report-file] [re:N]   leave a note for the user; re:N = it answers the user's message N
  group.sh note    <issue> <session> question "<text>" --question "<q>" --why "<why>" --changes "<what each answer changes>" --if-no-answer "<what happens>" [--choice "<c>" ...]   the question card
  group.sh note    ... re:N [--form <kind> "<why>"]                ai_sloth: the user's words hint at a form (ask_kind.py); --form overrides the hint, logged
  group.sh report  <issue> <by> <report|plan|doc> "<title>" <file.md> [summary]   ai_sloth: a page, checked like a note; Mermaid blocks drawn
  group.sh plan    <issue> [file by:<session>]                     publish the plan (new version, waiting for the user's yes); no file: is it agreed?
  group.sh card    <issue> <file> by:<session> [re:N] [--replaces c<n>]   put an approval card on the user's screen
  group.sh title   <issue> "<plain task name>"                     the task name shown above every note
USAGE
     ;;
esac
