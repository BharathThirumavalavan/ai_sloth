#!/usr/bin/env bash
# Session group helper: starts, refreshes, restarts and stops the four herder sessions of one issue.
#   group.sh start   <issue> <builder-task-dir> <tester-task-dir>   launch conversation, coordinator, builder, tester
#   group.sh snapshot <issue>                                        copy what the builder built into the tester's copy
#   group.sh restart <issue> <conversation|coordinator|builder|tester>   bring one session back with its history
#   group.sh note    <issue> <role> <info|question|approve> "<text>" [report-file] [re:N]   leave a note for the user (the only way up); re:N = it answers the user's message N
#   group.sh note    <issue> coordinator status "<text>" [re:N]       where things stand: your line, then a table the script builds (each session, its plan row and progress)
#   group.sh note    ... re:N [--form <kind> "<why>"]                ai_sloth: the reply's form follows the user's words (ask_kind.py); --form overrides it, logged
#   group.sh doing   <issue> <role> <point> <step>/<total> "<what>"   say which step you are on (the window's and the status note's "3 of 5")
#   group.sh unanswered <issue>                                      the user's messages no note answers yet
#   group.sh report  <issue> <by> <report|plan|doc> "<title>" <file.md> [summary]   ai_sloth: a page, checked like a note; Mermaid blocks drawn
#   group.sh inbox   <issue> [--all]                                  print the last ten notes, or all of them
#   group.sh inbox-new <issue>                                       print the notes not shown yet
#   group.sh talk    <issue>                                         the user's terminal, no AI: the agreed plan on top, notes, a line to the coordinator
#   group.sh plan    <issue> [file]                                   publish the plan (new version, waiting for the user's yes); no file: is it agreed?
#   group.sh title   <issue> "<plain task name>"                     the task name the talk app prints above every note
#   group.sh plan-shown <issue> <point-number>                        record that the Plan page now shows that point's plan
#   group.sh go      <issue> <point-number> <the user's words>       record "go" = approval for that point's local edits
#   group.sh checked <issue> <point-number>                           record a point as checked (needs its Things done entry)
#   group.sh board-comment <issue>                                   wait for the board link, then post the fixed Linear comment once
#   group.sh check-report <file> [--form detail|again|how]          the report rules (60-word summary, 300 words, skills used, test matrix); a form's own parts
#   group.sh servers <issue> <coordinator|builder|tester> <start|stop|status>   that role's servers, via the application
#   group.sh workspace <issue>                                       JSON for the board's Workspace panel (servers, folders, repositories, links)
#   group.sh prompt  <issue> <role>                                  build and print the path of a role's system prompt
#   group.sh solo    <issue> <folder>                                one Claude session (role card solo) for the talk app (ai-plier)
#   group.sh team    <issue> <folder> [preset]                       the sessions of a preset (low, medium, high or one of the user's; settings.py) in ONE folder, no copy for the tester (ai_sloth)
#   group.sh card    <issue> <spec.json> [re:N] [--replaces c<n>]    ai_sloth tasks: an approval card, the one way to ask the user's yes for an exact action
#   group.sh cards   <issue>                                         ai_sloth tasks: every card and where it stands
#   group.sh do      <issue> c<n>                                    ai_sloth tasks: run an approved card's action once (commit, push, plan agreed, start building an approach, keep a deviation)
#   group.sh linear-link <issue> [<issue key>]                       ai_sloth tasks: save the Linear issue's link and title for the window (changes nothing in Linear). The key is the task id when that is one, else the key given here (remembered)
#   group.sh pad     <issue> [<role> [write] "<title>" "<text>" | <role> edit <id> "<title>" "<text>" | <role> pin <note number|last>]   ai_sloth tasks: read the task's notepad, write on it, change an entry of your own, or pin a note to it
#   group.sh member  <issue> add <name> <readonly|tester|builder> <opus|sonnet|haiku> [role-file]   ai_sloth tasks: the user adds a session to the RUNNING task (this task only); no file: the role text on stdin
#   group.sh member  <issue> remove <name>                           ai_sloth tasks: stop a member the user added and take it off the task (the coordinator is told)
#   group.sh terminal <issue> [name]                                 ai_sloth tasks: open a plain shell in the task's folder (terminal, terminal2 ...), or open a kept one again
#   group.sh terminal <issue> close <name>                           ai_sloth tasks: stop that shell and take it off the task
#   group.sh status  <issue>  |  group.sh stop <issue>
# The application (group.json app_conf, set by claude-group) is settings only; app.sh does the work from them.
set -euo pipefail

SKILL="$(cd "$(dirname "$0")/.." && pwd)"
. "$SKILL/scripts/paths.sh"  # the app's own Python, terminal command (HC) and window folder, found from this file
PY="$AI_SLOTH_PY"
# Real path: ~/.claude/shared-spaces links to ~/.local/share/claude-shared-spaces, because Claude Code refuses writes
# inside ~/.claude even with an allow rule, and permission rules match the path a session is given. A machine that has
# neither yet gets both here: without the link the group folders would be made inside ~/.claude, where no session can write.
if [ -z "${SHARED_SPACE_ROOT:-}" ] && [ ! -e "$HOME/.claude/shared-spaces" ] && [ ! -L "$HOME/.claude/shared-spaces" ]; then
  mkdir -p "$HOME/.local/share/claude-shared-spaces" "$HOME/.claude"
  ln -s "$HOME/.local/share/claude-shared-spaces" "$HOME/.claude/shared-spaces" 2>/dev/null || true  # another run made it first
fi
ROOT="$(readlink -f "${SHARED_SPACE_ROOT:-$HOME/.claude/shared-spaces}")"
READABLE="${READABLE_PY:-$HOME/.claude/readable/readable.py}"
USER_SETTINGS="${CLAUDE_USER_SETTINGS:-$HOME/.claude/settings.json}"  # ai_sloth sessions do not read it; permissions() carries its hooks and deny rules
RULES="${READABLE_RULES:-$HOME/.claude/readable/rules.md}" SHORTHAND="${READABLE_SHORTHAND:-$HOME/.claude/readable/shorthand.md}"
CHECK_CMD="${CLAUDE_GROUP_CHECK_CMD:-claude}" CHECK_TIMEOUT="${CLAUDE_GROUP_CHECK_TIMEOUT:-20}"
# What the small model's reading of a note does. advise (default): the note is delivered at once; the reading happens
# after, and what it finds reaches the writer with its next note. refuse: the note waits for the reading and is refused
# on what it finds (measured: 5 refusals of about 8 s each changed neither blind-judge score). A plan is always refuse.
CHECK_MODE="${CLAUDE_GROUP_CHECK_MODE:-advise}"
die() { echo "error: $*" >&2; exit 1; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
APPS="${CLAUDE_GROUP_APPS:-}"  # the applications folder: apps/ in the settings folder (settings.py folders), found when needed
. "$SKILL/scripts/app.sh"

cmd="${1:-}"; shift || true
[ -z "$cmd" ] || [ "$cmd" = check-report ] || { issue="${1:-}"; [ -n "$issue" ] || die "issue required, for example pla-1983"; shift; }
G="$ROOT/${issue:-none}"
# Every session runs Claude Code: checked before a group folder is made, so a machine without it is told in words and
# left with nothing, instead of herdr's error after the folder is there.
case "$cmd" in start|team|solo|restart) command -v claude >/dev/null \
  || die "Claude Code (the claude program) is not installed here, and every session runs it. Install it from https://claude.com/claude-code, log in once by running claude, then start again. Nothing was started." ;; esac
cfg() { jq -r ".$1" "$G/group.json"; }
# A task started with ai_sloth: the user's yes is an approval card in its window, never a typed word (cards.py).
sloth() { [ "$(jq -r '.front // empty' "$G/group.json" 2>/dev/null)" = ai_sloth ]; }
CARDS="$SKILL/scripts/cards.py"
# ai_sloth tasks: the check of a picture that comes with a note lives with the window that draws it.
VIZ="${AI_SLOTH_VIZ:-$AI_SLOTH_DESKTOP/viz.py}"
# The sessions of a group are the ones its preset started (group.json "roles"; settings.py says what a preset is).
# A group started before presets has the three. A session's NAME is what it is called (builder, builder2); its KIND
# is its role card and what it may do: coordinator, builder or tester (a solo session is a coordinator that builds).
SETTINGS="$SKILL/scripts/settings.py"
roles() { jq -r '.roles // ["coordinator", "builder", "tester"] | .[]' "$G/group.json" 2>/dev/null || printf '%s\n' coordinator builder tester; }
kind() {  # kind <session name>
  local k; k="$(jq -r --arg n "$1" '.agents[$n].role // $n' "$G/group.json" 2>/dev/null)" || k="$1"
  [ "$k" != solo ] || k=coordinator; echo "${k:-$1}"
}
is_role() {
  local all; all="conversation $(roles | tr '\n' ' ')"
  case " $all " in *" ${1:-} "*) ;; *) die "role must be one of: ${all% }" ;; esac
}
taken() { jq -e --arg n "$1" '[(.roles // ["coordinator", "builder", "tester"])[], (.terminals // [])[], "conversation"] | index($n)' "$G/group.json" >/dev/null; }  # taken <name>: a session or terminal of this task has it
is_worker() {  # is <name> a session that works (not the user's talk terminal)? Only answers; the caller says what is wrong
  case " $(roles | tr '\n' ' ') " in *" ${1:-} "*) return 0 ;; *) return 1 ;; esac
}
PROJECTS="${CLAUDE_PROJECTS:-$HOME/.claude/projects}"  # where Claude keeps each session's history
# A group started before the conversation session existed gets one: a new session id, in the builder's folder.
ensure_conversation() {
  [ -z "$(jq -r '.sessions.conversation // empty' "$G/group.json")" ] || return 0
  jq --arg s "$(uuidgen)" '.sessions.conversation=$s | .cwd.conversation=.cwd.builder' "$G/group.json" >"$G/group.json.tmp" \
    && mv "$G/group.json.tmp" "$G/group.json"
}
# What the task's preset adds (settings.py parts): its connections (a task platform, messages, MCP tools), extra tool
# rules and hooks, its own role cards, files appended to a card, prompt sections. A built-in preset adds none of it.
need_parts() { [ -n "${PJ:-}" ] || PJ="$("$PY" "$SETTINGS" parts "$G")" || die "the preset of ${issue:-this task} cannot be used (said above); nothing was started"; }
has() { need_parts; jq -e "$1" <<<"$PJ" >/dev/null; }  # has <jq test on the parts>
LINEAR='.connections.task_platform == "linear"' SLACK='.connections.messages == "slack"' SMITH='.connections.tools | index("agent-smith")'
# The application file: recorded at start; groups started before plug-ins fall back to the default application.
# The Linear team: recorded at start from the task id (abc-123 → ABC, the preset's issue_pattern); older groups derive it from the issue name.
team_of() {
  local t re; t="$(jq -r '.team // empty' "$G/group.json" 2>/dev/null || true)"
  need_parts; re="$(jq -r .issue_pattern <<<"$PJ")"
  [ -n "$t" ] || { [[ $issue =~ $re ]] && t="${BASH_REMATCH[1]^^}"; }
  echo "$t"
}
# linear_issue <KEY>: the issue's {url, title} as Linear has them. When it cannot say, returns 1 with the reason on stderr.
linear_issue() {
  local key out
  [ -z "${CLAUDE_GROUP_NO_LINEAR:-}" ] || { echo "Linear is switched off for this run" >&2; return 1; }
  key="$(tr -cd 'A-Za-z0-9_' <<<"${LINEAR_API_KEY:-$(cat "$HOME/.config/linear/api-key" 2>/dev/null || true)}")"
  [ -n "$key" ] || { echo "no Linear API key: set LINEAR_API_KEY or write it to ~/.config/linear/api-key" >&2; return 1; }
  out="$(curl -s --max-time 10 --retry 2 https://api.linear.app/graphql -H "Authorization: $key" -H 'Content-Type: application/json' \
    -d "$(jq -nc --arg i "$1" '{query:"query($i:String!){issue(id:$i){url title}}",variables:{i:$i}}')")" || { echo "the request to Linear failed" >&2; return 1; }
  jq -ce '.data.issue | select(.url)' <<<"$out" 2>/dev/null \
    || { echo "Linear gave no issue: $(jq -r '.errors[0].message // "no such issue"' <<<"$out" 2>/dev/null || echo "an answer that is not JSON")" >&2; return 1; }
}
app_conf() {
  local c dirs old; c="$(jq -r '.app_conf // empty' "$G/group.json" 2>/dev/null || true)"
  dirs="$("$PY" "$SETTINGS" folders)"; old="${dirs#*$'\t'}/apps"; APPS="${APPS:-${dirs%%$'\t'*}/apps}"
  # a task recorded with the older settings folder reads its application from the new one, once it is there
  [[ $c != "$old/"* ]] || [ ! -f "$APPS/${c#"$old/"}" ] || c="$APPS/${c#"$old/"}"
  [ -n "$c" ] || c="${CLAUDE_GROUP_APP_CONF:-$APPS/$(cat "$APPS/default" 2>/dev/null || echo sense).conf}"
  echo "$c"
}

# Every session gets the same start line; only the role card, first message and safety flags differ.
launch() {  # launch <role> <message when the session has history>; a session without history gets the first message
  local role="$1" msg="$2" sid cwd args=() v
  sid="$(cfg "sessions.$role")"; cwd="$(cfg "cwd.$role")"; need_parts  # a preset that cannot be used starts nothing
  if [ "$role" = conversation ]; then  # the user's terminal runs the talk app: no AI between the user and the coordinator
    "$HC" run --bg --no-parent --name "$issue-conversation" --label "group=$issue" --label "role=conversation" --cwd "$cwd" \
      env SHARED_SPACE_ROOT="$ROOT" HC="$HC" "$0" talk "$issue" >/dev/null
    echo "started $issue-conversation"; return
  fi
  # Every role reads and writes its group folder (notes, points, reports): additionalDirectories in its settings, not
  # --add-dir, which stops a new session at a "trust this folder?" prompt nobody may answer.
  local tp; tp="$(jq -r '.topic // empty' "$G/group.json" 2>/dev/null || true)"
  args=(claude --name "$role-$issue${tp:+-$tp}" --append-system-prompt-file "$(build_prompt "$role")")
  # ai_sloth: the skills of its own folder only (skills.py), never the user's ~/.claude skills and plugins. Without the
  # user settings their hooks and deny rules would go too: permissions() carries them into the role's settings.
  if sloth; then
    local sd; sd="$("$PY" "$SKILL/scripts/skills.py" dirs)" || die "the skills folder could not be read (said above); $role was not started"
    args+=(--setting-sources project,local)
    while IFS= read -r v; do [ -z "$v" ] || args+=(--plugin-dir "$v"); done <<<"$sd"
  fi
  # Claude refuses a new session with an id that has history, and a resume of one that has none: the history decides.
  if compgen -G "$PROJECTS/*/$sid.jsonl" >/dev/null; then args+=(--resume "$sid")
    # A model or effort the user chose for this very restart (the window's "restart on ..."): passed on a resume too.
    # It costs once: the session saves its history again for the new model.
    local mv="CLAUDE_GROUP_MODEL_${role^^}" ev="CLAUDE_GROUP_EFFORT_${role^^}" m e
    if [ -n "${!mv:-}" ] || [ -n "${!ev:-}" ]; then
      m="${!mv:-$(jq -r --arg r "$role" '.models[$r].model // empty' "$G/group.json")}"; e="${!ev:-$(jq -r --arg r "$role" '.models[$r].effort // empty' "$G/group.json")}"
      [ -z "$m" ] || args+=(--model "$m"); [ -z "$e" ] || args+=(--effort "$e")
      jq --arg r "$role" --arg m "$m" --arg e "$e" '.models[$r] = {model: $m, effort: $e}' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    fi
  else
    # Model and effort only on a new session: changing them on resume makes it save its whole history again.
    local model effort
    case "$(kind "$role")" in
      coordinator) model=opus effort=high ;;
      builder) model=opus effort=medium ;; *) model=sonnet effort=medium ;;
    esac
    # The preset the task started with names each session's model and effort; a group without one keeps the above.
    model="$(jq -r --arg r "$role" --arg d "$model" '.agents[$r].model // $d' "$G/group.json")"
    effort="$(jq -r --arg r "$role" --arg d "$effort" '.agents[$r].effort // $d' "$G/group.json")"
    v="CLAUDE_GROUP_MODEL_${role^^}"; model="${!v:-$model}"; v="CLAUDE_GROUP_EFFORT_${role^^}"; effort="${!v:-$effort}"
    args+=(--session-id "$sid" --model "$model" --effort "$effort"); msg="$(first_message "$role")"
    # What the session was started with, for whoever shows the group (the ai_sloth window names it beside the session).
    jq --arg r "$role" --arg m "$model" --arg e "$effort" '.models[$r] = {model: $m, effort: $e}' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
  fi
  # default mode: everything allowed below runs without a question; anything else asks the user in that session's
  # tab, where they can allow it once or always (the user's choice, 13 Nov; dontAsk refused instead of asking).
  # Deny rules still refuse outright. The secrets guard and posting hooks still run on top.
  # ai_sloth: the task's notepad as tools of the session's own (read, write, edit an entry); and the preset's own servers
  if sloth || has '.mcp.mcpServers // {} | length > 0'; then
    jq -n --arg s "$SKILL/scripts/notepad_mcp.py" --arg g "$SKILL/scripts/group.sh" --arg i "$issue" --arg r "$role" --arg root "$ROOT" \
      --argjson own "$(jq -c '.mcp.mcpServers // {}' <<<"$PJ")" --argjson pad "$(sloth && echo true || echo false)" \
      --arg py "$PY" '{mcpServers: ($own + (if $pad then {notepad: {command: $py, args: [$s, $g, $i, $r], env: {SHARED_SPACE_ROOT: $root}}} else {} end))}' >"$G/prompts/mcp-$role.json"
    args+=(--mcp-config "$G/prompts/mcp-$role.json")  # an option must follow: --mcp-config takes every word up to the next one
  fi
  args+=(--permission-mode default --settings "$(permissions "$role")")
  args+=("$msg")
  local parent=(--no-parent)
  [ "$(kind "$role")" = coordinator ] || parent=(--parent "$issue-coordinator" --outlive-parent)  # every worker is the coordinator's child
  case "$role" in
    # The talk terminal is the coordinator's parent so herdr shows the group as one tree. --no-notify: herdr would
    # otherwise type notes about the coordinator into the talk app, which sends every line on as the user's words.
    coordinator) ! "$HC" get "$issue-conversation" >/dev/null 2>&1 \
      || parent=(--parent "$issue-conversation" --no-notify --outlive-parent) ;;
  esac
  "$HC" run --bg "${parent[@]}" --name "$issue-$role" --label "group=$issue" --label "role=$role" --cwd "$cwd" "${args[@]}" >/dev/null
  echo "started $issue-$role"
}

# Each role's permissions. Everyone reads everything and uses the shell and lookup tools. Only the builder edits code
# (its own worktrees); the tester writes test reports and its test folder's references; the coordinator writes only
# the group's bookkeeping and is the only one that can post (the user's yes reaches it through the talk app).
# Nobody may type into the user's talk terminal (it would pass as the user): their only way up is a note.
# shortcut: the shell (Bash) can still write files, so these rules bind the file tools only; a write guard on shell
# commands is the upgrade if a role ever writes outside its folders.
permissions() {  # permissions <role> → settings JSON
  local role="$1" k b t ed=() extra=() deny=() x lin="" sl="" smith=""
  k="$(kind "$role")"  # what it may do follows its role card, whatever it is called
  b="$(jq -r '.cwd.builder // .cwd.coordinator' "$G/group.json")"; t="$(jq -r '.cwd.tester // .cwd.builder // .cwd.coordinator' "$G/group.json")"
  # The connections the task's preset switches on: their tools are allowed, and their writes are under the guards.
  ! has "$LINEAR" || lin=1; ! has "$SLACK" || sl=1; ! has "$SMITH" || smith=1
  local common=(Bash Read Glob Grep WebFetch WebSearch Skill Agent TodoWrite ToolSearch ListAgents SendMessage)
  while IFS= read -r x; do common+=("mcp__$x"); done < <(jq -r '.connections.tools[]' <<<"$PJ")
  common+=(mcp__serena__initial_instructions mcp__serena__activate_project mcp__serena__get_current_config
    mcp__serena__find_symbol mcp__serena__find_declaration mcp__serena__find_implementations
    mcp__serena__find_referencing_symbols mcp__serena__get_symbols_overview mcp__serena__get_diagnostics_for_file
    mcp__serena__list_memories mcp__serena__read_memory)
  [ -z "$lin" ] || common+=(mcp__claude_ai_Linear__get_issue mcp__claude_ai_Linear__list_comments mcp__claude_ai_Linear__list_issues
    mcp__claude_ai_Linear__get_attachment mcp__claude_ai_Linear__extract_images mcp__claude_ai_Linear__get_document)
  [ -z "$sl" ] || common+=(mcp__claude_ai_Slack__slack_search_users mcp__claude_ai_Slack__slack_read_thread
    mcp__claude_ai_Slack__slack_read_channel mcp__claude_ai_Slack__slack_search_public_and_private)
  local send=("$HC send" "hc send" "herdr-core send" "$HOME/.local/bin/herdr-core send" "$HOME/.local/bin/hc send") s r
  case "$k" in
    coordinator)
      ed=("$G/points/**" "$G/reports/**" "$G/decisions.md" "$G/notes/**" "$G/members/**" "$G/group.json" "$G/board.html" "$G/scratch.html" "$G/plan.html" "$G/done.html")
      [ "$(jq -r '.card // empty' "$G/group.json")" != solo ] || ed+=("$b/**")  # solo builds too, in its one folder
      extra=(Artifact ArtifactData ArtifactComments)
      [ -z "$sl" ] || extra+=(mcp__claude_ai_Slack__slack_send_message mcp__claude_ai_Slack__slack_send_message_draft
        mcp__claude_ai_Slack__slack_get_file_upload_url mcp__claude_ai_Slack__slack_complete_file_upload) ;;
    builder)
      ed=("$b/**" "$G/points/*-plan.md" "$G/points/*-approach.json" "$G/reports/**" "$G/notes/**" "$G/members/**"); extra=(mcp__serena) ;;
    readonly)  # a member the user added read-only: the group folder only (the guard refuses the rest, the shell too)
      ed=("$G/reports/**" "$G/notes/**" "$G/members/**") ;;
    tester)
      ed=("$G/reports/**" "$G/notes/**" "$G/members/**" "$t/references/**")
      e2e="$(app_load "$(app_conf)" >/dev/null 2>&1 && echo "$E2E_DIR")" || e2e=""
      [ -z "$e2e" ] || ed+=("$e2e/tests/**") ;;
  esac
  # Commits, pushes and pull requests are the coordinator's, after the user's yes.
  # In an ai_sloth task they are nobody's by hand: only `group.sh do` makes them, for a card the user approved.
  { [ "$k" = coordinator ] && ! sloth; } || deny=("Bash(git commit*)" "Bash(git push*)" "Bash(gh pr create*)" "Bash(gh pr merge*)")
  for s in "${send[@]}"; do deny+=("Bash($s*$issue-conversation*)"); done
  # ai_sloth tasks keep one web page, the progress board (a Linear comment links to it). The Plan, Things done and
  # Scratchpad pages are not made: the window shows all of that, and keeping pages up to date took a third of the
  # coordinator's model calls (measured 19 Nov). So page comments, which only those pages used, are switched off.
  if sloth && [ "$k" = coordinator ]; then
    local x keep=(); for x in "${extra[@]}"; do [ "$x" = ArtifactComments ] || keep+=("$x"); done
    extra=("${keep[@]}"); deny+=(ArtifactComments)
  fi
  ! sloth || common+=(mcp__notepad)
  # ai_sloth tasks: environment files are closed to every session from its first moment. These rules refuse the file
  # tools outright; the guard (cards.py, a hook on every shell command, read and search) covers the shell as well.
  if sloth; then
    local ef
    for ef in '**/.env' '**/.env.*' '**/*.env' '**/env.yml' '**/env.yaml' '**/env.json' '**/env.toml' '**/env.ini' '**/credentials/**'; do
      deny+=("Read($ef)" "Edit($ef)")
    done
  fi
  deny+=(SendMessage)  # the message tool reaches any local session; workers talk through herder sends only
  # The global token vault: every role copies an entry into its task folders without a question; only the user adds
  # or deletes entries (claude-group env-add -g / env-rm -g in their own terminal).
  common+=("Bash(claude-group env-pull*)" "Bash(claude-group env-list*)")
  deny+=("Bash(claude-group env-add*)" "Bash(claude-group env-rm*)" "Bash(token-vault*)")
  # Linear changes: only a group whose task id names a team, and only on that team's issues (linear-scope.sh).
  local team; team="$(team_of)"
  [ "$k" = coordinator ] && [ -n "$lin" ] && [ -n "$team" ] && extra+=(mcp__claude_ai_Linear__save_comment
    mcp__claude_ai_Linear__save_issue mcp__claude_ai_Linear__prepare_file_upload)
  # Server commands are routine (approvals.md): pre-allow the servers commands and the application's own START, STOP
  # and STATUS commands (up to their first placeholder), so starting a server never stops at a permission prompt.
  common+=("Bash($SKILL/scripts/group.sh servers*)" "Bash(claude-group servers*)" "Bash(claude-group * servers*)")
  local c
  while IFS= read -r c; do c="${c%%\{*}"; c="${c%%[;&|]*}"; c="${c%"${c##*[![:space:]]}"}"; [ -z "$c" ] || common+=("Bash($c*)")
  done < <(app_load "$(app_conf)" >/dev/null 2>&1 && printf '%s\n' "${START%%$'\n'*}" "${STOP%%$'\n'*}" "${STATUS%%$'\n'*}")
  local p edits=()
  for p in "${ed[@]}"; do edits+=("Edit(/$p)"); done  # "//" marks an absolute path in a permission rule
  # The preset's own rules come last: settings.py refused any allow rule that would loosen a deny rule above.
  local own=(); while IFS= read -r x; do own+=("$x"); done < <(jq -r '.allow[]' <<<"$PJ")
  while IFS= read -r x; do deny+=("$x"); done < <(jq -r '.deny[]' <<<"$PJ")
  local allow=("${common[@]}" "${extra[@]}" "${edits[@]}" ${own[@]+"${own[@]}"})
  local hook=""; [ -z "$lin" ] || hook="$SKILL/scripts/linear-scope.sh${team:+ $team}"  # no team: the hook refuses every Linear change
  # Builder and tester: each finished reply is forwarded to the coordinator (never to the user), so no result is lost.
  local fwd=""; case "$k" in builder|tester|readonly) fwd="$SKILL/scripts/forward-reply.sh $issue $role" ;; esac
  # ai_sloth tasks: at the end of every turn the deviation check compares the code with the approved approach
  # (deviation.py: two models, up to 4 minutes, so the hook gets 330 s). A worker's runs inside forward-reply.sh, which
  # then says PAUSED; the coordinator's has a Stop hook of its own (it catches a helper's edits). Every session's tool
  # calls hand due progress reminders to its background agents; the coordinator's tool calls and turn ends also run
  # the reply timer on the user's messages.
  local stopt=0 dev="" act="" nudge="" rc=""
  if sloth; then
    stopt=330; act="$PY $SKILL/scripts/activity.py hook $G $issue $role"
    [ "$k" != coordinator ] || { dev="$PY $SKILL/scripts/deviation.py check $G --hook"; nudge="$act"
      rc="$SKILL/scripts/group.sh reply-check $issue"; }  # its chat reply is read like a note (group.sh reply-check)
  fi
  # ai_sloth tasks: the approval guard reads every shell command, file write, Linear and Slack tool call and Agent
  # Smith request before it runs, and refuses what no approved card covers (cards.py gate). The tools allowed above
  # are under it all the same: an allow rule spares a question, never the card. A post that fails gives its approval
  # back (cards.py release).
  local gate="" release=""; ! sloth || { gate="$PY $CARDS gate $G $issue $SKILL/scripts/group.sh $k"; release="$PY $CARDS release $G"; }
  # ai_sloth tasks: a permission prompt the session is about to show also becomes a card in the window's chat (Allow,
  # Deny). The hook waits 45 s for that click (cards.py PERMISSION_WAIT), then says nothing and the terminal's prompt decides.
  local perm=""; ! sloth || perm="$PY $CARDS permission $G $role"
  # What the gate reads: the shell and file tools always; the posting tools of each connection that is on.
  local seen="Bash|Read|Grep|Edit|Write|MultiEdit|NotebookEdit" posted=""
  if [ -n "$lin" ] && [ -n "$sl" ]; then seen+="|mcp__claude_ai_(Linear|Slack)__.*"; elif [ -n "$lin" ]; then seen+="|mcp__claude_ai_Linear__.*"; elif [ -n "$sl" ]; then seen+="|mcp__claude_ai_Slack__.*"; fi
  [ -z "$smith" ] || seen+="|mcp__agent-smith__ask_agent_smith"
  [ -z "$lin" ] || posted="mcp__claude_ai_Linear__save_comment"
  [ -z "$sl" ] || posted+="${posted:+|}mcp__claude_ai_Slack__slack_send_message"
  [ -n "$posted" ] || release=""
  # ai_sloth sessions start without the user settings (launch: --setting-sources project,local), so the hooks of
  # ~/.claude/settings.json (the secrets guard, the readable gates, every other) and its deny rules are carried here
  # whole. Its allow rules are not: the role's own list decides what runs without a question. A settings file that
  # cannot be read stops the start rather than start a session without the user's guards.
  local user='{"hooks": {}, "deny": []}' skoff='{}'
  if sloth; then
    [ ! -e "$USER_SETTINGS" ] || user="$(jq -ce '{hooks: (.hooks // {}), deny: (.permissions.deny // [])}' "$USER_SETTINGS")" \
      || die "$USER_SETTINGS could not be read, so its hooks and deny rules cannot be carried into $role's settings; nothing was started for $role"
    skoff="$("$PY" "$SKILL/scripts/skills.py" overrides "$G")" || die "the bundled skills to turn off could not be worked out (said above)"
  fi
  jq -nc --argjson n "${#allow[@]}" --argjson user "$user" --argjson skoff "$skoff" --arg g "$G" --arg h "$hook" --arg f "$fwd" --arg gate "$gate" --arg release "$release" --arg perm "$perm" --arg seen "$seen" --arg posted "$posted" \
    --arg dev "$dev" --arg rc "$rc" --arg nudge "$nudge" --arg act "$act" --argjson stopt "$stopt" \
    --argjson own "$(jq -c '.hooks' <<<"$PJ")" '$ARGS.positional as $a | ([$f, $dev, $rc, $nudge] | map(select(. != "")
      | {type: "command", command: .} + (if $stopt > 0 then {timeout: $stopt} else {} end))) as $stop
    | {permissions: {allow: $a[:$n], deny: ($a[$n:] + $user.deny | reduce .[] as $x ([]; if any(.[]; . == $x) then . else . + [$x] end)), additionalDirectories: [$g]},
    hooks: (({PreToolUse: ((if $h == "" then [] else [{matcher: "mcp__claude_ai_Linear__(save|create|delete|update|merge|submit|resolve|share|unshare)_.*",
      hooks: [{type: "command", command: $h}]}] end) + (if $gate == "" then [] else [{matcher: $seen,
      hooks: [{type: "command", command: $gate}]}] end))} + (if $release == "" then {} else {PostToolUseFailure: [{matcher: $posted,
      hooks: [{type: "command", command: $release}]}]} end) + (if $stop == [] then {} else {Stop: [{hooks: $stop}]} end)
      + (if $act == "" then {} else {PostToolUse: [{hooks: [{type: "command", command: $act}]}]} end)
      + (if $perm == "" then {} else {PermissionRequest: [{hooks: [{type: "command", command: $perm, timeout: 60}]}]} end))
      | reduce ($own, $user.hooks | to_entries[]) as $e (.; .[$e.key] = ((.[$e.key] // []) + $e.value)))}
    + (if $skoff == {} then {} else {skillOverrides: $skoff} end)' \
    --args "${allow[@]}" "${deny[@]}"
}

# The role card, plus the contracts that role carries (see SKILL.md); rebuilt on every launch so edits apply on restart.
build_prompt() {  # build_prompt <role>  → prints the file path
  local role="$1" out="$G/prompts/$1.md" k sec card inc
  card="$(kind "$role")"
  [ "$role" != coordinator ] || card="$(jq -r '.card // "coordinator"' "$G/group.json")"  # solo: planner and builder in one
  need_parts
  # The preset's own card for this role replaces the built-in one in full; so does its approvals.md.
  mkdir -p "$G/prompts"; : >"$out"
  # ai_sloth: where the session runs comes first and is the engine's own; a preset's cards and instructions cannot drop it
  if sloth; then cat >>"$out" <<ENVIRONMENT
## Your environment (set by ai_sloth; settings and presets do not change this part)

- You are the session named $role (role card: $card) of an ai_sloth task ($issue), one of these sessions: $(jq -r '(.roles // ["coordinator"]) | join(", ")' "$G/group.json").
  The user talks to the team through the ai_sloth window: its chat, plan, steps, changed files with their
  diffs and code review, each session's screen, the notepad and the Secrets screen.
  Where your role card speaks of a terminal app, in this task that is the ai_sloth window.
- Your folder (the code): $(cfg "cwd.$role"). The task's group folder: $G (notes/, reports/, points/, the plan,
  decisions.md). Nothing else on this machine is the task's.
- Each session runs in its own terminal, kept by the app. Message another one with
  \`$HC send $issue-<name> "<message>"\`, read its screen with \`$HC read --lines 80 $issue-<name>\`, and see which
  are running with \`$HC ls --label group=$issue\`. One that stopped is missing there: bring it back with
  \`$SKILL/scripts/group.sh restart $issue <name>\` (it keeps its history).
- Notepad: the user reads it in the window. Use your tools mcp__notepad__read, mcp__notepad__write and
  mcp__notepad__edit for every report and anything to come back to (details further down).
- Global notepads, the user's guidelines for every task: $("$PY" "$SKILL/scripts/rules.py" names 2>/dev/null || echo "none (they could not be read)").
  Read each one in full with mcp__notepad__guidelines (its name) before you plan or write code, and follow them.
  Only the user changes them, in the window; no session writes their folder. A line that ends in a \`check:\` tag is
  also checked by machine: an edit that breaks a code rule is refused before it is written, the check after each
  build step flags one made any other way, and a plan or approach card that breaks a plan rule is refused. A false
  alarm is never worked around: the builder sends \`QUESTION Point <n> — rule <id> at <file>:<line> is a false alarm
  because <why>\` with the lines word for word, and the coordinator puts a waiver card to the user.
- Secrets: the user saves them in the window's Secrets screen; they stay saved through every restart and stop, and
  only the user removes them. Load them only inside the one command that needs one:
  \`source $G/secrets.sh && <command using \$NAME>\` (they live in the desktop keyring and load only this way). Never
  print, echo or copy a value (details further down).
- After a restart you keep your history: read $G/notes/$role.md, then carry on.

ENVIRONMENT
  fi
  cat "$(jq -r --arg c "$card" --arg d "$SKILL/roles/$card.md" '.roles[$c] // $d' <<<"$PJ")" >>"$out"
  # Files the preset appends to this card: chosen sections of one (headings matched from the line start), or all of it
  # without its front matter. A section that is missing stops the start: the card says it is there.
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
  printf '\n' >>"$out"; cat "$(jq -r --arg d "$SKILL/roles/approvals.md" '.roles.approvals // $d' <<<"$PJ")" >>"$out"  # one definition of what needs a yes, for every role
  ! sloth || { printf '\n'; "$PY" "$SKILL/scripts/window.py" guide "$issue" "$role" "$(cfg "cwd.$role")"; } >>"$out"
  # A group started by ai_sloth: its secrets are saved by the user in the ai_sloth window, encrypted in the group folder.
  if [ "$(jq -r '.front // empty' "$G/group.json")" = ai_sloth ]; then
    # The parts that name a connection appear only when the task's preset has it (settings.py parts).
    local lin="" sl="" l_link="" l_board="" acts="commit or push" l_post="" l_guard="" l_smith="" l_rows="" l_names="" nl=$'\n'
    ! has "$LINEAR" || lin=1; ! has "$SLACK" || sl=1
    if [ -n "$lin" ]; then
      l_link="$nl- Coordinator: when the user names the Linear issue this task is for (a key such as PLA-2154), run$nl  \`$SKILL/scripts/group.sh linear-link $issue <issue key>\` once. The window then shows that issue's title and link.$nl  It only reads Linear, and what this group may change in Linear stays as it was."
      l_board="$nl- When the task is for a Linear issue and the board is published, put up one approval card of kind linear-comment$nl  with exactly this text: \"Work on this issue is in progress. You can track progress here: <the board's link>\".$nl  Once per task. \`group.sh board-comment\` is not used in this task."
      l_rows="$nl| linear-comment | \"issue\" (its key), \"issue_title\", \"body\" (the comment, word for word), \"account\": \"your own Linear account\" |"
    fi
    [ -z "$sl" ] || l_rows+="$nl| slack-message | \"channel\" (its id), \"channel_name\" (or the person), \"text\" (word for word), \"account\": \"your own Slack account\", optional \"thread_ts\" |"
    if [ -n "$lin$sl" ]; then
      local posts="a Linear comment or a Slack message" nouns="Linear comment or Slack message" systems="Linear or Slack"
      if [ -z "$sl" ]; then posts="a Linear comment" nouns="Linear comment" systems=Linear acts="commit, push or post a Linear comment"
        l_names="${nl}The card shows the issue's title as Linear has it (yours is replaced; a key Linear does not know is refused).$nl"
      elif [ -z "$lin" ]; then posts="a Slack message" nouns="Slack message" systems=Slack acts="commit, push or send a Slack message"
        l_names="${nl}A Slack channel's name cannot be looked up from here, so the card shows it as not checked, beside the channel's id.$nl"
      else acts="commit, push, post a Linear comment or send a Slack message"
        l_names="${nl}The card shows the issue's title as Linear has it (yours is replaced; a key Linear does not know is refused). A${nl}Slack channel's name cannot be looked up from here, so the card shows it as not checked, beside the channel's id.$nl"
      fi
      l_post=" For $posts, then$nl    post it with the tool, with exactly the card's text. A post that fails gives the approval back: post it again."
      l_guard="$nl- The guard also refuses any $nouns that no approved card matches word for word. If the$nl  staged files or the text change after the card, it needs a new version.$nl- Every other $systems tool that writes is refused, for there is no card for it: changing an issue (its$nl  status, its description, the strip at its top), a reply in a thread, a file upload, a draft, a scheduled message,$nl  a reaction. Where your role card asks for one of these, say in a note what should change; the user does it."
    fi
    ! has "$SMITH" || l_smith="$nl- A request to Agent Smith passes the guard only when every sentence asks it to find, read or explain. Open each$nl  with a question word or a reading verb (find, read, explain, check, list, show, compare), state what you know$nl  plainly (\"The run failed at 10:02.\"), and put pasted text (an error, a log line) in quotes or a code fence. An$nl  order to post, change or start something is refused, whatever its wording."
    { printf '\n## Secrets and ai_sloth (every role)\n\n'
      cat <<SECRETS
- The user saves tokens, passwords and API keys for this task in the ai_sloth window (Secrets, in its side bar). They
  live in the desktop keyring (gpg files where there is none). Use one only by loading it inside the command that needs it:
  \`source $G/secrets.sh && curl -H "Authorization: Bearer \$NAME" ...\`  (each saved secret becomes a variable of its
  own name, for that command only). A value is never shown to you: printing, tracing (set -x, -v), listing the
  environment, writing one to a file and reading the keyring any other way are refused.
- Which names are saved: \`ai_sloth secrets ${issue#sloth-}\` (names and dates, never values).
- A secret is missing, refused or expired: say so in a note and ask the user to add it in the window's Secrets
  screen. Never ask for a value in the chat, never print, echo or copy one, and never open the files under
  $G/credentials.
- Environment files are closed to every session of this task: .env, .env.local, prod.env, env.yml, env.yaml and the
  like, in any folder and in git. A guard refuses reading, searching, printing, copying or editing one. You may check
  that such a file is there (\`ls\`, \`test -e\`), nothing more; a file that only lists the names (.env.example) is
  open. A value you need is one the user saves in the window's Secrets screen: ask for it by name in a note.
  The guard goes by what a command could open, so it also refuses a wildcard that reaches such a file (\`cat *\`) and
  a search of a folder that holds one. Search a sub-folder, or say which files: a file pattern on the Grep tool
  (\`*.ts\`), \`grep -r --include='*.ts'\`, \`rg -g '*.ts'\`.
- This group has one shared working folder: builder and tester work in the same files, and there is no separate
  tester copy (\`group.sh snapshot\` copies nothing). It is managed with ai_sloth, not claude-group.
- The task has a notepad the user sees in the window and every session can use. You have three tools for it:
  mcp__notepad__read, mcp__notepad__write (a title and the text, as markdown) and mcp__notepad__edit (the id of an
  entry of your own and its whole new text). You change only entries you wrote; only the user removes one. The same from the shell: \`$SKILL/scripts/group.sh pad $issue\` reads it,
  \`... pad $issue <your role> "<title>" "<text>"\` writes, \`... pad $issue <your role> edit <id> "<title or
  empty>" "<text>"\` changes an entry, \`... pad $issue <your role> pin last\` keeps a note you sent.
- Every report goes on the notepad, so the user can read it in the window: a build report, a test report, a review,
  a full run, an investigation, any answer too long for a note. Write it there as it is (change the same entry when
  the report changes; do not add a second one), then send a short note that names the entry. A report file that a
  note names is put on the notepad by the note command itself. The notepad also keeps what is worth coming back to:
  a decision and its reason, a command that works, a finding. It is not a way to tell the user something happened:
  that is still a note. The user writes and pins there too: read it when they point to it.${l_link}
- One web page only: the progress board (your role card calls it the issue board or the Tracker). Publish it as
  your role card says and save its link in group.json as "board". Change it only when a step of the task changes
  (plan agreed, built, tested, reviewed, done) or the list of points changes, never for a single note: every change
  costs model calls. Finished work is recorded on the board.
- No Plan page, no Things done page and no Scratchpad. The ai_sloth window shows the plan, every note and every
  report, and an answer too long for a note goes on the notepad or into a report file, with a short note that names
  it. Skip every step of your role card that makes or fills those three pages; the tool for page comments is switched
  off; \`group.sh plan-shown\` and the Things done check of \`group.sh checked\` ask nothing of you.${l_board}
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
  screenshots and the notepad, so use those. Make a web page (an Artifact) only when the user asks for one, or when
  the answer cannot be shown that way (say why in the note that links to it). The progress board is the one
  standing page.

## Approval cards (this outranks every other rule in this prompt about asking for or receiving a yes)

In this task the user's yes is never a typed word. Typing "go" or "yes" approves nothing; a note or a plan that asks
for a yes is refused; \`group.sh go\` and approve notes do not exist here.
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
  pauses the work and puts a deviation card on the user's screen (the engine issues it; nobody writes one). While it
  waits, no code changes. Approve (keep it): \`group.sh do\`, and work goes on. Reject: the pause stays; the builder
  puts back only what the card lists, and the next clean check ends the pause.
- To ${acts} (coordinator only): write the card as JSON to a file
  in the group folder and run \`$SKILL/scripts/group.sh card $issue <file>\` (add re:N when it answers the user's
  message N; \`--replaces c<n>\` for a changed card). One exact action per card; a push always has its own card.
- A pull request is never opened or changed without a card. After the push is done, write a pull-request card (the
  pushed branch into the base branch, with the exact title and description); to change an open pull request's title
  or description, a pull-request-edit card. \`group.sh do\` opens or changes it, as the user's own GitHub account.
- The user's answer arrives as "[from the user, card c<n> version <v> (<kind>)] Approve", "... Change: <their
  words>" or "... Reject: <their words>".
  - Approve: run \`$SKILL/scripts/group.sh do $issue c<n>\`, typed exactly so, as a command of its own. It makes the
    commit, the push or the pull request itself, records the plan as agreed, saves an approach's starting point
    (building may start on it; it says which rejected steps stay closed), or keeps a deviation.${l_post}
  - Change: issue the changed card with \`--replaces c<n>\`. Reject: do not do it; carry on with what needs no yes.
- A guard refuses, from the shell, every git command that can create a commit, move a branch or change a remote
  (commit, push, merge, pull, rebase, revert, cherry-pick, a reset to another commit, deleting or forcing a branch),
  and every GitHub command (\`gh\`) that does more than read. Reading, \`git fetch\`, staging, stashing and changing
  branch run as usual. A commit, a push, and opening a pull request or changing its title and description run only
  through \`group.sh do\`; the others (merge, close, comment, review) have no card, so say what is
  needed in a note and the user does it.${l_guard}
- The user's answers and settings are theirs alone: the card files, the plan's approvals, the settings file and this
  task's own record are never written by a session, and ai_sloth's own scripts are never run or changed by one.
  Use the \`group.sh\` commands this prompt names, run as written here; with \`ai_sloth\`, only ls, status, logs and
  secrets.${l_smith}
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
| waiver | "rule" (its id), "repo", "path" (inside the repo), "text" (the lines the rule refused, word for word), "why" (why it is a false alarm) |${l_rows}
${l_names}
The ai_sloth commands, for reference:
SECRETS
      printf '\n```\n'; "${AI_SLOTH_BIN:-$AI_SLOTH_DESKTOP/ai_sloth}" help 2>/dev/null || true; printf '```\n'; } >>"$out"
  else
  # Every working role: how tokens reach the task folders, then the live claude-group reference (built now, so never stale).
  { printf '\n## Tokens and claude-group (every role)\n\n'
    cat <<'TOKENS'
- A token or API key is missing, refused or expired, or the user says one is available globally: run
  `claude-group env-list -g` (names, environment, company, user and expiry; never values), pick the entry that fits
  (environment, company 1), and run `claude-group env-pull <task> <ID>` yourself. It copies the value into both task
  folders without showing it; gpg may open a passphrase window on the user's screen. Then carry on. Only when no
  entry fits, ask the user to run `! claude-group env-add -g NAME` (hidden paste); never ask for a token in the chat.
- Never run env-add or env-rm yourself, and never read the vault or a task's token file: load tokens only with
  `source` inside a command.
- The full command reference, as `claude-group help` prints it:
TOKENS
    printf '\n```\n'; "${CLAUDE_GROUP_BIN:-$HOME/.local/bin/claude-group}" help 2>/dev/null || true; printf '```\n'; } >>"$out"
  fi
  team_section "$role" >>"$out"
  local f; while IFS= read -r f; do printf '\n' >>"$out"; cat "$f" >>"$out"; done < <(jq -r '.sections[]' <<<"$PJ")  # the preset's own sections
  # The application's own notes (ports, servers, tools, code maps): the only project-specific part of a prompt.
  local notes; notes="$(app_load "$(app_conf)" 2>/dev/null && echo "$NOTES")" || true
  [ -f "$notes" ] && { printf '\n## Application notes (%s)\n\n' "$(basename "${notes%.md}")"; cat "$notes"; } >>"$out"
  # ai_sloth: the session does not read ~/.claude/CLAUDE.md (launch: project,local); the global notepad "Session rules"
  # takes its place, in full, not by name. The user edits it in the window; a user who deleted it gets no section.
  if sloth; then
    local sr; sr="$("$PY" "$SKILL/scripts/rules.py" read "Session rules" 2>/dev/null | jq -r '.text // empty')" || sr=""
    [ -z "$sr" ] || printf '\n## Session rules (the user'"'"'s notepad of that name, in full; they bind you in every task)\n\n%s\n' "$(sed '1{/^# /d}' <<<"$sr" | sed '/./,$!d')" >>"$out"
  fi
  echo "$out"
}

# team_section <session name>: who is in this task's team when it is not the usual three, and what the user's
# settings ask of this session. The role cards speak of "the builder" and "the tester"; this says who those are here.
team_section() {
  local me="$1" usual extra
  jq -e 'has("agents")' "$G/group.json" >/dev/null 2>&1 || return 0  # a group started without a preset: the usual team
  usual="$(jq -r '[(.roles // []) == ["coordinator", "builder", "tester"], ([.agents // {} | to_entries[] | .value.role == .key] | all)] | all' "$G/group.json")"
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
  # The skills the user named for this session, in one line: only those its prompt does not name already (a preset
  # whose own role card names its skills gets no such line).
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

# readable <text> <word limit>: the checks every text for the user passes (notes and the plan); adds to the array p.
readable() {
  local text="$1" lim="$2" w t tf
  # Words only: markdown marks (**, |, table rules, bullet dashes) are not words. Nor are the fixed form's own labels:
  # the limit is on what the writer adds (a 4-word overrun on a note with a 17-word fixed table cost a full rewrite).
  w="$(grep -vE '^(\*\*)?(What happened:|What I need from you:|Nothing needed)(\*\*)?$|^\| *(Question *\| *Why I ask *\| *Answer changes *\| *Default|Action *\| *Why I ask) *\|$' <<<"$text" \
    | sed -E 's/^[[:space:]]*[-*][[:space:]]+//; s/\*\*//g; s/\|/ /g; s/(^|[[:space:]])[-:]{3,}([[:space:]]|$)/ /g' | wc -w)"
  [ "$w" -le "$lim" ] || p+=("It is $w words; the limit is $lim. Keep the outcome, drop how you got there; the user asks for more if they want it.")
  ! grep -qiE '(see|as) above|as (discussed|mentioned|before)|mentioned earlier|(earlier|last|previous) note' <<<"$text" \
    || p+=("It points to something the user may not have seen ('above', 'as discussed', 'the earlier note'). Say that part again in a few words.")
  ! grep -qE '\|[[:space:]]*(✅|❌|⏳|➖|⚠️)[[:space:]]*\|' <<<"$text" || p+=("A table cell holds a status icon alone. Give every status an icon plus a word: ✅ passed, ❌ failed.")
  if [ -f "$READABLE" ]; then
    tf="$(mktemp)"; printf '%s\n' "$text" >"$tf"
    t="$("$PY" "$READABLE" lint "$tf" 2>&1)" || p+=("Unexplained terms: ${t#labels a reader cannot look up: }. Say what each is where it first appears, for example 'ABC-12 (the login timeout bug)', or leave it out.")
    rm -f "$tf"
  fi
  # Three or more bullets of the same shape ("X: Y") are a table in disguise.
  awk '/^[[:space:]]*[-*] [^:|]{1,40}: /{n++; if (n >= 3) f = 1; next} {n = 0} END {exit !f}' <<<"$text" \
    && p+=("Three or more bullets share one shape ('X: Y'). Put them in a small table, one row each.") || true
  # An ai_sloth task: a note or a plan never asks for a yes in words (a "go" hidden in a note is how one slipped past
  # the user). The card's own lines are exempt (ASK_OK): they describe the action the card itself asks about.
  if sloth && [ -z "${ASK_OK:-}" ] && grep -qiE '\b(say|type|reply|answer)[[:space:]]+(go|yes|ok)\b|\b(need|needs|want|await|awaiting|waiting for|give me|send me|on) your (go|yes|ok|approval)\b|\b(ok|okay) to (commit|push|post|build|start)\b|\b(shall|should|can|may) I (commit|push|post|build|start|go ahead)\b|\bwant me to\b|\bapprove\b' <<<"$text"; then
    p+=("It asks for a yes in words. An approval is asked only with an approval card: group.sh card $issue <spec.json>. Take the request out of this text.")
  fi
}

filler() {
  ! grep -qiE "great question|i hope this helps|let me know if|feel free to|happy to help|certainly!" <<<"$1" \
    || p+=("It has filler ('Great question', 'I hope this helps', 'Let me know if', 'Feel free to', 'Happy to help', 'Certainly!'). Take it out; say only what the user needs.")
}

# explained <text> [--term "<term>=<meaning>"]...: a term the reader cannot know goes to the array p; tj gets the
# meanings, shown on a click.
explained() {
  local text="$1" r cand; shift
  r="$(printf '%s' "$text" | "$PY" "$SKILL/scripts/terms.py" resolve "$G" "$@")"
  while IFS= read -r l; do [ -z "$l" ] || p+=("$l"); done < <(jq -r '.problems[]' <<<"$r")
  mapfile -t cand < <(jq -r '.candidates[]' <<<"$r")
  [ "${#p[@]}" -gt 0 ] || [ "${#cand[@]}" -eq 0 ] || term_check "$text" "${cand[@]}"
  tj="$(jq -c .terms <<<"$r")"
}

# term_check <text> <phrase>...: ONE small-model call for the phrases of a note that no list explains (ai_sloth tasks).
# What it calls jargon goes back to the writer (array p); what it calls plain is remembered for the task and never
# asked again. A failed or slow check lets the note through and is logged as unchecked.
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
  [ "${#jargon[@]}" -eq 0 ] || p+=("A newcomer would not know: $(printf '"%s", ' "${jargon[@]}" | sed 's/, $//'). Give each its meaning for this task with --term \"<the term>=<what it is here>\" on the note command, or say it in plain words.")
}

# words_for <text> [term the cold reader flagged ...]: JSON {line, unresolved}. The team's own words and the group's
# state (the plan, the task id) that the text uses, by value, as one "Words:" line; and the flagged terms that no
# table and no bracket in the text explains. One table (note_words.py) serves the notes, the check and the talk app.
words_for() {
  local t="$1"; shift
  printf '%s' "$t" | READABLE_RULES="$RULES" READABLE_SHORTHAND="$SHORTHAND" "$PY" "$SKILL/scripts/note_words.py" "$G" "$@" 2>/dev/null \
    || echo '{"line": "", "unresolved": []}'
}

# model_check <text> [words line] [frame]: a small model only reads the text (no tools), as the reader gets it (the
# task and the user's own question above it, the Words line under it), and says
# whether it stands alone. It never writes or sends anything. What it flags and the script can explain goes into WORDS
# (no refusal); the rest goes to the array p. A failed or slow check lets the text through and is logged as unchecked.
model_check() {
  local text="$1" out s0 log="$G/notes/model-check.log" title prompt w flagged=()
  mkdir -p "$G/notes"; s0=$(date +%s.%N); title="$(jq -r '.task_title // empty' "$G/group.json" 2>/dev/null || true)"
  prompt="You check one short note shown to a busy user. The user knows the task (${title:-not named}), the product and everyday work words, but has only this note in front of them: not the code, not other notes, not the plan, not the team's own labels.
${4:-The note's form is fixed and known to the user: a 'Task:' line and, when the note answers them, 'You asked:' with their own words; a bold first line (task or topic: result), 'What happened:', then 'What I need from you:' or 'Nothing needed' (no action wanted). A last line 'Words:' gives the meaning of the team's own words.}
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

first_message() {  # first_message <role>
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

# plan_ok <points/N-plan.md>: the builder's read-only plan has its three parts, and no code changed while planning
# (the builder's copy matches the tester's, which the last snapshot made equal).
plan_ok() {
  local f="$1" h g b t d diff
  [ -s "$f" ] || die "$(basename "$f") is missing: send the builder 'PLAN Point N' first (read only, no edits)"
  for h in '## Approach' '## Critique of the brief' '## Could break'; do
    grep -q "^$h" "$f" || die "$(basename "$f") needs '$h'"
  done
  g="$(dirname "$(dirname "$f")")"; [ -f "$g/group.json" ] || return 0
  b="$(jq -r '.cwd.builder // empty' "$g/group.json")"; t="$(jq -r '.cwd.tester // empty' "$g/group.json")"
  [ -d "$b" ] && [ -d "$t" ] || return 0
  diff=""
  for d in "$b"/*/; do
    [ -e "$d/.git" ] && [ -d "$t/$(basename "$d")" ] || continue
    diff+="$(rsync -rcn --out-format='%n' --exclude .git --exclude node_modules --exclude .next --exclude dist --exclude logs \
      --exclude 'env.yml' --exclude '.env' --exclude '.env.*' --exclude '*.pid' "$d" "$t/$(basename "$d")/" | grep -v '/$' | sed "s|^|$(basename "$d")/|" | head -5 || true)"
  done
  [ -z "$diff" ] || die "code differs from the tester's copy, so it changed since the last snapshot (a plan turn must not edit code):
$diff
If these are earlier, already-built changes: run group.sh snapshot $(basename "$g") first."
}

case "$cmd" in
  start)
    b="${1:-}"; t="${2:-}"
    [ -d "$b" ] && [ -d "$t" ] || die "both task folders must exist (claude-group start creates them)"
    [ "$(cd "$b" && pwd)" != "$(cd "$t" && pwd)" ] || die "the tester needs its own task folder"
    "$HC" get "$issue-coordinator" >/dev/null 2>&1 && die "a group for $issue is already running (group.sh status $issue)"
    mkdir -p "$G"/{points,reports,notes,members}
    [ -f "$G/decisions.md" ] || printf '# Decisions for %s (coordinator writes, everyone reads)\n\n' "$issue" >"$G/decisions.md"
    [ -f "$G/group.json" ] || jq -n --arg b "$(cd "$b" && pwd)" --arg t "$(cd "$t" && pwd)" --arg c "$(cd "$b/.." && pwd)" \
      --arg s1 "$(uuidgen)" --arg s2 "$(uuidgen)" --arg s3 "$(uuidgen)" --arg at "$(now)" \
      --arg ac "${CLAUDE_GROUP_APP_CONF:-}" --arg tm "${CLAUDE_GROUP_TEAM:-}" --arg tp "${CLAUDE_GROUP_TOPIC:-}" \
      '{created:$at, app_conf:(if $ac == "" then null else $ac end), team:(if $tm == "" then null else $tm end), topic:(if $tp == "" then null else $tp end), cwd:{coordinator:$b, builder:$b, tester:$t}, sessions:{coordinator:$s1, builder:$s2, tester:$s3}, board:null}' >"$G/group.json"
    ensure_conversation
    for r in conversation coordinator builder tester; do launch "$r" "$(first_message "$r")"; done
    nohup "$0" board-comment "$issue" >>"$G/notes/board-comment.log" 2>&1 &
    echo "group folder: $G" ;;

  board-comment)  # fixed text, posted by this script (not a session); once per issue, recorded in group.json
    ! sloth || die "board-comment: in an ai_sloth task the Linear comment with the board link needs the user's Approve on a card (kind linear-comment)"
    has "$LINEAR" || { echo "board-comment: the task's preset has no Linear connection; nothing to post"; exit 0; }
    # tr: the key file may carry quotes or a newline around the key
    key="$(tr -cd 'A-Za-z0-9_' <<<"${LINEAR_API_KEY:-$(cat "$HOME/.config/linear/api-key" 2>/dev/null || true)}")"
    team="$(team_of)"; [ -n "$team" ] || die "$issue names no Linear team; no board comment"
    [ -z "${CLAUDE_GROUP_NO_LINEAR:-}" ] || die "Linear switched off for this run"
    [ -n "$key" ] || die "no Linear API key: set LINEAR_API_KEY or write it to ~/.config/linear/api-key"
    for _ in $(seq 360); do [ "$(cfg board)" != null ] && break; sleep 10; done  # the coordinator saves it after publishing
    board="$(cfg board)"; [ "$board" != null ] || die "no board link in group.json after 60 minutes"
    [ "$(cfg board_comment)" = null ] || { echo "already posted: $(cfg board_comment)"; exit 0; }
    linear() { curl -sf https://api.linear.app/graphql -H "Authorization: $key" -H 'Content-Type: application/json' -d "$1"; }
    body="Work on this issue is in progress. You can track progress here: $board"
    found="$(linear "$(jq -nc --arg i "${issue^^}" '{query:"query($i:String!){issue(id:$i){id team{key}}}",variables:{i:$i}}')")" \
      || die "Linear lookup failed for ${issue^^}"
    [ "$(jq -r .data.issue.team.key <<<"$found")" = "$team" ] || die "${issue^^} is not in the $team team; not posting"
    id="$(jq -re .data.issue.id <<<"$found")"
    cid="$(linear "$(jq -nc --arg i "$id" --arg b "$body" '{query:"mutation($i:String!,$b:String!){commentCreate(input:{issueId:$i,body:$b}){comment{id}}}",variables:{i:$i,b:$b}}')" \
      | jq -re .data.commentCreate.comment.id)" || die "Linear comment failed"
    jq --arg c "$cid" '.board_comment=$c' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    echo "$(now) posted Linear comment $cid on ${issue^^}" ;;

  snapshot)
    b="$(cfg cwd.builder)"; t="$(cfg cwd.tester)"
    [ "$b" != "$t" ] || { echo "one shared folder: the tester already works in the builder's files, nothing to copy"; exit 0; }
    for d in "$b"/*/; do  # every repository in the task folder, whatever the application
      repo="$(basename "$d")"
      [ -e "$d/.git" ] && [ -d "$t/$repo" ] || continue
      before="$(cat "$t/$repo"/package.json "$t/$repo"/pnpm-lock.yaml 2>/dev/null | md5sum || true)"
      # Code only: each copy keeps its own git link, settings files, ports and installed packages.
      rsync -a --delete --exclude .git --exclude node_modules --exclude .next --exclude dist --exclude logs \
        --exclude 'env.yml' --exclude '.env' --exclude '.env.*' --exclude '*.pid' "$b/$repo/" "$t/$repo/"
      after="$(cat "$t/$repo"/package.json "$t/$repo"/pnpm-lock.yaml 2>/dev/null | md5sum || true)"
      [ "$before" = "$after" ] || { echo "$repo: dependencies changed, reinstalling"; (cd "$t/$repo" && pnpm install --frozen-lockfile >/dev/null 2>&1) || echo "WARN: $repo install failed"; }
      echo "copied $repo"
    done
    printf -- '- %s [snapshot] builder code copied to tester\n' "$(now)" >>"$G/decisions.md" ;;

  restart)
    role="${1:-}"; is_role "$role"; ensure_conversation
    "$HC" kill "$issue-$role" >/dev/null 2>&1 || true
    "$HC" rm "$issue-$role" >/dev/null 2>&1 || true
    launch "$role" "You were restarted. Read $G/notes/$role.md, then carry on with your role card." ;;

  go)
    ! sloth || die "go: in an ai_sloth task building starts when the user approves the plan's card: wait for '[from the user, card c<n> ...] Approve', then run group.sh do $issue c<n>"
    n="${1:-}"; shift || true; words="$*"
    [[ "$n" =~ ^[0-9]+$ ]] || die "point number required"; [ -n "$words" ] || die "quote the user's words"
    [ -f "$G/points/$n.md" ] || die "write points/$n.md (the point's brief) first"
    grep -q '^## May touch' "$G/points/$n.md" || die "points/$n.md needs a '## May touch' section listing the files"
    # The user acknowledges a plan they have seen: the builder's approach, published on the Plan page (user, 16 Nov).
    plan_ok "$G/points/$n-plan.md"
    [ "$(jq -r '.plan_point // empty' "$G/group.json")" = "$n" ] \
      || die "the Plan page does not show point $n yet: publish it, then run group.sh plan-shown $issue $n"
    printf '\nApproved for local edits: %s — "%s"\n' "$(now)" "$words" >>"$G/points/$n.md"
    printf -- '- %s [coordinator] USER SAID GO on point %s: "%s"\n' "$(now)" "$n" "$words" >>"$G/decisions.md"
    echo ok ;;

  plan-shown)
    n="${1:-}"; [[ "$n" =~ ^[0-9]+$ ]] || die "point number required"
    ! sloth || { echo "ok (an ai_sloth task has no Plan page: the window shows the plan)"; exit 0; }
    plan_ok "$G/points/$n-plan.md"
    [ -n "$(jq -r '.plan // empty' "$G/group.json")" ] || die "no Plan page link in group.json (\"plan\"); publish the Plan page first"
    jq --argjson n "$n" --arg at "$(now)" '.plan_point=$n | .plan_shown_at=$at' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    printf -- '- %s [coordinator] plan for point %s shown on the Plan page\n' "$(now)" "$n" >>"$G/decisions.md"
    echo ok ;;

  checked)
    n="${1:-}"; [[ "$n" =~ ^[0-9]+$ ]] || die "point number required"
    sloth || [ -n "$(jq -r '.done // empty' "$G/group.json")" ] || die "no Things done page link in group.json (\"done\"); publish it first"
    sloth || grep -q "id=\"point-$n\"" "$G/done.html" 2>/dev/null \
      || die "done.html has no entry for point $n (an element with id=\"point-$n\"); add it and republish the Things done page"
    printf -- '- %s [coordinator] point %s checked and recorded in Things done\n' "$(now)" "$n" >>"$G/decisions.md"
    echo ok ;;

  check-report)
    f="${1:-}"; [ -s "$f" ] || die "report $f is missing or empty"
    form=""; [ "${2:-}" != --form ] || form="${3:-}"
    case "$form" in ""|detail|again|how) ;; *) die "check-report: --form is detail, again or how" ;; esac
    case "$(basename "$f")" in [0-9]*-plan.md) plan_ok "$f"; echo ok; exit 0 ;; esac
    grep -q '^## For the human' "$f" || die "$(basename "$f") needs '## For the human' first: point and topic, outcome, decision needed (60 words at most)"
    w="$(awk '/^## For the human/{on=1;next} /^## /{on=0} on' "$f" | wc -w)"; [ "$w" -le 60 ] || die "'For the human' is $w words; keep it to 60"
    cap=300; [ -z "$form" ] || cap=1200  # asked for detail: the cap lifts, but a dump is not detail
    w="$(awk '/^## Appendix/{exit} !/^[[:space:]]*\|/' "$f" | wc -w)"; [ "$w" -le "$cap" ] || die "$w words above '## Appendix' (tables not counted); keep it to $cap"
    if [ -n "$form" ]; then  # the form's own parts, every heading a result, and no secret in the clear
      # a task's report (<group>/reports/x.md): its saved secrets load as a session loads them, in this subshell only,
      # so a value in the clear is refused by its secret's name; no value leaves the subshell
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
    # The skills a report must name are the task's preset's (report_rules), found from the group folder it sits in.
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
    echo ok ;;

  servers)  # what "start your servers" means is the application's business
    role="${1:-}"; act="${2:-}"
    is_worker "$role" || die "role must be one of this task's sessions: $(roles | tr '\n' ' ')"
    case "$act" in start|stop|status) ;; *) die "action must be start, stop or status";; esac
    ( app_load "$(app_conf)" || exit 1; app_do "$act" "$(jq -r --arg r "$role" '.cwd[$r] // .cwd.coordinator' "$G/group.json")" ) ;;

  e2e)  # the application's end-to-end suite for this task (ai_sloth test); its runner asks for whatever it is not given
    [ -f "$G/group.json" ] || die "no task $issue"
    app_load "$(app_conf)" || exit 1
    [ -n "$E2E_DIR" ] && [ -x "$E2E_DIR/run.sh" ] || die "this task's application has no end-to-end suite: set E2E_DIR in $(app_conf)"
    case "${1:-}" in local|staging|live) set -- --env "$1" "${@:2}" ;; esac  # "test pla-1 staging" works too
    exec "$E2E_DIR/run.sh" --task "$(basename "$(jq -r '.cwd.tester // .cwd.coordinator' "$G/group.json")")" "$@" \
      "$(jq -r --arg d "${issue#sloth-}" '.name // $d' "$G/group.json")" ;;

  prompt) build_prompt "${1:?role}" ;;

  workspace)  # what the board's side panel shows; the coordinator writes it to the board's meta/workspace
    copy() {  # copy <role>: its folder, servers (from the application's URLS) and repositories
      local role="$1" dir servers repos d
      dir="$(cfg "cwd.$role")"
      servers="$( { (app_load "$(app_conf)" >/dev/null && app_do urls "$dir") 2>/dev/null || true; } \
        | awk 'NF >= 2 { u = $NF; $NF = ""; sub(/ +$/, ""); print $0 "\t" u }' \
        | jq -R -s 'split("\n") | map(select(length > 0) | split("\t") | {name: .[0], url: .[1]})')"
      repos="$(for d in "$dir"/*/; do [ -e "$d/.git" ] || continue
        # size of the uncommitted change: files touched (new files included), lines added and removed
        read -r add del < <(git -C "$d" diff --numstat HEAD 2>/dev/null | awk '{a += $1; r += $2} END {print a + 0, r + 0}')
        jq -nc --arg r "$(basename "$d")" --arg p "${d%/}" --arg b "$(git -C "$d" branch --show-current 2>/dev/null)" \
          --argjson c "$(git -C "$d" status --porcelain 2>/dev/null | wc -l)" --argjson a "$add" --argjson x "$del" \
          '{repo: $r, path: $p, branch: $b, changed: $c, added: $a, removed: $x}'
      done | jq -s .)"
      jq -nc --arg role "$role" --arg dir "$dir" --argjson s "$servers" --argjson r "$repos" '{role: $role, folder: $dir, servers: $s, repos: $r}'
    }
    jq -n --arg i "$issue" --argjson b "$(copy builder)" --argjson t "$(copy tester)" --arg at "$(now)" \
      --arg l "$(jq -r '.linear // empty' "$G/group.json")" --arg sc "$(jq -r '.scratch // empty' "$G/group.json")" \
      --arg bd "$(jq -r '.board // empty' "$G/group.json")" --arg tm "$(team_of)" \
      --arg pl "$(jq -r '.plan // empty' "$G/group.json")" --arg dn "$(jq -r '.done // empty' "$G/group.json")" \
      '{issue: $i, team: $tm, linear: $l, plan: $pl, done: $dn, scratch: $sc, board: $bd, copies: [$b, $t], updated: $at}' ;;

  note)  # the only way up to the user: one line in inbox.jsonl, printed by the talk app; refused unless the user can read it cold
    from="${1:-}"; kind="${2:-}"; text="${3:-}"; rep="" re="" asked="" pic="" mmd=""; imgs=()
    atype=""; choices=(); targs=(); fform="" fwhy=""; set -- "${@:4}"
    while [ $# -gt 0 ]; do  # re:N, a report file, and (ai_sloth tasks) how the window lets the user answer a question
      case "$1" in
        --answer) atype="${2:-}"; shift || true ;;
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
    if [ "${#imgs[@]}" -gt 0 ]; then  # screenshots and other picture files, shown under the note the way the user's own are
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
    # re:N: the note answers the user's message N. The script attaches their own words, so the answer is never a fragment.
    if [ -n "$re" ]; then
      asked="$(jq -rs --argjson n "$re" '.[$n - 1].text // empty' "$G/talk-sent.jsonl" 2>/dev/null || true)"
      [ -n "$asked" ] || die "note: there is no user message $re (the number comes from '[from the user, message N]')"
    fi
    # ai_sloth: the form of a reply follows the user's own words, by a fixed rule (ask_kind.py), never the writer's
    # choice: a fix gets one line, detail a report page, again the story start to finish, how the exact request,
    # response and logs, a status question the status table. --form overrides a wrong reading, and is logged.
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
    frame="${task:+Task: $task$'\n'}${asked:+You asked: \"$asked\"$'\n'}"  # what the reader sees around the note
    is_worker "$from" || die "note: who it is from must be one of this task's sessions: $(roles | tr '\n' ' ')"
    [ -n "$text" ] || die "note: the text is missing (full plain sentences, in quotes)"
    [ "$kind" != approve ] || ! sloth || die "note: in an ai_sloth task an approval is asked with a card, not a note: group.sh card $issue <spec.json>"
    case "$kind" in info|question|approve|status) ;;
      *) die "note: the kind must be info (a result or progress), question (a decision for the user), approve (an action waiting for the user's yes) or status (where things stand; the script builds it)" ;; esac
    [ -z "$rep" ] || [ -e "$rep" ] || [ -e "$G/$rep" ] || die "note refused: report file $rep not found"
    [ -z "$rep" ] || [ -e "$rep" ] || rep="$G/$rep"
    if [ "$kind" = status ]; then  # where things stand: the writer's line, then a table the script builds from the records
      [ "$from" = coordinator ] || die "note: a status note is the coordinator's"
      # The writer's text: one line, then up to 3 bullets of its own; no length rule but the note's 100 words.
      p=(); readable "$text" 100
      [ "$(tail -n +2 <<<"$text" | grep -cvE '^[[:space:]]*-[[:space:]]+[^[:space:]]|^[[:space:]]*$')" = 0 ] \
        || p+=("A status note's text is one line (what is going on, in plain words), then up to 3 bullets ('- ...') of your own; the script adds the table.")
      [ "$(grep -cE '^[[:space:]]*-[[:space:]]' <<<"$text")" -le 3 ] || p+=("More than 3 bullets: keep 3; the table says the rest.")
      if [ "${#p[@]}" -gt 0 ]; then
        { echo "note refused; the user has not seen it. Fix every point below and run the same note command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
        exit 1
      fi
      st="$("$PY" "$SKILL/scripts/note_words.py" "$G" --state)"; plan="$(jq -r .plan <<<"$st")"
      l1="$(head -1 <<<"$text")"
      t="**${task:-This task}: ${l1%.}**"$'\n**What happened:**\n'
      bl="$(tail -n +2 <<<"$text" | grep -E '^[[:space:]]*-' || true)"; [ -z "$bl" ] || t+="$bl"$'\n'
      # Every session and helper: what it is on, its plan row, its step; then the plan rows nobody is on (note_words.py).
      t+="$("$PY" "$SKILL/scripts/note_words.py" "$G" --status)"$'\n'
      if [ -z "$plan" ]; then t+="| The plan | Not written yet | — | — |"$'\n'
      elif jq -e .agreed <<<"$st" >/dev/null; then t+="| The plan | ✅ ${plan#*, } | — | — |"$'\n'
      else t+="| The plan | ⏳ ${plan#*, } | — | — |"$'\n'; fi
      while IFS=$'\t' read -r who svc addr port; do
        [ -n "$addr" ] || continue
        if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then s="✅ up at $addr"; else s="⏹ not running"; fi
        t+="| The $who's copy of the $svc | $s | — | — |"$'\n'
      done < <(jq -r '.[] | select(.port != null) | [.role, .service, .address, .port] | @tsv' "$G/services.json" 2>/dev/null)
      if [ -n "$plan" ] && ! jq -e .agreed <<<"$st" >/dev/null && sloth; then
        t+="**What I need from you:**"$'\n'"- ⏳ waiting for your answer on the approval card for the plan"
      elif [ -n "$plan" ] && ! jq -e .agreed <<<"$st" >/dev/null; then
        t+=$'**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| Go with this plan? | Nothing is built without your yes | Yes: the team starts on these changes, on this machine only. No: tell me what to change | Wait; nothing is built |'
      else t+="**Nothing needed**"; fi
      jq -nc --arg at "$(now)" --arg t "$t" --arg a "$asked" --arg n "$re" --arg form "$form" \
        '{at: $at, from: "coordinator", kind: "info", text: $t, report: null, by: "script"} + (if $a == "" then {} else {re: ($n | tonumber), asked: $a} end)
         + (if $form == "" then {} else {form: $form} end)' >>"$G/inbox.jsonl"
      echo ok; exit 0
    fi
    p=()  # every problem at once, so one rewrite fixes them all
    l1="$(head -1 <<<"$text")"
    bold() { [[ $l1 =~ ^\*\*[^*].*:\ .*[^*]\*\*$ ]] && [[ ! $l1 =~ ^\*\*(What\ happened|What\ I\ need|Nothing\ needed) ]] && [ "$(grep -oE '[A-Za-z]{2,}' <<<"$l1" | wc -l)" -ge 4 ]; }
    BOLD="The first line must be bold and give the task, then the result after a colon, for example: **Wrong technician in reminder emails: same cause as the texts bug**"
    hint='The form (light markdown, one part per line):\n**<the task>: <the result>**\n**What happened:**\n- <up to 3 short bullets, or a small table>\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| <...> | <...> | <...> | <...> |\n(approve: | Action | Why I ask |; or instead the line **Nothing needed**)\n'
    [ "$kind" = info ] || form=""  # a question keeps the question form, whatever the message asked
    case "$form" in
      status)
        p+=("Message $re asks where things stand: answer it with a status note, which shows every session, its plan row and its progress: group.sh note $issue coordinator status \"<what is going on>\" re:$re. If the rule read the message wrongly, add --form plain \"<why>\".") ;;
      fix)  # only a fix was asked for: one line, nothing around it
        readable "$text" 25
        bold || p+=("$BOLD")
        [[ $text != *$'\n'* ]] || p+=("The user asked only for a fix: the answer is one bold line (25 words at most), with no other part.")
        hint='The form: one bold line, 25 words at most: **<the task>: <what was fixed, or what will be>**\n' ;;
      detail|again|how)  # detail asked for: a short note and a report page with the whole of it
        readable "$text" 40
        bold || p+=("$BOLD")
        [ "$form" != how ] || [ "$(sed -E 's/\*\*//g' <<<"$l1" | wc -w)" -le 25 ] || p+=("The first line gives the cause in 25 words at most.")
        [ "$(tail -n +2 <<<"$text" | grep -c .)" = 1 ] && tail -n +2 <<<"$text" | grep -qE '^Report: [^[:space:]]' \
          || p+=("The note is the bold line, then one line 'Report: <its title>'; the report file carries the rest.")
        if [ -z "$rep" ]; then p+=("Message $re asks for $( case "$form" in how) echo "how it happened";; again) echo "the story start to finish";; *) echo detail;; esac ): name a report file after the text (reports/<name>.md).")
        elif ! r="$("$0" check-report "$rep" --form "$form" 2>&1)"; then p+=("The report: ${r#error: }")
        fi
        hint='The form: **<the task>: <the result>**\nReport: <the report title>\n(then the report file: group.sh check-report <file> --form <detail|again|how> says what it needs)\n' ;;
      *)  # the fixed form: plain answers, questions, approvals
    # 100 words: the fixed form costs about 12, a full question (why, what the answer changes, default) about 40, which
    # leaves about 45 for what happened; replies of 280-300 words were the ones the user could not follow.
    readable "$text" 100
    bold || p+=("$BOLD")
    grep -qE '^(\*\*)?What happened:' <<<"$text" || p+=("Add a line '**What happened:**', then up to 3 short bullets (or a small table when comparing 3 or more things).")
    [ "$(sed -n '/What happened:/,/What I need from you:\|Nothing needed/p' <<<"$text" | grep -cE '^[[:space:]]*[-*] ')" -le 3 ] \
      || p+=("More than 3 bullets under What happened. Keep 3, or put 3 or more things that share attributes in a small table.")
    grep -qE '^(\*\*)?(What I need from you:|Nothing needed)' <<<"$text" || p+=("Add a last part: '**What I need from you:**' with its table, or the line '**Nothing needed**'.")
    if [ "$kind" != info ] || [[ $text == *"?"* ]]; then
      grep -qE '^(\*\*)?What I need from you:' <<<"$text" || p+=("A question or an approve goes under 'What I need from you:', not 'Nothing needed'.")
      if [ "$kind" = approve ]; then
        [[ $text == *"Action"* ]] || p+=("An approve needs an 'Action' column (the exact commit, push or post waiting for the user's yes).")
      else
        [[ $text == *"Why I ask"* ]] || p+=("A question needs a 'Why I ask' column (why only the user can decide this).")
        [[ $text == *"Answer changes"* ]] || p+=("A question needs an 'Answer changes' column (what each answer changes).")
        [ "$kind" != question ] || [[ $text == *"Default"* ]] || p+=("A question needs a 'Default' column (what you do if no answer comes; keep going on other work meanwhile).")
      fi
    fi ;;
    esac
    # A claim that a service is up or running needs its address, and the address must answer now (2 s).
    claims="$(grep -iE "\b(server|service|app|site|frontend|backend|api|port|localhost)" <<<"$text" | grep -iE "\b(is|are|it.?s|now|stays?) (up|running|live|listening)\b|\b(up|running|listening) (at|on)\b|\bstarted\b" || true)"
    if [ -n "$claims" ]; then
      addrs="$(grep -oE "(https?://)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):[0-9]+[^[:space:]|)*]*" <<<"$claims" | sed -E 's/[.,;:]+$//' | sort -u || true)"
      [ -n "$addrs" ] || p+=("It says a service is up or running but names no address. Give the address (for example http://localhost:<port>); the gate checks that it answers.")
      for a in $addrs; do
        [[ $a == http* ]] || a="http://$a"
        curl -s -o /dev/null -m 2 "$a" || p+=("It says $a is up, but $a does not answer now. Check with group.sh servers <issue> <role> status first.")
      done
    fi
    tj=null
    if sloth; then
      # An ai_sloth task: no "Words:" line. Each term's meaning for THIS task travels with the note and shows on a
      # click (terms.py). Free lookups first; the small model sees only phrases nothing explains, once per note.
      WORDS=""
      explained "$text" ${targs[@]+"${targs[@]}"}
    else
    # The team's own words and the plan the note points at are joined in by value, under the note (not the writer's words).
    WORDS="$(words_for "$text" | jq -r .line)"
    [ "${#p[@]}" -gt 0 ] || [ "$CHECK_MODE" != refuse ] || model_check "$text" "$WORDS" "$frame"
    fi
    pj=null
    if [ -n "$pic" ]; then  # a picture with the note: checked against its limits here, drawn by the window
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
      jq -nc --arg at "$(now)" --arg f "$from" --arg k "$kind" --arg t "$text" '{at: $at, from: $f, kind: $k, text: $t, problems: $ARGS.positional}' \
        --args "${p[@]}" >>"$G/notes/refused.jsonl"
      { echo "note refused; the user has not seen it. Fix every point below and run the same note command again:"
        printf -- '- %s\n' "${p[@]}"
        printf "$hint"; } >&2
      exit 1
    fi
    fj='[]'  # the note is going out: its pictures are copied into the task's own folder, where the window may show them
    for i in ${imgs[@]+"${imgs[@]}"}; do
      mkdir -p "$G/attachments"; d="$G/attachments/$(date +%s%N)-$(basename "$i" | tr -c 'A-Za-z0-9._-' '_')"; cp "$i" "$d"
      fj="$(jq -c --arg n "$(basename "$i")" --arg p "$d" '. + [{name: $n, path: $p, kind: "image"}]' <<<"$fj")"
    done
    jq -nc --arg at "$(now)" --arg f "$from" --arg k "$kind" --arg t "$text${WORDS:+$'\n'$WORDS}" --arg r "$rep" --arg a "$asked" --arg n "$re" --argjson ans "$ans" --argjson terms "$tj" --argjson pic "$pj" --argjson files "$fj" --arg form "$form" --argjson mmd "$mj" \
      '{at: $at, from: $f, kind: $k, text: $t, report: (if $r == "" then null else $r end)} + (if $pic == null then {} else {picture: $pic} end)
       + (if $mmd == null then {} else {mermaid: $mmd} end)
       + (if $form == "" then {} else {form: $form} end)
       + (if $files == [] then {} else {files: $files} end)
       + (if $a == "" then {} else {re: ($n | tonumber), asked: $a} end) + (if $ans == null then {} else {answer: $ans} end)
       + (if $terms == null or $terms == {} then {} else {terms: $terms} end)' >>"$G/inbox.jsonl"
    echo ok
    if sloth && [ -n "$rep" ] && [ -s "$rep" ]; then  # a report the note names goes on the notepad too, where the user reads it
      rt="$(basename "$rep")"
      rid="$(jq -rs --arg t "$rt" '(map(select(.removed) | .id)) as $gone | map(select(.title == $t and (.removed | not) and (.id as $i | $gone | index($i) | not))) | .[0] | [.id, .by] | @tsv' "$G/notepad.jsonl" 2>/dev/null || true)"
      # changed under the name of whoever put it there: the report on the notepad stays one entry, whoever names it
      if [ -n "${rid%%$'\t'*}" ]; then "$0" pad "$issue" "${rid#*$'\t'}" edit "${rid%%$'\t'*}" "" "$(cat "$rep")" >/dev/null || true
      else "$0" pad "$issue" "$from" "$rt" "$(cat "$rep")" >/dev/null || true; fi
    fi
    adv="$G/notes/advice-$from.txt"
    if [ "$CHECK_MODE" != refuse ] && ! sloth; then  # (an ai_sloth task spends no model call on a note that is already sent)
      # The user already has the note. What a cold reader made of the previous one comes back here, as advice.
      [ ! -s "$adv" ] || { echo "A reader with only your previous note in front of them (the user already has it; do not send it again):"; sed 's/^/- /' "$adv"; rm -f "$adv"; }
      ( p=(); model_check "$text" "$WORDS" "$frame"; [ "${#p[@]}" -eq 0 ] || printf '%s\n' "${p[@]}" >"$adv" ) </dev/null >/dev/null 2>&1 &
      disown
    fi ;;

  title)  # one plain task name for the group, printed above every note in the talk app
    [ -n "${1:-}" ] || die "title: give a plain task name, for example \"Wrong technician in reminder emails\""
    [ "$(wc -w <<<"$1")" -le 10 ] || die "title: keep it to 10 words"
    jq --arg t "$1" '.task_title=$t' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    echo ok ;;

  plan)  # the plan the user agrees to, pinned on top of the talk app; each publish is a new version waiting for a yes
    v="$(sed -n 's/^version: //p;/^---$/q' "$G/plan.md" 2>/dev/null || true)"; v="${v:-0}"
    a="$(jq -r --argjson v "$v" 'select(.version == $v) | "\(.at) \"\(.text)\""' "$G/plan-approvals.jsonl" 2>/dev/null | tail -1 || true)"
    src="${1:-}"
    if [ -z "$src" ]; then  # no file: say whether the current version is agreed; exit 1 when it is not
      [ "$v" != 0 ] || die "no plan yet: write one and run group.sh plan $issue <file>"
      [ -n "$a" ] && { echo "version $v agreed: $a"; exit 0; }
      echo "version $v waits for the user's yes: do nothing it covers yet"; exit 1
    fi
    [ -s "$src" ] || [ -s "$G/$src" ] || die "plan file $src is missing or empty"
    [ -s "$src" ] || src="$G/$src"
    text="$(cat "$src")"; p=()
    # Optional '**Row details:**' after the table: one line per row, '<n>. <why, longer> Touches: <files or areas>',
    # shown only when the user opens that row; so it has its own limit, outside the summary's 200 words.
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
    cp "$G/plan.md" "$G/plans/$v.md"  # every version kept: an approval names the exact text agreed
    printf -- '- %s [coordinator] plan version %s shown to the user, waiting for their yes\n' "$(now)" "$v" >>"$G/decisions.md"
    if sloth; then  # the yes is the plan's approval card, built here from the plan itself. A changed plan replaces the
      # card of the plan before it unless building already started on that one: an Approve never carries over.
      open="$("$PY" "$CARDS" list "$G" | jq -r '[.[] | select(.kind == "implement" and .newest and (.state | IN("waiting", "approved", "change")))][0].id // empty')"
      "$PY" "$CARDS" plan-spec "$G" >"$G/cards.plan.json"
      c="$("$PY" "$CARDS" new "$G" "$G/cards.plan.json" ${open:+--replaces "$open"})" || die "the plan's approval card could not be made: $(jq -r '.problems | join(" ")' <<<"$c")"
      rm -f "$G/cards.plan.json"
      jq -nc --arg at "$(now)" --argjson c "$c" '{at: $at, from: "coordinator", kind: "card", card: $c.id, version: $c.version}' >>"$G/inbox.jsonl"
      echo "plan version $v is on the user's screen with its approval card $(jq -r .id <<<"$c"). Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...] Approve', then run: $0 do $issue $(jq -r .id <<<"$c")"
      exit 0
    fi
    # The question for the yes is built here from the plan itself (its own table), so it can be read without the plan.
    title="$(jq -r '.task_title // empty' "$G/group.json" 2>/dev/null || true)"
    q="**${title:-This task}: $([ "$v" = 1 ] && echo "the plan is ready for your yes" || echo "the plan changed and needs your yes again")**
**What happened:**
- I $([ "$v" = 1 ] && echo wrote || echo changed) the plan: $rows change$([ "$rows" = 1 ] || echo s), in the table below. Nothing is built yet.
$(awk '/^\| *What changes/{on=1} on && /^\|/{print} on && !/^\|/{on=0}' <<<"$text")
**What I need from you:**
| Question | Why I ask | Answer changes | Default |
|---|---|---|---|
| 1. Go with this plan? | Nothing is built without your yes | Yes: the team starts on these changes, on this machine only. No: tell me what to change | Wait; nothing is built |"
    WORDS="$(WORDS_SKIP=plan words_for "$(grep -v '^| *What changes' <<<"$q")" | jq -r .line)"
    jq -nc --arg at "$(now)" --arg t "$q${WORDS:+$'\n'$WORDS}" --argjson v "$v" \
      '{at: $at, from: "coordinator", kind: "question", text: $t, report: null, by: "script", plan: $v}' >>"$G/inbox.jsonl"
    echo "plan version $v is on the user's screen, and so is the question for their yes (built from the plan). Do not write a note about it; wait for the yes." ;;

  talk)  # the user's terminal, no AI: the Textual app when it can run, else a plain line loop
    py="${CLAUDE_GROUP_PYTHON:-$PY}"  # the app's Python has no Textual: the plain loop below, unless one with it is named
    if [ -t 0 ] && [ -t 1 ] && "$py" -c 'import textual' 2>/dev/null; then
      exec env HC="$HC" "$py" "$(dirname "$0")/talk.py" "$issue" "$G"
    fi
    f="$G/inbox.jsonl"; seen="$G/talk.seen"
    show() {  # print the notes after the last one shown
      local total from; total=0; [ ! -f "$f" ] || total="$(wc -l <"$f")"; from="$(cat "$seen" 2>/dev/null || echo 0)"
      [ "$total" -gt "$from" ] || return 0
      sed -n "$((from + 1)),${total}p" "$f" | "$PY" "$(dirname "$0")/talk_render.py"  # markdown: bold, bullets, tables
      echo "$total" >"$seen"
    }
    echo "Talking to the $issue team. Type a line and press Enter; it goes to the coordinator. Notes appear here."
    show; ( while sleep 2; do show; done ) & trap 'kill $! 2>/dev/null' EXIT
    while IFS= read -r line; do
      [ -n "${line// }" ] || continue
      "$HC" send "$issue-coordinator" "[from the user] $line" >/dev/null && echo "  (sent to the coordinator)" || echo "  (not sent: the coordinator is not running)"
    done ;;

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
        + "\(.text | gsub("\n"; "\n  "))" + (if .report then "\n  Full report: " + .report else "" end)' ;;

  card)  # an approval card: one exact action waiting for the user's Approve in the ai_sloth window
    sloth || die "card: approval cards are for tasks started with ai_sloth"
    spec="${1:-}"; shift || true
    [ -s "$spec" ] || [ -s "$G/$spec" ] || die "card: give the card's JSON file (see 'Approval cards' in your prompt)"
    [ -s "$spec" ] || spec="$G/$spec"
    re=""; rep=()
    while [ $# -gt 0 ]; do
      case "$1" in re:[0-9]*) re="${1#re:}" ;; --replaces) rep=(--replaces "${2:-}"); shift ;; *) die "card: unknown argument $1" ;; esac
      shift || true
    done
    # an approach card's steps are read by the user too: each step's "what" passes the same reading (20 words a step)
    text="$(jq -r '[.title, .why, (.what_will_happen // [])[], (.what_else_changes // [])[], (.after_approve_you_will_be_asked // [])[],
      (if .kind == "approach" then (.exact.steps // [])[] | .what? else empty end)] | map(select(type == "string")) | .[]' "$spec" 2>/dev/null)" \
      || die "card: $spec is not JSON"
    p=(); ASK_OK=1 readable "$text" $((120 + 20 * $(jq '[.exact.steps? // [] | .[]?] | length' "$spec" 2>/dev/null || echo 0)))
    named=()
    if [ "${#p[@]}" -eq 0 ] && [ "$(jq -r '.kind // empty' "$spec")" = linear-comment ] && has "$LINEAR"; then
      # The title the user reads on the card is the one Linear has for that key, never the one the session wrote.
      k="$(jq -r '.exact.issue // empty | tostring | ascii_upcase' "$spec")"
      if li="$(linear_issue "$k" 2>&1)"; then named=(--title "$(jq -r .title <<<"$li")")
      elif [[ $li == "Linear gave no issue"* ]]; then p+=("$k: $li. A card names an issue that is there.")
      fi  # Linear cannot be asked from here: the card says the title is not checked
    fi
    if [ "${#p[@]}" -eq 0 ]; then
      c="$("$PY" "$CARDS" new "$G" "$spec" "${rep[@]}" "${named[@]}")" || mapfile -t p < <(jq -r '.problems[]' <<<"$c")
    fi
    if [ "${#p[@]}" -gt 0 ]; then
      { echo "card refused; the user has not seen it. Fix every point below and run the same card command again:"; printf -- '- %s\n' "${p[@]}"; } >&2
      exit 1
    fi
    jq -nc --arg at "$(now)" --argjson c "$c" --arg n "$re" \
      '{at: $at, from: "coordinator", kind: "card", card: $c.id, version: $c.version} + (if $n == "" then {} else {re: ($n | tonumber)} end)' >>"$G/inbox.jsonl"
    printf -- '- %s [coordinator] card %s version %s (%s) shown to the user, waiting for their answer\n' "$(now)" "$(jq -r .id <<<"$c")" "$(jq -r .version <<<"$c")" "$(jq -r .kind <<<"$c")" >>"$G/decisions.md"
    echo "card $(jq -r .id <<<"$c") version $(jq -r .version <<<"$c") is on the user's screen. Do not write a note about it. Wait for '[from the user, card $(jq -r .id <<<"$c") ...]': Approve → $0 do $issue $(jq -r .id <<<"$c"); Change → a new version with --replaces $(jq -r .id <<<"$c"); Reject → do not do it." ;;

  doing)  # which step a session is on: the "3 of 5" the window's status bar and a status note show (group_read.progress)
    role="${1:-}" n="${2:-}" st="${3:-}" what="${4:-}"
    is_worker "$role" || die "doing: who it is must be one of this task's sessions: $(roles | tr '\n' ' ')"
    [[ $n =~ ^[0-9]+$ ]] || die "doing: give the point's number"
    [[ $st =~ ^([0-9]+)/([0-9]+)$ ]] && [ "${BASH_REMATCH[1]}" -ge 1 ] || die "doing: the step is <step>/<total>, for example 3/5"
    s="${BASH_REMATCH[1]}" tot="${BASH_REMATCH[2]}"
    [ "$s" -le "$tot" ] || die "doing: step $s is past $tot"
    [ -n "${what// }" ] && [ "$(wc -w <<<"$what")" -le 10 ] || die "doing: say what you are doing in 10 words at most, in quotes"
    # A builder's total is its point's steps: the approach card's (ai_sloth), else the plan's Approach table.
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

  unanswered)  # the user's messages no note answers yet (a note or a card with re:N answers one, and so does any later note)
    [ -f "$G/group.json" ] && sloth || die "unanswered: for tasks started with ai_sloth"
    "$PY" "$SKILL/scripts/note_words.py" "$G" --unanswered \
      | jq -r 'if length == 0 then "every message of the user has a reply" else .[] | "message \(.n): no reply yet, waiting \(.waited / 60 | floor) min" end' ;;

  reply-check)  # ai_sloth: the coordinator's Stop hook. The window shows its end-of-turn reply in the chat, so the reply
    # passes the note checks (no length limit, tables welcome) plus a filler check; a paragraph over 60 words is sent
    # back only when the user's latest message did not ask for more (ask_kind.py: detail, again, how). Sent back once.
    in="$([ -t 0 ] || cat)"
    [ -f "$G/group.json" ] && sloth || exit 0
    [ "$(jq -r '.stop_hook_active // false' <<<"$in" 2>/dev/null)" != true ] || exit 0
    # Only the hook's own copy of the reply: the transcript may still lack it, and its last text can be an older turn's.
    text="$(jq -r '.last_assistant_message // empty' <<<"$in" 2>/dev/null || true)"
    [ -n "${text// }" ] || exit 0
    p=(); readable "$text" 1000000; filler "$text"
    found=(); for x in ${p[@]+"${p[@]}"}; do [[ "$x" == "Three or more bullets"* ]] || found+=("$x"); done  # tables are welcome, not required
    kind=plain
    if [ -s "$G/talk-sent.jsonl" ]; then
      pk="$("$PY" "$SKILL/scripts/ask_kind.py" "$(jq -rs '.[-2].text // empty' "$G/talk-sent.jsonl")")"
      kind="$("$PY" "$SKILL/scripts/ask_kind.py" "$(jq -rs '.[-1].text // empty' "$G/talk-sent.jsonl")" "$pk")"
    fi
    case "$kind" in detail|again|how) ;; *)
      long="$(printf '%s' "$text" | "$PY" -c '
import re, sys
lines, fence = [], False
for l in sys.stdin.read().splitlines():
    if l.lstrip().startswith("```"):
        fence = not fence
    elif not fence:
        lines.append(l)
blocks = []  # [is a bullet, its text]: each bullet with its wrapped lines; a lead-in line or prose apart from them
for para in re.split(r"\n\s*\n", "\n".join(lines)):
    blocks.append([False, ""])
    for r in para.splitlines():
        if not r.strip() or r.lstrip().startswith(("|", "#")):
            continue
        bullet = bool(re.match(r"\s*([-*+]|\d+[.)])\s", r))
        if bullet or (blocks[-1][0] and not r[0].isspace()):
            blocks.append([bullet, r])
        else:
            blocks[-1][1] += " " + r
words = [len(re.sub(r"[*_`]", "", t).split()) for _, t in blocks]
if max(words) > 60:
    print(max(words))
')"
      [ -z "$long" ] || found+=("A paragraph is $long words; the limit is 60 unless the user asked for more. Split it, or put like things in a table.") ;;
    esac
    [ "${#found[@]}" -eq 0 ] || jq -nc --arg r "$(printf -- '- %s\n' "${found[@]}")" \
      '{decision: "block", reason: ("Your reply is shown to the user in the chat. Rewrite it before you stop:\n" + $r)}' ;;

  cards)
    sloth || die "cards: approval cards are for tasks started with ai_sloth"
    "$PY" "$CARDS" list "$G" | jq -r '(["CARD", "VERSION", "KIND", "STANDS", "TITLE"]), (.[] | [.id, .version, (.kind // "?"), .state, (.title // "")]) | @tsv' | column -t -s $'\t' ;;

  do)
    sloth || die "do: approval cards are for tasks started with ai_sloth"
    [[ "${1:-}" =~ ^c[0-9]+$ ]] || die "do: name the card, for example c3 (group.sh cards $issue lists them)"
    "$PY" "$CARDS" do "$G" "$1" ;;

  linear-link)  # the task's Linear issue: its link and title, saved for the window to show (read only in Linear).
    # Which issue: the key given here (saved, so later tries need none), else the saved one, else the task id when it
    # is an issue key. Runs at every window open, and when the coordinator learns the key; a failed try says why in
    # linear-link.log and the next run tries again.
    k="${1:-}"; [ -z "$k" ] || [[ ${k,,} =~ ^[a-z][a-z0-9]*-[0-9]+$ ]] || die "linear-link: $k is not an issue key (for example PLA-2154)"
    save() { jq "$@" "$G/group.json" >"$G/group.json.link.$$" && mv "$G/group.json.link.$$" "$G/group.json"; }  # its own temporary file: this runs beside other writers
    [ -z "$k" ] || save --arg k "${k^^}" '.linear_key=$k'
    id="${issue#sloth-}"; [[ $id =~ ^[a-z]+-[0-9]+$ ]] || id=""
    k="$(jq -r --arg id "${id^^}" '.linear_key // $id' "$G/group.json")"
    [ -n "$k" ] && [ -z "${CLAUDE_GROUP_NO_LINEAR:-}" ] && has "$LINEAR" || exit 0
    jq -e --arg k "/$k/" '((.linear // "") | contains($k)) and (.task_title // "") != ""' "$G/group.json" >/dev/null && exit 0  # both known
    failed() { echo "$(now) $k: $1" >>"$G/linear-link.log"; die "linear-link: $k: $1"; }
    out="$(linear_issue "$k" 2>&1)" || failed "$out"
    url="$(jq -r .url <<<"$out")"
    # The title fills an empty task name only: the coordinator's own plain name (group.sh title) stays, and replaces it.
    save --arg u "$url" --arg t "$(jq -r '.title // empty' <<<"$out")" \
      '.linear=$u | if (.task_title // "") == "" and $t != "" then .task_title=$t else . end'
    echo "$url" ;;

  doc)  # the task's documents (task_docs.py): the sessions' update_doc tool and the window come through here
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

  comment)  # review comments (comments.py): the sessions' tools (notepad_mcp.py) and the window come through here
    sloth || die "comment: review comments are for tasks started with ai_sloth"
    exec "$PY" "$SKILL/scripts/comments.py" "${1:-}" "$G" "${@:2}" ;;

  pad)  # the task's notepad: what the user and the sessions keep to come back to; the window lists it in its side bar
    # The window goes through here too (desktop/bridge.py): it writes as "you" and reads the entries with `json`.
    [ "${1:-}" = you ] || [ "${1:-}" = json ] || sloth || die "pad: the notepad is for tasks started with ai_sloth"
    f="$G/notepad.jsonl"
    # Every entry, oldest first, as one JSON list. A later row with the same id is a change to that entry: its newest
    # title and text, its first place, time and writer. A removed id is left out; a line that is no row is skipped.
    entries() {
      [ -s "$f" ] || { echo '[]'; return 0; }
      jq -cR 'fromjson? | select(type == "object" and (.id | type) == "string")' "$f" | jq -cs '(map(select(.removed) | .id)) as $gone
        | reduce (.[] | select(.removed | not)) as $r ({order: [], by: {}}; .by[$r.id] as $o
            | (if $o then . else .order += [$r.id] end) | .by[$r.id] = (if $o then $o + $r + {at: $o.at, by: $o.by} else $r end))
        | . as $s | [$s.order[] | $s.by[.] | select(.id as $i | $gone | index($i) | not)]'
    }
    entry() { entries | jq -c --arg i "$1" '.[] | select(.id == $i)'; }
    if [ $# -eq 0 ]; then
      [ -s "$f" ] || { echo "the notepad is empty"; exit 0; }
      entries | jq -r '.[] | "## \(.title)   (\(.id), by \(.by), \(.edited // .at)\(if .at_line then ", on \(.at_line.file):\(.at_line.line)" else "" end)\(if .status then ", \(.status)" else "" end))\n\(.text)\n" + (if .files then "files kept with it: " + ([.files[].path] | join(", ")) + "\n" else "" end)'
      exit 0
    fi
    [ "$1" != json ] || { entries; exit 0; }
    from="$1"; [ "$from" = you ] || is_worker "$from" || die "pad: who writes must be one of this task's sessions: $(roles | tr '\n' ' ')"
    exec 9>>"$f"; flock 9  # one writer at a time, the window and the sessions alike: two entries never get the same id
    src=null; files=null; pinned=null; kind=""
    if [ "${2:-}" = note ]; then  # a short note on the task, or on one line of its code (the add_note tool); open until done
      text="${3:-}"; nf="${4:-}"; nl="${5:-}"; kind=note
      [ -n "${text// }" ] || die 'pad: a note says something: group.sh pad <issue> <role> note "<text>" [<file> <line>]'
      if [ -n "$nf$nl" ]; then
        w="$(cfg cwd.coordinator)"; p="$(realpath -m -- "$w/$nf")"
        [[ $nl =~ ^[1-9][0-9]*$ ]] && [[ $nf != /* && $p == "$w"/* ]] && [ -f "$p" ] && [ "$nl" -le "$(awk 'END {print NR}' "$p")" ] \
          || die "pad: $nf line $nl is not a line of a file in the task's folder (give the file as app/src/a.ts)"
        pinned="$(jq -nc --arg f "$nf" --argjson l "$nl" '{file: $f, line: $l}')"
      fi
      title="$(head -1 <<<"$text")"
    elif [ "${2:-}" = done ]; then  # a note is done: a new row with its status; readers take the newest
      id="${3:-}"; old="$(entry "$id")"
      [ "$(jq -r '.kind // empty' <<<"$old")" = note ] || die "pad: there is no note \"$id\" (group.sh pad $issue lists every entry with its id)"
      jq -nc --arg id "$id" --arg at "$(now)" --arg by "$from" '{id: $id, at: $at, edited: $at, edited_by: $by, status: "done"}' >>"$f"
      echo "note $id is done"; exit 0
    elif [ "${2:-}" = pin ]; then  # a note already sent to the user, kept as it was
      n="${3:-last}"; [[ $n =~ ^([0-9]+|last)$ ]] || die "pad: pin takes a note's number (as group.sh inbox lists them) or last"
      row="$(jq -cs --arg n "$n" 'map(select(.kind != "card")) | (if $n == "last" then .[-1] else .[($n | tonumber) - 1] end) // empty' "$G/inbox.jsonl" 2>/dev/null || true)"
      [ -n "$row" ] || die "pad: there is no note $n to pin"
      title="$(jq -r '.text | split("\n")[0] | gsub("\\*\\*"; "")' <<<"$row")"; text="$(jq -r '.text | split("\n")[1:] | join("\n")' <<<"$row")"
      src="$(jq -c '{note: .at}' <<<"$row")"
    elif [ "${2:-}" = edit ]; then  # change an entry: a new row with its id; readers take the newest
      id="${3:-}"; title="${4:-}"; text="${5:-}"
      old="$(entry "$id")"
      [ -n "$old" ] || die "pad: there is no entry \"$id\" on the notepad (group.sh pad $issue lists every entry with its id)"
      [ "$from" = you ] || [ "$(jq -r .by <<<"$old")" = "$from" ] || die "pad: entry $id was written by $(jq -r .by <<<"$old"); a session changes only its own entries. Write a new one instead."
      [ -n "${text// }" ] || die 'pad: give the whole new text: group.sh pad <issue> <role> edit <id> "<title, or empty to keep it>" "<text>"'
      [ -n "${title// }" ] || title="$(jq -r .title <<<"$old")"
      jq -nc --arg id "$id" --arg at "$(now)" --arg by "$from" --arg t "${title:0:120}" --arg x "$text" '{id: $id, at: $at, edited: $at, edited_by: $by, title: $t, text: $x}' >>"$f"
      echo "changed $id on the notepad"; exit 0
    elif [ "${2:-}" = remove ]; then  # a row that says the entry is gone; its id is never given again
      id="${3:-}"
      [ "$from" = you ] || die "pad: only the user removes an entry, in the window"
      [ -n "$(entry "$id")" ] || die "pad: there is no entry \"$id\" on the notepad (group.sh pad $issue lists every entry with its id)"
      jq -nc --arg id "$id" --arg at "$(now)" '{id: $id, at: $at, removed: true}' >>"$f"
      echo "removed $id from the notepad"; exit 0
    else  # the window adds where an entry came from and the files kept with it, each as JSON; files alone need no text
      [ "${2:-}" != write ] || shift  # "write" names the action, so a title that reads like one (pin, edit, remove) stays a title
      title="${2:-}"; text="${3:-}"; src="${4:-null}"; files="${5:-null}"
      [ -n "${title// }" ] && { [ -n "${text// }" ] || [ "$files" != null ]; } || die 'pad: give a title and the text: group.sh pad <issue> <role> "<title>" "<text>"'
    fi
    id="n$(( $(wc -l <"$f") + 1 ))"
    jq -nc --arg id "$id" --arg at "$(now)" --arg by "$from" --arg t "${title:0:120}" --arg x "$text" --argjson s "$src" --argjson fl "$files" \
      --argjson pin "$pinned" --arg k "$kind" '{id: $id, at: $at, by: $by, title: $t, text: $x} + (if $s == null then {} else {source: $s} end)
        + (if $fl == null then {} else {files: $fl} end) + (if $k == "" then {} else {kind: $k, status: "open"} end)
        + (if $pin == null then {} else {at_line: $pin} end)' >>"$f"
    echo "saved on the notepad as $id" ;;

  team)  # the sessions of a preset in ONE folder the user set up (ai_sloth): no worktrees made, no copy for the
    # tester, no Linear, no talk terminal (the ai_sloth window is where the user talks). The preset (low, medium,
    # high, or one the user saved) says how many sessions, each one's role card, model, effort and extra instructions.
    d="${1:-}"; [ -d "$d" ] || die "team: the working folder must exist"; d="$(cd "$d" && pwd)"
    "$HC" get "$issue-coordinator" >/dev/null 2>&1 && die "$issue is already running (group.sh stop $issue)"
    if [ ! -f "$G/group.json" ]; then
      # checked before anything is made: a preset that cannot be used starts nothing, and says why
      lp="$("$PY" "$SETTINGS" launch ${2:+"$2"})" || die "team: nothing started"
    fi
    mkdir -p "$G"/{points,reports,notes,members}
    [ -f "$G/decisions.md" ] || printf '# Decisions for %s (coordinator writes, everyone reads)\n\n' "$issue" >"$G/decisions.md"
    # An id that is an issue key (abc-123) names its Linear team: a comment there still needs an approved card.
    tm=""; [[ ${issue#sloth-} =~ ^([a-z]+)-[0-9]+$ ]] && tm="${BASH_REMATCH[1]^^}"
    # Every session works in the one folder and has its own Claude session id. cwd.builder and cwd.tester are kept
    # for the readers that know those two names, whatever the sessions are called.
    ids=(); [ -f "$G/group.json" ] || for _ in conversation $(jq -r '.agents[].name' <<<"$lp"); do ids+=("$(uuidgen)"); done
    [ -f "$G/group.json" ] || jq -n --arg d "$d" --arg at "$(now)" --arg ac "$G/no-application" --arg tm "$tm" --argjson lp "$lp" \
      '($lp.agents | map(.name)) as $names
       | {created: $at, front: "ai_sloth", preset: $lp.preset, roles: $names,
          agents: ($lp.agents | map({key: .name, value: {role, model, effort, instructions, skills}}) | from_entries),
          app_conf: $ac, team: (if $tm == "" then null else $tm end), topic: null, board: null,
          cwd: ((["conversation", "builder", "tester"] + $names) | map({key: ., value: $d}) | from_entries),
          sessions: ((["conversation"] + $names) | to_entries | map({key: .value, value: $ARGS.positional[.key]}) | from_entries)}
       | if ($lp.agents | map(.role) | index("solo")) then .card = "solo" else . end' --args "${ids[@]}" >"$G/group.json"
    [ -f "$G/stage.json" ] || "$PY" "$SKILL/scripts/stages.py" start "$G" >/dev/null  # a new task starts at stage 1 (docs/STAGES.md)
    for r in $(roles); do launch "$r" "$(first_message "$r")"; done
    echo "group folder: $G" ;;

  stage)  # the task's stage (stages.py): show it, or the agent signs off the current one; the user's stage card moves it
    sloth && [ -f "$G/stage.json" ] || die "stage: this task has no stages (an ai_sloth task started before them)"
    case "${1:-}" in
      ""|show) "$PY" "$SKILL/scripts/stages.py" show "$G" | jq -r .line ;;
      sign) [ -n "${2:-}" ] || die "stage: group.sh stage $issue sign \"<what you checked>\""
            "$PY" "$SKILL/scripts/stages.py" sign "$G" "$2" ;;
      *) die "stage: group.sh stage $issue [show | sign \"<what you checked>\"]" ;;
    esac ;;

  solo)  # one session for the talk app (ai-plier): plans, waits for the yes, builds; no worktrees, no Linear
    # Only the session runs in herdr (a standalone terminal: the talk app runs in the user's own terminal, so it can be
    # nobody's herdr parent); `group.sh talk <issue>` opens the talk app in the foreground.
    d="${1:-}"; [ -d "$d" ] || die "solo: the working folder must exist"; d="$(cd "$d" && pwd)"
    "$HC" get "$issue-coordinator" >/dev/null 2>&1 && die "$issue is already running (group.sh stop $issue)"
    mkdir -p "$G"/{points,reports,notes,members}
    [ -f "$G/group.json" ] || jq -n --arg d "$d" --arg s0 "$(uuidgen)" --arg s1 "$(uuidgen)" --arg at "$(now)" --arg ac "$G/no-application" \
      '{created:$at, card:"solo", roles:["coordinator"], app_conf:$ac, team:null, topic:null, board:null,
        cwd:{conversation:$d, coordinator:$d, builder:$d, tester:$d}, sessions:{conversation:$s0, coordinator:$s1}}' >"$G/group.json"
    launch coordinator ""
    echo "group folder: $G" ;;

  member)  # ai_sloth tasks: a session the user adds to a RUNNING task, saved in this task's group.json only (never a preset,
    # never config.json). It starts from a base card (readonly, tester or builder: what it may do) plus the user's text,
    # as the coordinator's child; stop, resume, restart and rm take it like the others, for it is one of the task's roles.
    use="group.sh member <issue> add <name> <readonly|tester|builder> <opus|sonnet|haiku> [role-file]  (no file: the text on stdin), or member <issue> remove <name>"
    sloth || die "member: only an ai_sloth task takes a new member"
    if [ "${1:-}" = remove ]; then  # only a member the user added: its session stops and it leaves group.json; the coordinator is told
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
    # One message to the coordinator, on one line (a newline would send it early): who, from which card, and what for.
    "$HC" send "$issue-coordinator" "[from the user] I added a team member to this task: $name (starts from the $base card, model $model). It reports to you; hand it work with: $HC send $issue-$name \"[group $issue] <the work>\". Its role, in my words: $(tr -s '[:space:]' ' ' <<<"$text")" >/dev/null
    echo "added $name ($base, $model) to $issue" ;;

  terminal)  # ai_sloth tasks: a plain shell in the task's folder for the user. Not a Claude session and told to nobody;
    # kept in group.json "terminals" so the window lists it; stop and rm close it, resume opens it again.
    sloth || die "terminal: only an ai_sloth task has terminals"
    if [ "${1:-}" = close ]; then  # terminal <issue> close <name>: the shell stops and leaves group.json
      name="${2:-}"
      jq -e --arg n "$name" '.terminals // [] | index($n)' "$G/group.json" >/dev/null || die "terminal: this task has no terminal named '$name'"
      "$HC" kill "$issue-$name" >/dev/null 2>&1 || true; "$HC" rm "$issue-$name" >/dev/null 2>&1 || true
      jq --arg n "$name" '.terminals -= [$n]' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
      echo "closed $issue-$name"; exit 0
    fi
    name="${1:-}"
    if [ -z "$name" ]; then name=terminal; i=2; while taken "$name"; do name="terminal$i"; i=$((i + 1)); done
    else jq -e --arg n "$name" '.terminals // [] | index($n)' "$G/group.json" >/dev/null || die "terminal: this task has no terminal named $name"; fi
    "$HC" get "$issue-$name" >/dev/null 2>&1 && { echo "$issue-$name is already open"; exit 0; }
    "$HC" run --bg --no-parent --name "$issue-$name" --label "group=$issue" --label "role=terminal" --cwd "$(cfg cwd.coordinator)" "${SHELL:-bash}" >/dev/null
    jq --arg n "$name" '.terminals = ((.terminals // []) - [$n] + [$n])' "$G/group.json" >"$G/group.json.tmp" && mv "$G/group.json.tmp" "$G/group.json"
    echo "opened $issue-$name" ;;

  status)
    for r in conversation $(roles); do
      "$HC" get "$issue-$r" 2>/dev/null | jq -r --arg r "$r" '"\($r)\t\(.state // "?")\t\(.status // "?")"' || echo -e "$r\tnot running"
    done
    [ ! -f "$G/stage.json" ] || "$PY" "$SKILL/scripts/stages.py" show "$G" | jq -r .line ;;

  stop)
    # the coordinator last among the workers: the others are its children
    # (builder and tester are named too: a group whose file is gone or unreadable still has them stopped)
    for r in $(jq -r '.terminals // [] | .[]' "$G/group.json" 2>/dev/null) $({ roles | grep -vx coordinator; printf '%s\n' builder tester; } | awk '!seen[$0]++') coordinator conversation; do
      "$HC" kill "$issue-$r" >/dev/null 2>&1 && echo "stopped $issue-$r" || true
    done ;;

  *) sed -n '2,18p' "$0" ;;
esac
