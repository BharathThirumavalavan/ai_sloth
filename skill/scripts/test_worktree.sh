#!/usr/bin/env bash
# A new task's folder made by the app (worktree.sh, init_worktree's logic moved in), on throwaway local repositories:
# init_worktree's presets imported once, the start form's answers, the port rule, the worktrees and branches, the
# settings files; then ai_sloth start making the folder and starting the sessions there, its servers command, and
# its secrets commands (env-add, env-list, env-pull, env-rm) never showing a value. Run: bash test_worktree.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${SLOTH_TEST_TMP:-/tmp}/wt.XXXX")"; [ -n "${SLOTH_TEST_KEEP:-}" ] && echo "kept: $T" || trap 'rm -rf "$T"' EXIT
export INIT_WORKTREE_CONFIG="$T/oldconf" CLAUDE_GROUP_CONFIG="$T/config/config.json" SHARED_SPACE_ROOT="$T/spaces" AI_SLOTH_NO_WINDOW=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t CLAUDE_GROUP_NO_LINEAR=1 CLAUDE_GROUP_CHECK_CMD=true
export PYTHON_KEYRING_BACKEND=fake_keyring.Keyring PYTHONPATH="$HERE/../../desktop/test" FAKE_KEYRING_FILE="$T/keyring.json" GNUPGHOME="$T/gnupg"
mkdir -m 700 "$GNUPGHOME"; gpg --batch --passphrase '' --quick-gen-key ai_sloth-secrets default default never 2>/dev/null  # the test's own key, no passphrase
WT="$HERE/worktree.sh"; SL="$HERE/../../desktop/ai_sloth"
pass=0; fail=0
check() { if (eval "$2"); then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1"; fail=$((fail + 1)); fi; }

# two origins with a main branch; api also has the task branch already on its origin
for r in web api; do
  git init -q -b main "$T/src-$r"; echo "$r" >"$T/src-$r/README"; git -C "$T/src-$r" add README; git -C "$T/src-$r" commit -qm init
  git clone -q --bare "$T/src-$r" "$T/origin-$r.git"
done
git -C "$T/src-api" checkout -qb t-41327; echo task >"$T/src-api/task.txt"; git -C "$T/src-api" add task.txt
git -C "$T/src-api" commit -qm "task work"; git -C "$T/src-api" push -q "$T/origin-api.git" t-41327
# init_worktree's own config, as ~/.config/init_worktree holds it
mkdir -p "$T/oldconf/repos" "$T/root/saved" "$T/spaces"
echo 'grp web api' >"$T/oldconf/groups"; echo me >"$T/oldconf/owner"
cat >"$T/oldconf/repos/web.conf" <<EOF
URL=$T/origin-web.git
BASE=main
FRONTEND=yes
START='python3 -m http.server \$PORT --bind 127.0.0.1'
SECRETS="
app.cfg|saved/web.cfg
"
WIRE='p=\$(port_of api) && set_kv app.cfg API_URL "http://localhost:\$p"
true'
EOF
cat >"$T/oldconf/repos/api.conf" <<EOF
URL=$T/origin-api.git
BASE=main
SECRETS="
app.cfg|
.env|
"
WIRE='set_kv app.cfg PORT "\$PORT"'
EOF
echo 'API_URL=old' >"$T/root/saved/web.cfg"

check "the presets live in the app's settings folder, imported once from init_worktree's" '[ "$("$WT" config)" = "$T/config/worktree" ] && [ -f "$T/config/worktree/repos/web.conf" ] && echo "late x" >>"$T/oldconf/groups" && ! grep -q late "$T/config/worktree/groups"'
check "each group is a preset the start form offers, with its repositories" '[ "$("$WT" presets --json | jq -c "[.groups, [.repos[] | [.name, .frontend]]]")" = "[[{\"name\":\"grp\",\"repos\":[\"web\",\"api\"]}],[[\"api\",false],[\"web\",true]]]" ]'
check "the form asks for each repository's settings files, with the default source" '"$WT" files grp >/dev/null && [ "$("$WT" files grp | jq -c "map([.repo, .file, .from])")" = "[[\"web\",\"app.cfg\",\"saved/web.cfg\"],[\"api\",\"app.cfg\",\"\"],[\"api\",\".env\",\"\"]]" ]'

# the window's answers: a Linear link, the group, web's file copied, api's .env pasted, api's app.cfg skipped, no services
echo '{"web/app.cfg": {"from": "saved/web.cfg"}, "api/.env": {"text": "TOKEN_NAME=x\n"}, "api/app.cfg": "skip"}' \
  | "$WT" create --task https://linear.app/x/issue/T-41327/some-title --repos grp --start no --root "$T/root" --answers - >"$T/create.log" 2>&1
D="$T/root/tasks/T-41327"
check "create: the folder is tasks/<ID> from the link, its last line names it" '[ "$(tail -1 "$T/create.log")" = "folder $D" ] && for d in secrets references screenshots docs logs web api; do [ -d "$D/$d" ] || exit 1; done'
check "create: a worktree per repository on the task's branch; one already on the origin is pulled" '[ "$(git -C "$D/web" branch --show-current)" = t-41327 ] && [ -f "$D/api/task.txt" ]'
check "ports: the frontend gets the task number, the others +1000 each" '[ "$(cat "$D/ports")" = "$(printf "web 41327 frontend\napi 42327 other")" ]'
check "settings files: copied, pasted (600), skipped; the frontend pointed at the api's port" 'grep -qx "API_URL=http://localhost:42327" "$D/web/app.cfg" && [ "$(cat "$D/api/.env")" = "TOKEN_NAME=x" ] && [ ! -e "$D/api/app.cfg" ] && [ "$(stat -c %a "$D/secrets/api/.env")" = 600 ]'
check "status lists each service on its port" '"$WT" status "$D" | grep -q "web .*41327 *down" && "$WT" status "$D" | grep -q "api .*42327 *no server"'

# ai_sloth start makes the folder, then starts the sessions in it (stand-in terminals and Claude)
mkdir -p "$T/bin" "$T/hc"
cat >"$T/bin/hc" <<EOF
#!/usr/bin/env bash
c="\$1"; shift
case "\$c" in
  run) n=""; while [ \$# -gt 0 ]; do [ "\$1" = --name ] && [ -z "\$n" ] && n="\$2"; shift; done; touch "$T/hc/\$n" ;;
  get) [ -f "$T/hc/\$1" ] && echo '{"state":"live","status":"idle"}' || exit 1 ;;
  *) : ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' >"$T/bin/claude"; chmod +x "$T/bin/hc" "$T/bin/claude"
export HC="$T/bin/hc" PATH="$T/bin:$PATH"
"$SL" start T-2 --repos api --services no --root "$T/root" --low >"$T/start.log" 2>&1
check "ai_sloth start <name> --repos: the task's folder is made with its worktree, and the sessions start there" 'grep -q "^started t-2 in $T/root/tasks/T-2" "$T/start.log" && [ "$(jq -r .cwd.coordinator "$T/spaces/sloth-t-2/group.json")" = "$T/root/tasks/T-2" ] && [ -f "$T/hc/sloth-t-2-coordinator" ] && [ "$(git -C "$T/root/tasks/T-2/api" branch --show-current)" = t-2 ]'
check "ai_sloth servers <id> status: the folder's services" '"$SL" servers t-2 status | grep -q "api .*11002 *no server"'
check "ai_sloth start --repos with a name nothing saved: refused in words, no task made" '! "$SL" start T-3 --repos nope --root "$T/root" >"$T/s3.log" 2>&1 && grep -q "no saved repository or group named nope" "$T/s3.log" && [ ! -e "$T/spaces/sloth-t-3" ]'

# secrets from the terminal: the value goes in on stdin and never comes out of a command
V=value-of-the-token-123456
printf '%s' "$V" | "$SL" env-add t-2 API_TOKEN >"$T/e1.log" 2>&1
printf '%s' "$V-shared" | "$SL" env-add -g SHARED_KEY >"$T/e2.log" 2>&1
"$SL" env-list t-2 >"$T/e3.log" 2>&1; "$SL" env-list -g >"$T/e4.log" 2>&1
"$SL" env-pull t-2 SHARED_KEY >"$T/e5.log" 2>&1
check "env-add saves for the task and for every task; env-list names them; no command prints a value" 'grep -q "saved API_TOKEN for t-2" "$T/e1.log" && grep -q "API_TOKEN" "$T/e3.log" && grep -q "SHARED_KEY  (for every task)" "$T/e4.log" && ! cat "$T"/e*.log | grep -q "$V"'
check "the task's sessions load them by name (its secrets.sh); env-pull made the shared one the task's own" 'out="$(bash -c "source \"$T/spaces/sloth-t-2/secrets.sh\" && [ \"\$API_TOKEN\" = \"$V\" ] && [ \"\$SHARED_KEY\" = \"$V-shared\" ] && echo ok")" && [ "$out" = ok ] && [ -f "$T/spaces/sloth-t-2/credentials/SHARED_KEY.keyring" ]'
check "env-rm asks first: with no one to answer, nothing is deleted" '! "$SL" env-rm t-2 API_TOKEN </dev/null >/dev/null 2>&1; [ -f "$T/spaces/sloth-t-2/credentials/API_TOKEN.keyring" ]'
( cd "$T/root/tasks/T-2" && printf '%s' "$V-2" | "$SL" secret add SECOND_TOKEN && "$SL" secret list ) >"$T/e6.log" 2>&1
C2="$T/spaces/sloth-t-2/credentials"
check "secret add, for the task of this folder, goes to the window's store (keyring and a gpg copy with the app's key); secret list names only" 'grep -q "saved SECOND_TOKEN for t-2" "$T/e6.log" && grep -qx SECOND_TOKEN "$T/e6.log" && grep -qx "SHARED_KEY  (for every task)" "$T/e6.log" && [ -f "$C2/SECOND_TOKEN.keyring" ] && [ "$(gpg --batch --quiet --decrypt "$C2/SECOND_TOKEN.gpg" 2>/dev/null)" = "$V-2" ] && ! grep -q "$V" "$T/e6.log" "$C2/SECOND_TOKEN.gpg"'
check "secret rm asks first: with no one to answer, nothing is deleted" '! ( cd "$T/root/tasks/T-2" && "$SL" secret rm SECOND_TOKEN </dev/null >/dev/null 2>&1 ); [ -f "$C2/SECOND_TOKEN.keyring" ]'

echo "worktree: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
