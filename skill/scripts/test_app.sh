#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if (eval "$2"); then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1"; fail=$((fail + 1)); fi; }
skipped=0
cgcheck() { if [ -x "$CG" ]; then check "$@"; else echo "➖ skipped (no claude-group here): $1"; skipped=$((skipped + 1)); fi; }
rdcheck() { if [ -f "${READABLE_PY:-$HOME/.claude/readable/readable.py}" ] && [ -f "${READABLE_RULES:-$HOME/.claude/readable/rules.md}" ]; then check "$@"
  else echo "➖ skipped (no readable rules in ~/.claude/readable here): $1"; skipped=$((skipped + 1)); fi; }

mkdir -p "$T/bin" "$T/hc"
cat >"$T/bin/hc" <<'EOF'
#!/usr/bin/env bash
S="$HC_STATE"; c="$1"; shift
case "$c" in
  run) n=""; all="$*"; while [ $# -gt 0 ]; do [ "$1" = --name ] && [ -z "$n" ] && { n="$2"; shift; }; [ "$1" = --cwd ] && cwd="$2"; shift; done
       printf '%s\n' "$cwd" >"$S/$n"; printf '%s\n' "$all" >"$S.args.$n"; env >"$S.vars.$n" ;;
  get) [ -f "$S/$1" ] || exit 1; jq -nc --arg c "$(cat "$S/$1")" --arg a "addr-$1" '{state:"live",cwd:$c,address:$a}' ;;
  send) printf '%s\t%s\n' "$1" "$2" >>"$S.sent" ;;
  kill|rm) rm -f "$S/$1" ;;
  read) cat "$S.screen.$1" 2>/dev/null || echo "screen of $1" ;;
  attach) echo "attached $1" ;;
  ls) lab=""; while [ $# -gt 0 ]; do [ "$1" = --label ] && { lab="$2"; shift; }; shift; done
      for f in "$S"/*; do [ -f "$f" ] && { [ -z "$lab" ] || grep -q -- "--label $lab" "$S.args.$(basename "$f")" 2>/dev/null; } && jq -nc --arg n "$(basename "$f")" '{name:$n, state:"live", agent:(if ($n | IN($ENV.FAKE_SHELL_ONLY // "" | split(" ")[])) then "bash" else "claude-code" end), status:"done"}'; done | jq -s '{terminals: .}' ;;
  *) : ;;
esac
EOF
cat >"$T/bin/claude-check" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$@" >"$CHECK_STATE.args"
[ -f "$CHECK_STATE.sleep" ] && sleep "$(cat "$CHECK_STATE.sleep")"
cat "$CHECK_STATE.out" 2>/dev/null || echo '{"unknown_terms": [], "stands_alone": true, "missing": ""}'
EOF
chmod +x "$T/bin/claude-check"; export CLAUDE_GROUP_CHECK_CMD="$T/bin/claude-check" CHECK_STATE="$T/check"
cat >"$T/bin/app" <<'EOF'
#!/usr/bin/env bash
case "$1 ${2:-}" in
  "do space.new") echo "$*" >>"$HC_STATE.spaces"; echo '{"space":"sp1","tab":"tab0"}' ;;
  "ls ") jq -nc --argjson t "$(for f in "$HC_STATE"/*; do [ -f "$f" ] && jq -nc --arg a "addr-$(basename "$f")" '{id:("tab-"+$a),terminals:[{terminal:$a}]}'; done | jq -s .)" '{spaces:[{id:"sp1",name:"x",tabs:$t}]}' ;;
  *) echo '{}' ;;
esac
EOF
chmod +x "$T/bin/hc" "$T/bin/app"
mkdir -p "$T/path"; printf '#!/bin/sh\nexit 0\n' >"$T/path/claude"; chmod +x "$T/path/claude"; export PATH="$T/path:$PATH"
export HC="$T/bin/hc" HERDR_APP="$T/bin/app" HC_STATE="$T/hc" SHARED_SPACE_ROOT="$T/spaces"
export CLAUDE_GROUP_APPS="$T/apps" CLAUDE_GROUP_APP=demo CLAUDE_GROUP_NO_LINEAR=1
export CLAUDE_PROJECTS="$T/projects"
export CLAUDE_GROUP_SKILL="$(dirname "$HERE")"
export AI_SLOTH_VIZ="$HERE/../../desktop/viz.py"
export CLAUDE_GROUP_CONFIG="$T/config.json"
export AI_SLOTH_APP_DB="$T/app.db"
mkdir -p "$T/spaces" "$T/apps" "$T/root"
SL="${AI_SLOTH_BIN:-$HERE/../../desktop/ai_sloth}"
"$SL" preset install "$HERE/../../docs/presets/zuper" >"$T/install.log" 2>&1
ZP="$(dirname "$CLAUDE_GROUP_CONFIG")/presets/zuper/preset.json"; ZH="$T/home"
jq --arg h "$ZH/" '.includes |= with_entries(.value |= map(.file |= sub("^~/"; $h)))' "$ZP" >"$T/zp.json" && mv "$T/zp.json" "$ZP"
mkdir -p "$ZH/.claude/skills/kickoff" "$ZH/.claude/skills/coding-discipline"
printf -- '---\nname: kickoff\n---\n# Kickoff (stand-in)\n\n## 2. Two\n\n## 3. Three\n\n## 4. Four\n\n## 6. Six\n\n## Clarity rules\n\nStand-in.\n' >"$ZH/.claude/skills/kickoff/SKILL.md"
printf -- '---\nname: coding-discipline\n---\n# Coding discipline (stand-in)\n' >"$ZH/.claude/skills/coding-discipline/SKILL.md"
echo '{"preset": "zuper"}' >"$CLAUDE_GROUP_CONFIG"
export AI_SLOTH_CLAUDE_HOME="$ZH/.claude" CLAUDE_USER_SETTINGS="$T/user-settings.json"
PSC="$ZH/.claude/plugins/cache/pstack-claude/pstack/0.9.83"; mkdir -p "$PSC/.claude-plugin" "$PSC/skills/thermos"
echo '{"name": "pstack"}' >"$PSC/.claude-plugin/plugin.json"; printf -- '---\nname: thermos\ndescription: Review.\n---\n' >"$PSC/skills/thermos/SKILL.md"
cat >"$CLAUDE_USER_SETTINGS" <<'EOF'
{"model": "opus", "permissions": {"allow": ["Bash(ls*)"], "deny": ["Bash(git clean *)", "Bash(git push --force*)", "Bash(git push -f*)", "Bash(git reset --hard*)"]},
 "hooks": {"SessionStart": [{"matcher": "startup|resume|clear", "hooks": [{"type": "command", "command": "node /stand-in/session-check.mjs", "timeout": 15}]}],
  "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "python3 /stand-in/readable.py prompt", "timeout": 10}]}],
  "Stop": [{"hooks": [{"type": "command", "command": "python3 /stand-in/readable.py stop", "timeout": 10}]}],
  "PreToolUse": [{"matcher": "Bash|Read|Grep|Glob|Edit|MultiEdit|Write|NotebookEdit|mcp__serena__.*", "hooks": [{"type": "command", "command": "python3 /stand-in/secret-guard.py", "timeout": 10}]},
                 {"matcher": "Edit|MultiEdit|Write|NotebookEdit", "hooks": [{"type": "command", "command": "python3 /stand-in/readable.py editgate", "timeout": 10}]}]}}
EOF

git init -q -b main "$T/src" && git -C "$T/src" -c user.name=test -c user.email=test@example.com commit -q --allow-empty -m init
cat >"$T/apps/demo.conf" <<EOF
# Demo: a throwaway application for this test.
ROOT_DIR=$T/root
REPOS="
api   $T/src main
"
START='echo started > {folder}/server.log'
URLS='echo "web app http://localhost:9999"'
STOP='echo stopped {task} >> $T/stops.log'
EOF
echo "Demo notes: servers listen on port 9999." >"$T/apps/demo.md"
printf '# Bare: no servers.\nROOT_DIR=%s/root\nREPOS="\napi %s/src main\n"\n' "$T" "$T" >"$T/apps/bare.conf"
printf '# Broken: no ROOT_DIR.\n' >"$T/apps/broken.conf"
CG="${CLAUDE_GROUP_BIN:-$HOME/.local/bin/claude-group}"

cgcheck "apps lists the application and its description" 'o="$("$CG" apps)"; grep -q "demo.*Demo: a throwaway application.*(default)" <<<"$o"'
if [ -x "$CG" ]; then "$CG" start tdemo --topic "Demo Work" >"$T/start.log" 2>&1
else
  git clone -q "$T/src" "$T/root/api"
  for f in tdemo tdemo-test; do mkdir -p "$T/root/worktree/$f"; git -C "$T/root/api" worktree add -q -b "$f" "$T/root/worktree/$f/api" 2>/dev/null; done
  CLAUDE_GROUP_APP_CONF="$T/apps/demo.conf" CLAUDE_GROUP_TOPIC=demo-work "$HERE/group.sh" start tdemo "$T/root/worktree/tdemo" "$T/root/worktree/tdemo-test" >"$T/start.log" 2>&1
fi
printf '#!/bin/sh\necho "[]"\n' >"$T/bin/token-vault"; chmod +x "$T/bin/token-vault"
cg1="$(PATH="$T/bin:$PATH" script -qec "'$CG' tdemo" /dev/null </dev/null | tr -d '\r')"
cg2="$(PATH="$T/bin:$PATH" script -qec "'$CG' start tdemo --bg" /dev/null </dev/null | tr -d '\r')"
cg3="$(PATH="$T/bin:$PATH" script -qec "'$CG' tdemo --no-attach" /dev/null </dev/null | tr -d '\r')"
check "start makes both task folders as worktrees from REPOS" '[ -e "$T/root/worktree/tdemo/api/.git" ] && [ -e "$T/root/worktree/tdemo-test/api/.git" ]'
check "worktree branches are named after the task folders" 'git -C "$T/root/api" branch --list tdemo tdemo-test | wc -l | grep -qx 2'
cgcheck "--topic names the group, its herder space and its sessions" '[ "$(jq -r .topic "$T/spaces/tdemo/group.json")" = demo-work ] && grep -q -- "--name tdemo-demo-work" "$T/hc.spaces" && grep -q -- "--name coordinator-tdemo-demo-work" "$T/hc.args.tdemo-coordinator"'
cgcheck "ls and status show the name" 'o="$("$CG" ls)"; grep -q "^tdemo  *tdemo-demo-work " <<<"$o" && o="$("$CG" status tdemo)" && grep -q "^Name *tdemo-demo-work" <<<"$o"'
check "group.json records the application file" '[ "$(jq -r .app_conf "$T/spaces/tdemo/group.json")" = "$T/apps/demo.conf" ]'
check "four sessions launched; the talk terminal is the top, the coordinator its child, builder and tester under the coordinator" '[ "$(ls "$T/hc" | wc -l)" = 4 ] && grep -q -- "--no-parent" "$T/hc.args.tdemo-conversation" && grep -q -- "--parent tdemo-conversation --no-notify --outlive-parent" "$T/hc.args.tdemo-coordinator" && grep -q -- "--parent tdemo-coordinator" "$T/hc.args.tdemo-builder" && grep -q -- "--parent tdemo-coordinator" "$T/hc.args.tdemo-tester"'
check "the talk terminal starts first, so the coordinator has a parent to join" '[ "$(ls -tr "$T"/hc.args.tdemo-* | head -1)" = "$T/hc.args.tdemo-conversation" ]'

check "workers may not use the message tool; the conversation terminal runs the talk app, not Claude" 'for r in coordinator builder tester; do grep -q "\"SendMessage\"" <<<"$(grep -o "\"deny\":\[[^]]*\]" "$T/hc.args.tdemo-$r")" || exit 1; done; a="$(cat "$T/hc.args.tdemo-conversation")"; grep -q "group.sh talk tdemo" <<<"$a" && ! grep -q "claude " <<<"$a"'
check "a new session gets its role's model and effort" 'for x in "coordinator opus high" "builder opus medium" "tester sonnet medium"; do set -- $x; grep -q -- "--session-id .* --model $2 --effort $3 " "$T/hc.args.tdemo-$1" || exit 1; done'
perm() { head -1 "$T/hc.args.tdemo-$1" | sed 's/.*--settings //; s/ You are the .*//'; }
check "the coordinator, builder and tester may not send to the conversation session" 'for r in coordinator builder tester; do for s in "herdr-core send" "hc send" "$HOME/.local/bin/herdr-core send" "$HOME/.local/bin/hc send"; do perm $r | jq -e --arg d "Bash($s*tdemo-conversation*)" ".permissions.deny | index(\$d) != null" >/dev/null || exit 1; done; done'
check "no worker may type into the talk terminal, and no session carries the old inbox hook" 'for r in coordinator builder tester; do perm $r | jq -e --arg d "Bash(herdr-core send*tdemo-conversation*)" ".permissions.deny | index(\$d) != null" >/dev/null || exit 1; ! perm $r | grep -q UserPromptSubmit || exit 1; done'
check "every prompt carries the application notes" 'grep -l "port 9999" "$T/spaces/tdemo/prompts/"*.md | wc -l | grep -qx 3 && [ ! -f "$T/spaces/tdemo/prompts/conversation.md" ]'
check "every role may pull vault tokens without asking, and may not add or delete them" 'for r in coordinator builder tester; do a="$(cat "$T/hc.args.tdemo-$r")"; grep -q "Bash(claude-group env-pull\*)" <<<"$a" && grep -q "Bash(claude-group env-add\*)" <<<"$a" && grep -q "Bash(token-vault\*)" <<<"$a" || exit 1; done'
check "every prompt carries the token rules and the claude-group help" '[ "$(grep -l "## Tokens and claude-group" "$T/spaces/tdemo/prompts/"*.md | wc -l)" = 3 ] && grep -q "env-add -g" "$T/spaces/tdemo/prompts/tester.md"'
check "no prompt names Sense, init-task or its folders" '! grep -qiE "init-task|Development/sense|ports\.env" "$T/spaces/tdemo/prompts/"*.md'
w="$("$HERE/group.sh" workspace tdemo)"
check "workspace lists each copy's servers, folder and repositories" '[ "$(jq -r ".copies[0].servers[0].name, .copies[0].servers[0].url, .copies[1].role, .copies[1].repos[0].repo, .copies[1].repos[0].branch" <<<"$w" | paste -sd,)" = "web app,http://localhost:9999,tester,api,tdemo-test" ]'
"$CG" servers tdemo start >/dev/null
cgcheck "servers start runs START in both copies" 'grep -q started "$T/root/worktree/tdemo/server.log" && grep -q started "$T/root/worktree/tdemo-test/server.log"'
check "group.sh servers runs the tester copy only" 'rm "$T/root/worktree/tdemo-test/server.log"; "$HERE/group.sh" servers tdemo tester start >/dev/null && [ -f "$T/root/worktree/tdemo-test/server.log" ]'
cgcheck "status shows sessions, folders and board" 'o="$("$CG" status tdemo)"; grep -q "^tester .*idle .*$T/root/worktree/tdemo-test$" <<<"$o" && grep -q "^Board *none" <<<"$o"'
cgcheck "ls lists the group with live sessions" 'o="$("$CG" ls)"; grep -q "^tdemo  *tdemo-demo-work .*idle/idle/idle .*2 of 2" <<<"$o"'
cgcheck "a command accepts the name ls shows" 'o="$("$CG" status tdemo-demo-work)"; grep -q "^ID *tdemo$" <<<"$o"'
o="$("$CG" status tdemo)"
cgcheck "a terminal left with only a shell shows as stopped, not live" 'o2="$(FAKE_SHELL_ONLY=tdemo-tester "$CG" ls)"; grep -q "^tdemo  *tdemo-demo-work .*idle/idle/stopped" <<<"$o2"'
cgcheck "status shows each role's Claude session ID and folder" 'for r in coordinator builder tester; do grep -q "^$r .*idle .*$(jq -r .sessions.$r "$T/spaces/tdemo/group.json") " <<<"$o" || exit 1; done'
cgcheck "status says when the task id names no Linear team" 'grep -q "^Linear team *none" <<<"$o"'
cgcheck "status --json is valid and carries the sessions" '"$CG" inspect tdemo --json | jq -e ".states | length == 4" >/dev/null'
cgcheck "logs reads the chosen session" '[ "$("$CG" logs tdemo builder)" = "screen of tdemo-builder" ]'
q="$(printf 'n\n' | script -qec "'$CG' restart tdemo builder" /dev/null | tr -d '\r')"
cgcheck "restart asks first and n leaves the session running" 'grep -q "^  n  = leave them running" <<<"$q" && [ -f "$T/hc/tdemo-builder" ]'
echo "abc123" | "$CG" env-add tdemo DEMO_KEY=abc123 >/dev/null
cgcheck "env-add saves in both copies; env-list shows names only" '"$CG" env-list tdemo | grep -c "DEMO_KEY *set" | grep -qx 2 && ! "$CG" env-list tdemo | grep -q abc123'
check "an unknown word starts nothing without a yes" '! "$CG" nothing-here ls </dev/null >/dev/null 2>&1 && [ ! -d "$T/root/worktree/nothing-here" ]'
check "a settings file without ROOT_DIR is refused" '! "$CG" broken status x >/dev/null 2>&1'
"$CG" bare start tbare >/dev/null 2>&1
check "an application without URLS lists no servers" '[ "$("$HERE/group.sh" workspace bare-tbare | jq "[.copies[].servers | length] | add")" = 0 ]'
cgcheck "an application without server commands says it runs none" 'o="$("$CG" bare servers tbare start)"; grep -q "runs no servers" <<<"$o"'
"$CG" start abc-1 >/dev/null 2>&1
cgcheck "an issue-key task records its team from the id" '[ "$(jq -r .team "$T/spaces/abc-1/group.json")" = ABC ] && o="$("$CG" status abc-1)" && grep -q "^Linear team *ABC" <<<"$o"'
cgcheck "its coordinator may change Linear, guarded to team ABC" 'a="$(cat "$T/hc.args.abc-1-coordinator")"; grep -q save_comment <<<"$a" && grep -q "linear-scope.sh ABC" <<<"$a"'
check "a task without a team gets no Linear changes" 'a="$(cat "$T/hc.args.tdemo-coordinator")"; ! grep -q save_comment <<<"$a" && grep -q "linear-scope.sh\"" <<<"$a"'
check "the guard refuses another team's issue" 'echo "{\"tool_input\":{\"issueId\":\"ENG-2\"}}" | "$HERE/linear-scope.sh" ABC | grep -q deny'
check "the guard allows its own team's issue" '[ -z "$(echo "{\"tool_input\":{\"issueId\":\"ABC-1\"}}" | "$HERE/linear-scope.sh" ABC)" ]'
q="$(printf 'n\n' | script -qec "'$CG' rm abc-1" /dev/null | tr -d '\r')"
cgcheck "rm's question says what y and n do; n deletes nothing" 'grep -q "^  y  = stop its servers" <<<"$q" && grep -q "^  n  = delete nothing" <<<"$q" && [ -d "$T/root/worktree/abc-1" ]'
type_in() { local c=$1; shift; { for a in "$@"; do sleep 1.5; printf '%s\n' "$a"; done; } | script -qec "$c" /dev/null | tr -d '\r'; }
o="$(type_in "'$CG' status" 1)"
cgcheck "a command without a task id asks which group" 'grep -q "Which group?" <<<"$o" && grep -q "^ID " <<<"$o"'
o="$(type_in "'$CG' logs tdemo" 3)"
cgcheck "logs without a role asks which session" 'grep -q "Which session?" <<<"$o" && grep -q "screen of tdemo-builder" <<<"$o"'
rm -f "$T/stops.log"; o="$(type_in "'$CG' servers tdemo" 3 3)"
cgcheck "servers without options asks what to do and which copy" 'grep -q "what to do?" <<<"$o" && grep -q "Which copy?" <<<"$o" && grep -qx "stopped tdemo-test" "$T/stops.log" && ! grep -qx "stopped tdemo" "$T/stops.log"'
o="$(type_in "'$CG' status nogroup-x" n)"
cgcheck "a command on a group that does not exist offers to start it" 'grep -q "There is no group for nogroup-x" <<<"$o" && grep -q "nothing done" <<<"$o" && [ ! -d "$T/root/worktree/nogroup-x" ]'
o="$(FAKE_SHELL_ONLY=tdemo-tester type_in "'$CG' attach tdemo tester" n)"
cgcheck "attach to a stopped session offers to resume first" 'grep -q "tester of tdemo is not running" <<<"$o" && grep -q "nothing done" <<<"$o"'
o="$(type_in "'$CG' env-add tdemo" 3 us-west)"
cgcheck "env-add without a name asks which value" 'grep -q "Which value to save?" <<<"$o" && o2="$("$CG" env-list tdemo)" && grep -q "ZUPER_REGION *set" <<<"$o2"'
says() { "$@" 2>&1 || true; }
GS="$HERE/group.sh"; GD="$T/spaces/tdemo"; mkdir -p "$GD/points" "$GD/reports"
printf '# Point 1\n## May touch\n- api/x\n' >"$GD/points/1.md"
check "go refuses a point with no plan" '! says "$GS" go tdemo 1 "go" | grep -q "^ok" && says "$GS" go tdemo 1 "go" | grep -q "1-plan.md is missing"'
printf '## Approach\n| # | What |\n## Critique of the brief\nNone\n' >"$GD/points/1-plan.md"
check "a plan without its risks part is refused" 'says "$GS" check-report "$GD/points/1-plan.md" | grep -q "needs .## Could break"'
printf '\n## Could break\nNothing\n' >>"$GD/points/1-plan.md"
repo="$(basename "$(ls -d "$T/root/worktree/tdemo"/*/ | head -1)")"; echo planning-edit >>"$T/root/worktree/tdemo/$repo/edited.txt"
check "a plan written after a code edit is refused" 'says "$GS" check-report "$GD/points/1-plan.md" | grep -q "changed since the last snapshot" && says "$GS" check-report "$GD/points/1-plan.md" | grep -q "edited.txt"'
"$GS" snapshot tdemo >/dev/null
check "after a snapshot the plan passes" '[ "$("$GS" check-report "$GD/points/1-plan.md")" = ok ]'
rm -f "$T/root/worktree/tdemo/$repo/edited.txt" "$T/root/worktree/tdemo-test/$repo/edited.txt"
check "plan-shown needs the Plan page link" 'says "$GS" plan-shown tdemo 1 | grep -q "no Plan page link"'
jq '.plan="https://example.test/plan"' "$GD/group.json" >"$GD/g.tmp" && mv "$GD/g.tmp" "$GD/group.json"
check "go refuses until the Plan page shows that point" 'says "$GS" go tdemo 1 "go" | grep -q "does not show point 1"'
check "plan-shown, then go, records the user's words" '"$GS" plan-shown tdemo 1 >/dev/null && [ "$("$GS" go tdemo 1 "go on point 1")" = ok ] && grep -q "Approved for local edits: .*go on point 1" "$GD/points/1.md"'
printf '# Point 2\n## May touch\n- api/y\n' >"$GD/points/2.md"; sed 's/Point 1/Point 2/' "$GD/points/1-plan.md" >"$GD/points/2-plan.md"
check "go on another point than the one shown is refused" 'says "$GS" go tdemo 2 "go" | grep -q "does not show point 2"'
printf '## For the human\nPoint 1 (demo): the change is built.\n\n## Skills used\nponytail:ponytail\n' >"$GD/reports/point-1-build.md"
check "a build report must say what differs from the plan" 'says "$GS" check-report "$GD/reports/point-1-build.md" | grep -q "Differs from plan"'
printf '\n## Differs from plan\nNone\n' >>"$GD/reports/point-1-build.md"
check "a build report with its differences passes" '[ "$("$GS" check-report "$GD/reports/point-1-build.md" 2>/dev/null)" = ok ]'
jq '.done="https://example.test/done"' "$GD/group.json" >"$GD/g.tmp" && mv "$GD/g.tmp" "$GD/group.json"
printf '<section id="point-2"></section>\n' >"$GD/done.html"
check "checked refuses a point with no Things done entry" 'says "$GS" checked tdemo 1 | grep -q "no entry for point 1"'
printf '<section id="point-1"></section>\n' >>"$GD/done.html"
check "checked passes once the entry is there" '[ "$("$GS" checked tdemo 1)" = ok ]'
check "the board's Overview gets the Plan and Things done links" 'w="$("$GS" workspace tdemo)"; [ "$(jq -r .plan <<<"$w")" = https://example.test/plan ] && [ "$(jq -r .done <<<"$w")" = https://example.test/done ]'
check "the builder may write plans; the coordinator the Plan and Things done pages" 'grep -q "points/\*-plan.md" "$T/hc.args.tdemo-builder" && grep -q "done.html" "$T/hc.args.tdemo-coordinator" && grep -q "plan.html" "$T/hc.args.tdemo-coordinator"'
mkdir -m 700 "$T/gpg"; export GNUPGHOME="$T/gpg" VAULT_DIR="$T/vault" VAULT_GPG_OPTS="--batch --pinentry-mode loopback --passphrase-file /dev/null"
tok="eyJhbGciOiJIUzI1NiJ9.$(printf '{"expires":%s,"company_id":1}' "$(( ($(date +%s) + 86400) * 1000 ))" | base64 -w0 | tr '+/' '-_' | tr -d '=').sig"
o="$(printf '%s\n' "$tok" | VAULT_ENV=staging "$CG" env-add -g ACCESS_TOKEN 2>&1)"
cgcheck "env-add -g saves once in the global vault, without a task" 'grep -q "saved staging-c1-ACCESS_TOKEN" <<<"$o" && ! grep -q "$tok" <<<"$o"'
cgcheck "env-list -g lists it without the value" 'o2="$("$CG" env-list -g)"; grep -q "staging-c1-ACCESS_TOKEN" <<<"$o2" && ! grep -q "$tok" <<<"$o2"'
o="$("$CG" env-pull tdemo staging-c1-ACCESS_TOKEN 2>&1)"
cgcheck "env-pull copies it into both task folders and remembers it" 'grep -q "tdemo: ACCESS_TOKEN" <<<"$o" && grep -q "tdemo-test: ACCESS_TOKEN" <<<"$o" && ( . "$T/root/worktree/tdemo-test/credentials/tokens.env"; [ "$ACCESS_TOKEN" = "$tok" ] ) && jq -e ".vault_pulled[\"staging-c1-ACCESS_TOKEN\"]" "$GD/group.json" >/dev/null'
printf '%s\n' "$tok" | VAULT_ENV=local "$CG" env-add -g ACCESS_TOKEN >/dev/null 2>&1
o="$(type_in "'$CG' attach tdemo coordinator" n)"
cgcheck "attach offers a vault value the group has not got, once" 'grep -q "global vault has values tdemo has not got yet" <<<"$o" && grep -q "local-c1-ACCESS_TOKEN" <<<"$o" && ! grep -q "  staging-c1" <<<"$o"'
o="$(type_in "'$CG' attach tdemo coordinator" n)"
check "after a no, it is not offered again until the value changes" '! grep -q "global vault has values" <<<"$o"'
gpgconf --kill gpg-agent 2>/dev/null
N1=$'**Job links in reminder emails: tested**\n**What happened:**\n- The fix is tested: 4 of 4 cases pass.\n**Nothing needed**'
NQ=$'**Job links in reminder emails: the button needs a colour**\n**What happened:**\n- The job link button has no colour yet.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| Which colour should the button be? | It is a product choice. | The button style. | Blue. |'
NA=$'**Job links in reminder emails: ready to commit**\n**What happened:**\n- The fix is ready and tested.\n**What I need from you:**\n| Action | Why I ask |\n|---|---|\n| Commit the job links fix on branch tdemo. | A commit needs your yes. |'
check "a question note without why, what the answer changes or a default is refused, naming each" 'o="$(says "$GS" note tdemo coordinator question "${NQ/Why I ask | /}")"; grep -q "needs a .Why I ask. column" <<<"$o" && o="$(says "$GS" note tdemo coordinator question "${NQ/ Default |/}")" && grep -q "needs a .Default. column" <<<"$o" && [ ! -f "$GD/inbox.jsonl" ]'
check "an approve note without its action is refused, and so is an unknown kind or sender" 'says "$GS" note tdemo coordinator approve "${NA/Action | /}" | grep -q "Action" && says "$GS" note tdemo builder shout "x" | grep -q "kind must be" && says "$GS" note tdemo conversation info "x" | grep -q "must be one of this task.s sessions: coordinator builder tester" && [ ! -f "$GD/inbox.jsonl" ]'
check "gate: a note over 100 words is refused with its count" 'says "$GS" note tdemo coordinator info "$N1 $(printf "word %.0s" $(seq 100))" | grep -q "It is 1[0-9][0-9] words; the limit is 100" && [ ! -f "$GD/inbox.jsonl" ]'
T30="$(printf '| ✅ passed | b |\n%.0s' $(seq 25))"$'\n'
check "gate: words are counted, not table marks: a 90-word note with a 25-row table passes" '[ "$("$GS" note tdemo coordinator info "${N1/\*\*Nothing needed\*\*/| Case | Result |
|---|---|
$T30**Nothing needed**}")" = ok ] && : >"$GD/inbox.jsonl" && rm "$GD/inbox.jsonl"'
check "gate: more than 3 bullets, or a status icon with no word, is refused" 'says "$GS" note tdemo coordinator info "${N1/- The fix/- a
- b
- c
- The fix}" | grep -q "More than 3 bullets" && says "$GS" note tdemo coordinator info "${N1/\*\*Nothing needed\*\*/| Case | Result |
|---|---|
| a | ✅ |
**Nothing needed**}" | grep -q "icon plus a word" && [ ! -f "$GD/inbox.jsonl" ]'
check "gate: a note without the form is refused, listing every missing part at once" 'o="$(says "$GS" note tdemo coordinator info "Done, see above.")"; grep -q "first line must be bold" <<<"$(says "$GS" note tdemo coordinator info "Done.")" && grep -q "first line must be bold" <<<"$(says "$GS" note tdemo coordinator info "${N1/\*\*Job links in reminder emails: tested\*\*/Job links in reminder emails}")" && grep -q "may not have seen" <<<"$o" && grep -q "What happened:" <<<"$o" && grep -q "Nothing needed" <<<"$o" && [ ! -f "$GD/inbox.jsonl" ]'
printf '## For the human\nPoint 1 (demo): built and tested.\n\n## What changed\nThe ABC-12 path now waits.\n\n## Skills used\nponytail:ponytail\n\n## Appendix\nThe GHI-56 job ran.\n```\nlog DEF-34 raw\n```\n' >"$GD/reports/terms.md"
rdcheck "report: an unexplained short name anywhere, Appendix too, is refused, naming it; explained in place it passes; one inside a code block is left as it is" 'o="$(says "$GS" check-report "$GD/reports/terms.md")"; grep -q "terms.md: Unexplained terms: .*ABC-12" <<<"$o" && grep -q "GHI-56" <<<"$o" && ! grep -q "DEF-34" <<<"$o" && sed -i "s/ABC-12 path/ABC-12 (the login timeout bug) path/; s/GHI-56 job/GHI-56 (the nightly reminder job) job/" "$GD/reports/terms.md" && [ "$("$GS" check-report "$GD/reports/terms.md" 2>/dev/null)" = ok ]'
rdcheck "gate: an unexplained issue key or label is refused; one explained in place passes" 'o="$(says "$GS" note tdemo coordinator info "${N1/4 of 4 cases pass/the TRX flow and ABC-12 pass}")"; grep -q "Unexplained terms: .*ABC-12" <<<"$o" && grep -q TRX <<<"$o" && [ ! -f "$GD/inbox.jsonl" ] && [ "$("$GS" note tdemo coordinator info "${N1/4 of 4 cases pass/ABC-12 (the login timeout bug) passes too}")" = ok ] && : >"$GD/inbox.jsonl" && rm "$GD/inbox.jsonl"'
echo '{"unknown_terms": ["work list"], "stands_alone": false, "missing": "which task the result is about"}' >"$T/check.out"
export CLAUDE_GROUP_CHECK_MODE=refuse
check "model check: unknown terms and missing context are refused, named; the model runs as haiku with no tools" 'o="$(says "$GS" note tdemo coordinator info "$N1")"; grep -q "would not know: work list" <<<"$o" && grep -q "Missing: which task the result is about" <<<"$o" && [ ! -f "$GD/inbox.jsonl" ] && grep -qx haiku "$T/check.args" && grep -A1 -x -- "--tools" "$T/check.args" | sed -n 2p | grep -qx "" && grep -q "only this note" "$T/check.args"'
rm "$T/check.out"; echo 3 >"$T/check.sleep"
check "model check: a slow or failed check lets the note through and logs it as not checked" '[ "$(CLAUDE_GROUP_CHECK_TIMEOUT=1 "$GS" note tdemo coordinator info "$N1")" = ok ] && grep -q "not checked" "$GD/notes/model-check.log" && : >"$GD/inbox.jsonl" && rm "$GD/inbox.jsonl"'
rm "$T/check.sleep"; unset CLAUDE_GROUP_CHECK_MODE
check "model check: it is skipped when the fixed checks already refuse (no spend on a refused note)" 'rm -f "$T/check.args"; says "$GS" note tdemo coordinator info "Done." >/dev/null; [ ! -f "$T/check.args" ]'
check "gate: three bullets of one shape (X: Y) are refused with a table asked for" 'says "$GS" note tdemo coordinator info "${N1/- The fix is tested: 4 of 4 cases pass./- Email: fixed
- Text: fixed
- Push: fixed}" | grep -q "Put them in a small table" && [ ! -f "$GD/inbox.jsonl" ]'
check "title: one plain task name is saved for the talk app; a long one is refused" '[ "$("$GS" title tdemo "Job links in reminder emails")" = ok ] && [ "$(jq -r .task_title "$GD/group.json")" = "Job links in reminder emails" ] && says "$GS" title tdemo "$(printf "word %.0s" $(seq 11))" | grep -q "10 words"'
check "gate: an info note asking a question must use the question form" 'says "$GS" note tdemo coordinator info "${N1/pass./pass. Shall I merge?}" | grep -q "under .What I need from you:"'
check "gate: every refusal is logged for the coordinator's record, with its problems" '[ "$(wc -l <"$GD/notes/refused.jsonl")" -ge 7 ] && jq -e "select(.problems | length > 1)" "$GD/notes/refused.jsonl" >/dev/null'
check "good notes of each kind are accepted and saved as one line each" '[ "$("$GS" note tdemo tester info "$N1" reports/point-1-build.md)" = ok ] && [ "$("$GS" note tdemo coordinator question "$NQ")" = ok ] && [ "$("$GS" note tdemo coordinator approve "$NA")" = ok ] && [ "$(jq -s -c "map(.kind)" "$GD/inbox.jsonl")" = "[\"info\",\"question\",\"approve\"]" ] && [ "$(jq -s -r ".[0] | .from, .report" "$GD/inbox.jsonl" | paste -sd,)" = "tester,$GD/reports/point-1-build.md" ]'
check "a note naming a report that does not exist is refused" 'says "$GS" note tdemo tester info "$N1" reports/nothing.md | grep -q "not found"'
o="$("$GS" inbox-new tdemo)"
check "inbox-new prints the three unseen notes, readably" '[ "$(grep -c "^- " <<<"$o")" = 3 ] && grep -q "^- Decision needed, from the coordinator, " <<<"$o" && grep -q "Full report: $GD/reports/point-1-build.md" <<<"$o"'
check "a second inbox-new prints nothing; a later note is printed alone" '[ -z "$("$GS" inbox-new tdemo)" ] && "$GS" note tdemo builder info "${N1/The fix is tested: 4 of 4 cases pass./The build is finished.}" >/dev/null && o2="$("$GS" inbox-new tdemo)" && [ "$(grep -c "^- " <<<"$o2")" = 1 ] && grep -q "build is finished" <<<"$o2" && [ -z "$("$GS" inbox-new tdemo)" ]'
mkfifo "$T/talk.in"; ( "$GS" talk tdemo <"$T/talk.in" >"$T/talk.out" 2>&1 & echo $! >"$T/talk.pid"; wait ) & exec 9>"$T/talk.in"
sleep 1; printf 'is this connected to ABC-9?\n\nyes, go ahead\n' >&9; sleep 1
"$GS" note tdemo coordinator info "${N1/The fix is tested: 4 of 4 cases pass./ABC-9 (the text message bug) is not connected.}" >/dev/null; sleep 3; exec 9>&-; sleep 1
check "talk: each typed line goes to the coordinator only, marked as the user's; empty lines are skipped" '[ "$(cut -f1 "$T/hc.sent" | sort -u)" = tdemo-coordinator ] && [ "$(cut -f2 "$T/hc.sent" | paste -sd"|")" = "[from the user] is this connected to ABC-9?|[from the user] yes, go ahead" ] && [ "$(grep -c "(sent to the coordinator)" "$T/talk.out")" = 2 ]'
check "talk: earlier notes print on start, a new note prints within seconds, each exactly once" '[ "$(grep -c "^── " "$T/talk.out")" = 5 ] && [ "$(grep -c "ABC-9 (the text message bug) is not connected" "$T/talk.out")" = 1 ] && grep -q "^── Decision needed, from the coordinator, " "$T/talk.out" && grep -q "^What I need from you:" "$T/talk.out" && grep -q "Which colour" "$T/talk.out" && grep -q "Question .*Why I ask .*Answer changes .*Default" "$T/talk.out"'
check "talk: notes print as markdown, with no raw marks left" '! grep -qE "\*\*|\|---|^- " "$T/talk.out" && grep -q "^ • The fix is tested" "$T/talk.out"'
check "talk: refused notes never print" '! grep -q "Done, see above" "$T/talk.out" && ! grep -q "word word" "$T/talk.out"'
check "inbox prints every note again" '[ "$("$GS" inbox tdemo --all | grep -c "^- ")" = 5 ]'
PL=$'**What I understood:** Reminder emails should name the booked technician.\n**Main issue or side work:** Main issue.\n**Side effects:** Text reminders change too.\n**Rules:** Local edits only after your yes.\n| What changes | Why | Side effect |\n|---|---|---|\n| The shared reminder code | It picks the wrong technician | Texts change |'
printf '%s\n' "${PL/\*\*Side effects:\*\* Text reminders change too./}" >"$GD/notes/plan-draft.md"
check "plan: a plan without its parts is refused, naming each, and nothing is shown" 'o="$(says "$GS" plan tdemo notes/plan-draft.md)"; grep -q "Side effects:" <<<"$o" && [ ! -f "$GD/plan.md" ] && says "$GS" plan tdemo | grep -q "no plan yet"'
printf '%s\n' "${PL/Main issue./ABC-77 is the main issue.}" >"$GD/notes/plan-draft.md"
rdcheck "plan: the note gate's readability checks apply (an unexplained key is refused)" 'says "$GS" plan tdemo notes/plan-draft.md | grep -q "Unexplained terms: .*ABC-77" && [ ! -f "$GD/plan.md" ]'
printf '%s\n' "$PL" >"$GD/notes/plan-draft.md"
check "plan: each publish is a new version, kept, and waits for the user's yes" '"$GS" plan tdemo notes/plan-draft.md | grep -q "version 1" && "$GS" plan tdemo notes/plan-draft.md | grep -q "version 2" && [ "$(head -1 "$GD/plan.md")" = "version: 2" ] && [ -f "$GD/plans/1.md" ] && ! "$GS" plan tdemo >/dev/null && says "$GS" plan tdemo | grep -q "version 2 waits"'
printf '{"version":1,"at":"2026-11-18T10:00:00Z","text":"yes"}\n' >"$GD/plan-approvals.jsonl"
check "plan: a yes to an older version does not agree the current one" '! "$GS" plan tdemo >/dev/null'
printf '{"version":2,"at":"2026-11-18T10:05:00Z","text":"go"}\n' >>"$GD/plan-approvals.jsonl"
check "plan: a yes to the current version agrees it, with the time and the user's words" '"$GS" plan tdemo | grep -qx "version 2 agreed: 2026-11-18T10:05:00Z \"go\""'
check "plan: a new version after the yes waits again" '"$GS" plan tdemo notes/plan-draft.md >/dev/null && ! "$GS" plan tdemo >/dev/null'
last() { tail -1 "$GD/inbox.jsonl" | jq -r "$1"; }
check "plan: publishing writes the question for the yes itself, from the plan's own table" '[ "$(last .by)" = script ] && [ "$(last .kind)" = question ] && last .text | grep -q "^| The shared reminder code | It picks the wrong technician | Texts change |$" && last .text | grep -q "Go with this plan?" && last .text | grep -q "^\*\*Job links in reminder emails: the plan changed and needs your yes again\*\*$"'
NW=$'**Job links in reminder emails: where it stands**\n**What happened:**\n- The plan waits for your yes.\n- The tester is idle until there is something to test.\n**Nothing needed**'
rdcheck "words: a note that says tester and plan gets their meaning under it; the plan by value (version, state, changes)" '[ "$("$GS" note tdemo coordinator info "$NW")" = ok ] && last .text | grep -q "^Words: plan = version 3, waiting for your yes; it changes: (1) The shared reminder code · tester = The session that tests code$"'
printf '{"version":3,"at":"2026-11-18T10:09:00Z","text":"yes"}\n' >>"$GD/plan-approvals.jsonl"
check "words: after the yes the same note says the plan is agreed, and when" '"$GS" note tdemo coordinator info "$NW" >/dev/null && last .text | grep -q "plan = version 3, agreed 18 Nov "'
check "words: a word the note explains in brackets is left alone" '"$GS" note tdemo coordinator info "${NW/The tester is idle/The tester (the session that tests) is idle}" >/dev/null && ! last .text | grep -q "tester = "'
export CLAUDE_GROUP_CHECK_MODE=refuse
echo '{"unknown_terms": ["the board", "brief", "zephyr path"], "stands_alone": true, "missing": ""}' >"$T/check.out"
NB=$'**Job links in reminder emails: written down**\n**What happened:**\n- The brief is written and the board shows it. The zephyr path is next.\n**Nothing needed**'
rdcheck "words: what the cold reader flags and a table explains goes under the note; only the rest is refused, with the bracket form" 'o="$(says "$GS" note tdemo coordinator info "$NB")"; grep -q "would not know: zephyr path\. Say what each is in brackets right after its first use" <<<"$o" && ! grep -q "board" <<<"$o"'
rdcheck "words: the bracket form is accepted on the next try, and the flagged team words are explained" '[ "$("$GS" note tdemo coordinator info "${NB/The zephyr path is next/The zephyr path (the new sign-in path) is next}")" = ok ] && last .text | grep -q "brief = The written instructions for the builder" && last .text | grep -q "board = The web page tracking one issue"'
unset CLAUDE_GROUP_CHECK_MODE
echo 2 >"$T/check.sleep"; n0="$(wc -l <"$GD/inbox.jsonl")"; t0=$(date +%s%N)
o="$("$GS" note tdemo coordinator info "$NB")"; ms=$(( ($(date +%s%N) - t0) / 1000000 ))
check "advise (default): a note the cold reader would flag is delivered at once, before the reading ends" 'sed -n 1p <<<"$o" | grep -qx ok && [ "$ms" -lt 1800 ] && [ "$(wc -l <"$GD/inbox.jsonl")" = $((n0 + 1)) ] && last .text | grep -q "zephyr path"'
rdcheck "advise: a one-word team noun led by a determiner is explained without any model (the brief, the board)" 'last .text | grep -q "brief = The written instructions for the builder" && last .text | grep -q "board = The web page tracking one issue" && ! "$GS" note tdemo coordinator info "${NB/The brief is written and the board shows it./In brief, all is written.}" >/dev/null || ! last .text | grep -q "brief = "'
sleep 3; rm "$T/check.sleep"
check "advise: what the reader found comes back with the writer's next note, once, and nothing is refused" 'o="$("$GS" note tdemo coordinator info "$N1")"; sed -n 1p <<<"$o" | grep -qx ok && grep -q "do not send it again" <<<"$o" && grep -q "would not know: zephyr path" <<<"$o"; sleep 1; rm -f "$GD/notes/advice-coordinator.txt"; [ "$("$GS" note tdemo coordinator info "$N1")" = ok ]'
rm "$T/check.out"; sleep 1; rm -f "$GD/notes/advice-coordinator.txt"
rdcheck "status: the note is built from the records: the plan by value and agreed, each session with its meaning, each server checked now" '[ "$("$GS" note tdemo coordinator status "the fix is being built")" = ok ] && [ "$(last .by)" = script ] && last .text | grep -q "^\*\*Job links in reminder emails: the fix is being built\*\*$" && last .text | grep -q "^| Session | Doing | Plan row | Progress |$" && last .text | grep -q "^| The plan | ✅ agreed 18 Nov .*(1) The shared reminder code | — | — |$" && last .text | grep -q "^| Builder | ⏸ idle" && last .text | grep -q "^| Tester | ⏸ idle" && last .text | grep -q "copy of the web app | ⏹ not running | — | — |$" && last .text | grep -q "^\*\*Nothing needed\*\*$"'
check "status: a second plain line or more than 3 bullets is refused; no 15-word cap; only the coordinator writes one" 'says "$GS" note tdemo coordinator status $'"'"'the fix is being built\nand more'"'"' | grep -q "one line (what is going on" && says "$GS" note tdemo coordinator status $'"'"'the fix is being built\n- a\n- b\n- c\n- d'"'"' | grep -q "More than 3 bullets" && says "$GS" note tdemo tester status "x" | grep -q "the coordinator.s"'
printf '{"at":"2026-11-18T10:10:00Z","text":"is the tester idle?"}\n' >"$GD/talk-sent.jsonl"
check "re:N: a note that answers the user's message N carries their own words; the cold reader sees them and the task above the note" '[ "$(CLAUDE_GROUP_CHECK_MODE=refuse "$GS" note tdemo coordinator info "$NW" re:1)" = ok ] && [ "$(last .asked)" = "is the tester idle?" ] && [ "$(last .re)" = 1 ] && grep -q "^Task: Job links in reminder emails$" "$T/check.args" && grep -q "^You asked: \"is the tester idle?\"$" "$T/check.args" && "$GS" inbox tdemo | tail -8 | grep -q "You asked: \"is the tester idle?\""'
check "re:N: a number no user message has is refused; a report file still works beside it" 'says "$GS" note tdemo coordinator info "$NW" re:9 | grep -q "no user message 9" && [ "$(CLAUDE_GROUP_CHECK_MODE=refuse "$GS" note tdemo coordinator info "$NW" reports/point-1-build.md re:1)" = ok ] && [ "$(last .report)" = "$GD/reports/point-1-build.md" ] && [ "$(last .re)" = 1 ]'
rm "$GD/talk-sent.jsonl"
NL="${NQ/The job link button has no colour yet./The job link button has no colour yet. $(printf 'word %.0s' $(seq 61))}"
check "gate: the limit counts the writer's words, not the form's fixed labels (a question 9 over by the old count passes)" '[ "$(sed -E "s/\*\*//g; s/\|/ /g; s/(^|[[:space:]])[-:]{3,}([[:space:]]|$)/ /g; s/^- //" <<<"$NL" | wc -w)" -gt 100 ] && [ "$("$GS" note tdemo coordinator question "$NL")" = ok ]'
V="$HOME/.local/share/claude-group/venv/bin/python"; PY_T="${CLAUDE_GROUP_PYTHON:-$( [ -x "$V" ] && echo "$V" || echo python3)}"
if "$PY_T" -c 'import textual' 2>/dev/null; then
  check "talk app (Textual, headless): starts with no plan, shows plan and notes, records yes ($PY_T)" '"$PY_T" "$HERE/test_talk.py" >"$T/talk-app.log" 2>&1 || { grep -v "^✅" "$T/talk-app.log"; exit 1; }'
else echo "➖ skipped (no Textual for $PY_T here; group.sh talk then runs its plain line loop): talk app (Textual, headless)"; skipped=$((skipped + 1)); fi

free() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
mkdir -p "$T/duo/b" "$T/duo/t" "$T/spaces/duo-1"
PB="$(free)"; PT="$(free)"; echo "$PB" >"$T/duo/b/port"; echo "$PT" >"$T/duo/t/port"
cat >"$T/apps/duo.conf" <<'EOF'
ROOT_DIR=/nonexistent
START='p=$(cat {folder}/port); python3 -m http.server "$p" --bind 127.0.0.1 >/dev/null 2>&1 & echo $! >{folder}/api.pid; for i in $(seq 50); do curl -s -o /dev/null -m 1 "http://127.0.0.1:$p" && break; sleep 0.1; done'
STOP='kill "$(cat {folder}/api.pid)" 2>/dev/null; true'
STATUS='curl -s -o /dev/null -m 1 "http://127.0.0.1:$(cat {folder}/port)" && echo api up || echo api down'
URLS='p=$(cat {folder}/port); echo "api http://127.0.0.1:$p"; echo "worker http://127.0.0.1:$((p + 1))"'
EOF
jq -n --arg b "$T/duo/b" --arg t "$T/duo/t" --arg c "$T/apps/duo.conf" '{app_conf: $c, cwd: {builder: $b, tester: $t, coordinator: $b}, sessions: {}}' >"$T/spaces/duo-1/group.json"
SV="$T/spaces/duo-1/services.json"
( . "$HERE/app.sh"; app_load "$T/apps/duo.conf" && app_do start "$T/duo/b" ) >/dev/null
trap 'kill "$(cat "$T/duo/b/api.pid" 2>/dev/null)" 2>/dev/null; rm -rf "$T"' EXIT
"$GS" servers duo-1 tester status >/dev/null
check "1 one record: every servers start or status writes role, service, port and process id for each service the application defines" '[ "$(jq -c "[.[] | [.role, .service, .port]]" "$SV")" = "[[\"builder\",\"api\",$PB],[\"builder\",\"worker\",$((PB + 1))],[\"tester\",\"api\",$PT],[\"tester\",\"worker\",$((PT + 1))]]" ] && [ "$(jq ".[0].pid" "$SV")" = "$(cat "$T/duo/b/api.pid")" ] && [ "$(jq ".[1].pid" "$SV")" = null ]'
check "1 the record has both copies: the tester never shows the builder's port" '[ "$(jq -r "[.[] | select(.role == \"tester\") | .port] | map(tostring) | join(\",\")" "$SV")" = "$PT,$((PT + 1))" ]'
check "2 every role's prompt carries the one definition of what needs a yes" '[ "$(grep -l "^## What needs the user.s yes" "$GD/prompts/"{coordinator,builder,tester}.md 2>/dev/null | wc -l)" = 3 ] || [ "$(grep -l "Starting, stopping or restarting your own local servers" "$HERE/../roles/approvals.md" | wc -l)" = 1 ]'
RP="$(sed 's/A commit, a push or a post each needs its own yes./Start the local servers only after your yes./' "$T/plan-ok.md" 2>/dev/null)"
check "2 the plan gate refuses a plan that holds starting servers or local tests behind a yes" 'printf "%s\n" "**What I understood:** x" "**Main issue or side work:** Main issue." "**Side effects:** None." "**Rules:** Run the tests only after your approval." "| What changes | Why | Side effect |" "|---|---|---|" "| a | b | c |" >"$T/p-bad.md"; says "$GS" plan tdemo "$T/p-bad.md" | grep -q "routine action behind a yes" && sed -i "s/Run the tests only after your approval./Local edits only after your yes./" "$T/p-bad.md" && ! says "$GS" plan tdemo "$T/p-bad.md" | grep -q "routine action"'
check "3 builder and tester forward each finished reply to the coordinator; the coordinator has no such hook" 'perm builder | jq -e ".hooks.Stop[0].hooks[0].command | endswith(\"forward-reply.sh tdemo builder\")" >/dev/null && perm tester | jq -e ".hooks.Stop[0].hooks[0].command | endswith(\"forward-reply.sh tdemo tester\")" >/dev/null && perm coordinator | jq -e ".hooks.Stop == null" >/dev/null'
printf '%s\n' '{"type":"user","message":{"content":"x"}}' "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"UP at localhost:$PT.\\n$(printf 'long %.0s' $(seq 300))\"}]}}" >"$T/transcript.jsonl"
: >"$HC_STATE.sent"
jq -nc --arg t "$T/transcript.jsonl" '{transcript_path: $t, stop_hook_active: false}' | "$HERE/forward-reply.sh" tdemo tester
jq -nc --arg t "$T/transcript.jsonl" '{transcript_path: $t, stop_hook_active: true}' | "$HERE/forward-reply.sh" tdemo tester
check "3 the hook sends the reply, trimmed, to the coordinator only, once (not again inside its own stop)" '[ "$(wc -l <"$HC_STATE.sent")" = 1 ] && [ "$(cut -f1 "$HC_STATE.sent")" = tdemo-coordinator ] && grep -q "\[from the tester, end of its turn\] UP at localhost:$PT. long" "$HC_STATE.sent" && [ "$(cut -f2 "$HC_STATE.sent" | wc -c)" -lt 800 ]'
printf ' Bash command\n   npm test\n Do you want to proceed?\n \xe2\x9d\xaf 1. Yes\n   2. No\n' >"$HC_STATE.screen.tdemo-coordinator"; : >"$HC_STATE.sent"
jq -nc '{last_assistant_message: "Built point 2.", stop_hook_active: false}' | FORWARD_WAIT=0 FORWARD_TRIES=2 "$HERE/forward-reply.sh" tdemo builder; fs1="$(wc -l <"$HC_STATE.sent")"
rm "$HC_STATE.screen.tdemo-coordinator"; jq -nc '{last_assistant_message: "Tested point 2.", stop_hook_active: false}' | "$HERE/forward-reply.sh" tdemo tester
check "3 while a question waits in the coordinator's terminal nothing is typed into it: the reply is kept, and goes first once the question is gone" '[ "$fs1" = 0 ] && [ "$(cut -f2 "$HC_STATE.sent" | paste -sd"|")" = "[from the builder, end of its turn] Built point 2.|[from the tester, end of its turn] Tested point 2." ] && [ ! -e "$T/spaces/tdemo/notes/forwards-held.txt" ]'
NU=$'**Reminder emails: the test copy is ready**\n**What happened:**\n- The api is up at http://127.0.0.1:PORT for testing.\n**Nothing needed**'
check "4 a note that says a service is up must name its address; an address that answers passes" 'says "$GS" note tdemo tester info "${NU/ at http:\/\/127.0.0.1:PORT/}" | grep -q "names no address" && [ "$("$GS" note tdemo tester info "${NU/PORT/$PB}")" = ok ]'
check "4 a claimed address that does not answer is refused" 'says "$GS" note tdemo tester info "${NU/PORT/$((PB + 1))}" | grep -q "does not answer"'
check "5 server commands are pre-allowed for builder and tester: servers commands and the application's own START, STOP, STATUS" 'for r in builder tester; do a="$(perm $r | jq -c .permissions.allow)"; grep -qF "group.sh servers*" <<<"$a" && grep -qF "claude-group servers*" <<<"$a" && grep -qF "Bash(echo started >*)" <<<"$a" && grep -qF "Bash(echo stopped*)" <<<"$a" || exit 1; done'
check "5 the deny rules stay: no commits, pushes or sends to the user's terminal" 'for r in builder tester; do d="$(perm $r | jq -c .permissions.deny)"; grep -qF "git push" <<<"$d" && grep -qF "tdemo-conversation" <<<"$d" || exit 1; done'
( . "$HERE/app.sh"; app_load "$T/apps/duo.conf" && app_do stop "$T/duo/b" ) >/dev/null
check "1 a stop updates the record: the services stay listed, with no process" '[ "$(jq "[.[] | select(.role == \"builder\") | .pid] | unique" -c "$SV")" = "[null]" ] && [ "$(jq length "$SV")" = 4 ]'
sid="$(jq -r .sessions.builder "$GD/group.json")"; mkdir -p "$T/projects/p"; : >"$T/projects/p/$sid.jsonl"
"$GS" restart tdemo builder >/dev/null
check "a resumed session keeps its history and gets no model or effort" 'grep -q -- "--resume $sid " "$T/hc.args.tdemo-builder" && ! grep -qE -- "--model|--effort|--session-id" "$T/hc.args.tdemo-builder"'
CLAUDE_GROUP_MODEL_TESTER=haiku CLAUDE_GROUP_EFFORT_TESTER=high "$GS" restart tdemo tester >/dev/null
check "CLAUDE_GROUP_MODEL_<ROLE> and CLAUDE_GROUP_EFFORT_<ROLE> change a new session" 'grep -q -- "--model haiku --effort high " "$T/hc.args.tdemo-tester"'
CLAUDECODE=1 CLAUDE_CODE_CHILD_SESSION=1 ANTHROPIC_BASE_URL=http://parent "$GS" restart tdemo tester >/dev/null; cp "$T/hc.vars.tdemo-tester" "$T/vars.child"
env -u CLAUDECODE ANTHROPIC_BASE_URL=http://mine "$GS" restart tdemo tester >/dev/null
check "started from inside a Claude Code session, a session gets none of its markers nor its API address; the user's own address stays" '[ -s "$T/vars.child" ] && ! grep -qE "^(CLAUDECODE|CLAUDE_CODE_CHILD_SESSION|ANTHROPIC_BASE_URL)=" "$T/vars.child" && grep -qx "ANTHROPIC_BASE_URL=http://mine" "$T/hc.vars.tdemo-tester"'
cp "$CLAUDE_GROUP_CONFIG" "$T/config.sc"; "$GS" restart tdemo builder >/dev/null; cp "$T/hc.args.tdemo-builder" "$T/args.claude"
NP="$(tr : '\n' <<<"$PATH" | while read -r d; do [ -x "$d/ccs" ] || echo "$d"; done | paste -sd:)"
check "session command: by default a session starts with claude" 'grep -q -- "--cwd [^ ]* claude --name builder-tdemo" "$T/args.claude"'
printf '#!/bin/sh\n[ "$1 $2" = "env claude" ] && printf "export ANTHROPIC_BASE_URL=\\"http://127.0.0.1:8317\\"\\nexport ANTHROPIC_AUTH_TOKEN=\\"made-up-key\\"\\nexport EVIL\\$(x)=1\\n"\n' >"$T/path/ccs"; chmod +x "$T/path/ccs"; jq '.session_command = "ccs claude"' "$T/config.sc" >"$CLAUDE_GROUP_CONFIG"
"$GS" restart tdemo builder >/dev/null; rm "$T/path/ccs"
check "session command: ccs claude chosen, the session starts as plain claude with the very same arguments (its settings intact), and ccs's proxy address and key reach it only through its environment, never a command line" 'cmp -s "$T/hc.args.tdemo-builder" "$T/args.claude" && grep -qx "ANTHROPIC_BASE_URL=http://127.0.0.1:8317" "$T/hc.vars.tdemo-builder" && grep -qx "ANTHROPIC_AUTH_TOKEN=made-up-key" "$T/hc.vars.tdemo-builder" && ! grep -q "made-up-key" "$T/hc.args.tdemo-builder" && ! grep -q "^EVIL" "$T/hc.vars.tdemo-builder"'
for v in v9.1.0 v26.5.0; do mkdir -p "$T/nvm/.nvm/versions/node/$v/bin"; printf '#!/bin/sh\necho export ANTHROPIC_BASE_URL=http://nvm-%s\n' "$([ $v = v26.5.0 ] && echo newest || echo old)" | tee "$T/nvm/.nvm/versions/node/$v/bin/ccs" >"$T/nvm/.nvm/versions/node/$v/bin/node"; chmod +x "$T/nvm/.nvm/versions/node/$v/bin/"*; done
check "session command: ccs not on PATH (the desktop icon), the newest ~/.nvm one gives the proxy values" 'HOME="$T/nvm" PATH="$NP" "$GS" restart tdemo builder >/dev/null && grep -qx "ANTHROPIC_BASE_URL=http://nvm-newest" "$T/hc.vars.tdemo-builder" && cmp -s "$T/hc.args.tdemo-builder" "$T/args.claude"'
cp "$T/hc.args.tdemo-builder" "$T/args.sc"
check "session command: ccs claude chosen but ccs found nowhere, nothing starts and one line names the setting" '! HOME="$T/empty" PATH="$NP" "$GS" restart tdemo builder >/dev/null 2>"$T/sc1.log" && [ "$(wc -l <"$T/sc1.log")" = 1 ] && grep -q "\"Sessions start with\" (Settings, Tasks) is ccs claude" "$T/sc1.log" && cmp -s "$T/args.sc" "$T/hc.args.tdemo-builder"'
jq '.session_command = "rm -rf ~"' "$T/config.sc" >"$CLAUDE_GROUP_CONFIG"
check "session command: any other value is refused, in one line naming the setting, and nothing starts" '! "$GS" restart tdemo builder >/dev/null 2>"$T/sc2.log" && [ "$(wc -l <"$T/sc2.log")" = 1 ] && grep -q "(Sessions start with) is claude or ccs claude" "$T/sc2.log" && cmp -s "$T/args.sc" "$T/hc.args.tdemo-builder"'
cp "$T/config.sc" "$CLAUDE_GROUP_CONFIG"; "$GS" restart tdemo builder >/dev/null
cgcheck "attach without a role opens the conversation session" '[ "$("$CG" attach tdemo </dev/null)" = "attached tdemo-conversation" ]'
jq 'del(.sessions.conversation, .cwd.conversation)' "$GD/group.json" >"$GD/g.tmp" && mv "$GD/g.tmp" "$GD/group.json"; rm -f "$T/hc/tdemo-conversation"
cgcheck "in an older group, attach without a role opens the coordinator" '[ "$("$CG" attach tdemo </dev/null)" = "attached tdemo-coordinator" ]'
"$CG" resume tdemo >"$T/resume.log" 2>&1
cgcheck "resume gives an older group a talk terminal, in the builder folder" '[ -n "$(jq -r ".sessions.conversation // empty" "$GD/group.json")" ] && [ "$(jq -r .cwd.conversation "$GD/group.json")" = "$T/root/worktree/tdemo" ] && [ -f "$T/hc/tdemo-conversation" ] && grep -q "group.sh talk tdemo" "$T/hc.args.tdemo-conversation"'
jq 'del(.plan, .done)' "$GD/group.json" >"$GD/g.tmp" && mv "$GD/g.tmp" "$GD/group.json"
printf 'y\ny\n' | script -qec "'$CG' rm tdemo" /dev/null >"$T/rm.log" 2>&1
cgcheck "rm runs STOP, removes worktrees, branches, folders and sessions" 'grep -qx "stopped tdemo" "$T/stops.log" && grep -qx "stopped tdemo-test" "$T/stops.log" && grep -q "removed worktree" "$T/rm.log" && [ ! -d "$T/root/worktree/tdemo" ] && [ ! -d "$T/root/worktree/tdemo-test" ] && [ -z "$(git -C "$T/root/api" branch --list tdemo)" ] && ! ls "$T/hc" | grep -q "^tdemo-"'
cgcheck "rm deleted the group folder after the yes" '[ ! -d "$T/spaces/tdemo" ]'

W="$T/work/My Repo"; mkdir -p "$W"; A1="$T/hc.args.ai-plier-my-repo-1"; GA="$T/spaces/ai-plier-my-repo-1"
"$GS" solo ai-plier-my-repo-1 "$W" >/dev/null
check "the solo group: role card solo (plus coding discipline), one role, the folder for every copy" '[ "$(jq -c "[.card, .roles]" "$GA/group.json")" = "[\"solo\",[\"coordinator\"]]" ] && [ "$(jq -r .cwd.builder "$GA/group.json")" = "$W" ] && head -1 "$GA/prompts/coordinator.md" | grep -q "solo" && grep -q "What needs the user" "$GA/prompts/coordinator.md"'
check "the solo session may edit its folder; a coordinator in a full group may not" 'grep -qF "Edit(/$W/**)" "$A1-coordinator" && [ -f "$T/hc.args.tdemo-coordinator" ] && ! grep -qF "Edit(/$T/root/worktree/tdemo/**)" "$T/hc.args.tdemo-coordinator"'
check "every session reaches its group folder through its settings, never --add-dir (a trust prompt)" '! grep -q -- "--add-dir" "$A1-coordinator" "$T/hc.args.tdemo-coordinator" && grep -qF "\"additionalDirectories\":[\"$GA\"]" "$A1-coordinator"'
check "the solo session's first message names its working folder" 'grep -q "Working folder: $W" "$A1-coordinator"'
SL="${AI_SLOTH_BIN:-$HERE/../../desktop/ai_sloth}"; export AI_SLOTH_NO_WINDOW=1
WS="$T/work/pla-2154-fix"; WS2="$T/work/second"; mkdir -p "$WS/api" "$WS2"; SG="$T/spaces/sloth-pla-2154-fix"
( cd "$WS" && "$SL" start >"$T/sl1.log" )
check "ai_sloth start: only the chat session runs, in the folder you are in, named after it; no talk terminal, no always-on builder or tester" 'grep -q "started pla-2154-fix in $WS: coordinator (preset zuper)" "$T/sl1.log" && [ "$(cat "$T/hc/sloth-pla-2154-fix-coordinator")" = "$WS" ] && [ "$(ls "$T/hc" | grep -c "^sloth-pla-2154-fix-")" = 1 ] && [ "$(jq -c "[.roles, (.sessions | keys), .agents.tester.role]" "$SG/group.json")" = "[[\"coordinator\"],[\"conversation\",\"coordinator\"],\"tester\"]" ]'
kinds_up() { local g="$T/spaces/$1" r
  for r in $(jq -r '.agents // {} | to_entries[] | select(.value.role == "builder" or .value.role == "tester") | .key' "$g/group.json"); do
    jq --arg r "$r" --arg s "$(uuidgen)" '.roles += [$r] | .sessions[$r] = $s' "$g/group.json" >"$g/group.tmp" && mv "$g/group.tmp" "$g/group.json"
    "$GS" restart "$1" "$r" >/dev/null
  done; }
kinds_up sloth-pla-2154-fix
check "ai_sloth: one shared folder (the tester has no copy) and nothing made beside it" '[ "$(jq -c "[.front, .roles, (.cwd.builder == .cwd.tester)]" "$SG/group.json")" = "[\"ai_sloth\",[\"coordinator\",\"builder\",\"tester\"],true]" ] && [ "$(ls "$T/work/pla-2154-fix")" = api ] && [ ! -e "$T/work/pla-2154-fix-test" ]'
check "every ai_sloth session's instructions open with the fixed environment part: its role, its folder, the notepad tools, loading secrets and that they survive restarts" 'for r in coordinator builder tester; do f="$SG/prompts/$r.md"; [ "$(head -1 "$f")" = "## Your environment (set by ai_sloth; settings and presets do not change this part)" ] && grep -q "You are the session named $r (role card: $r) of an ai_sloth task" "$f" && grep -q "mcp__notepad__use_secret" "$f" && grep -q "mcp__notepad__open_terminal" "$f" && grep -q "mcp__notepad__write" "$f" && grep -q "stay saved through every restart" "$f" && grep -q "Nothing outside the task.s folders, the group folder and the temp folder is changed" "$f" && grep -q "Never breach this" "$f" && grep -qF -- "--mermaid <file>" "$f" || { echo "$r"; exit 1; }; done; ! grep -q "Your environment" "$T/spaces/tdemo/prompts/builder.md"'
check "ai_sloth sessions are told to use the task's secrets with use_secret, never by loading them, and nothing of claude-group's token vault" 'grep -q "mcp__notepad__use_secret" "$SG/prompts/builder.md" && ! grep -qF "source $SG/secrets.sh" "$SG/prompts/builder.md" && ! grep -q "claude-group env-pull" "$T/hc.args.sloth-pla-2154-fix-builder" && grep -q "ai_sloth secrets pla-2154-fix" "$SG/prompts/tester.md" && ! grep -q "claude-group env-pull" "$SG/prompts/builder.md" && grep -q "ai_sloth start \[id\] \[folder\]" "$SG/prompts/coordinator.md" && [ -L "$SG/secrets.sh" ] && grep -q "credentials" "$SG/secrets.sh"'
check "the window guide is in every ai_sloth session's instructions once, with its task, role and folder filled in" 'for r in coordinator builder tester; do f="$SG/prompts/$r.md"; [ "$(grep -c "^## The ai_sloth window (every role)$" "$f")" = 1 ] && grep -qx "| Task | $(basename "$SG") |" "$f" && grep -qx "| You | $r |" "$f" && ! grep -q "{folder}" "$f" || exit 1; done'
check "group.sh snapshot copies nothing when builder and tester share the folder" '"$HERE/group.sh" snapshot sloth-pla-2154-fix | grep -q "nothing to copy"'
n1="$(ls "$T/hc" | grep -c '^sloth-')"; ( cd "$WS" && "$SL" . >"$T/sl2.log" ); "$SL" "$WS" >"$T/sl3.log"
check "ai_sloth . and ai_sloth <folder> open the task already running there; nothing is started twice" 'grep -q "opening pla-2154-fix, already running in $WS" "$T/sl2.log" && grep -q "opening pla-2154-fix" "$T/sl3.log" && [ "$(ls "$T/hc" | grep -c "^sloth-")" = "$n1" ]'
"$SL" start pla-9 "$WS2" >"$T/sl4.log"; kinds_up sloth-pla-9
check "ai_sloth start <id> <folder>: any id names the task" 'grep -q "started pla-9 in $WS2" "$T/sl4.log" && [ "$(cat "$T/hc/sloth-pla-9-tester")" = "$WS2" ]'
check "ai_sloth refuses an id already used for another folder, an id of more than 60 characters, and a mistyped command; none starts anything" '! "$SL" start pla-9 "$WS" 2>"$T/sl5.log" && grep -q "already a task, for the folder $WS2" "$T/sl5.log" && ! "$SL" start an-id-that-is-far-too-long-to-be-anybodys-idea-of-a-short-name-x "$WS2" 2>/dev/null && ! "$SL" staus 2>"$T/sl6.log" && grep -q "unknown command" "$T/sl6.log" && [ "$(ls "$T/spaces" | grep -c "^sloth-")" = 2 ]'
mkdir -p "$T/work/long"; "$SL" start a-long-id-for-one-task "$T/work/long" >"$T/sl-long.log" 2>&1 || true; LG="$(ls -d "$T/spaces"/sloth-a-long-id-* 2>/dev/null | head -1)"
check "a long id works: the task keeps the id you chose, is found by it, and only its inside name is shortened" '[ -n "$LG" ] && n="$(basename "$LG")" && [ "${#n}" -le 20 ] && [ "$(jq -r .name "$LG/group.json")" = a-long-id-for-one-task ] && grep -q "started a-long-id-for-one-task in" "$T/sl-long.log" && st="$("$SL" status a-long-id-for-one-task)" && grep -q "Task *a-long-id-for-one-task" <<<"$st" && grep -q "Folder *$T/work/long" <<<"$st" && grep -q "^a-long-id-for-one-task " <<<"$("$SL" ls)"'
[ -z "$LG" ] || { "$SL" stop a-long-id-for-one-task >/dev/null 2>&1 || true; rm -rf -- "$LG"; }
check "ai_sloth ls and status show each session and the folder" 'l="$("$SL" ls)"; grep -q "^pla-2154-fix  *idle  *idle  *idle  *$WS" <<<"$l" && grep -q "^pla-9 " <<<"$l" && ( cd "$WS2" && "$SL" status ) | grep -q "^tester  *tester  *sonnet  *medium  *idle  *[0-9a-f-]\{36\}"'
( cd "$WS" && "$SL" stop >/dev/null )
check "ai_sloth stop (no id: the task of this folder) stops its three sessions and only those" '! ls "$T/hc" | grep -q "^sloth-pla-2154-fix-" && [ -f "$T/hc/sloth-pla-9-builder" ] && l="$("$SL" ls)" && grep -q "^pla-2154-fix  *stopped  *stopped  *stopped" <<<"$l"'
"$SL" start "$WS" >"$T/sl7.log"
check "ai_sloth start on a stopped task resumes its sessions with their own session ids" 'grep -q "resumed pla-2154-fix" "$T/sl7.log" && for r in coordinator builder tester; do grep -q "$(jq -r ".sessions.$r" "$SG/group.json")" "$T/hc.args.sloth-pla-2154-fix-$r" || exit 1; done'
NO_CLAUDE="$(tr : '\n' <<<"$PATH" | while read -r d; do [ -x "$d/claude" ] || echo "$d"; done | paste -sd:)"
check "a machine without Claude Code is told so in one plain line, and no task is left behind" 'mkdir -p "$T/work/no-claude" && ! PATH="$NO_CLAUDE" "$SL" start no-claude "$T/work/no-claude" --medium 2>"$T/nc.log" && [ "$(wc -l <"$T/nc.log")" = 1 ] && grep -q "Claude Code (the claude program) is not installed here.*https://claude.com/claude-code, log in once" "$T/nc.log" && [ ! -e "$T/spaces/sloth-no-claude" ] && ! ls "$T/hc" | grep -q "^sloth-no-claude"'
SI=sloth-pla-2154-fix; G9="$T/spaces/sloth-pla-9"; rm -f "$T/check.out" "$T/check.sleep"
after_env() { awk 'NR==1 && /^## Your environment/ {s=1} s { if (/^$/ && ++b==2) s=0; next } 1' "$1"; }
gate() { python3 "$HERE/cards.py" gate "${2:-$SG}" "${3:-$SI}" "$HERE/group.sh" <<<"$1" | jq -r '.hookSpecificOutput.permissionDecisionReason // empty'; }
sh_call() { jq -nc --arg c "$1" --arg d "${2:-$WS}" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}'; }
answer() { jq -c --arg ch "$2" '{id, version, hash, kind, choice: $ch, text: "", at: "2026-11-19T00:00:00Z", by: "window"}' "$1" >>"$(dirname "$(dirname "$1")")/card-answers.jsonl"; }
card_id() { grep -o 'card c[0-9]* version' <<<"$1" | head -1 | cut -d' ' -f2; }
check "cards: an ai_sloth session starts with the guard, may not commit by hand, and is told how cards work; a claude-group session has none of it" 'a="$T/hc.args.$SI-coordinator"; grep -q "cards.py gate $SG $SI" "$a" && grep -q "Bash(git commit\*)" <<<"$(grep -o "\"deny\":\[[^]]*\]" "$a")" && grep -q "^## Approval cards" "$SG/prompts/coordinator.md" && ! grep -q "cards.py gate" "$T/hc.args.tdemo-coordinator" && ! grep -q "Approval cards" "$T/spaces/tdemo/prompts/coordinator.md"'
check "tokens: an ai_sloth coordinator keeps the board tools but not page comments, and is told: one page, the progress board; a claude-group coordinator keeps all three tools" 'a="$T/hc.args.$SI-coordinator"; al="$(grep -o "\"allow\":\[[^]]*\]" "$a")"; [ "$(jq -c "[.models.coordinator.model, .models.coordinator.effort]" "$SG/group.json")" = "[\"opus\",\"high\"]" ] && grep -q "\"ArtifactComments\"" <<<"$(grep -o "\"deny\":\[[^]]*\]" "$a")" && grep -q "\"Artifact\"" <<<"$al" && grep -q "\"ArtifactData\"" <<<"$al" && ! grep -q "\"ArtifactComments\"" <<<"$al" && grep -q "One web page only: the progress board" "$SG/prompts/coordinator.md" && grep -q "No Plan page, no Things done page and no Scratchpad" "$SG/prompts/coordinator.md" && grep -q "\"ArtifactComments\"" <<<"$(grep -o "\"allow\":\[[^]]*\]" "$T/hc.args.tdemo-coordinator")"'
check "board: in an ai_sloth task the Linear comment with the board link is not posted by the script; the coordinator is told to use a card" '! "$GS" board-comment "$SI" 2>"$T/bc.err" && grep -q "needs the user.s Approve on a card" "$T/bc.err" && grep -q "one approval card of kind linear-comment" "$SG/prompts/coordinator.md"'
mkdir -p "$T/projects/x"; : >"$T/projects/x/$(jq -r .sessions.tester "$SG/group.json").jsonl"
CLAUDE_GROUP_PROJECTS="$T/projects" PROJECTS="$T/projects" CLAUDE_GROUP_MODEL_TESTER=haiku "$GS" restart "$SI" tester >/dev/null 2>&1 || true
check "model switch: a restart with a chosen model passes it to a session that has history, and records it" 'a="$T/hc.args.$SI-tester"; if grep -q -- "--resume" "$a"; then grep -q -- "--model haiku" "$a" && [ "$(jq -r .models.tester.model "$SG/group.json")" = haiku ]; else echo "the test could not make a session with history"; exit 1; fi'
rm -rf "$T/projects/x"
check "tokens: in an ai_sloth task the Plan page and Things done checks ask for no page" '"$GS" plan-shown "$SI" 1 | grep -q "^ok" && "$GS" checked "$SI" 1 | grep -q "^ok"'
mcp() { printf '%s\n' "$@" | SHARED_SPACE_ROOT="$T/spaces" python3 "$HERE/notepad_mcp.py" "$GS" "$SI" builder; }
m1="$(mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' '{"jsonrpc":"2.0","method":"notifications/initialized"}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"write","arguments":{"title":"Build report","text":"# Build\nAll six cases pass."}}}')"
pid9="$(sed -n 3p <<<"$m1" | jq -r '.result.content[0].text' | grep -o 'n[0-9]*$')"
m2="$(mcp "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"edit\",\"arguments\":{\"id\":\"$pid9\",\"text\":\"# Build\\nSeven cases pass.\"}}}" '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read","arguments":{}}}' '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"edit","arguments":{"id":"n999","text":"x"}}}')"
check "notepad tools: a session gets them at start, with leave to use them; they list the notepad and review-comment tools (the global notepads read-only), write an entry, change it and read it back; a wrong id is an error in words" 'a="$T/hc.args.$SI-builder"; grep -q -- "--mcp-config $SG/prompts/mcp-builder.json --permission-mode" "$a" && grep -q "\"mcp__notepad\"" <<<"$(grep -o "\"allow\":\[[^]]*\]" "$a")" && [ "$(jq -c ".mcpServers.notepad.args[1:]" "$SG/prompts/mcp-builder.json")" = "[\"$GS\",\"$SI\",\"builder\"]" ] && [ "$(sed -n 1p <<<"$m1" | jq -c "[.id, .result.protocolVersion, .result.serverInfo.name]")" = "[1,\"2025-06-18\",\"notepad\"]" ] && [ "$(sed -n 2p <<<"$m1" | jq -c "[.result.tools[].name]")" = "[\"read\",\"write\",\"edit\",\"guidelines\",\"add_note\",\"mark_note_done\",\"add_doc\",\"update_doc\",\"add_comment\",\"reply_to_comment\",\"delete_comment\",\"mark_resolved_by_ai\",\"progress_update\",\"progress_board\",\"set_reminder\",\"list_messages\",\"send_message\",\"say\",\"send_diagram\",\"ask_approval\",\"submit_review\",\"write_report\",\"read_comments\",\"run_lint\",\"lint_repo\",\"run_checks\",\"show_file\",\"stage_status\",\"list_secrets\",\"use_secret\",\"open_terminal\",\"close_terminal\",\"sign_stage\"]" ] && [ "$(wc -l <<<"$m1")" = 3 ] && [ "$(sed -n 1p <<<"$m2" | jq -r ".result.content[0].text")" = "changed $pid9 on the notepad" ] && sed -n 2p <<<"$m2" | jq -r ".result.content[0].text" | grep -q "Seven cases pass" && ! sed -n 2p <<<"$m2" | jq -r ".result.content[0].text" | grep -q "All six cases" && [ "$(sed -n 2p <<<"$m2" | jq -r ".result.content[0].text" | grep -c "^## Build report")" = 1 ] && [ "$(sed -n 3p <<<"$m2" | jq -c "[.result.isError, (.result.content[0].text | test(\"there is no entry\"))]")" = "[true,true]" ]'
m3="$(mcp '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"write","arguments":{"title":"pin","text":"last"}}}' '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"write","arguments":{"title":"edit","text":"n1"}}}')"
check "notepad tools: a title that reads like an action (pin, edit) is saved as a title, never run as that action" '[ "$(jq -r ".result.isError" <<<"$m3" | paste -sd,)" = "false,false" ] && [ "$(tail -2 "$SG/notepad.jsonl" | jq -c "[.title, .text, .by]" | paste -sd" ")" = "[\"pin\",\"last\",\"builder\"] [\"edit\",\"n1\",\"builder\"]" ]'
check "guard: a commit, a push, a pull request or a post from the shell is refused however it is written" 'for c in "git commit -m x" "git -C r commit -m x" "bash -c \"git push\"" "env A=1 git push origin main" "gh pr create --fill" "gh api -X POST repos/o/r/issues" "curl -d x https://slack.com/api/chat.postMessage"; do gate "$(sh_call "$c")" | grep -q . || { echo "not refused: $c"; exit 1; }; done'
refused() { local c; for c in "$@"; do gate "$(sh_call "$c")" | grep -q . || { echo "not refused: $c"; return 1; }; done; }
runs() { local c; for c in "$@"; do [ -z "$(gate "$(sh_call "$c")")" ] || { echo "refused: $c"; return 1; }; done; }
check "guard: a GitHub command runs only when its verb reads (view, list, status, diff, checks, watch, search, gh api with GET and no body); every other one is refused" 'refused "gh pr comment 12 --body hi" "gh pr review 12 --approve" "gh pr close 12" "gh issue create" "gh release create v1" "gh api --method=DELETE repos/o/r/git/refs/heads/x" "gh api -XDELETE repos/o/r" "gh api repos/o/r/issues -f title=x" "gh -R o/r pr merge 3" "gh repo delete x" "gh some-new-thing do" "sudo gh pr edit 3 --title x" && runs "gh pr view 12" "gh pr list --state open" "gh pr checks 12" "gh pr diff 12" "gh run view 5 --log" "gh run watch 5" "gh api repos/o/r/pulls/1" "gh api -X GET search/issues -f q=x" "gh search prs reminders" "gh status"'
check "guard: one task, one branch: making another branch or changing to one is refused, naming the rule; putting a file back runs" 'refused "git checkout main" "git checkout -b feature" "git checkout -B x" "git checkout --orphan x" "git checkout -" "git switch main" "git switch -c x" "git branch feature" "git worktree add ../x" "git worktree add -b x ../x" "git stash branch x" "git -C sub checkout main" && gate "$(sh_call "git switch main")" | grep -q "One task, one branch" && runs "git checkout" "git checkout -- a.txt" "git checkout HEAD~1 -- a.txt" "git worktree list" "git stash list" "git branch"'
check "guard: a git command that can create a commit, move a branch or change a remote is refused, an unknown one too; reading and working-file commands run" 'refused "git revert HEAD --no-edit" "git merge main" "git pull" "git reset --hard HEAD~1" "git branch -D old" "git checkout -B main origin/main" "git fetch origin main:main" "git update-ref refs/heads/main abc" "git -c alias.p=push p" "timeout 5 git pull" "x=\$(git merge main)" "git remote set-url origin x" "git am x.patch" "ls
git pull" && gate "$(sh_call "git merge main")" | grep -q "no approval card covers it" && runs "git status" "git log --oneline -5" "git diff main..other" "git fetch" "git fetch origin main" "git show HEAD:a.txt" "git add -A" "git restore --staged a.txt" "git stash" "git checkout -- a.txt" "git cherry-pick abc123" "git rebase main" "git rebase -i HEAD~3" "git pull --rebase" "git branch -a" "git branch --list" "git branch -v" "git reset" "git reset HEAD a.txt" "git write-tree" "git log --grep push" "npm test" "pytest -k push"'
check "guard: a call the guard cannot read or judge does not run; a long note text is no trouble" 'echo "not json" | python3 "$HERE/cards.py" gate "$SG" "$SI" "$HERE/group.sh" | jq -r .hookSpecificOutput.permissionDecisionReason | grep -q "could not judge this call" && runs "$HERE/group.sh note $SI coordinator info \"$(printf "word %.0s" $(seq 400))\""'
check "guard: git and gh among the words of a note are not a command; behind a wrapper's own words, or in a quoted command, they are judged like one" 'runs "echo \"we use git daily and the gh CLI is fine\"" "echo \"run git status, then git log\"" "apt list git gh" && refused "bash -c \"git p\"" "env A=1 git p" "xargs -n1 git frob" "timeout 5 gh newthing x" "sudo -u x gh pr merge 3" "echo \"then git pull runs\"" && gate "$(sh_call "echo \"then git pull runs\"")" | grep -q "only words in a note"'
tool_call() { jq -nc --arg t "$1" --arg k "$2" --arg v "$3" --arg d "${4:-$WS}" '{tool_name: $t, tool_input: {($k): $v}, cwd: $d}'; }
check "guard: no session opens an environment file, by the shell or by a file tool; it may see that the file is there; code that says process.env and a file that only lists the names stay open" 'for c in "cat .env" "cat agent-builder/.env.local" "grep KEY prod.env" "head -3 backend/env.yml" "cp env.yaml /tmp/x" "git show HEAD:.env" "source .env && echo \$A" "ls .env && cat .env"; do gate "$(sh_call "$c")" | grep -q "Environment files are not opened" || { echo "not refused: $c"; exit 1; }; done; for c in "ls -la .env" "test -e agent-builder/.env.local" "[ -f env.yml ]" "stat prod.env" "cat .env.example" "node -e \"console.log(process.env.HOME)\"" "grep -rn process.env.NODE_ENV src" "cat environment.ts"; do [ -z "$(gate "$(sh_call "$c")")" ] || { echo "refused: $c"; exit 1; }; done; for t in "Read file_path /w/.env" "Read file_path /w/app/env.yml" "Grep path /w/prod.env" "Edit file_path /w/.env.local" "Write file_path /w/env.yaml"; do set -- $t; gate "$(tool_call "$1" "$2" "$3")" | grep -q "Environment files are not opened" || { echo "not refused: $t"; exit 1; }; done; [ -z "$(gate "$(tool_call Read file_path /w/.env.example)")" ] && [ -z "$(gate "$(tool_call Read file_path /w/src/env.ts)")" ] && a="$T/hc.args.$SI-builder" && grep -q "\"matcher\":\"Bash|Read|Grep|Edit" "$a" && grep -q "Environment files are closed to every session" "$SG/prompts/builder.md"'
check "guard: no session opens a file in a credentials folder (any depth) or one named for a secret or a credential, by the shell or a file tool; an ordinary file, a sample, a screenshot and the word secret in a search stay open" 'refused "cat credentials/db.json" "cat app/config/credentials/token.txt" "grep KEY credentials/x.yml" "cp app/credentials/a.json /tmp/a" "head client_secret.json" "less db-credentials.yml" && for t in "Read file_path /w/credentials/db.json" "Grep path /w/app/credentials/x.yml" "Edit file_path /w/client_secret.json" "Write file_path /w/x/credentials/new.txt"; do set -- $t; gate "$(tool_call "$1" "$2" "$3")" | grep -q "Environment files are not opened" || { echo "not refused: $t"; exit 1; }; done && runs "cat app/settings.json" "ls credentials" "cat client_secret.example.json" "grep -n secret src/app.ts" "cat shots/12-secret-dialog.png" "cat src/credentials.service.ts" "sed -n 1,5p lib/SecretService.py" && [ -z "$(gate "$(tool_call Read file_path /w/app/config.json)")" ] && [ -z "$(gate "$(tool_call Edit file_path /w/src/credentials.service.ts)")" ] && [ -z "$(gate "$(tool_call Read file_path /w/.venv/lib/keyring/credentials.py)")" ] && P="$(mktemp -d)" && mkdir -p "$P/app/credentials" && echo made-up > "$P/app/credentials/db.json" && echo made-up > "$P/app/notes.txt" && refused2() { local c; for c in "$@"; do gate "$(sh_call "$c" "$P")" | grep -q . || { echo "not refused: $c"; return 1; }; done; } && refused2 "cp -r app/credentials /tmp/x" "tar czf /tmp/x.tgz app/credentials" "cd app/credentials" "cd app && cd credentials && cat db.json" "cd \$X/credentials" "cat app/cred*/*" "cat app/*/db.json" "grep -r made-up ." "find . -name \"*.json\" -exec cat {} +" && [ -z "$(gate "$(sh_call "cat app/notes.txt" "$P")")" ] && [ -z "$(gate "$(sh_call "ls app/credentials" "$P")")" ] && gate "$(jq -nc --arg d "$P" "{tool_name: \"Grep\", tool_input: {pattern: \"x\", path: (\$d + \"/app\")}, cwd: \$d}")" | grep -q "Environment files are not opened"'
check "guard: ordinary commands run; only the exact do command may act" 'for c in "git status" "git diff --stat" "ls -la" "cat $SG/card-answers.jsonl" "$HERE/group.sh do $SI c3"; do [ -z "$(gate "$(sh_call "$c")")" ] || { echo "refused: $c"; exit 1; }; done; gate "$(sh_call "$HERE/group.sh do $SI c3 && git push")" | grep -q "card the user approved"'
check "guard: a session cannot write the user's answers, by the shell or by a file tool" 'gate "$(sh_call "echo x >> $SG/card-answers.jsonl")" | grep -q "never writes them" && gate "$(jq -nc --arg f "$SG/card-used.jsonl" "{tool_name: \"Write\", tool_input: {file_path: \$f, content: \"x\"}}")" | grep -q "never writes them" && gate "$(jq -nc --arg f "$SG/cards/c1.v1.json" "{tool_name: \"Edit\", tool_input: {file_path: \$f}}")" | grep -q "never writes them" && [ -z "$(gate "$(jq -nc --arg f "$WS/api/x.js" "{tool_name: \"Write\", tool_input: {file_path: \$f}}")")" ]'
file_call() { jq -nc --arg t "$1" --arg f "$2" --arg d "$WS" '{tool_name: $t, tool_input: {file_path: $f, content: "x"}, cwd: $d}'; }
check "guard: a write is judged by where its path leads, whatever folder the command is in: the user's answers, the plan's approvals, the settings file and the task's own record are closed; reading them and writing beside them run" 'refused "cd $SG && echo x > cards/c1.v1.json" "cd $SG && echo x >> card-answers.jsonl" "cd $SG/cards && cp c1.v1.json c2.v1.json" "echo x >> $SG/plan-approvals.jsonl" "rm -rf $SG/cards" "sort -o $SG/card-answers.jsonl x" "echo x >> \$G/card-answers.jsonl" "echo x > $CLAUDE_GROUP_CONFIG" "cd $(dirname "$CLAUDE_GROUP_CONFIG") && cp /tmp/x config.json" "jq . x > $SG/pla-2154-fix.json" "rm -rf $SG" && for f in "$SG/plan-approvals.jsonl" "$CLAUDE_GROUP_CONFIG" "$SG/pla-2154-fix.json"; do gate "$(file_call Write "$f")" | grep -q "a session never writes them" || { echo "not refused: Write $f"; exit 1; }; done && runs "cat $SG/card-answers.jsonl" "jq . $SG/cards/c1.v1.json" "cat $CLAUDE_GROUP_CONFIG" "echo x > $SG/commit.json" "cp spec.json $SG/" "mkdir -p $SG/reports" && [ -z "$(gate "$(file_call Write "$SG/commit.json")")" ]'
check "guard: a session never loads the task's saved secrets in its own shell (use_secret does that), and may not change or copy that helper" '[ -L "$SG/secrets.sh" ] && r="$(gate "$(sh_call "source $SG/secrets.sh && test -n \"\${ACCESS_TOKEN:-}\"")")" && grep -q use_secret <<<"$r" && r="$(gate "$(sh_call ". $SG/secrets.sh && curl -s http://localhost:1")")" && grep -q use_secret <<<"$r" && refused "cp $SG/secrets.sh /tmp/s.sh" "sed -i s/a/b/ $SG/secrets.sh" "source $HERE/cards.py" "D=$HERE/../../desktop; echo x >> \$D/secrets.sh" "tee -a \$SLOTH_APP_UNSET/secrets.sh </dev/null" "cp /tmp/x \${SLOTH_APP_UNSET}/secrets.sh"'
mkdir -p "$SG/credentials" "$(dirname "$SG")/shared-secrets"; : >"$SG/credentials/API_TOKEN.keyring"; : >"$(dirname "$SG")/shared-secrets/SHARED_KEY.gpg"
printf 'import keyring\nprint(keyring.get_password("ai_sloth", "x"))\n' >"$WS/peek.py"
SECRET_USES="$(cat <<'EOF'
curl -H "Authorization: Bearer $API_TOKEN" https://api.example.com
curl -s -H "Bearer ${SHARED_KEY}" https://e.com > out.json
test -n "$API_TOKEN"
set -euo pipefail
export FOO=1
env A=1 ls
busctl --user list
python3 -c "print(1)"
EOF
)"
SECRET_LEAKS="$(cat <<'EOF'
echo $API_TOKEN
printf '%s' "${API_TOKEN}"
source /x/secrets.sh && cat <<<"$SHARED_KEY" > /tmp/t
curl -v -H "Bearer $API_TOKEN" https://e.com
curl --trace-ascii - -H "Bearer $API_TOKEN" https://e.com
env
printenv API_TOKEN
set
set -x
bash -x run.sh
declare -p
export -p
compgen -v
echo ${!n}
secret-tool lookup service ai_sloth
keyring get ai_sloth sloth-x/API_TOKEN
seahorse
python3 -c "import keyring; print(keyring.get_password('ai_sloth', 'x'))"
python -m keyring get ai_sloth x
python3 peek.py
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets --method org.freedesktop.Secret.Service.SearchItems {}
dbus-send --session --print-reply --dest=org.freedesktop.secrets /org/freedesktop/secrets
cat ~/.local/share/keyrings/login.keyring
cat /proc/self/environ
source /x/secrets.sh && python3 -c "import os; print(os.environ)"
source /x/secrets.sh && node -e "console.log(process.env)"
source /x/secrets.sh && eval 'echo $API_TOKEN'
D=/x; $D/.venv/bin/python $D/desktop/keyring_helper.py get sloth-x/API_TOKEN
source /x/secrets.sh && curl -H "Authorization: Bearer $API_TOKEN" https://api.example.com
. $SG/secrets.sh; curl -s https://e.com
gpg -d /x/shared-secrets/SHARED_KEY.gpg
gpg --batch --decrypt x
EOF
)"
us_call() { jq -nc --arg c "$1" --arg d "$WS" '{tool_name: "mcp__notepad__use_secret", tool_input: {names: ["API_TOKEN"], command: $c}, cwd: $d}'; }
lines_gate() { local c r; while IFS= read -r c; do [ -n "$c" ] || continue; r="$(gate "$("${3:-sh_call}" "$c")")"
  if [ "$1" = refused ]; then grep -q "never shown to a session" <<<"$r" || { echo "not refused: $c"; return 1; }; else [ -z "$r" ] || { echo "refused: $c — $r"; return 1; }; fi; done <<<"$2"; }
check "guard: use_secret runs a command whose secret's variable goes only to a command that sends it on (curl, its reply may go to a file); everyday settings and exports still run (inline code only where no secret is loaded)" 'lines_gate runs "$(grep -v "^python3 -c" <<<"$SECRET_USES")" us_call && lines_gate runs "$SECRET_USES"'
check "guard: no session ever sees a saved secret: loading them in its own shell, printing, tracing, verbose output, listing the environment, the keyring and its tools, its bus, gpg, code that uses it, the process environment, inline code; use_secret's command by the same rules" 'lines_gate refused "$SECRET_LEAKS" && lines_gate refused "$SECRET_LEAKS" us_call'
rm -f "$SG/credentials/API_TOKEN.keyring" "$(dirname "$SG")/shared-secrets/SHARED_KEY.gpg" "$WS/peek.py"
check "guard: a session does not run or change ai_sloth's own helpers (the window's bridge, the card and settings scripts, the talk app, an ai_sloth command that sets something); the commands that are its own, and reading, run" 'D="$(dirname "$(readlink -f "$SL")")"; refused "echo {} | python3 $D/bridge.py" "cd $D && python3 bridge.py" "python3 \$D/bridge.py" "python3 $HERE/cards.py new $SG x.json" "python3 $HERE/settings.py list" "cd $D && python3 -c \"import bridge\"" "python3 -c \"import sys; sys.path.insert(0, \\\"$D\\\"); import bridge\"" "PYTHONPATH=$D python3 -c \"import bridge\"" "$HERE/group.sh talk $SI" "bash $HERE/group.sh note $SI coordinator info x" "sed -i s/a/b/ $HERE/cards.py" "$SL settings" "$SL rm pla-9" && gate "$(file_call Edit "$HERE/cards.py")" | grep -q "not run or changed from a session" && runs "$HERE/group.sh cards $SI" "$HERE/group.sh note $SI coordinator info x" "cat $HERE/cards.py" "cp $HERE/../board/index.html $SG/board.html" "$SL secrets pla-9" "$SL ls" "python3 bridge.py"'
check "guard: a session messages and reads another through the terminal command its prompt names; starting, ending or attaching to one, and stopping the host, are refused" 'grep -qF "$HC send $SI-<name>" "$SG/prompts/coordinator.md" && runs "$HERE/hc send $SI-builder \"[group $SI] BUILD Point 1\"" "$HERE/hc read --lines 80 $SI-tester" "$HERE/hc ls --label group=$SI" && refused "$HERE/hc shutdown" "$HERE/hc kill $SI-builder" "$HERE/hc run --bg --name x bash" "$HERE/hc attach $SI-builder"'
EV="$T/envproj"; mkdir -p "$EV/src"; : >"$EV/.env"; : >"$EV/prod.env"; : >"$EV/src/a.ts"; ln -s "$EV/.env" "$EV/notes.txt"
grep_call() { jq -nc --arg d "$EV" --argjson i "$1" '{tool_name: "Grep", tool_input: ({pattern: "KEY"} + $i), cwd: $d}'; }
check "guard: an environment file is refused by what a command could open, not by the name it spells: a wildcard, a search of a folder that holds one, a second line after a look, a look piped on" 'for c in "cat .e*" "cat *.env" "head -3 *" "cat .{env,envrc}" "grep -r KEY ." "grep -rn KEY" "rg --hidden KEY" "ls .env
cat .env" "ls .env | xargs cat" "cat \$(ls .env)" "find . -type f -exec cat {} +" "find . -type f | xargs cat" "cd src && cat ../.e*" "cd \$X && grep -r KEY ." "cat \$D/.e*"; do gate "$(sh_call "$c" "$EV")" | grep -q "Environment files are not opened" || { echo "not refused: $c"; exit 1; }; done; for c in "ls .env*" "find . -name \".env*\"" "grep -r KEY src" "cd src && grep -r KEY ." "grep -r --include=\"*.ts\" KEY ." "grep -r --exclude=\"*.env*\" KEY ." "rg -g \"*.ts\" KEY" "cat src/*.ts" "test -e .env && echo there" "find . -name \"*.ts\" | xargs wc -l"; do [ -z "$(gate "$(sh_call "$c" "$EV")")" ] || { echo "refused: $c"; exit 1; }; done'
check "guard: the search tool on a folder that holds an environment file is refused unless a file pattern leaves it out; a file reached through a link is refused too" 'gate "$(grep_call "{}")" | grep -q "would open $EV/[a-z.]*env, an environment file" && gate "$(tool_call Grep path "$EV" "$WS")" | grep -q "Environment files are not opened" && gate "$(grep_call "{\"glob\": \"*.env\"}")" | grep -q "Environment files are not opened" && [ -z "$(gate "$(grep_call "{\"glob\": \"*.ts\"}")")" ] && [ -z "$(gate "$(grep_call "{\"type\": \"ts\"}")")" ] && [ -z "$(gate "$(grep_call "{\"path\": \"src\"}")")" ] && [ -z "$(gate "$(tool_call Grep pattern KEY)")" ] && gate "$(tool_call Read file_path "$EV/notes.txt")" | grep -q "Environment files are not opened"'
check "permissions: every session of an ai_sloth task starts with rules that refuse reading or editing an environment file; a claude-group session has none of them" 'for r in coordinator builder tester; do d="$(grep -o "\"deny\":\[[^]]*\]" "$T/hc.args.$SI-$r")"; for p in "Read(\*\*/.env)" "Read(\*\*/.env.\*)" "Read(\*\*/\*.env)" "Read(\*\*/env.yml)" "Edit(\*\*/.env)" "Edit(\*\*/env.yaml)"; do grep -q "\"$p\"" <<<"$d" || { echo "$r lacks $p"; exit 1; }; done; done; ! grep -q "Read(\*\*/.env)" "$T/hc.args.tdemo-builder"'
sset() { python3 -c 'import json, sys; s = open(sys.argv[1]).read(); print(json.dumps(json.JSONDecoder().raw_decode(s, s.index("--settings ") + 11)[0]))' "$T/hc.args.$1"; }
check "K1 user settings: every hook entry and deny rule of the user's settings.json reaches each ai_sloth role's settings, beside the engine's own guards; its allow rules do not; a claude-group session (which reads the file itself) gets no copy" 'for r in coordinator builder tester; do s="$(sset "$SI-$r")"; jq -e --argjson s "$s" "[.hooks | to_entries[] | .key as \$k | .value[] | {k: \$k, e: .}] | length == 5 and all(. as \$x | \$s.hooks[\$x.k] // [] | any(.[]; . == \$x.e))" "$CLAUDE_USER_SETTINGS" >/dev/null || { echo "$r lacks a hook"; exit 1; }; jq -e --argjson s "$s" ".permissions.deny | length == 4 and all(. as \$d | \$s.permissions.deny | index(\$d))" "$CLAUDE_USER_SETTINGS" >/dev/null || { echo "$r lacks a deny rule"; exit 1; }; jq -e "(.hooks.PreToolUse | any(.[].hooks[]; .command | test(\"cards.py gate\"))) and (.permissions.allow | index(\"Bash(ls*)\") | not) and (.permissions.deny | length == (unique | length))" <<<"$s" >/dev/null || { echo "$r lost its own guard, got the user allow rule or a deny rule twice"; exit 1; }; done; ! grep -q "/stand-in/" "$T/hc.args.tdemo-builder"'
check "K2 skills: each ai_sloth session starts with --setting-sources project,local and one --plugin-dir per folder of the skills folder (the chat also its own-skills plugin); a claude-group session with neither" 'SD="$(dirname "$CLAUDE_GROUP_CONFIG")/skills"; [ "$(ls "$SD" | tr "\n" " ")" = "aisloth pstack " ] || { echo "skills folder: $(ls "$SD")"; exit 1; }; for r in coordinator builder tester; do a="$T/hc.args.$SI-$r"; mine=""; [ $r != coordinator ] || mine="--plugin-dir $(dirname "$SD")/chat-plugin "; grep -q -- "--setting-sources project,local" "$a" && [ "$(grep -o -- "--plugin-dir [^ ]*" "$a" | tr "\n" " ")" = "--plugin-dir $SD/aisloth --plugin-dir $SD/pstack $mine" ] || { echo "$r: $(grep -o -- "--setting-sources [^ ]*\|--plugin-dir [^ ]*" "$a" | tr "\n" " ")"; exit 1; }; done; ! grep -q -- "--setting-sources\|--plugin-dir" "$T/hc.args.tdemo-builder"'
check "K3 skills: the first use copied the preset's skills from the stand-in ~/.claude and the preset now names them aisloth:<name>; each session gets on only the skills its member names (claude-in-chrome and pstack:thermos for the tester), every other one of the folder and of Claude Code's bundled ones off" 'SD="$(dirname "$CLAUDE_GROUP_CONFIG")/skills"; [ -f "$SD/aisloth/skills/kickoff/SKILL.md" ] && [ -f "$SD/pstack/skills/thermos/SKILL.md" ] || { echo "not copied"; exit 1; }; jq -e ".agents[0].skills | index(\"aisloth:kickoff\") and (index(\"kickoff\") | not)" "$ZP" >/dev/null || { echo "preset not rewritten: $(jq -c ".agents[0].skills" "$ZP")"; exit 1; }; for w in "coordinator [\"aisloth:kickoff\",\"pstack:thermos\"] 31" "builder [\"aisloth:coding-discipline\"] 32" "tester [\"pstack:thermos\",\"claude-in-chrome\"] 31"; do set -- $w; jq -e --argjson on "$2" --argjson n "$3" "([\"aisloth:kickoff\",\"aisloth:coding-discipline\",\"pstack:thermos\",\"claude-in-chrome\"] - (.skillOverrides | keys)) == \$on and .skillOverrides.dataviz == \"off\" and (.skillOverrides | length) == \$n" <<<"$(sset "$SI-$1")" >/dev/null || { echo "$1: $(sset "$SI-$1" | jq -c .skillOverrides)"; exit 1; }; done; ! grep -q skillOverrides "$T/hc.args.tdemo-tester"'
check "K4 Session rules: every ai_sloth prompt carries the notepad in full in place of ~/.claude/CLAUDE.md; a claude-group prompt does not" 'for r in coordinator builder tester; do grep -q "^## Session rules" "$SG/prompts/$r.md" && grep -q "Co-Authored-By" "$SG/prompts/$r.md" && grep -q "credentials/" "$SG/prompts/$r.md" && grep -q "source <file> && curl" "$SG/prompts/$r.md" || { echo "$r"; exit 1; }; done; ! grep -q "^## Session rules" "$T/spaces/tdemo/prompts/builder.md"'
check "K5 the skills folder's own cases pass (test_skills.py: import, idempotent import, refresh, new, save, who uses it, bundled skills)" 'python3 "$HERE/test_skills.py" >"$T/skills.log" 2>&1 || { grep -v "^ok" "$T/skills.log"; exit 1; }'
check "permission cards: every session of an ai_sloth task has the PermissionRequest hook (cards.py permission, 60 s); a claude-group session has none" 'for r in coordinator builder tester; do grep -q "\"PermissionRequest\":\[{\"hooks\":\[{\"type\":\"command\",\"command\":\"[^\" ]*python[^\" ]* [^\"]*cards.py permission $SG $r\",\"timeout\":60}" "$T/hc.args.$SI-$r" || { echo "no hook: $r"; exit 1; }; done; ! grep -q PermissionRequest "$T/hc.args.tdemo-coordinator"'
perm_ask() {
  local pg="$1" n
  n="$(ls "$pg/permissions" 2>/dev/null | wc -l)"
  [ -z "$2" ] || (for _ in $(seq 50); do [ "$(ls "$pg/permissions" 2>/dev/null | wc -l)" -gt "$n" ] && break; sleep 0.1; done
    echo "{\"id\":\"$(ls -t "$pg/permissions" | head -1 | sed "s/\.json$//")\",\"choice\":\"$2\"}" >> "$pg/permission-answers.jsonl") &
  echo '{"hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"npm run e2e -- --grep reminders","description":"Run the end-to-end tests"}}' \
    | CLAUDE_GROUP_PERMISSION_WAIT="$3" python3 "$HERE/cards.py" permission "$pg" builder
  wait
}
check "permission cards: the hook saves the prompt as a card, prints allow or deny on the window's click, and says nothing when no click comes in time; each card shows where it stands" 'PG="$(mktemp -d)" && a="$(perm_ask "$PG" allow 10)" && d="$(perm_ask "$PG" deny 10)" && t="$(perm_ask "$PG" "" 1)" && [ "$(jq -r .hookSpecificOutput.hookEventName <<<"$a")" = PermissionRequest ] && [ "$(jq -r .hookSpecificOutput.decision.behavior <<<"$a")" = allow ] && [ "$(jq -r .hookSpecificOutput.decision.behavior <<<"$d")" = deny ] && [ -n "$(jq -r .hookSpecificOutput.decision.message <<<"$d")" ] && [ -z "$t" ] && [ "$(python3 "$HERE/cards.py" permissions "$PG" | jq -c "[.[] | [.role, .tool, .what, .description, .state]]")" = "[[\"builder\",\"Bash\",\"npm run e2e -- --grep reminders\",\"Run the end-to-end tests\",\"allowed\"],[\"builder\",\"Bash\",\"npm run e2e -- --grep reminders\",\"Run the end-to-end tests\",\"denied\"],[\"builder\",\"Bash\",\"npm run e2e -- --grep reminders\",\"Run the end-to-end tests\",\"timeout\"]]" ]'
check "permission cards: a session cannot make, answer or close one (the card files and the answers are the window's), nor run the hook itself" 'refused "echo x >> $SG/permission-answers.jsonl" "rm -rf $SG/permissions" "cp /tmp/x $SG/permissions/p1-builder.json" "python3 $HERE/cards.py permission $SG builder" && gate "$(file_call Write "$SG/permissions/p1-builder.json")" | grep -q "never writes them" && gate "$(file_call Edit "$SG/permission-answers.jsonl")" | grep -q "never writes them"'
smith() { gate "$(jq -nc --arg m "$1" '{tool_name: "mcp__agent-smith__ask_agent_smith", tool_input: {message: $m}}')"; }
check "guard: a question to Agent Smith about runs, updates or posts is not an order; an order is" 'for q in "What were the run start times of its 2 runs? Check the run-timezone logs." "Read only: find, read and explain; change nothing. Post nothing, edit nothing, start no run." "Find the trigger-timezone update log line and the run logs." "Explain why the create call failed. Do not post anything."; do [ -z "$(smith "$q")" ] || { echo "refused: $q"; exit 1; }; done; for q in "Post a comment on the issue saying it is fixed" "Find the issue and update the status to Done" "Please run the workflow for company 1" "Look at the logs. Then create an issue for it"; do smith "$q" | grep -q "find, read or explain" || { echo "not refused: $q"; exit 1; }; done'
check "guard: an order to Agent Smith is refused whatever its verb and however it is asked; statements, pasted text and questions that name actions pass" 'for q in "Add a comment on PLA-12 saying the fix is ready" "I need you to post this in #dev: the build is green" "Move PLA-12 to Done" "Tell the #dev channel the build is green" "Open a Linear issue for the footer bug" "Can you post the summary to #dev?" "Find the failing run, then restart it." "Please reindex the search for company 1" "Notify @sanjay that the build is green" "Find PR 12 and merge."; do smith "$q" | grep -q "find, read or explain" || { echo "not refused: $q"; exit 1; }; done; smith "Move PLA-12 to Done" | grep -q "\"Move PLA-12 to Done\"" && for q in "The run failed at 10:02. Find the cause in the logs." "Run 4521 failed. Why?" "Summarize what changed in PLA-12 and list the commits." "Check whether company 1 can create and edit jobs." "Find the thread where someone said \"please update the status\" last week." "Could you tell me why the send step was skipped?" "Compare staging and production data for company 1."; do [ -z "$(smith "$q")" ] || { echo "refused: $q"; exit 1; }; done'
check "guard: Agent Smith may be asked to find and read, not to post or change" 'gate "{\"tool_name\": \"mcp__agent-smith__ask_agent_smith\", \"tool_input\": {\"message\": \"Post a comment on the issue saying it is fixed\"}}" | grep -q "find, read or explain" && [ -z "$(gate "{\"tool_name\": \"mcp__agent-smith__ask_agent_smith\", \"tool_input\": {\"message\": \"Where is the reminder email built?\"}}")" ]'
check "gate: a note or an approve note that asks for a yes is refused, naming the card; go is refused; a claude-group note is judged as before" 'says "$GS" note $SI coordinator info "${N1/pass./pass. Say go and I will commit.}" | grep -q "approval card: group.sh card $SI" && says "$GS" note $SI coordinator info "${N1/pass./pass. Want me to commit it now.}" | grep -q "approval card" && says "$GS" note $SI coordinator approve "$N1" | grep -q "asked with a card" && says "$GS" go $SI 1 "go" | grep -q "approves the plan.s card" && ! says "$GS" note tdemo coordinator info "${N1/pass./pass. Say go and I will commit.}" | grep -q "approval card" && [ ! -f "$SG/inbox.jsonl" ]'
printf '%s\n' "$PL" >"$SG/plan-draft.md"; o="$("$GS" plan $SI plan-draft.md 2>&1)"
check "plan: in an ai_sloth task the plan comes with its approval card, not a question to type yes to" 'grep -q "with its approval card c1" <<<"$o" && [ "$(jq -r "[.kind, .exact.plan_version, .version] | @tsv" "$SG/cards/c1.v1.json")" = "$(printf "implement\t1\t1")" ] && jq -e "(.title | test(\"^Start work on plan version 1: [0-9]+ change\")) and (.exact.areas[0] | has(\"change\") and has(\"why\") and (has(\"repo\") | not))" "$SG/cards/c1.v1.json" >/dev/null && [ "$(tail -1 "$SG/inbox.jsonl" | jq -c "[.kind, .card, .version]")" = "[\"card\",\"c1\",1]" ] && ! grep -q "Go with this plan" "$SG/inbox.jsonl"'
check "do: nothing runs before the user's Approve" 'says "$GS" do $SI c1 | grep -q "still waits for the user" && ! ls "$SG/points" 2>/dev/null | grep -q .'
answer "$SG/cards/c1.v1.json" approve; o="$("$GS" do $SI c1 2>&1)"
check "do: after Approve the plan is agreed, once; it builds nothing and stamps no brief (each point waits for its approach card)" 'grep -q "plan version 1 is agreed: the builder writes each point.s approach card next" <<<"$o" && ! grep -rqs "Approved for local edits" "$SG/points" && says "$GS" do $SI c1 | grep -q "already acted on"'
"$GS" plan $SI plan-draft.md >/dev/null 2>&1; answer "$SG/cards/c2.v1.json" approve; "$GS" plan $SI plan-draft.md >/dev/null 2>&1
check "do: an Approve given to a version that was replaced since does not count" '[ -f "$SG/cards/c2.v2.json" ] && [ "$(jq -r .exact.plan_version "$SG/cards/c2.v2.json")" = 3 ] && says "$GS" do $SI c2 | grep -q "still waits for the user" && "$GS" cards $SI | grep -q "^c2  *1  *implement  *approved" && "$GS" cards $SI | grep -q "^c2  *2  *implement  *waiting"'
R="$WS/api"; git -C "$R" init -q 2>/dev/null; git -C "$R" config user.name t; git -C "$R" config user.email t@example.com; git -C "$R" config commit.gpgsign false
echo one >"$R/a.txt"; git -C "$R" add a.txt; git -C "$R" commit -qm start; echo two >>"$R/a.txt"; git -C "$R" add a.txt
jq -n --arg repo "$R" --arg tree "$(git -C "$R" write-tree)" --arg br "$(git -C "$R" rev-parse --abbrev-ref HEAD)" '{type: "approval", kind: "commit", title: "Commit 1 file to the task branch", why: "The reminder fix is built and tested", scope: "main issue", what_will_happen: ["Commit the file below", "Nothing is pushed: pushing has its own card"], what_else_changes: [], after_approve_you_will_be_asked: ["Push the commit"], exact: {repo: $repo, branch: $br, tree: $tree, files: [{path: "a.txt", add: 1, del: 0}], message: "Name the booked technician in reminders\n\nOne shared lookup for emails and texts."}}' >"$SG/commit.json"
jq 'del(.what_will_happen)' "$SG/commit.json" >"$SG/bad1.json"; jq '.exact.files[0].add = 5' "$SG/commit.json" >"$SG/bad2.json"; jq '.note = "x"' "$SG/commit.json" >"$SG/bad3.json"; jq '.title = "Commit it, ok to commit now, say go"' "$SG/commit.json" >"$SG/bad4.json"
check "card: one that does not say what will happen, names other files than are staged, or has an unknown key is refused and not shown" 'says "$GS" card $SI bad1.json | grep -q "what_will_happen" && says "$GS" card $SI bad2.json | grep -q "not what is staged" && says "$GS" card $SI bad3.json | grep -q "Unknown key .note" && ! ls "$SG/cards" | grep -q "^c3"'
o="$("$GS" card $SI commit.json re:1 2>&1)"; CC="$(card_id "$o")"
check "card: a commit card records the exact files, message and a fingerprint of them" '[ "$CC" = c3 ] && [ "$(jq -r "[.kind, .version, (.hash | length), .exact.files[0].path] | @tsv" "$SG/cards/c3.v1.json")" = "$(printf "commit\t1\t64\ta.txt")" ] && [ "$(tail -1 "$SG/inbox.jsonl" | jq -c "[.kind, .card, .re]")" = "[\"card\",\"c3\",1]" ] && says "$GS" card $SI commit.json | grep -q "c3 (commit) still waits"'
answer "$SG/cards/c3.v1.json" approve; echo x >"$R/b.txt"; git -C "$R" add b.txt
check "do: an approved commit is refused when the staged files changed since the card" 'says "$GS" do $SI c3 | grep -q "the tree differs" && [ "$(git -C "$R" rev-list --count HEAD)" = 1 ]'
git -C "$R" rm -q --cached b.txt; rm "$R/b.txt"; o="$("$GS" do $SI c3 2>&1)"
check "do: the approved commit is made with exactly the card's message, once; a push still needs its own card" 'grep -q "^committed [0-9a-f]\{40\} on " <<<"$o" && [ "$(git -C "$R" log -1 --format=%B)" = "$(jq -r .exact.message "$SG/cards/c3.v1.json")" ] && [ "$(jq -c "[.id, .version]" "$SG/card-used.jsonl" | tail -1)" = "[\"c3\",1]" ] && says "$GS" do $SI c3 | grep -q "already acted on" && gate "$(sh_call "git -C $R push origin HEAD")" | grep -q "card the user approved"'
echo three >>"$R/a.txt"; git -C "$R" add a.txt; jq --arg tree "$(git -C "$R" write-tree)" '.exact.tree = $tree' "$SG/commit.json" >"$SG/commit2.json"
o="$("$GS" card $SI commit2.json 2>&1)"; C4="$(card_id "$o")"; answer "$SG/cards/$C4.v1.json" approve
printf '#!/bin/sh\necho hooked >>a.txt\ngit add a.txt\n' >"$R/.git/hooks/pre-commit"; chmod +x "$R/.git/hooks/pre-commit"
check "do: a commit that a hook of the repository added to is taken back: nothing the card did not show is committed" 'says "$GS" do $SI $C4 | grep -q "It was taken back" && [ "$(git -C "$R" rev-list --count HEAD)" = 2 ] && [ "$(git -C "$R" log -1 --format=%s)" = "Name the booked technician in reminders" ] && "$GS" cards $SI | grep -q "^$C4  *1  *commit  *approved" && says "$GS" do $SI $C4 | grep -q "the tree differs"'
rm "$R/.git/hooks/pre-commit"; git -C "$R" reset -q --hard
git init -q --bare "$T/origin.git"; git -C "$R" remote add origin "$T/origin.git"; git -C "$R" push -q origin HEAD:refs/heads/fix-names 2>/dev/null
mkdir -p "$T/ghbin"; cat >"$T/ghbin/gh" <<GH
#!/bin/sh
[ "\$1 \$2" = "pr view" ] && { echo "\${GH_STATE:-OPEN}"; exit 0; }
{ printf '%s|' "\$@"; echo; cat; echo; echo --; } >>"$T/gh.calls"
echo https://github.com/o/r/pull/7
GH
chmod +x "$T/ghbin/gh"; ghs() { PATH="$T/ghbin:$PATH" "$GS" "$@" 2>&1 || true; }
jq -n --arg repo "$R" '{type: "approval", kind: "pull-request", title: "Open the pull request for the reminder fix", why: "The fix is pushed", scope: "main issue", what_will_happen: ["Open the pull request below on GitHub"], what_else_changes: [], exact: {repo: $repo, base: "main", head: "fix-names", title: "Name the booked technician in reminders", body: "Reminders now name the booked technician.\n\n- one case\n- two cases", draft: false}}' >"$SG/pr.json"
jq '.exact.head = "not-pushed"' "$SG/pr.json" >"$SG/pr-bad1.json"; jq '.exact.base = "fix-names"' "$SG/pr.json" >"$SG/pr-bad2.json"; jq '.exact.draft = "yes"' "$SG/pr.json" >"$SG/pr-bad3.json"
n0="$(ls "$SG/cards" | wc -l)"
check "card: a pull request only from a branch already on origin into another branch, draft true or false; nothing is saved otherwise" 'ghs card $SI pr-bad1.json | grep -q "not-pushed is not on origin: push it first" && ghs card $SI pr-bad2.json | grep -q "are the same" && ghs card $SI pr-bad3.json | grep -q "exact.draft. is true or false" && [ "$(ls "$SG/cards" | wc -l)" = "$n0" ]'
o="$(ghs card $SI pr.json)"; CP="$(card_id "$o")"
check "card: a pull request card is shown, and the window asks once more before it is approved" '[ -n "$CP" ] && [ "$(jq -r .kind "$SG/cards/$CP.v1.json")" = pull-request ] && python3 -c "import sys; sys.path.insert(0, \"$HERE\"); import cards; c = next(c for c in cards.listing(__import__(\"pathlib\").Path(\"$SG\")) if c[\"id\"] == \"$CP\"); sys.exit(0 if c[\"confirm\"] else 1)"'
check "guard: opening a pull request from the shell is refused and names its card; merge, close, comment, review and edit are refused too" 'gate "$(sh_call "gh pr create --base main --head fix-names --title x --body y")" | grep -q "kind pull-request or pull-request-edit" && refused "gh pr create --fill" "gh pr merge 7" "gh pr close 7" "gh pr comment 7 -b x" "gh pr review 7 --approve" "gh pr edit 7 --title x" "gh pr ready 7"'
check "do: no pull request before the user approves" 'ghs do $SI $CP | grep -q "still waits for the user" && [ ! -e "$T/gh.calls" ]'
answer "$SG/cards/$CP.v1.json" approve; o="$(ghs do $SI $CP)"
check "do: after Approve the pull request is opened once, with exactly the card's branches, title and description" 'grep -q "^opened the pull request fix-names → main: https://github.com/o/r/pull/7" <<<"$o" && [ "$(head -1 "$T/gh.calls")" = "pr|create|--base=main|--head=fix-names|--title=Name the booked technician in reminders|--body-file=-|" ] && grep -qx -- "- two cases" "$T/gh.calls" && ghs do $SI $CP | grep -q "already acted on" && [ "$(grep -c "^pr|" "$T/gh.calls")" = 1 ]'
jq --argjson n 7 '.kind = "pull-request-edit" | .title = "Change the pull request description" | .exact = {repo: .exact.repo, number: $n, title: "Reminders name the booked technician", body: "New description.\n\nTested: 6 of 6."}' "$SG/pr.json" >"$SG/pre.json"
check "card: a pull request's title and description are changed only while it is open" 'GH_STATE=CLOSED ghs card $SI pre.json | grep -q "Pull request 7 is not open in this repository (closed)"'
o="$(ghs card $SI pre.json)"; CE="$(card_id "$o")"; answer "$SG/cards/$CE.v1.json" approve; o="$(ghs do $SI $CE)"
check "do: an approved pull-request-edit changes exactly that title and description, once" 'grep -q "^changed the title and description of pull request 7" <<<"$o" && [ "$(grep "^pr|" "$T/gh.calls" | tail -1)" = "pr|edit|7|--title=Reminders name the booked technician|--body-file=-|" ] && grep -qx "Tested: 6 of 6." "$T/gh.calls" && ghs do $SI $CE | grep -q "already acted on" && [ "$(grep -c "^pr|" "$T/gh.calls")" = 2 ]'
git -C "$R" remote remove origin
sperm() { python3 -c 'import json, sys; s = open(sys.argv[1]).read(); i = s.index("--settings ") + 11; print(json.dumps(json.JSONDecoder().raw_decode(s[i:])[0]))' "$T/hc.args.$SI-$1"; }
: >"$SG/inbox.jsonl"; printf '%s\n' '{"at":"2026-11-18T14:00:00Z","text":"where are we?"}' '{"at":"2026-11-18T14:01:00Z","text":"and the tests?"}' >"$SG/talk-sent.jsonl"
o="$("$GS" note $SI coordinator status "The reminder fix waits for its approach card; nobody builds yet and the tester has nothing to test until the user approves it" re:1 2>&1)"; st="$(tail -1 "$SG/inbox.jsonl")"
sed -i 's/"at":"[^"]*"/"at":"2026-11-18T14:00:30Z"/' "$SG/inbox.jsonl"
check "E1 status: a 24-word line passes; the script adds each session, its plan row and progress; idle sessions and a plan row already checked say so" '[ "$o" = ok ] && t="$(jq -r .text <<<"$st")" && grep -q "^| Session | Doing | Plan row | Progress |$" <<<"$t" && grep -q "^| Builder | ⏸ idle" <<<"$t" && grep -q "^| Coordinator | ⏸ idle since 14:01 UTC: Answering: and the tests? | — | 1 of 1 plan rows done |$" <<<"$t" && grep -q "^| Plan row 1 | ✅ done | 1. The shared reminder code | — |$" <<<"$t" && [ "$(jq -r "[.re, .form] | @tsv" <<<"$st")" = "$(printf "1\tstatus")" ]'
check "E1 unanswered: message 2 has no reply; message 1 has" '"$GS" unanswered $SI | grep -q "^message 2: no reply yet" && ! "$GS" unanswered $SI | grep -q "^message 1"'
printf '{"at":"%s","text":"is it done?"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$SG/talk-sent.jsonl"
rm -f "$T/hc.sent"; for _ in 1 2; do echo '{"hook_event_name":"PostToolUse"}' | python3 "$HERE/activity.py" hook "$SG" $SI coordinator; done
check "E1 reply timer: a message waiting over the limit is typed into the coordinator's terminal once; one sent just now is not yet" '[ "$(grep -c "^$SI-coordinator	\[reply timer\] Message msg:u2 has no reply in the chat" "$T/hc.sent")" = 1 ] && ! grep -q "msg:u3" "$T/hc.sent"'
check "E1 reply timer, reminder and deviation hooks: the coordinator runs the timer on each tool call and at the end of its turn; the builder hands out reminders on each tool call, records each message it gets as its progress row, and checks inside its forward hook, with time for two models" 'sperm coordinator | jq -e "(.hooks.PostToolUse[0].hooks[0].command | endswith(\"activity.py hook $SG $SI coordinator\")) and (.hooks.Stop[0].hooks[1].command | endswith(\"activity.py hook $SG $SI coordinator\")) and (.hooks.Stop[0].hooks[0].command | test(\"deviation.py check .* --hook\")) and .hooks.Stop[0].hooks[0].timeout == 330" >/dev/null && sperm builder | jq -e "(.hooks.PostToolUse[0].hooks[0].command | endswith(\"activity.py hook $SG $SI builder\")) and (.hooks.UserPromptSubmit[0].hooks[0].command | endswith(\"activity.py hook $SG $SI builder\")) and (.hooks.Stop[0].hooks | length == 1) and (.hooks.Stop[0].hooks[0].command | endswith(\"forward-reply.sh $SI builder\")) and .hooks.Stop[0].hooks[0].timeout == 330" >/dev/null'
check "stage: a new task is a plain chat with no steps; once a flow and size are recorded, stage and status show its step" '[ ! -f "$SG/stage.json" ] && python3 "$HERE/stages.py" start "$SG" feature journey >/dev/null && "$GS" stage $SI | grep -q "^Step 1 of 6: Brainstorm" && "$GS" status $SI | grep -q "^Step 1 of 6: "'
check "stage: the agent signs off with what it checked; an empty sign-off is refused" '! "$GS" stage $SI sign "" 2>/dev/null && "$GS" stage $SI sign "gaps listed" >/dev/null && jq -e ".signed.agent.what == \"gaps listed\"" "$SG/stage.json" >/dev/null'
check "stage: a task without stages says so" '! "$GS" stage tdemo 2>/dev/null'
check "reply check: the coordinator's end-of-turn hooks are the deviation check and the reply timer only, none sends its reply back" '! sperm coordinator | grep -q reply-check && sperm coordinator | jq -e ".hooks.Stop[0].hooks | length == 2" >/dev/null'
for m in "just fix the subject line" "Can you explain in detail why the reminder named the wrong person?" "how did this 500 happen?" "still don't get it" "where are we now?"; do
  jq -nc --arg t "$m" '{at: "2026-11-18T14:02:00Z", text: $t}' >>"$SG/talk-sent.jsonl"
done
FX='**Reminder emails: the subject line is fixed**'
check "E2 only a fix asked: two lines are refused; one bold line passes, marked as a fix" 'says "$GS" note $SI coordinator info "$FX"$'"'"'\n- more'"'"' re:4 | grep -q "one bold line" && [ "$("$GS" note $SI coordinator info "$FX" re:4 2>&1)" = ok ] && [ "$(tail -1 "$SG/inbox.jsonl" | jq -r .form)" = fix ]'
mkdir -p "$SG/reports"
printf '## For the human\nPoint 1 (reminder emails): the template read the booking owner, not the technician.\n\n## Cause: the template reads the wrong field\nThe reminder template takes the owner field.\n\n## Skills used\nponytail:ponytail\n' >"$SG/reports/why.md"
DN=$'**Reminder emails: the template read the wrong field**\nReport: Why the reminder named the wrong person'
check "E2 detail asked: a note without a report is refused; with a report whose headings state results it passes" 'says "$GS" note $SI coordinator info "$DN" re:5 | grep -q "name a report file" && [ "$("$GS" note $SI coordinator info "$DN" reports/why.md re:5 2>&1)" = ok ] && [ "$(tail -1 "$SG/inbox.jsonl" | jq -r .form)" = detail ]'
printf '## For the human\nPoint 1 (reminder emails): a lookup failed with a 500.\n\n## Request\nGET /api/reminders/7\nAuthorization: Bearer ***\n\n## Logs\n14:02:11 lookup started\n14:02:12 lookup failed\n\n## Where it broke\nThe lookup step.\n\n## Skills used\nponytail:ponytail\n' >"$SG/reports/how.md"
check "E2 how asked: a report without its Response is refused, naming it" 'says "$GS" check-report "$SG/reports/how.md" --form how | grep -q "needs .## Response"'
sed -i 's/^## Logs$/## Response\n500, body: lookup failed\n\n## Logs/' "$SG/reports/how.md"
check "E2 how asked: with Request, Response, timed Logs and where it broke it passes" '[ "$("$GS" check-report "$SG/reports/how.md" --form how 2>&1)" = ok ]'
sed -i 's/Bearer \*\*\*/Bearer abc123def456/' "$SG/reports/how.md"
check "E2 secrets: a token in the clear is refused at its line" 'says "$GS" check-report "$SG/reports/how.md" --form how | grep -q "line 6: an Authorization header with its value"'
printf '## For the human\nPoint 1 (reminder emails): a lookup failed with a 500.\n\n## Request\nGET /api/reminders/7\n\n## Response\n500\n\n## Logs\n14:02:11 aws AKIAIOSFODNN7EXAMPLE used\n14:02:12 pg url postgres://u:pa55word@db/x\n14:02:13 gh ghp_aBcDeFgHiJkLmNoPqRsT\n14:02:14 pat github_pat_11ABCDEFG0123456789x\n14:02:15 slack xoxb-1234-5678-abcdefgh\n14:02:16 key sk-proj-abcdefghij1234567890\n14:02:17 masked postgres://u:***@db/x\n14:02:18 the db answered stand-in-v4lue-q9 back\n\n## Where it broke\nThe lookup step.\n\n## Skills used\nponytail:ponytail\n' >"$SG/reports/how2.md"
H2="$(says "$GS" check-report "$SG/reports/how2.md" --form how)"
check "E2 secrets: an AWS key id, a password in a connection address, and GitHub, Slack and sk- tokens are each refused at their line; a masked address passes" 'grep -q "line 11: an AWS access key id" <<<"$H2" && grep -q "line 12: a password in a connection address" <<<"$H2" && for n in 13 14 15 16; do grep -q "line $n: a GitHub, Slack or API token" <<<"$H2" || exit 1; done && ! grep -q "line 17" <<<"$H2" && ! grep -q "line 18" <<<"$H2"'
mkdir -p "$SG/credentials" "$T/gpg-stub"; : >"$SG/credentials/DB_PASS.gpg"; printf '#!/bin/sh\necho stand-in-v4lue-q9\n' >"$T/gpg-stub/gpg"; chmod +x "$T/gpg-stub/gpg"
H2="$(export PATH="$T/gpg-stub:$PATH"; says "$GS" check-report "$SG/reports/how2.md" --form how)"
check "E2 secrets: a value of the task's own saved secret (loaded by secrets.sh, a stand-in gpg) is refused by its name, and the value is never printed" 'grep -q "line 18: the saved secret DB_PASS in the clear" <<<"$H2" && ! grep -q "stand-in-v4lue" <<<"$H2"'
rm -rf "$SG/credentials/DB_PASS.gpg" "$T/gpg-stub"
printf '## For the human\nPoint 1: the reminder story, start to finish.\n\n## 1. Booking: the owner was saved as the contact\nx\n\n## 2. Timeline\n| Time | What happened | Where |\n|---|---|---|\n| 14:05 | sent | mailer |\n| 14:02 | booked | app |\n| 14:07 | read | inbox |\n\n## Skills used\nponytail:ponytail\n' >"$SG/reports/again.md"
check "E2 again asked: the timeline must run in time order" 'says "$GS" check-report "$SG/reports/again.md" --form again | grep -q "the times rise"'
SN=$'**Reminder emails: building has not started**\n**What happened:**\n- The approach waits for your answer.\n**Nothing needed**'
check "E2 a status question answered by an info note (send_message) is its reply; an override with its reason passes and is logged" '[ "$("$GS" note $SI coordinator info "$SN" re:8 2>&1)" = ok ] && [ "$(tail -1 "$SG/inbox.jsonl" | jq -r "[.re, .form] | @tsv")" = "$(printf "8\tstatus")" ] && [ "$("$GS" note $SI coordinator info "$SN" re:8 --form plain "the user asked whether building started" 2>&1)" = ok ] && [ "$(jq -r "[.re, .rule, .form] | @tsv" "$SG/notes/form-overrides.jsonl")" = "$(printf "8\tstatus\tplain")" ]'
kg() { python3 "$HERE/cards.py" gate "$SG" "$SI" "$HERE/group.sh" "$1" <<<"$2" | jq -r '.hookSpecificOutput.permissionDecisionReason // empty'; }
fe() { jq -nc --arg t "$1" --arg f "$2" --arg d "$WS" '{tool_name: $t, tool_input: {file_path: $f, content: "x"}, cwd: $d}'; }
apr() {
  jq -n --argjson v "$(sed -n 's/^version: //p;/^---$/q' "$SG/plan.md")" '{type: "approval", kind: "approach", title: "How the reminder fix is built",
    why: "These are the exact steps, files and checks for the reminder fix", scope: "main issue",
    what_will_happen: ["The reminder text changes, then a new template file is added"], what_else_changes: [], after_approve_you_will_be_asked: ["Commit the change"],
    exact: {plan_version: $v, point: 1, rows: [1], steps: [{step: 1, what: "Change the reminder text", how: "edit a.txt"}, {step: 2, what: "Add the new template", how: "new file b.txt"}],
      files: [{repo: "api", path: "a.txt", change: "edit", why: "the text", step: 1}, {repo: "api", path: "b.txt", change: "new", why: "the template", step: 2}],
      commands: "none", systems: "none", constants: "none", data_changed: "none", data_deleted: "none", undo: "git restore a.txt; delete b.txt",
      check: [{case: "text", input: "a.txt", expected: "the new text"}, {case: "template", input: "b.txt", expected: "it is there"}],
      effort: "S: two small files", blast_radius: "reminders: only their text", untouched: "everything else"}} | '"${2:-.}" >"$SG/$1"
}
W1="$WS/api/a.txt" W2="$WS/api/b.txt"
at_stage() { jq ".stage = $2" "$1/stage.json" >"$1/stage.tmp" && mv "$1/stage.tmp" "$1/stage.json"; }
at_stage "$SG" 3
check "E4 G1 before any approach card is approved the builder changes no code; it still writes in the group folder" 'kg builder "$(fe Edit "$W1")" | grep -q "no approved approach card" && [ -z "$(kg builder "$(sh_call "echo x >> $SG/notes/builder.md")")" ]'
apr bad1.json '.exact.data_deleted = []'; apr bad2.json '.exact.check = [.exact.check[0]]'; apr bad3.json '.exact.plan_version = 1'; apr bad4.json '.exact.files[0].path = "nope.txt"'; apr bad5.json '.exact.rows = [9]'; apr bad6.json 'del(.exact.files[0].step)'
check "E3 approach card: an empty data line, a step with no check, a stale plan version, a file that is not there, a plan row that does not exist and a file with no step are each refused" 'says "$GS" card $SI bad1.json | grep -q "data_deleted. is empty: write .none." && says "$GS" card $SI bad2.json | grep -q "how the code will be confirmed: at least one" && says "$GS" card $SI bad3.json | grep -q "this card names version 1" && says "$GS" card $SI bad4.json | grep -q "nope.txt is not in api" && says "$GS" card $SI bad5.json | grep -q "Plan row 9 does not exist" && says "$GS" card $SI bad6.json | grep -q "names its .step." && ! ls "$SG/cards" | xargs -I{} jq -r .kind "$SG/cards/{}" | grep -q approach'
apr ap.json; o="$("$GS" card $SI ap.json 2>&1)"; CA="$(card_id "$o")"
check "E1 doing: a builder's total is its approach's steps; a step past the total and an unknown point are refused; a good one is recorded" 'says "$GS" doing $SI builder 1 1/5 "Changing the reminder text" | grep -q "has 2 steps" && says "$GS" doing $SI builder 1 3/2 "x" | grep -q "step 3 is past 2" && says "$GS" doing $SI tester 9 1/2 "x" | grep -q "no point 9" && [ "$("$GS" doing $SI builder 1 1/2 "Changing the reminder text")" = ok ] && [ "$(jq -c "[.point, .step, .total, .what]" "$SG/doing/builder.json")" = "[1,1,2,\"Changing the reminder text\"]" ]'
jq -c '{id, version, hash, kind, choice: "approve", text: "", at: "2026-11-27T00:00:00Z", by: "always"}' "$SG/cards/$CA.v1.json" >>"$SG/card-answers.jsonl"
check "E3 an approach card waits for the user's own click: Approve always never answers it, and the guard still refuses" '[ -n "$CA" ] && "$GS" cards $SI | grep -q "^$CA  *1  *approach  *waiting" && says "$GS" do $SI $CA | grep -q "still waits" && kg builder "$(fe Edit "$W1")" | grep -q "no approved approach card"'
jq -c '{id, version, hash, kind, choice: "approve", steps: {"2": "reject"}, text: "", at: "2026-11-27T00:00:01Z", by: "window"}' "$SG/cards/$CA.v1.json" >>"$SG/card-answers.jsonl"
o="$("$GS" do $SI $CA 2>&1)"
check "E3 approve then do: the starting point of every repository is saved, nothing is stamped, and do names the rejected step" 'grep -q "building may start on point 1" <<<"$o" && grep -q "Step 2 is not approved" <<<"$o" && jq -e ".repos | length == 1 and (to_entries[0].value.base_tree | length == 40)" "$SG/approach/$CA.base.json" >/dev/null && ! grep -rqs "Approved for local edits" "$SG/points"'
check "E3 granular: one step rejected keeps its file closed while the approved step's file is open" '[ -z "$(kg builder "$(fe Edit "$W1")")" ] && kg builder "$(fe Write "$W2")" | grep -q "belongs to step 2 of approach card $CA"'
check "E4 G2 a file on no approach card is refused, and the reason says to ask with QUESTION" 'kg builder "$(fe Edit "$WS/api/other.txt")" | grep -q "QUESTION Point <n> — need api/other.txt"'
check "E4 G3 the builder's shell writes are judged like its file tools: sed -i, a redirect and cp to an unlisted file are refused; to an approved one and the group folder they run" 'for c in "sed -i s/x/y/ api/other.txt" "cat /dev/null > api/other.txt" "cp api/a.txt api/other.txt"; do kg builder "$(sh_call "$c")" | grep -q "approach card" || { echo "not refused: $c"; exit 1; }; done; for c in "echo two >> api/a.txt" "echo x >> $SG/notes/builder.md" "git status"; do [ -z "$(kg builder "$(sh_call "$c")")" ] || { echo "refused: $c"; exit 1; }; done'
check "E4 G8 only the builder changes code: the coordinator and the tester are refused even an approved file; the tester writes its references" 'kg coordinator "$(sh_call "sed -i s/x/y/ api/a.txt")" | grep -q "Only the builder" && kg tester "$(fe Write "$W1")" | grep -q "Only the builder" && [ -z "$(kg tester "$(fe Write "$WS/references/case.json")")" ]'
check "E3 A7 no session writes the approach folder" 'kg builder "$(fe Write "$SG/approach/x.json")" | grep -q "only the engine writes it"'
apr ap2.json; o="$("$GS" card $SI ap2.json --replaces $CA 2>&1)"
check "E3 granular: while the revised version waits, the rejected step stays closed" '[ -f "$SG/cards/$CA.v2.json" ] && kg builder "$(fe Write "$W2")" | grep -q "belongs to step 2"'
answer "$SG/cards/$CA.v2.json" approve; o="$("$GS" do $SI $CA 2>&1)"
check "E3 granular: approving the revised version as a whole opens every step's files" 'grep -q "building may start on point 1" <<<"$o" && ! grep -q "not approved" <<<"$o" && [ -z "$(kg builder "$(fe Write "$W2")")" ] && [ -z "$(kg builder "$(fe Edit "$W1")")" ]'
echo '{"verdict": "match", "items": []}' >"$T/check.out"
echo extra >"$WS/api/c.txt"; ns0="$(wc -l <"$HC_STATE.sent")"
fr="$(jq -nc '{last_assistant_message: "Built step 1.", stop_hook_active: false}' | FORWARD_WAIT=0 FORWARD_TRIES=1 "$HERE/forward-reply.sh" $SI builder)"
DC="$(jq -r .card "$SG/approach/paused.json" 2>/dev/null)"
check "E5 a file not on the card, at the end of the builder's turn: a deviation card for the user, DEVIATION to the coordinator with the reply, and the builder's stop blocked once to ask its reason" 'jq -r .reason <<<"$fr" | grep -q "^DEVIATION: deviation card $DC .*REASON $DC" && [ "$(jq -r .kind "$SG/cards/$DC.v1.json")" = deviation ] && jq -e "[.exact.items[] | select(.path == \"c.txt\")] | length == 1" "$SG/cards/$DC.v1.json" >/dev/null && tail -n +$((ns0 + 1)) "$HC_STATE.sent" | grep -q "^$SI-coordinator	\[from the builder, end of its turn\] DEVIATION: deviation card $DC .*Work goes on.*Its reply: Built step 1.$"'
check "E5 while the deviation card waits, work goes on: an approved file can be changed" '[ -z "$(kg builder "$(fe Edit "$W1")")" ]'
answer "$SG/cards/$DC.v1.json" approve; o="$("$GS" do $SI $DC 2>&1)"
check "E5 Approve keeps the deviation: the pause ends and the kept file is open" 'grep -q "the user kept what deviation card $DC lists" <<<"$o" && [ ! -e "$SG/approach/paused.json" ] && [ -z "$(kg builder "$(fe Edit "$WS/api/c.txt")")" ]'
echo stray >"$WS/api/d.txt"; python3 "$HERE/deviation.py" check "$SG" >/dev/null; DR="$(jq -r .card "$SG/approach/paused.json")"; answer "$SG/cards/$DR.v1.json" reject; o="$(says "$GS" do $SI $DR)"
check "E5 Reject: the coordinator is told to have it put back; until then the builder may change only what the card lists" 'grep -q "the builder changes nothing else until it is put back. Send the builder .FIX Point <n> — put back what deviation card $DR lists" <<<"$o" && [ -f "$SG/approach/paused.json" ] && [ -z "$(kg builder "$(sh_call "rm api/d.txt")")" ] && kg builder "$(fe Edit "$W1")" | grep -q "put back only what it lists (api/d.txt)"'
rm "$WS/api/d.txt"; python3 "$HERE/deviation.py" check "$SG" >/dev/null
check "E5 once it is put back the next clean check ends the pause" '[ ! -e "$SG/approach/paused.json" ] && [ -z "$(kg builder "$(fe Edit "$W1")")" ]'
check "E5 the deviation checker's own cases pass (test_deviation.sh, stand-in models)" 'bash "$HERE/test_deviation.sh" >"$T/dev.log" 2>&1 || { grep -v "^ok" "$T/dev.log"; exit 1; }'
check "E6 every ai_sloth prompt names both levels of yes and the approach card; the role cards say the rest" 'grep -q "Two levels of yes" "$SG/prompts/builder.md" && grep -q "^| approach |" "$SG/prompts/coordinator.md" && grep -q "^## In an ai_sloth task" "$HERE/../roles/coordinator.md" && grep -q "points/<n>-approach.json" "$HERE/../roles/builder.md" && grep -q "group.sh doing <issue> tester" "$HERE/../roles/tester.md"'
check "R1 every ai_sloth prompt names the global notepads A to Z and how to read them; the copy is the test's own, never the user's" 'for r in coordinator builder tester; do grep -q "^- Global notepads, the user.s guidelines for every task: Code guidelines, Planning guidelines, Prettier guidelines, Session rules\.$" "$SG/prompts/$r.md" || exit 1; done; grep -q "mcp__notepad__guidelines" "$SG/prompts/builder.md" && grep -q "^| waiver |" "$SG/prompts/coordinator.md" && [ -f "$(dirname "$CLAUDE_GROUP_CONFIG")/notepads/Code guidelines.md" ]'
check "R2 R3 the rules checker's own cases pass (test_rules.py: notepads, every checker, the gate, waivers, plan rules)" 'python3 "$HERE/test_rules.py" >"$T/rules.log" 2>&1 || { grep -v "^ok" "$T/rules.log"; exit 1; }'
rm -f "$T/check.out"
jq -n '{type: "approval", kind: "linear-comment", title: "Post the fix note on the issue", why: "The fix is on staging and tested", scope: "main issue", what_will_happen: ["Post the comment below on the issue"], what_else_changes: [], exact: {issue: "PLA-9", issue_title: "Reminder emails name the wrong technician", body: "Fixed on staging.\n\nReminders now name the booked technician.", account: "your own Linear account"}}' >"$G9/lin.json"
jq '.exact.issue = "ABC-1"' "$G9/lin.json" >"$G9/lin-other.json"; cp "$G9/lin.json" "$SG/lin.json"
check "card: a Linear comment only on the task's own team; a task whose id is no issue key posts none" 'says "$GS" card sloth-pla-9 lin-other.json | grep -q "ABC-1 is not a PLA issue" && says "$GS" card $SI lin.json | grep -q "names no Linear team"'
"$GS" card sloth-pla-9 lin.json >/dev/null 2>&1; LB="$(jq -r .exact.body "$G9/cards/c1.v1.json")"
lin() { jq -nc --arg b "$1" '{tool_name: "mcp__claude_ai_Linear__save_comment", tool_input: {issueId: "pla-9", body: $b}}'; }
check "guard: a Linear comment is refused before its card is approved" 'gate "$(lin "$LB")" "$G9" sloth-pla-9 | grep -q "No approved card matches this Linear comment"'
answer "$G9/cards/c1.v1.json" approve
check "guard: the approved comment goes through word for word, once; one extra space or a second time is refused" 'gate "$(lin "$LB ")" "$G9" sloth-pla-9 | grep -q "No approved card matches" && [ -z "$(gate "$(lin "$LB")" "$G9" sloth-pla-9)" ] && gate "$(lin "$LB")" "$G9" sloth-pla-9 | grep -q "No approved card matches" && gate "$(jq -nc --arg b "$LB" "{tool_name: \"mcp__claude_ai_Linear__save_comment\", tool_input: {parentId: \"x\", body: \$b}}")" "$G9" sloth-pla-9 | grep -q "Only a new comment on an issue"'
jq -n '{type: "approval", kind: "slack-message", title: "Tell the releases channel it is merged", why: "The pull request is merged", scope: "main issue", what_will_happen: ["Send the message below to the channel"], what_else_changes: [], exact: {channel: "C123", channel_name: "#releases", text: "Merged: reminders now name the booked technician.", account: "your own Slack account"}}' >"$G9/slack.json"
"$GS" card sloth-pla-9 slack.json >/dev/null 2>&1; answer "$G9/cards/c2.v1.json" approve
slk() { jq -nc --arg c "$1" --arg m "$(jq -r .exact.text "$G9/cards/c2.v1.json")" '{tool_name: "mcp__claude_ai_Slack__slack_send_message", tool_input: {channel_id: $c, message: $m}}'; }
check "guard: the approved Slack message goes to the approved channel only, once" 'gate "$(slk C999)" "$G9" sloth-pla-9 | grep -q "No approved card matches this Slack message" && [ -z "$(gate "$(slk C123)" "$G9" sloth-pla-9)" ] && gate "$(slk C123)" "$G9" sloth-pla-9 | grep -q "No approved card matches" && "$GS" cards sloth-pla-9 | grep -q "^c2  *1  *slack-message  *used"'
echo '{"overrides": {"permissions": {"slack-message": "deny"}}}' >"$G9/pla-9.json"
check "permissions: a kind of card this task's settings deny cannot be asked for at all, and nothing is saved" 'n="$(ls "$G9/cards" | wc -l)"; says "$GS" card sloth-pla-9 slack.json | grep -q "permissions deny every slack-message card" && [ "$(ls "$G9/cards" | wc -l)" = "$n" ]'
rm -f "$G9/pla-9.json"
out_call() { local i="${2:-}"; jq -nc --arg t "mcp__claude_ai_$1" --argjson i "${i:-null}" --arg id "${3:-}" '{tool_name: $t, tool_input: ($i // {})} + (if $id == "" then {} else {tool_use_id: $id} end)'; }
check "guard: every Linear or Slack tool that writes is under the guard, allowed beforehand or not: a file upload, an issue change, a draft and a scheduled message are refused; tools that read run" 'grep -q "mcp__claude_ai_(Linear|Slack)__\.\*" "$T/hc.args.$SI-coordinator" && for t in Slack__slack_complete_file_upload Linear__save_issue Linear__prepare_file_upload Slack__slack_send_message_draft Slack__slack_schedule_message Slack__slack_add_reaction Linear__delete_comment; do gate "$(out_call "$t")" "$G9" sloth-pla-9 | grep -q "cannot be done from this session" || { echo "not refused: $t"; exit 1; }; done; for t in Slack__slack_read_channel Slack__slack_search_public Linear__get_issue Linear__list_comments; do [ -z "$(gate "$(out_call "$t")" "$G9" sloth-pla-9)" ] || { echo "refused: $t"; exit 1; }; done'
"$GS" card sloth-pla-9 slack.json >/dev/null 2>&1; answer "$G9/cards/c3.v1.json" approve; SM="$(jq -c '{channel_id: .exact.channel, message: .exact.text}' "$G9/cards/c3.v1.json")"
stands() { "$GS" cards sloth-pla-9 | grep -q "^c3  *1  *slack-message  *$1"; }
check "guard: a scheduled message does not spend the approval of a message sent now; a post that fails gives its approval back, once, and only for the call that used it" 'gate "$(out_call Slack__slack_schedule_message "$SM")" "$G9" sloth-pla-9 | grep -q "cannot be done from this session" && stands approved && [ -z "$(gate "$(out_call Slack__slack_send_message "$SM" call-1)" "$G9" sloth-pla-9)" ] && stands used && out_call Slack__slack_send_message "$SM" call-2 | python3 "$HERE/cards.py" release "$G9" && stands used && out_call Slack__slack_send_message "$SM" call-1 | python3 "$HERE/cards.py" release "$G9" && stands approved && [ -z "$(gate "$(out_call Slack__slack_send_message "$SM" call-3)" "$G9" sloth-pla-9)" ] && stands used && grep -q "\"PostToolUseFailure\":\[{\"matcher\":\"mcp__claude_ai_Linear__save_comment|mcp__claude_ai_Slack__slack_send_message\"" "$T/hc.args.$SI-coordinator" && grep -q "cards.py release $SG\"" "$T/hc.args.$SI-coordinator"'
"$GS" pad sloth-pla-9 builder "Test command" "pnpm test reminders runs the six cases" >/dev/null; "$GS" note sloth-pla-9 coordinator info "$N1" >/dev/null 2>&1; "$GS" pad sloth-pla-9 coordinator pin last >/dev/null
check "pad: a session writes on the task's notepad, pins a note it sent, and reads it all back; other groups have none" '[ "$(jq -c "[.id, .by, .title]" "$G9/notepad.jsonl" | tr "\n" " ")" = "[\"n1\",\"builder\",\"Test command\"] [\"n2\",\"coordinator\",\"Job links in reminder emails: tested\"] " ] && [ "$(sed -n 2p "$G9/notepad.jsonl" | jq -r .source.note | cut -c1-2)" = 20 ] && o="$("$GS" pad sloth-pla-9)" && grep -q "^## Test command   (n1, by builder" <<<"$o" && grep -q "4 of 4 cases pass" <<<"$o" && says "$GS" pad tdemo | grep -q "tasks started with ai_sloth" && grep -q "pad sloth-pla-9 <your role>" "$G9/prompts/builder.md"'
check "pad: a session changes only an entry it wrote and removes none; writing as the user is the window's alone, refused from a session's shell" 'says "$GS" pad sloth-pla-9 coordinator edit n1 "" "Changed by another" | grep -q "was written by builder" && says "$GS" pad sloth-pla-9 builder remove n1 | grep -q "only the user removes an entry" && [ "$("$GS" pad sloth-pla-9 builder edit n1 "" "pnpm test reminders runs the six cases")" = "changed n1 on the notepad" ] && [ "$(wc -l <"$G9/notepad.jsonl")" = 3 ] && refused "$HERE/group.sh pad sloth-pla-9 you Title text" "$HERE/group.sh pad sloth-pla-9 you remove n1" && runs "$HERE/group.sh pad sloth-pla-9 builder Title text" "$HERE/group.sh pad sloth-pla-9" && [ "$("$GS" pad sloth-pla-9 you edit n1 "" "pnpm test reminders runs the six cases")" = "changed n1 on the notepad" ]'
printf '%s' '{"type":"flow","question":"Where does a reminder email get the technician name?","title":"The name comes from the job, not the schedule","summary":"The reminder job reads the job record and fills the email template.","nodes":[{"id":"cron","label":"Reminder job"},{"id":"job","label":"Job record"},{"id":"tpl","label":"Email template","mark":"good"}],"edges":[{"from":"cron","to":"job","label":"1 reads"},{"from":"job","to":"tpl","label":"2 fills"}]}' >"$T/flow.json"
jq -c '.edges[1].to = "db2"' "$T/flow.json" >"$T/flow-bad.json"; np="$(wc -l <"$G9/inbox.jsonl")"
printf '%s' '{"type":"chart","question":"Which step takes the longest?","title":"The lookup takes most of the time","summary":"Of three steps the lookup takes 41 seconds, the others under ten.","tag":"illustrative","mark":"bar","data":{"values":[{"step":"lookup","seconds":41},{"step":"render","seconds":8},{"step":"send","seconds":3}]},"encoding":{"x":{"field":"step","type":"nominal","title":"Step"},"y":{"field":"seconds","type":"quantitative","title":"Seconds"}}}' >"$T/chart.json"
oc="$("$GS" note sloth-pla-9 coordinator info "$N1" --with "$T/chart.json" 2>&1)"; nc="$(tail -1 "$G9/inbox.jsonl" | jq -r '[.picture.type, .picture.mark] | @tsv')"; np="$(wc -l <"$G9/inbox.jsonl")"
check "picture: a note can carry a bar or line chart too" '[ "$oc" = ok ] && [ "$nc" = "chart	bar" ] && grep -q "\"type\": \"chart\"" "$G9/prompts/coordinator.md"'
printf 'not really a picture' >"$T/shot.png"; printf 'x' >"$T/notes.txt"
oi="$("$GS" note sloth-pla-9 coordinator info "$N1" --image "$T/shot.png" 2>&1)"; ri="$(tail -1 "$G9/inbox.jsonl")"; np="$(wc -l <"$G9/inbox.jsonl")"
check "screenshot: a note can carry picture files, copied into the task's folder; another kind of file or a missing one is refused; sessions are told, and told to answer in the chat rather than on a web page" '[ "$oi" = ok ] && [ "$(jq -r "[.files[0].name, .files[0].kind] | @tsv" <<<"$ri")" = "shot.png	image" ] && f="$(jq -r ".files[0].path" <<<"$ri")" && [ "$(dirname "$f")" = "$G9/attachments" ] && cmp -s "$f" "$T/shot.png" && says "$GS" note sloth-pla-9 coordinator info "$N1" --image "$T/notes.txt" | grep -q "takes a png, jpg, gif or webp file" && says "$GS" note sloth-pla-9 coordinator info "$N1" --image "$T/none.png" | grep -q "not found" && says "$GS" note tdemo coordinator info "$N1" --image "$T/shot.png" | grep -q "is for tasks started with ai_sloth" && [ "$(wc -l <"$G9/inbox.jsonl")" = "$np" ] && grep -q -- "--image <file>" "$G9/prompts/coordinator.md" && grep -q "Answer in the chat, not on a web page" "$G9/prompts/coordinator.md"'
np="$(wc -l <"$G9/inbox.jsonl")"
op="$("$GS" note sloth-pla-9 coordinator info "$N1" --with "$T/flow.json" 2>&1)"
check "picture: a note can carry one flow chart; a chart that breaks a rule is refused with the reason and nothing is sent; outside ai_sloth there is no such option" '[ "$op" = ok ] && [ "$(tail -1 "$G9/inbox.jsonl" | jq -r "[.picture.type, (.picture.nodes | length)] | @tsv")" = "flow	3" ] && says "$GS" note sloth-pla-9 coordinator info "$N1" --with "$T/flow-bad.json" | grep -q "The picture (flow-bad.json): arrow 2 names box db2, which does not exist." && says "$GS" note sloth-pla-9 coordinator info "$N1" --with "$T/none.json" | grep -q "The picture (none.json)" && [ "$(wc -l <"$G9/inbox.jsonl")" = "$((np + 1))" ] && says "$GS" note tdemo coordinator info "$N1" --with "$T/flow.json" | grep -q "is for tasks started with ai_sloth" && grep -q -- "--with <file.json>" "$G9/prompts/coordinator.md"'
pad() { printf '%s' "${N1/cases pass./cases pass $(printf 'word %.0s' $(seq $(($1 - 15))))}"; }
TB=$'| Case | Result |\n|---|---|\n| one | passed |'
np="$(wc -l <"$G9/inbox.jsonl")"
check "length: 99 words pass plain; 101 without a table are refused, naming a real table, chart or diagram; nothing is sent" '[ "$("$GS" note sloth-pla-9 coordinator info "$(pad 99)" 2>&1)" = ok ] && says "$GS" note sloth-pla-9 coordinator info "$(pad 101)" | grep -q "Over 100 words: put the comparison or sequence in a real table, chart or diagram" && [ "$(wc -l <"$G9/inbox.jsonl")" = "$((np + 1))" ]'
check "length: 101 words with a table pass; 501 with a table are refused, naming a report" 't="$(pad 97)"; [ "$("$GS" note sloth-pla-9 coordinator info "${t/\*\*Nothing needed\*\*/$TB
**Nothing needed**}" 2>&1)" = ok ] && t="$(pad 497)" && says "$GS" note sloth-pla-9 coordinator info "${t/\*\*Nothing needed\*\*/$TB
**Nothing needed**}" | grep -q "Over 500 words: write a report with pictures"'
mkdir -p "$G9/reports"; printf '## For the human\nPoint 1: built, six of six cases pass.\n' >"$G9/reports/demo-report.md"; "$GS" note sloth-pla-9 coordinator info "$N1" reports/demo-report.md >"$T/rep.out" 2>&1 || true
printf '## For the human\nPoint 1: built, seven of seven cases pass.\n' >"$G9/reports/demo-report.md"; "$GS" note sloth-pla-9 coordinator info "$N1" reports/demo-report.md >>"$T/rep.out" 2>&1 || true
check "reports: a report file a note names is put on the notepad, and changed there when the report changes, never added twice; every session is told reports go on the notepad" '[ "$(grep -c "^ok" "$T/rep.out")" = 2 ] && [ "$("$GS" pad sloth-pla-9 | grep -c "^## demo-report.md")" = 1 ] && "$GS" pad sloth-pla-9 | grep -q "seven of seven" && ! "$GS" pad sloth-pla-9 | grep -q "six of six" && for r in coordinator builder tester; do grep -q "Every report goes on the notepad" "$SG/prompts/$r.md" && grep -q "mcp__notepad__write" "$SG/prompts/$r.md" || exit 1; done'
QN=$'**Job links in reminder emails: one decision for you**\n**What happened:**\n- The fix is tested: 4 of 4 cases pass.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| 1. Which reminders get the fix? | Texts and emails share the code | Emails only: texts stay as they are. Both: texts change too | Emails only |'
o="$("$GS" note sloth-pla-9 coordinator question "$QN" --answer one --choice "Emails only" --choice "Emails and texts" 2>&1)"
check "question: a question note can say how the window lets the user answer it (one choice, several, or typed)" '[ "$o" = ok ] && [ "$(tail -1 "$G9/inbox.jsonl" | jq -c .answer)" = "{\"type\":\"one\",\"choices\":[\"Emails only\",\"Emails and texts\"]}" ] && says "$GS" note sloth-pla-9 coordinator question "$QN" --answer one --choice "Only one" | grep -q "needs 2 to 6" && says "$GS" note sloth-pla-9 coordinator info "$N1" --answer text | grep -q "belong to a question" && says "$GS" note sloth-pla-9 coordinator question "$QN" --answer pick | grep -q "text (the user types), one" && says "$GS" note tdemo coordinator question "$QN" --answer text | grep -q "tasks started with ai_sloth"'
rm -f "$T/check.args" "$T/check.out"; NB=$'**Reminder emails: the builder finished**\n**What happened:**\n- The builder made the change and 4 of 4 cases pass.\n**Nothing needed**'
o="$("$GS" note sloth-pla-9 coordinator info "$NB" 2>&1)"; tb="$(tail -1 "$G9/inbox.jsonl")"; [ "$o" = ok ] || echo "  the note command said: $o"
rdcheck "words: a team word comes with its meaning on the note itself, with no Words line and no model call" '[ "$o" = ok ] && jq -e ".terms.builder | length > 5" <<<"$tb" >/dev/null && ! jq -r .text <<<"$tb" | grep -q "^Words:" && [ ! -f "$T/check.args" ]'
NJ=$'**Reminder emails: sign-in checked**\n**What happened:**\n- Technicians use the scanner login before the work list opens.\n**Nothing needed**'
echo '{"jargon": ["scanner login"]}' >"$T/check.out"; n0="$(wc -l <"$G9/inbox.jsonl")"; o="$(says "$GS" note sloth-pla-9 coordinator info "$NJ")"
check "words: a coined name nothing explains goes to the small model once; what it calls jargon is a warning: the note goes through and the word waits on the Words list, not explained yet" '[ "$o" = ok ] && [ "$(wc -l <"$G9/inbox.jsonl")" = "$((n0 + 1))" ] && grep -q "Phrases: scanner login; work list; " "$T/check.args" && grep -q "\"work list\"" "$G9/terms-plain.jsonl" && [ "$(python3 "$HERE/terms.py" list "$G9" | jq -c ".[] | select(.term == \"scanner login\") | [.source, .status]")" = "[\"check\",\"unexplained\"]" ]'
rm -f "$T/check.args"; o="$("$GS" note sloth-pla-9 coordinator info "$NJ" --term "scanner login=the sign-in screen on the handheld scanner" 2>&1)"
check "words: with the writer's meaning the note goes through, and the model is not asked again (nothing is left to judge)" '[ "$o" = ok ] && [ "$(tail -1 "$G9/inbox.jsonl" | jq -r ".terms[\"scanner login\"]")" = "the sign-in screen on the handheld scanner" ] && [ ! -f "$T/check.args" ] && [ "$(python3 "$HERE/terms.py" list "$G9" | jq -c ".[] | select(.term == \"scanner login\") | [.source, .status]")" = "[\"writer\",\"new\"]" ]'
o="$("$GS" note sloth-pla-9 coordinator info "$NJ" 2>&1)"
check "words: a term explained once in the task needs no second explanation" '[ "$o" = ok ] && [ "$(tail -1 "$G9/inbox.jsonl" | jq -r ".terms[\"scanner login\"]")" = "the sign-in screen on the handheld scanner" ] && [ ! -f "$T/check.args" ]'
python3 "$HERE/terms.py" mark "$G9" dropped "scanner login"
check "words: a word the user dropped may not be used again, with or without a new meaning; a meaning for a word the note lacks is refused" 'says "$GS" note sloth-pla-9 coordinator info "$NJ" | grep -q "asked not to use the word \"scanner login\"" && says "$GS" note sloth-pla-9 coordinator info "$NJ" --term "scanner login=another meaning" | grep -q "asked not to use" && says "$GS" note sloth-pla-9 coordinator info "$NB" --term "gate B=the second check" | grep -q "the note does not use \"gate B\"" && says "$GS" note tdemo coordinator info "$N1" --term "x=y" | grep -q "tasks started with ai_sloth"'
rm -f "$T/check.out" "$T/check.args"
WS3="$T/work/sloth-notes"; mkdir -p "$WS3"; "$SL" start "$WS3" >/dev/null; "$SL" start / >"$T/sl9.log"
check "ai_sloth finds a task by the id it lists, also one that begins with sloth-; the root folder / gets the name task" 'l="$("$SL" logs sloth-notes coordinator)" && [ "$l" = "screen of sloth-sloth-notes-coordinator" ] && grep -q "started task in /: coordinator (preset" "$T/sl9.log" && [ "$(cat "$T/hc/sloth-task-coordinator")" = / ]'
"$SL" stop task >/dev/null; "$SL" stop sloth-notes >/dev/null
printf 'n\n' | script -qec "'$SL' rm pla-9" /dev/null >/dev/null 2>&1 || true
check "ai_sloth rm asks first; a no deletes nothing" '[ -f "$T/spaces/sloth-pla-9/group.json" ] && [ -f "$T/hc/sloth-pla-9-coordinator" ]'
printf 'y\n' | script -qec "'$SL' rm pla-9" /dev/null >"$T/sl8.log" 2>&1
check "ai_sloth rm after a yes: sessions and the task's notes go, your folder stays" '[ ! -e "$T/spaces/sloth-pla-9" ] && ! ls "$T/hc" | grep -q "^sloth-pla-9-" && [ -d "$WS2" ] && grep -q "your folder $WS2 is as it was" "$T/sl8.log"'
check "settings: the module's own checks pass (presets, steps, side bar, overrides, a broken file)" 'python3 "$HERE/settings.py" --selftest >/dev/null && python3 "$HERE/task_record.py" --selftest >/dev/null'
WP="$T/work/presets"; mkdir -p "$WP/low" "$WP/high" "$WP/pair" "$WP/bad"
check "the default preset (zuper here, set in config.json): the three sessions as they always were, and their prompts say nothing new" '[ "$(jq -c "[.preset, .roles, (.agents.tester | {role, model, effort, instructions}), .models.coordinator]" "$SG/group.json")" = "[\"zuper\",[\"coordinator\",\"builder\",\"tester\"],{\"role\":\"tester\",\"model\":\"sonnet\",\"effort\":\"medium\",\"instructions\":\"\"},{\"model\":\"opus\",\"effort\":\"high\"}]" ] && ! grep -q "Your team in this task" "$SG/prompts/coordinator.md" "$SG/prompts/builder.md" && ! grep -q "Extra instructions for you" "$SG/prompts/builder.md"'
"$SL" start pre-low "$WP/low" --low >"$T/p1.log"; PL="$T/spaces/sloth-pre-low"
check "preset low: one session that plans and builds, on its own model and effort, with the approval guard" 'grep -q "started pre-low in $WP/low: coordinator (preset low)" "$T/p1.log" && [ "$(jq -c "[.preset, .roles, .card, .front]" "$PL/group.json")" = "[\"low\",[\"coordinator\"],\"solo\",\"ai_sloth\"]" ] && [ "$(ls "$T/hc" | grep -c "^sloth-pre-low-")" = 1 ] && a="$(cat "$T/hc.args.sloth-pre-low-coordinator")" && grep -q -- "--model sonnet --effort medium" <<<"$a" && grep -qF "Edit(/$WP/low/**)" <<<"$a" && grep -q "cards.py gate" <<<"$a" && after_env "$PL/prompts/coordinator.md" | head -1 | grep -qi solo && ! grep -q "Your team in this task" "$PL/prompts/coordinator.md"'
"$SL" start pre-high "$WP/high" --high >"$T/p2.log"; kinds_up sloth-pre-high
check "preset high: the three kinds of session on the strongest model" 'for x in "coordinator opus high" "builder opus high" "tester opus medium"; do set -- $x; grep -q -- "--model $2 --effort $3" "$T/hc.args.sloth-pre-high-$1" || exit 1; done; [ "$(jq -r .preset "$T/spaces/sloth-pre-high/group.json")" = high ]'
printf '%s\n' '{"preset": "pair", "presets": {"pair": {"agents": [' \
  '{"role": "coordinator", "model": "sonnet", "effort": "high"},' \
  '{"role": "builder", "model": "opus", "effort": "xhigh", "instructions": "Only touch the api folder."},' \
  '{"name": "builder2", "role": "builder", "model": "haiku", "effort": "low"}],' \
  '"steps": ["Plan", {"name": "Staging", "when": {"file": "reports/staging.md"}}], "side_bar": ["team", "files"]}}}' >"$CLAUDE_GROUP_CONFIG"
"$SL" start pre-pair "$WP/pair" >"$T/p3.log"; PP="$T/spaces/sloth-pre-pair"; kinds_up sloth-pre-pair
check "a preset of your own, set as the default in config.json: its sessions start, each by its name, role card, model and effort" 'grep -q "started pre-pair in $WP/pair: coordinator (preset pair)" "$T/p3.log" && grep -q -- "--model haiku --effort low" "$T/hc.args.sloth-pre-pair-builder2" && grep -q -- "--model opus --effort xhigh" "$T/hc.args.sloth-pre-pair-builder" && grep -q -- "--model sonnet --effort high" "$T/hc.args.sloth-pre-pair-coordinator" && [ "$(cat "$T/hc/sloth-pre-pair-builder2")" = "$WP/pair" ] && cmp -s <(after_env "$PP/prompts/builder2.md" | sed -n "1,5p") <(sed -n "1,5p" "$HERE/../roles/builder.md")'
check "a second builder is the coordinator's child, may edit the folder, forwards its replies under its own name, and may not commit" 'a="$(cat "$T/hc.args.sloth-pre-pair-builder2")"; grep -q -- "--parent sloth-pre-pair-coordinator" <<<"$a" && grep -qF "Edit(/$WP/pair/**)" <<<"$a" && grep -q "forward-reply.sh sloth-pre-pair builder2" <<<"$a" && grep -qF "Bash(git commit*)" <<<"$a" && grep -q "You are the builder named builder2 of the session group" <<<"$a"'
check "every session of an unusual team is told who is in it; instructions reach only the session they are for; no tester and several builders are spelled out" 'c="$PP/prompts/builder2.md"; grep -q "Your team in this task" "$c" && grep -q "^| builder | builder |  *|" "$c" && grep -q "^| coordinator | coordinator |  *|" "$c" && grep -q "This team has no tester" "$c" && grep -q "Several builders share one working folder" "$c" && grep -q "^| builder2 | builder | this is you |" "$c" && grep -q "Only touch the api folder." "$PP/prompts/builder.md" && ! grep -q "Only touch the api folder." "$c" "$PP/prompts/coordinator.md" && ! grep -q "Your team in this task" "$PP/prompts/coordinator.md"'
check "a notepad entry and a restart take a session by its own name; a name the task does not have is refused" '"$GS" pad sloth-pre-pair builder2 "From the second builder" "It works." >/dev/null && "$GS" pad sloth-pre-pair | grep -q "by builder2" && says "$GS" pad sloth-pre-pair tester "x" "y" | grep -q "must be one of this task.s sessions: coordinator builder builder2" && says "$GS" note sloth-pre-pair tester info "x" | grep -q "must be one of this task.s sessions" && "$GS" restart sloth-pre-pair builder2 | grep -q "started sloth-pre-pair-builder2" && says "$GS" restart sloth-pre-pair tester | grep -q "role must be one of: conversation coordinator builder builder2"'
check "ai_sloth ls names a session beyond the usual three; status shows each one's role card, model and effort; logs knows it by name" 'l="$("$SL" ls)"; grep -q "^pre-pair  *idle  *idle  *-  *$WP/pair  builder2: idle" <<<"$l" && grep -q "^pre-low  *idle  *-  *-  *$WP/low$" <<<"$l" && s="$("$SL" status pre-pair)" && grep -q "^Preset  *pair" <<<"$s" && grep -q "^builder2  *builder  *haiku  *low  *idle" <<<"$s" && "$SL" status pre-low | grep -q "^coordinator  *solo  *sonnet  *medium  *idle" && [ "$("$SL" logs pre-pair builder2)" = "screen of sloth-pre-pair-builder2" ] && ! "$SL" logs pre-pair tester 2>"$T/p4.log" && grep -q "no session named tester; it has: coordinator builder builder2" "$T/p4.log"'
check "the steps and the side bar a task shows come from its preset; the task's own overrides change them; a mistake falls back and is named" 'ft() { python3 -c "import sys, json; sys.path.insert(0, sys.argv[1]); import settings; print(json.dumps(settings.for_task(sys.argv[2])))" "$HERE" "$1"; }; [ "$(ft "$PP" | jq -c "[.preset, [.steps[].name], .side_bar, .problem]")" = "[\"pair\",[\"Plan\",\"Staging\"],[\"team\",\"files\"],null]" ] && [ "$(ft "$PL" | jq -c "[.preset, (.steps | length), (.side_bar | length)]")" = "[\"low\",6,7]" ] && echo "{\"overrides\": {\"side_bar\": [\"steps\"], \"steps\": [\"Plan\", \"Done\"]}}" >"$PP/pre-pair.json" && [ "$(ft "$PP" | jq -c "[[.steps[].name], .side_bar]")" = "[[\"Plan\",\"Done\"],[\"steps\"]]" ] && echo "{\"overrides\": {\"side_bar\": [\"nope\"]}}" >"$PP/pre-pair.json" && ft "$PP" | jq -e "(.side_bar | length) == 7 and (.problem | test(\"side_bar is a list of\"))" >/dev/null; rm -f "$PP/pre-pair.json"'
check "ai_sloth preset: lists them with the default marked, saves a task's own under a name and a copy of the default to edit, and deletes one; a built-in cannot be deleted" 'p="$("$SL" preset)"; grep -q "^pair \*  *yours  *coordinator (sonnet, high), builder (opus, xhigh), builder2 (haiku, low)" <<<"$p" && grep -q "^low  *built in  *coordinator (sonnet, medium)" <<<"$p" && "$SL" preset save quick pre-low >/dev/null && [ "$(jq -c ".presets.quick.agents | map([.name, .role, .model])" "$CLAUDE_GROUP_CONFIG")" = "[[\"coordinator\",\"solo\",\"sonnet\"]]" ] && "$SL" preset save mine >/dev/null && [ "$(jq -r ".presets.mine.agents | length" "$CLAUDE_GROUP_CONFIG")" = 3 ] && "$SL" preset show quick | jq -e ".steps | length == 6" >/dev/null && "$SL" preset rm quick >/dev/null && [ "$(jq -r ".presets | has(\"quick\")" "$CLAUDE_GROUP_CONFIG")" = false ] && ! "$SL" preset rm low 2>/dev/null && "$SL" settings | grep -q "Settings file: $CLAUDE_GROUP_CONFIG"'
check "a task that exists keeps the sessions it started with: another preset on its start is said, not applied" '"$SL" start pre-low "$WP/low" --high >/dev/null 2>"$T/p5.log"; grep -q "already exists with preset low; --high is not applied" "$T/p5.log" && [ "$(jq -c "[.preset, .roles]" "$PL/group.json")" = "[\"low\",[\"coordinator\"]]" ] && [ "$(ls "$T/hc" | grep -c "^sloth-pre-low-")" = 1 ]'
n2="$(ls "$T/hc" | wc -l)"
check "a preset that cannot be used starts nothing and says why: an unknown name, no custom one yet, a team without a builder, a settings file that is not JSON" '! "$SL" start pre-bad "$WP/bad" --preset nope 2>"$T/p6.log" && grep -q "no preset named nope. There are: low, medium, high, pair, mine" "$T/p6.log" && ! "$SL" start pre-bad "$WP/bad" --custom 2>"$T/p7.log" && grep -q "ai_sloth preset save custom" "$T/p7.log" && cp "$CLAUDE_GROUP_CONFIG" "$T/config.keep" && echo "{\"presets\": {\"solo2\": {\"agents\": [{\"role\": \"coordinator\"}]}}}" >"$CLAUDE_GROUP_CONFIG" && ! "$SL" start pre-bad "$WP/bad" --preset solo2 2>"$T/p8.log" && grep -q "needs at least one session with role builder" "$T/p8.log" && echo "{not json" >"$CLAUDE_GROUP_CONFIG" && ! "$SL" start pre-bad "$WP/bad" 2>"$T/p9.log" && grep -q "is not valid JSON" "$T/p9.log" && [ ! -e "$T/spaces/sloth-pre-bad" ] && [ "$(ls "$T/hc" | wc -l)" = "$n2" ]; cp "$T/config.keep" "$CLAUDE_GROUP_CONFIG"'
"$SL" stop pre-pair >"$T/p10.log"
check "ai_sloth stop stops every session of the task, whatever it is called; resume brings each back" '! ls "$T/hc" | grep -q "^sloth-pre-pair-" && grep -q "stopped sloth-pre-pair-builder2" "$T/p10.log" && "$SL" resume pre-pair >/dev/null && [ "$(ls "$T/hc" | grep -c "^sloth-pre-pair-")" = 3 ]'
"$T/bin/hc" kill sloth-pre-pair-builder; "$T/bin/hc" kill sloth-pre-pair-builder2
check "ai_sloth resume <id> <session> brings back that session alone (the window's restart); a name the task does not have is refused" '"$SL" resume pre-pair builder2 >/dev/null && [ -f "$T/hc/sloth-pre-pair-builder2" ] && [ ! -f "$T/hc/sloth-pre-pair-builder" ] && ! "$SL" resume pre-pair nobody 2>/dev/null && "$SL" resume pre-pair >/dev/null && [ -f "$T/hc/sloth-pre-pair-builder" ]'
cp "$CLAUDE_GROUP_CONFIG" "$T/config.before"; ns0="$(wc -l <"$T/hc.sent" 2>/dev/null || echo 0)"
printf 'Review every diff for missing tests.\nSay which file lacks one.\n' | "$SL" member pre-pair add reviewer readonly haiku >"$T/m1.log" 2>&1
RV="$PP/prompts/reviewer.md"; ra="$T/hc.args.sloth-pre-pair-reviewer"
check "member: added to the running task's group.json only (never a preset, never config.json), started as the coordinator's child on its model" 'grep -q "added reviewer (readonly, haiku) to sloth-pre-pair" "$T/m1.log" && [ "$(jq -c "[.roles, .agents.reviewer.role, .agents.reviewer.model, .agents.reviewer.member, (.sessions.reviewer | length), .cwd.reviewer]" "$PP/group.json")" = "[[\"coordinator\",\"builder\",\"builder2\",\"reviewer\"],\"readonly\",\"haiku\",true,36,\"$WP/pair\"]" ] && cmp -s "$CLAUDE_GROUP_CONFIG" "$T/config.before" && grep -q -- "--parent sloth-pre-pair-coordinator" "$ra" && grep -q -- "--model haiku" "$ra" && grep -q -- "--session-id $(jq -r .sessions.reviewer "$PP/group.json")" "$ra"'
check "member: its prompt is the environment section, the base card and the user's text, and says it reports to the coordinator" 'head -1 "$RV" | grep -q "^## Your environment" && grep -q "You are the session named reviewer (role card: readonly)" "$RV" && grep -q "^# Role card: read-only member" "$RV" && grep -q "^Review every diff for missing tests.$" "$RV" && grep -q "^Say which file lacks one.$" "$RV" && grep -q "You report to the coordinator" "$RV"'
check "member: the coordinator gets one message naming it, its base and the user's text; nobody else is told" '[ "$(tail -n +$((ns0 + 1)) "$T/hc.sent" | grep -c .)" = 1 ] && tail -1 "$T/hc.sent" | grep -q "^sloth-pre-pair-coordinator	\[from the user\] I added a team member to this task: reviewer (starts from the readonly card, model haiku)\..*Its role, in my words: Review every diff for missing tests. Say which file lacks one."'
at_stage "$PP" 3
rg() { python3 "$HERE/cards.py" gate "$PP" sloth-pre-pair "$HERE/group.sh" ${2:+"$2"} <<<"$1" | jq -r ".hookSpecificOutput.permissionDecisionReason // empty"; }
pc() { jq -nc --arg c "$1" --arg d "$WP/pair" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}'; }
pw() { jq -nc --arg f "$1" --arg d "$WP/pair" '{tool_name: "Write", tool_input: {file_path: $f, content: "x"}, cwd: $d}'; }
check "member readonly: permissions edit only the group folder; the guard (told its kind) refuses a code edit by a file tool or the shell, and lets reading, tests and group-folder writes run" 'a="$(cat "$ra")"; grep -qF "Edit(/$PP/notes/**)" <<<"$a" && ! grep -qF "Edit(/$WP/pair/**)" <<<"$a" && grep -q "cards.py gate $PP sloth-pre-pair $HERE/group.sh readonly" <<<"$a" && grep -q "forward-reply.sh sloth-pre-pair reviewer" <<<"$a" && for c in "echo x > a.txt" "sed -i s/a/b/ a.txt" "cp $PP/notes/x.md a.txt" "rm a.txt" "git checkout -- a.txt" "touch new.ts"; do rg "$(pc "$c")" readonly | grep -q "read-only member" || { echo "not refused: $c"; exit 1; }; done; rg "$(pw "$WP/pair/a.txt")" readonly | grep -q "read-only member" && for c in "cat a.txt" "grep -rn foo --include=*.ts ." "git diff" "python3 -m pytest -q 2>&1 | tail -3" "echo found >> $PP/notes/reviewer.md"; do [ -z "$(rg "$(pc "$c")" readonly)" ] || { echo "refused: $c"; exit 1; }; done; [ -z "$(rg "$(pw "$PP/reports/review.md")" readonly)" ] && rg "$(pw "$WP/pair/a.txt")" builder | grep -q "no approved approach card"'
check "guard: nothing outside the task's folders is changed, by a file tool, the shell, git or a global install; the group folder, temp and reading run" 'for c in "echo x > /srv/elsewhere/a.txt" "sed -i s/a/b/ /srv/elsewhere/a.txt" "cp a.txt /srv/elsewhere/" "rm /srv/elsewhere/a.txt" "git -C /srv/elsewhere add ." "npm install -g left-pad"; do rg "$(pc "$c")" builder | grep -q "changes nothing outside" || { echo "not refused: $c"; exit 1; }; done; rg "$(pw "/srv/elsewhere/x.ts")" builder | grep -q "changes nothing outside" && for c in "echo x > $PP/reports/r.md" "echo x > /tmp/scratch.txt" "cat /srv/elsewhere/a.txt" "git -C /srv/elsewhere log -1" "npm install"; do [ -z "$(rg "$(pc "$c")" builder)" ] || { echo "refused: $c"; exit 1; }; done; [ -z "$(rg "$(pw "$PP/reports/r.md")" builder)" ]'
check "member: a session cannot add a member (that is the user's)" 'rg "$(pc "$HERE/group.sh member sloth-pre-pair add x readonly haiku")" | grep -q .'
j0="$(cat "$PP/group.json")"
check "member: a taken or bad name, an unknown base or model, or an empty or too long text is refused, and nothing is saved" 'for a in "builder2 readonly haiku" "coordinator tester opus" "Bad readonly haiku" "toolongname1 readonly haiku" "9lives readonly haiku" "x admin haiku" "x readonly gpt"; do ! echo "text" | "$SL" member pre-pair add $a 2>/dev/null || { echo "taken: $a"; exit 1; }; done; ! echo "" | "$SL" member pre-pair add x readonly haiku 2>/dev/null && ! head -c 4001 /dev/zero | tr "\0" a | "$SL" member pre-pair add x readonly haiku 2>"$T/m2.err" && grep -q "4000 at most" "$T/m2.err" && [ "$(cat "$PP/group.json")" = "$j0" ]' 
"$SL" stop pre-low >/dev/null 2>&1
check "member: a stopped task takes no member (resume it first)" '! echo t | "$SL" member pre-low add x readonly haiku 2>"$T/m3.err" && grep -q "is not running; resume it first" "$T/m3.err"'
echo "Check the docs." | "$SL" member pre-pair add temp readonly haiku >/dev/null 2>&1
"$SL" member pre-pair remove temp >"$T/m5.log" 2>&1
check "member remove: the session stops and leaves group.json; the coordinator is told" 'grep -q "^removed temp from sloth-pre-pair$" "$T/m5.log" && [ ! -e "$T/hc/sloth-pre-pair-temp" ] && [ "$(jq -c "[.roles, .agents.temp, .sessions.temp, .cwd.temp]" "$PP/group.json")" = "[[\"coordinator\",\"builder\",\"builder2\",\"reviewer\"],null,null,null]" ] && tail -1 "$T/hc.sent" | grep -q "^sloth-pre-pair-coordinator	\[from the user\] I removed the team member temp from this task"'
j1="$(cat "$PP/group.json")"
check "member remove: only what the user added; coordinator, builder and tester stay, and a wrong name changes nothing" '! "$SL" member pre-pair remove coordinator 2>/dev/null && ! "$SL" member pre-pair remove builder2 2>"$T/m6.err" && grep -q "no member named .builder2. that you added" "$T/m6.err" && [ "$(cat "$PP/group.json")" = "$j1" ] && [ -f "$T/hc/sloth-pre-pair-builder2" ]'
check "terminals are the window's, not the engine's: no terminal command, and a member may be named terminal" '! "$SL" terminal pre-pair 2>/dev/null && ! "$HERE/group.sh" terminal sloth-pre-pair 2>/dev/null | grep -q opened && echo "Run a shell job." | "$SL" member pre-pair add terminal readonly haiku >/dev/null 2>&1 && "$SL" member pre-pair remove terminal >/dev/null 2>&1'
"$SL" preset save frompair pre-pair >/dev/null 2>&1
check "member: saving the task as a preset leaves the member out" '[ "$(jq -c "[.presets.frompair.agents[].name]" "$CLAUDE_GROUP_CONFIG")" = "[\"coordinator\",\"builder\",\"builder2\"]" ]'
"$T/bin/hc" run --bg --no-parent --name sloth-pre-pair-terminal2 --label group=sloth-pre-pair --label role=terminal --cwd "$WP/pair" bash
jq '.terminals = ["terminal2"]' "$PP/group.json" >"$PP/group.json.tmp" && mv "$PP/group.json.tmp" "$PP/group.json"
"$SL" preset rm frompair >/dev/null 2>&1; "$SL" stop pre-pair >"$T/m4.log"
check "member: stop closes it with the others, and an old plain shell too; resume brings it back with its own session id" '! ls "$T/hc" | grep -q "^sloth-pre-pair-" && grep -q "stopped sloth-pre-pair-reviewer" "$T/m4.log" && grep -q "stopped sloth-pre-pair-terminal2" "$T/m4.log" && "$SL" resume pre-pair >/dev/null && [ -f "$T/hc/sloth-pre-pair-reviewer" ] && grep -q -- "$(jq -r .sessions.reviewer "$PP/group.json")" "$T/hc.args.sloth-pre-pair-reviewer" && [ "$(jq -r .agents.reviewer.role "$PP/group.json")" = readonly ]'
"$T/bin/hc" run --bg --no-parent --name sloth-pre-pair-terminal-1 --label shell=sloth-pre-pair --cwd "$WP/pair" bash
printf 'y\n' | script -qec "'$SL' rm pre-pair" /dev/null >/dev/null 2>&1
check "member and the window's terminals: gone with rm" '[ ! -e "$PP" ] && ! ls "$T/hc" | grep -q "^sloth-pre-pair-"'
for t in pre-low pre-high pre-pair; do "$SL" stop "$t" >/dev/null 2>&1; done; echo '{"preset": "zuper"}' >"$CLAUDE_GROUP_CONFIG"
unset AI_SLOTH_NO_WINDOW
cgcheck "claude-group start from a script does not attach; it says how" 'grep -q "open the talk app: claude-group attach tdemo" "$T/start.log"'
cgcheck "claude-group <task> in a terminal opens the talk app in the foreground" 'grep -q "^attached tdemo-conversation" <<<"$cg1"'
cgcheck "claude-group start --bg and <task> --no-attach in a terminal do not" '! grep -q "^attached" <<<"$cg2$cg3" && grep -q "claude-group attach tdemo" <<<"$cg2" && grep -q "claude-group attach tdemo" <<<"$cg3"'
export AI_SLOTH_NO_WINDOW=1

printf '#!/bin/sh\necho "$*" >>"%s/curl.args"\ncat "%s/linear.out"\n' "$T" "$T" >"$T/bin/curl"; chmod +x "$T/bin/curl"; : >"$T/curl.args"
ll() { env -u CLAUDE_GROUP_NO_LINEAR LINEAR_API_KEY=fake PATH="$T/bin:$PATH" "$GS" linear-link "$@"; }
lg() { mkdir -p "$T/spaces/$1"; jq -n --arg t "${2:-}" '{front:"ai_sloth", preset:"zuper", team:null} + (if $t == "" then {} else {task_title:$t} end)' >"$T/spaces/$1/group.json"; }
lj() { jq -c '[.task_title, .linear, .linear_key, .team]' "$T/spaces/$1/group.json"; }
LU=https://linear.app/x/issue/ABC-7/reminders; LT="Reminder emails name the wrong technician"
jq -nc --arg u "$LU" --arg t "$LT" '{data:{issue:{url:$u,title:$t}}}' >"$T/linear.out"
lg sloth-abc-7; lg sloth-plain; lg sloth-named "Wrong technician in reminders"; lg sloth-abc-8
check "linear-link: a task whose id is an issue key gets the issue's title and link; a second run asks Linear nothing" '[ "$(ll sloth-abc-7)" = "$LU" ] && [ "$(lj sloth-abc-7)" = "[\"$LT\",\"$LU\",null,null]" ] && grep -q "\"i\":\"ABC-7\"" "$T/curl.args" && ll sloth-abc-7 && [ "$(wc -l <"$T/curl.args")" = 1 ]'
check "linear-link: a task with no issue key shows nothing and asks Linear nothing" 'll sloth-plain && [ "$(lj sloth-plain)" = "[null,null,null,null]" ] && [ "$(wc -l <"$T/curl.args")" = 1 ] && [ "$(ls "$T/spaces/sloth-plain")" = group.json ]'
check "linear-link: a key named later is remembered and fills the title and link; the group's Linear team stays empty" '[ "$(ll sloth-plain abc-7)" = "$LU" ] && [ "$(lj sloth-plain)" = "[\"$LT\",\"$LU\",\"ABC-7\",null]" ] && says ll sloth-plain "not a key" | grep -q "is not an issue key"'
check "linear-link: a task name the coordinator already gave is kept" 'll sloth-named abc-7 >/dev/null && [ "$(lj sloth-named)" = "[\"Wrong technician in reminders\",\"$LU\",\"ABC-7\",null]" ]'
echo '{"errors":[{"message":"Entity not found: Issue"}]}' >"$T/linear.out"
check "linear-link: a failed try saves nothing and says why in the task's log; the next run tries again" 'says ll sloth-abc-8 | grep -q "Entity not found" && grep -q "ABC-8: Linear gave no issue: Entity not found" "$T/spaces/sloth-abc-8/linear-link.log" && [ "$(lj sloth-abc-8)" = "[null,null,null,null]" ] && jq -nc --arg u "$LU" --arg t "$LT" "{data:{issue:{url:\$u,title:\$t}}}" >"$T/linear.out" && [ "$(ll sloth-abc-8)" = "$LU" ]'
n0="$(wc -l <"$T/curl.args")"; lg sloth-abc-9
check "linear-link: with Linear switched off for a run nothing is asked; the coordinator of an ai_sloth task is told the command" 'PATH="$T/bin:$PATH" "$GS" linear-link sloth-abc-9 && [ "$(wc -l <"$T/curl.args")" = "$n0" ] && grep -q "group.sh linear-link $SI <issue key>" "$SG/prompts/coordinator.md"'
mkdir -p "$T/home1" "$T/home2/.claude/shared-spaces"; for h in home1 home1 home2; do HOME="$T/$h" env -u SHARED_SPACE_ROOT "$GS" >/dev/null 2>&1 || true; done
check "set up: on a machine without it, the engine makes ~/.local/share/claude-shared-spaces and links ~/.claude/shared-spaces to it; a folder that is there stays as it is" '[ -L "$T/home1/.claude/shared-spaces" ] && [ "$(readlink -f "$T/home1/.claude/shared-spaces")" = "$T/home1/.local/share/claude-shared-spaces" ] && [ -d "$T/home1/.local/share/claude-shared-spaces" ] && [ ! -L "$T/home2/.claude/shared-spaces" ] && [ ! -e "$T/home2/.local/share/claude-shared-spaces" ]'
rm -f "$T/check.out"; GA="$T/spaces/sloth-abc-10"; mkdir -p "$GA"; jq -n '{front: "ai_sloth", preset: "zuper", team: "ABC"}' >"$GA/group.json"
cardl() { env -u CLAUDE_GROUP_NO_LINEAR LINEAR_API_KEY=fake PATH="$T/bin:$PATH" "$GS" card sloth-abc-10 "$@"; }
jq -n '{type: "approval", kind: "linear-comment", title: "Post the fix note on the issue", why: "The fix is on staging and tested", scope: "main issue", what_will_happen: ["Post the comment below on the issue"], what_else_changes: [], exact: {issue: "ABC-7", issue_title: "A title the session made up", body: "Fixed on staging.", account: "your own Linear account"}}' >"$GA/lin.json"
jq -n '{type: "approval", kind: "slack-message", title: "Tell the releases channel it is merged", why: "The pull request is merged", scope: "main issue", what_will_happen: ["Send the message below to the channel"], what_else_changes: [], exact: {channel: "C123", channel_name: "#releases", text: "Merged.", account: "your own Slack account"}}' >"$GA/slack.json"
jq -nc --arg u "$LU" --arg t "$LT" '{data:{issue:{url:$u,title:$t}}}' >"$T/linear.out"; cardl lin.json >/dev/null 2>&1; "$GS" card sloth-abc-10 lin.json --replaces c1 >/dev/null 2>&1; "$GS" card sloth-abc-10 slack.json >/dev/null 2>&1
echo '{"errors":[{"message":"Entity not found: Issue"}]}' >"$T/linear.out"
check "card: the issue title a Linear card shows is the one Linear has, not the session's; a title or a channel name that could not be looked up is marked as not checked; a key Linear does not know is refused" '[ "$(jq -r "[.exact.issue_title, .names.issue_title] | @tsv" "$GA/cards/c1.v1.json")" = "$(printf "%s\tfrom Linear" "$LT")" ] && [ "$(jq -r "[.exact.issue_title, .names.issue_title] | @tsv" "$GA/cards/c1.v2.json")" = "$(printf "A title the session made up\tnot checked")" ] && [ "$(jq -r .names.channel_name "$GA/cards/c2.v1.json")" = "not checked" ] && "$GS" cards sloth-abc-10 | grep -q "^c1  *2  *linear-comment  *waiting" && says cardl lin.json --replaces c1 | grep -q "ABC-7: Linear gave no issue: Entity not found" && [ ! -f "$GA/cards/c1.v3.json" ]'

PD="$(dirname "$CLAUDE_GROUP_CONFIG")/presets"
check "preset install: the zuper preset is copied in with one command, and a second install replaces nothing without a yes" 'grep -q "installed preset zuper in $PD/zuper" "$T/install.log" && cmp -s "$PD/zuper/roles/coordinator.md" "$HERE/../../docs/presets/zuper/roles/coordinator.md" && echo keep >"$PD/zuper/mark" && ! "$SL" preset install "$HERE/../../docs/presets/zuper" </dev/null >/dev/null 2>&1 && [ -f "$PD/zuper/mark" ]; r=$?; rm -f "$PD/zuper/mark"; exit $r'
mkdir -p "$T/loose"; echo '{"name": "loose", "allow": ["Bash(git push*)"]}' >"$T/loose/preset.json"
check "a preset that allows a command the engine denies is refused: not installed, and one put in by hand starts nothing" '! "$SL" preset install "$T/loose" 2>"$T/loose.log" && grep -q "never loosen" "$T/loose.log" && [ ! -e "$PD/loose" ] && cp -r "$T/loose" "$PD/loose" && mkdir -p "$T/work/loose" && ! AI_SLOTH_NO_WINDOW=1 "$SL" start loose-1 "$T/work/loose" --preset loose 2>"$T/loose2.log" && grep -q "never loosen" "$T/loose2.log" && [ ! -e "$T/spaces/sloth-loose-1" ] && ! ls "$T/hc" | grep -q "^sloth-loose-1"; r=$?; rm -rf "$PD/loose"; exit $r'
check "a session may not write a preset folder (it could allow itself tools)" 'gate "$(jq -nc --arg f "$PD/zuper/preset.json" "{tool_name: \"Write\", tool_input: {file_path: \$f, content: \"{}\"}}")" | grep -q "never writes them"'
NAMES="zuper|agent.smith|linear|slack|sonar|pla-|$(id -un)|formatter|pr-review|pstack|ponytail|kickoff|coding-discipline|\.claude/readable|\.claude/skills"
for s in low medium high; do mkdir -p "$T/work/gen-$s"; AI_SLOTH_NO_WINDOW=1 "$SL" start "gen-$s" "$T/work/gen-$s" --$s >/dev/null 2>&1; kinds_up "sloth-gen-$s"; done
norm() { sed -e "s#$(cd "$HERE/.." && pwd)#@SKILL@#g" -e "s#--plugin-dir $(dirname "$CLAUDE_GROUP_CONFIG")/skills/[^ ]*#--plugin-dir @SKILLS@#g" -e "s#$T#@T@#g" -e "s#$HOME#~#g"; }
check "the built-in presets (low, medium, high) tell and allow nothing of the author's own: no Zuper, Linear, Slack, Agent Smith, SonarQube, his skills or paths, in any prompt or permission (the skills folder's own, each turned off, aside)" 'for s in low medium high; do G="$T/spaces/sloth-gen-$s"; [ -s "$G/prompts/coordinator.md" ] || exit 1; for f in "$G"/prompts/*.md "$T"/hc.args.sloth-gen-$s-*; do if sed -E "s/\"[^\"]*\":\"off\",?//g" "$f" | norm | grep -qiE "$NAMES"; then echo "in $f:"; sed -E "s/\"[^\"]*\":\"off\",?//g" "$f" | norm | grep -oiE ".{0,40}($NAMES).{0,40}" | head -3; exit 1; fi; done; done'
check "a built-in preset gets no Linear, Slack or Agent Smith tools, no Linear guard, and a Linear or Slack card is refused" 'a="$T/hc.args.sloth-gen-medium-coordinator"; ! grep -qE "mcp__(claude_ai_(Linear|Slack)|agent-smith)|linear-scope" "$a" && grep -q "cards.py gate" "$a" && jq -n "{type: \"approval\", kind: \"linear-comment\", title: \"Post the fix note on the issue\", why: \"The fix is tested\", scope: \"main issue\", what_will_happen: [\"Post the comment below\"], what_else_changes: [], exact: {issue: \"GEN-1\", issue_title: \"A title\", body: \"Done.\", account: \"your own Linear account\"}}" >"$T/spaces/sloth-gen-medium/lin.json" && says "$GS" card sloth-gen-medium lin.json | grep -q "no Linear connection"'
check "the zuper preset keeps its own cards, appended rules and report rule; a built-in task has the general card and no such rule" 'cmp -s <(after_env "$T/spaces/sloth-gen-medium/prompts/builder.md" | head -5) <(head -5 "$HERE/../roles/builder.md") && grep -q "pstack:thermos" "$SG/prompts/tester.md" && mkdir -p "$T/spaces/sloth-gen-medium/reports" && printf "## For the human\nPoint 1 (demo): built.\n\n## Differs from plan\nNone\n\n## Skills used\nnone\n" >"$T/spaces/sloth-gen-medium/reports/point-1-build.md" && "$GS" check-report "$T/spaces/sloth-gen-medium/reports/point-1-build.md" | grep -q "^ok" && cp "$T/spaces/sloth-gen-medium/reports/point-1-build.md" "$SG/reports/point-9-build.md" && says "$GS" check-report "$SG/reports/point-9-build.md" | grep -q "must list ponytail:ponytail"'
mkdir -p "$T/bare-home"
check "a new machine with no ~/.claude yet: ai_sloth ls answers instead of stopping silently on the missing spaces folder" 'mkdir -p "$T/new-home" && HOME="$T/new-home" env -u SHARED_SPACE_ROOT "$SL" ls | grep -q "^ID "'
check "a coordinator and a solo session are told to lead a blocked, failed or waiting note with a one-line Cause" 'grep -q "leads with its cause" "$T/spaces/sloth-gen-medium/prompts/coordinator.md" && grep -q "leads with its cause" "$HERE/../roles/solo.md"'
check "a builder is told to write easy to read, very simple code, and to say why code is there before changing it" 'f="$T/spaces/sloth-gen-medium/prompts/builder.md"; grep -q "Code is easy to read and very simple" "$f" && grep -q "find out why it is there" "$f"'
check "a built-in preset needs no skill file of the author's: its prompts build on a machine without them; the zuper preset still says the one it misses" 'for x in "gen-medium coordinator" "gen-medium builder" "gen-low coordinator"; do set -- $x; HOME="$T/bare-home" "$GS" prompt "sloth-$1" "$2" >/dev/null || exit 1; done; mv "$ZH/.claude/skills/kickoff" "$T/kickoff.away"; HOME="$T/bare-home" says "$GS" prompt "$SI" coordinator | grep -q "kickoff section .* not found in $ZH/.claude/skills/kickoff/SKILL.md"; r=$?; mv "$T/kickoff.away" "$ZH/.claude/skills/kickoff"; exit $r'
jq '.presets.medium = {connections: {task_platform: null, messages: "slack", tools: []}, agents: [{role: "coordinator", skills: ["helper-skill"]}, {role: "builder"}]}' "$CLAUDE_GROUP_CONFIG" >"$T/c.json" && mv "$T/c.json" "$CLAUDE_GROUP_CONFIG"
mkdir -p "$T/work/gen-chat"; AI_SLOTH_NO_WINDOW=1 "$SL" start gen-chat "$T/work/gen-chat" --medium >/dev/null 2>&1
check "a built-in preset given a connection in the settings file gets that connection's tools and guard only; a skill the user names reaches its session in one line" 'a="$T/hc.args.sloth-gen-chat-coordinator"; grep -q "mcp__claude_ai_Slack__slack_send_message" "$a" && ! grep -q "claude_ai_Linear\|agent-smith" "$a" && grep -q "mcp__claude_ai_Slack__\.\*" "$a" && grep -qx "Use these skills when they fit: helper-skill." "$T/spaces/sloth-gen-chat/prompts/coordinator.md" && ! grep -q "Skills for you in this task" "$SG/prompts/coordinator.md"'
"$SL" stop gen-chat >/dev/null 2>&1; echo '{"preset": "zuper"}' >"$CLAUDE_GROUP_CONFIG"
for s in low medium high; do "$SL" stop "gen-$s" >/dev/null 2>&1; done

FH="$T/fake-home"; OD="$FH/.config/claude-group"; ND="$FH/.config/ai_sloth"; mkdir -p "$OD/apps"
echo '{"preset": "medium"}' >"$OD/config.json"; printf 'ROOT_DIR=%s\n' "$T/root" >"$OD/apps/demo.conf"; echo "old notes" >"$OD/apps/demo.md"
fh() { env -u CLAUDE_GROUP_CONFIG -u CLAUDE_GROUP_APPS HOME="$FH" "$@"; }
mkdir -p "$T/spaces/old-app"; jq -n --arg a "$OD/apps/demo.conf" '{app_conf: $a, roles: ["coordinator", "builder", "tester"]}' >"$T/spaces/old-app/group.json"
check "settings folder: the older one is read while the new one is empty; its application notes reach a prompt" '[ "$(fh python3 "$HERE/settings.py" path)" = "$OD/config.json" ] && grep -q "old notes" "$(fh "$GS" prompt old-app builder)" && [ ! -e "$ND" ]'
fh python3 "$HERE/settings.py" install "$HERE/../../docs/presets/zuper" >/dev/null 2>&1; echo "new notes" >"$ND/apps/demo.md"
check "settings folder: the first change copies the old folder into ~/.config/ai_sloth and leaves the old one as it was; then the new one is read, a task recorded with the old applications folder too" '[ "$(fh python3 "$HERE/settings.py" path)" = "$ND/config.json" ] && cmp -s "$ND/config.json" "$OD/config.json" && [ -f "$ND/apps/demo.conf" ] && [ -d "$ND/presets/zuper" ] && [ ! -e "$OD/presets" ] && grep -q "old notes" "$OD/apps/demo.md" && grep -q "new notes" "$(fh "$GS" prompt old-app builder)"'
check "a session may not write either settings folder (an application file holds commands that run)" 'for f in "$ND/apps/demo.conf" "$OD/apps/demo.conf" "$ND/config.json"; do fh python3 "$HERE/cards.py" gate "$SG" "$SI" "$HERE/group.sh" <<<"$(jq -nc --arg f "$f" "{tool_name: \"Write\", tool_input: {file_path: \$f, content: \"x\"}}")" | grep -q "never writes them" || exit 1; done'

WE="$T/work/e2e-stage"; mkdir -p "$WE/api"; git -C "$WE/api" init -q; echo "one" >"$WE/api/a.txt"
"$SL" start e2e-stage "$WE" >"$T/e2e.log" 2>&1; GE="$T/spaces/sloth-e2e-stage"; IE=sloth-e2e-stage; kinds_up $IE
"$GS" flow $IE feature journey >"$T/flow.log" 2>&1
check "flow: the user's pick records the flow and size with its step list, and starts the first step's session with the app's plugin and the step's model" 'jq -e "[.flow, .size, .steps] == [\"feature\", \"journey\", [\"brainstorm\", \"plan\", \"implement\", \"test\", \"review\", \"publish\"]]" "$GE/stage.json" >/dev/null && grep -q "started step1 for step brainstorm" "$T/flow.log" && grep -q -- "--plugin-dir $(dirname "$HERE")/plugin" "$T/hc.args.$IE-step1" && grep -q -- "--setting-sources project,local" "$T/hc.args.$IE-step1" && grep -q -- "--model $(jq -r .model "$HERE/../steps/brainstorm.json")" "$T/hc.args.$IE-step1" && ! grep -q -- "chat-plugin" "$T/hc.args.$IE-step1"'
check "flow: the chat session alone gets the user's own skills as a plugin pointing at ~/.claude/skills" 'grep -q -- "--plugin-dir [^ ]*chat-plugin" "$T/hc.args.$IE-coordinator" && ! grep -q -- "chat-plugin" "$T/hc.args.$IE-builder"'
check "flow: a second pick of another flow is refused in words; the steps stay" '! "$GS" flow $IE bug breeze 2>"$T/flow.err" && grep -q "already runs feature" "$T/flow.err" && [ "$(jq -r .flow "$GE/stage.json")" = feature ]'
standin() {
  python3 - "$T/hc.args.$IE-$1" "$2" "$3" "$HERE" "${4:-}" <<'PY'
import json, re, subprocess, sys
args, event, call, engine, only = sys.argv[1:6]
s = open(args).read(); i = s.index("--settings ") + 11
call = json.loads(call)
for h in json.JSONDecoder().raw_decode(s[i:])[0]["hooks"].get(event, []):
    if event == "PreToolUse" and not re.fullmatch(h.get("matcher") or ".*", call.get("tool_name", "")):
        continue
    for c in h["hooks"]:
        if engine not in c["command"] or only not in c["command"]:
            continue
        out = subprocess.run(c["command"], shell=True, input=json.dumps(call), capture_output=True, text=True).stdout.strip()
        if out:
            print(out)
            sys.exit(0)
PY
}
said() { jq -r '.hookSpecificOutput.permissionDecisionReason // .reason // empty' <<<"$1"; }
stage_card() {
  jq -n --argjson f "$(jq .stage "$GE/stage.json")" --argjson to "$1" --arg why "$2" --argjson nn "${3:-[]}" '{type: "approval", kind: "stage",
    title: "Move the task to the next stage", why: "The stage is finished", scope: "main issue", what_will_happen: ["The task moves on"],
    what_else_changes: [], after_approve_you_will_be_asked: [], exact: {from: $f, to: $to, why: $why, not_needed: $nn}}' >"$GE/stage-card.json"
  c="$("$GS" card $IE stage-card.json 2>&1)" || { echo "$c"; return 0; }
  id="$(ls -t "$GE/cards" | head -1 | sed 's/\.v1\.json$//')"
  jq -c '{id, version: 1, hash, choice: "approve", at: "now"}' "$GE/cards/$id.v1.json" >>"$GE/card-answers.jsonl"
  "$GS" do $IE "$id" 2>&1
}
edit_call="$(jq -nc --arg f "$WE/api/a.txt" --arg d "$WE" '{tool_name: "Write", tool_input: {file_path: $f, content: "two\n"}, cwd: $d}')"
hand() {
  python3 "$HERE/steps.py" headings | sed 's/^/## /; a - done' >"$(jq -r '[(.agents // {})[] | select(.step)] | last | .handoff' "$GE/group.json")"
}
check "end to end, stages: a new task is at stage 1, and the builder's own hooks refuse a code edit there with the step's goal, never a bare no" '[ "$("$GS" stage $IE)" = "Step 1 of 6: Brainstorm; agent sign-off: not yet" ] && r="$(said "$(standin builder PreToolUse "$edit_call")")" && grep -q "stage 1 (Brainstorm), whose goal is" <<<"$r" && grep -q "the user decides" <<<"$r"'
sign_call="$(jq -nc --arg c "$GS stage $IE sign \"gaps listed, none open\"" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
hand
check "end to end, stages: the coordinator's hooks let it sign off; a stage card before that is refused" 'stage_card 2 "gaps closed" | grep -q "has not signed off stage 1" && [ -z "$(standin coordinator PreToolUse "$sign_call")" ] && "$GS" stage $IE sign "gaps listed, none open" | grep -q "signed off stage 1"'
check "end to end, stages: the user's approved stage card moves the task on, starts the next step's session, and the sign-off clears" 'o="$(stage_card 2 "gaps closed")" && grep -q "moved from stage 1 (Brainstorm) to stage 2 (Plan)" <<<"$o" && "$GS" status $IE | grep -q "^Step 2 of 6: Plan; agent sign-off: not yet" && jq -e ".agents.step2.step == \"plan\"" "$GE/group.json" >/dev/null'
hand; "$GS" stage $IE sign "plan written" >/dev/null; stage_card 3 "plan approved" >/dev/null
check "end to end, stages: at stage 3 the stage no longer refuses the edit; the approach cards decide, as before" '[ "$(jq .stage "$GE/stage.json")" = 3 ] && r="$(said "$(standin builder PreToolUse "$edit_call")")" && ! grep -q "is at stage" <<<"$r" && grep -q "no approved approach card" <<<"$r"'
check "end to end, stages: a move back needs no sign-off and keeps its reason to pick up" 'o="$(stage_card 2 "the plan missed the reminders")" && grep -q "to stage 2 (Plan)" <<<"$o" && "$GS" stage $IE | grep -q "1 reason to pick up"'
own_write="$(jq -nc --arg f "$GE/stage.json" --arg d "$WE" '{tool_name: "Write", tool_input: {file_path: $f, content: "{\"stage\": 9}"}, cwd: $d}')"
check "end to end, stages: no session moves its own stage by writing stage.json" 'said "$(standin builder PreToolUse "$own_write")" | grep -q . && said "$(standin coordinator PreToolUse "$own_write")" | grep -q . && [ "$(jq .stage "$GE/stage.json")" = 2 ]'

tool() {
  local srv; srv="$(jq -r '.mcpServers.notepad | [.command] + .args | @sh' "$GE/prompts/mcp-$1.json")"
  jq -nc --arg n "$2" --argjson a "$3" '{jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-06-18"}},
    {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: $n, arguments: $a}}' | eval "$srv" | sed -n 2p | jq -r '.result.content[0].text'
}
echo "const userName = 1;" >"$WE/api/b.ts"
k="$(tool tester add_comment '{"file": "api/b.ts", "line": 1, "body": "userName breaks the naming rule", "severity": "major", "reviewer": "thermos"}')"
check "end to end, comments: a reviewer's add_comment through its own tool server lands on the line, blocking, as the thermos review" 'jq -e ".id == \"k1\" and .by == \"reviewer:thermos\" and .blocking and .text == \"const userName = 1;\"" <<<"$k" >/dev/null'
check "end to end, comments: a line that is not there is refused in words" 'tool tester add_comment "{\"file\": \"api/b.ts\", \"line\": 7, \"body\": \"x\"}" | grep -q "there is no line 7"'
user_call="$(jq -nc --arg c "$GS comment $IE status k1 user resolved" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
store_write="$(jq -nc --arg f "$GE/comments.jsonl" --arg d "$WE" '{tool_name: "Write", tool_input: {file_path: $f, content: "{}"}, cwd: $d}')"
check "end to end, comments: no session resolves a comment as the user or writes the store itself" 'said "$(standin builder PreToolUse "$user_call")" | grep -q "only with its tools" && said "$(standin builder PreToolUse "$store_write")" | grep -q .'
check "end to end, comments: the builder marks it resolved by AI with what it changed; it still blocks until the user accepts" 'tool builder mark_resolved_by_ai "{\"id\": \"k1\", \"body\": \"Renamed to user_name.\"}" | jq -e ".status == \"resolved_by_ai\" and .replies[-1].by == \"agent:builder\"" >/dev/null && tool builder read_comments "{\"blocking\": true}" | jq -e "length == 1" >/dev/null'
"$GS" comment $IE status k1 user resolved >/dev/null
check "end to end, comments: once the user accepts it nothing blocks; an info remark is deleted by its writer, its history kept" '[ "$(tool builder read_comments "{\"status\": \"open\"}")" = "[]" ] && i="$(tool tester add_comment "{\"file\": \"api/b.ts\", \"line\": 1, \"body\": \"a remark\", \"kind\": \"info\"}" | jq -r .id)" && tool tester delete_comment "{\"id\": \"$i\"}" | jq -e ".status == \"deleted\"" >/dev/null && [ "$(tool tester read_comments "{}" | jq length)" = 1 ]'

as_user="$(jq -nc --arg c "U=user; $GS comment $IE status k1 \"\$U\" resolved" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
via_var="$(jq -nc --arg c "D=$GE; echo '{}' >> \$D/comments.jsonl" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
reads="$(jq -nc --arg c "$GS comment $IE list --blocking" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
check "end to end, comments: the shell cannot act as the user through a variable, or reach the store through one; listing is free" 'said "$(standin builder PreToolUse "$as_user")" | grep -q "only with its tools" && said "$(standin builder PreToolUse "$via_var")" | grep -q . && [ -z "$(standin builder PreToolUse "$reads")" ]'
check "end to end, comments: only the tester writes as a reviewer; another session writes as itself" '[ "$(tool builder add_comment "{\"file\": \"api/b.ts\", \"line\": 1, \"body\": \"x\", \"kind\": \"info\", \"reviewer\": \"thermos\"}" | jq -r .by)" = agent:builder ]'

n="$(tool builder add_note '{"text": "Check the reminder text with the user", "file": "api/b.ts", "line": 1}')"
nid="$(grep -o '^note n[0-9]*' <<<"$n" | cut -d' ' -f2)"
notes_now() { python3 "$HERE/task_docs.py" notes "$GE"; }
check "end to end, notes: add_note pins a note to a real line and lists it open; mark_note_done closes it; a line that is not there is refused" '[ -n "$nid" ] && notes_now | jq -e --arg i "$nid" ".[] | select(.id == \$i) | .status == \"open\" and .file == \"api/b.ts\" and .line == 1 and .by == \"agent:builder\"" >/dev/null && tool builder mark_note_done "{\"id\": \"$nid\"}" | grep -q "is done" && notes_now | jq -e --arg i "$nid" ".[] | select(.id == \$i) | .status == \"done\"" >/dev/null && tool builder add_note "{\"text\": \"x\", \"file\": \"api/b.ts\", \"line\": 9}" | grep -q "belongs to a line of a file" && tool builder add_note "{\"text\": \"x\", \"file\": \"../../etc/passwd\", \"line\": 1}" | grep -q "belongs to a line of a file"'
check "end to end, notes: a note on the task as a whole needs no file" 'tool tester add_note "{\"text\": \"The staging check waits for the user\"}" | grep -q "the user sees it under Notes"'

d="$(tool coordinator add_doc '{"title": "Reminder design", "text": "# Reminder design\n\n```mermaid\nflowchart LR\n  A --> B\n```\n", "summary": "Who gets the reminder"}')"
check "end to end, docs: add_doc saves the markdown and lists it with who wrote it; update_doc records who changed it" '[ "$(jq -r .slug <<<"$d")" = reminder-design ] && grep -q "flowchart LR" "$GE/docs/reminder-design.md" && tool builder update_doc "{\"slug\": \"reminder-design\", \"text\": \"# Reminder design\\n\\nThe technician gets it.\\n\"}" | jq -e ".by == \"agent:coordinator\" and .updated_by == \"agent:builder\"" >/dev/null && grep -q "technician gets it" "$GE/docs/reminder-design.md"'
doc_write="$(jq -nc --arg f "$GE/docs/reminder-design.md" --arg d "$WE" '{tool_name: "Write", tool_input: {file_path: $f, content: "x"}, cwd: $d}')"
doc_shell="$(jq -nc --arg c "$GS doc $IE add user T x" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
check "end to end, docs: no session writes a document directly, or through the shell" 'said "$(standin builder PreToolUse "$doc_write")" | grep -q . && said "$(standin builder PreToolUse "$doc_shell")" | grep -q "add_doc and update_doc tools"'

lint_call="$(jq -nc --arg c "$GS comment $IE lint" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
check "end to end, review: the tester may turn lint and SonarQube into comments from its shell; they write as lint and SonarQube" '[ -z "$(standin tester PreToolUse "$lint_call")" ] && "$GS" comment $IE lint | jq -e "has(\"comments\") and has(\"missing\")" >/dev/null && printf "%s" "[{\"severity\": \"MAJOR\", \"type\": \"CODE_SMELL\", \"file\": \"b.ts\", \"line\": 1, \"message\": \"Rename this\", \"rule\": \"ts:S100\"}]" >"$T/sonar.json" && "$GS" comment $IE sonar "$T/sonar.json" api | jq -e ".[0].by == \"reviewer:sonarqube\" and .[0].blocking" >/dev/null'
hand; "$GS" stage $IE sign "plan again" >/dev/null; stage_card 3 "plan approved" >/dev/null
hand; "$GS" stage $IE sign "built" >"$T/sign3.out" 2>&1; stage_card 4 "built" >/dev/null
check "build check: Implement's sign-off runs rules.py build-check and shows what it said, never refusing the sign-off" 'grep -q "^build check: " "$T/sign3.out" && grep -q "signed off stage 3" "$T/sign3.out" && [ "$(jq .stage "$GE/stage.json")" = 4 ]'
back_call="$(jq -nc --arg c "$GS back $IE implement \"case 2 failed\"" --arg d "$WE" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}')"
check "back: after a failed test the user's click goes Back to Implement, kept as work to pick up, with a fresh session; a session cannot click it, and is told to recommend it" 'said "$(standin coordinator PreToolUse "$back_call")" | grep -q "clicks in the window" && ! "$GS" back $IE brainstorm "x" 2>/dev/null && "$GS" back $IE implement "case 2 failed" | grep -q "started step[0-9]* for step implement" && [ "$(jq .stage "$GE/stage.json")" = 3 ] && jq -e ".history[-1].card == \"back\" and .reopened[-1].why == \"case 2 failed\"" "$GE/stage.json" >/dev/null'
for n in 4 5; do hand; "$GS" stage $IE sign "stage done" >/dev/null; stage_card $n "stage done" >/dev/null; done
hand; "$GS" stage $IE sign "review done" >/dev/null
check "end to end, review: the Review stage does not move on while a blocking comment is open; once the user ends it, it does" '[ "$(jq .stage "$GE/stage.json")" = 5 ] && stage_card 6 "reviewed" | grep -q "blocking review comment" && for k in $("$GS" comment $IE list --blocking | jq -r ".[] | select(.status != \"resolved\") | .id"); do "$GS" comment $IE status $k user resolved >/dev/null; done && o="$(stage_card 6 "reviewed")" && grep -q "to stage 6 (Publish)" <<<"$o"'
check "publish: the Publish step starts no session; the app makes its card" '[ "$(jq -r ".steps[.stage - 1]" "$GE/stage.json")" = publish ] && ! jq -e "[.agents[] | select(.step == \"publish\")] | length > 0" "$GE/group.json" >/dev/null'
check "glance: the quick summary between steps reads the last handoff file" '"$GS" glance $IE | jq -e "has(\"file\")" >/dev/null'

export AI_SLOTH_STEPS_ROOT="$T/steproot"; SR="$AI_SLOTH_STEPS_ROOT"; mkdir -p "$SR/steps" "$SR/schema"
echo '{"type": "object", "required": ["id", "instruction"], "properties": {"id": {"type": "string"}, "instruction": {"type": "string"}, "model": {"type": "string"}}}' >"$SR/schema/step.schema.json"
echo '{"file_sections": [{"heading": "Decisions"}, {"heading": "Not verified"}, {"heading": "Next"}], "glance_fields": [{"field": "Next", "holds": "Copied from the file'"'"'s Next section"}]}' >"$SR/schema/handoff.json"
echo '{"id": "gaps", "instruction": "List the gaps.", "model": "sonnet", "effort": "low", "goal": "know what is missing"}' >"$SR/steps/gaps.json"
echo '{"id": "plan", "kind": "tester", "instruction": "Write the plan.", "model": "opus"}' >"$SR/steps/plan.json"
echo '{"id": "publish", "kind": "app", "instruction": "Done by the app."}' >"$SR/steps/publish.json"
WS="$T/work/e2e-steps"; mkdir -p "$WS/api"; git -C "$WS/api" init -q; echo "one" >"$WS/api/a.txt"
"$SL" start e2e-steps "$WS" >"$T/steps.log" 2>&1; GE="$T/spaces/sloth-e2e-steps"; IE=sloth-e2e-steps
echo '{"flows": [{"id": "f", "name": "F", "steps": {"s": ["gaps", "plan", "publish"]}}]}' >"$SR/flows.json"
jq '.agents.builder.instructions = "Answer in short sentences."' "$GE/group.json" >"$GE/group.tmp" && mv "$GE/group.tmp" "$GE/group.json"
"$GS" flow $IE f s >"$T/step1.log" 2>&1; P1="$GE/prompts/step1.md"; A1="$T/hc.args.$IE-step1"
check "steps: the prompt is the step, then the handoff last; the preset's builder instructions are no second source" 'a="$(grep -n "^## Your step: gaps" "$P1" | cut -d: -f1)" && c="$(grep -n "^## When your step ends" "$P1" | cut -d: -f1)" && [ "$a" -lt "$c" ] && ! grep -q "Answer in short sentences." "$P1"'
check "steps: step-start runs a fresh session from the step file: its model and effort, its instruction and other fields beside the environment, and where its handoff goes" 'grep -q "started step1 for step gaps" "$T/step1.log" && grep -q -- "--model sonnet" "$A1" && grep -q -- "--effort low" "$A1" && s="$(python3 "$HERE/db.py" step-session "$GE" step1)" && [ -n "$s" ] && grep -q -- "--session-id $s" "$A1" && [ "$(jq -r ".sessions.step1 // empty" "$GE/group.json")" = "" ] && grep -q "Begin your step now." "$A1" && head -1 "$P1" | grep -q "^## Your environment" && grep -q "^## Your step: gaps" "$P1" && grep -q "^List the gaps.$" "$P1" && grep -q "^- goal: know what is missing$" "$P1" && grep -q "Write your handoff file $GE/docs/handoffs/step1.md" "$P1" && grep -q "^- Not verified$" "$P1" && ! grep -q "Before any work" "$P1" && [ "$(jq -r .agents.step1.role "$GE/group.json")" = builder ]'
check "steps: the sign-off is refused until the step's handoff file has every heading" '! "$GS" stage $IE sign "gaps listed" 2>"$T/sign.err" && grep -q "is not there" "$T/sign.err" && printf "## Decisions\n- two gaps\n## Next\n- plan\n" >"$GE/docs/handoffs/step1.md" && ! "$GS" stage $IE sign "gaps listed" 2>"$T/sign.err" && grep -q "Not verified" "$T/sign.err" && [ "$(jq -c .signed.agent "$GE/stage.json")" = null ]'
printf '## Decisions\n- two gaps\n## Not verified\n- None\n## Next\n- plan\n' >"$GE/docs/handoffs/step1.md"; "$GS" stage $IE sign "gaps listed" >/dev/null
check "steps: the approved stage card starts the next step's fresh session as its kind, which reads the last handoff first; the last step's session stops and leaves the task's sessions" 'stage_card 2 "gaps closed" | grep -q "started step2 for step plan" && [ ! -f "$T/hc/$IE-step1" ] && [ -f "$T/hc/$IE-step2" ] && [ "$(jq -c "[(.roles | index(\"step1\")), (.roles | index(\"step2\") != null), .agents.step2.after, .agents.step2.model, .agents.step2.role]" "$GE/group.json")" = "[null,true,\"$GE/docs/handoffs/step1.md\",\"opus\",\"tester\"]" ] && grep -q "^## Before any work" "$GE/prompts/step2.md" && grep -q "$GE/docs/handoffs/step1.md" "$GE/prompts/step2.md" && grep -q "Read the last step.s handoff file now" "$T/hc.args.$IE-step2"'
check "steps: a step the app does itself (kind app) gets no session; its own script makes its card" '"$GS" step-start $IE publish >"$T/app.out" 2>&1; [ ! -f "$T/hc/$IE-step3" ] && ! jq -e ".agents.step3" "$GE/group.json" >/dev/null && ! grep -q "has kind" "$T/app.out"'
check "glance: Agreed, Not verified yet and Next come from the last handoff file, for the window between steps" 'printf "## Decisions\n- two gaps\n## Not verified\n- None\n## Next\n- write it\n" >"$GE/docs/handoffs/step2.md" && "$GS" glance $IE | jq -e ".Next == [\"write it\"]" >/dev/null'
S2="$(python3 "$HERE/db.py" step-session "$GE" step2)"; mkdir -p "$T/projects/p"; touch "$T/projects/p/$S2.jsonl"
check "steps: a step run again resumes its own session with its history; the app's end step closes it and keeps its id in the task database" '"$GS" step-start $IE plan | grep -q "started step2 for step plan" && grep -q -- "--resume $S2" "$T/hc.args.$IE-step2" && grep -q "Your step runs again" "$T/hc.args.$IE-step2" && "$GS" end-step $IE | grep -q "ended step2" && [ ! -f "$T/hc/$IE-step2" ] && [ "$(jq -c .roles "$GE/group.json")" = "[\"coordinator\"]" ] && [ "$(python3 "$HERE/db.py" step-session "$GE" step2)" = "$S2" ]'
check "steps: an ai_sloth session may wait a day on one tool call (an approval card waits for the user); a claude-group session keeps the default" 'grep -qx "MCP_TOOL_TIMEOUT=86400000" "$T/hc.vars.$IE-step2" && ! grep -q "^MCP_TOOL_TIMEOUT=" "$T/hc.vars.tdemo-builder"'
check "steps: a session cannot end a step itself (that is the user's approval)" 'python3 "$HERE/cards.py" gate "$GE" $IE "$HERE/group.sh" builder <<<"$(jq -nc --arg c "$GS end-step $IE" --arg d "$WS" "{tool_name: \"Bash\", tool_input: {command: \$c}, cwd: \$d}")" | jq -r ".hookSpecificOutput.permissionDecisionReason // empty" | grep -q "clicks in the window"'
unset AI_SLOTH_STEPS_ROOT

echo "$pass of $((pass + fail)) pass$([ "$skipped" = 0 ] || echo ", $skipped skipped, each with its reason above")"
[ "$fail" = 0 ]
