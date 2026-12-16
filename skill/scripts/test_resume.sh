#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${SLOTH_TEST_TMP:-/tmp}/resume.XXXX")"
SOCK="$(mktemp -d /tmp/slp.XXXX)"
export AI_SLOTH_PTY_SOCK="$SOCK/pty.sock" XDG_STATE_HOME="$T/state" SHARED_SPACE_ROOT="$T/spaces" CLAUDE_PROJECTS="$T/projects"
export CLAUDE_GROUP_CONFIG="$T/config/config.json" AI_SLOTH_NO_WINDOW=1 CLAUDE_GROUP_CHECK_CMD=true
unset HC
SL="$HERE/../../desktop/ai_sloth"; HCMD="$HERE/hc"
trap '"$HCMD" shutdown >/dev/null 2>&1; rm -rf "$T" "$SOCK"' EXIT
pass=0; fail=0
check() { if (eval "$2"); then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1"; fail=$((fail + 1)); fi; }
until_ok() { for _ in $(seq 100); do eval "$1" && return 0; sleep 0.1; done; return 1; }
mkdir -p "$T/bin" "$T/spaces" "$T/work" "$T/projects/p"
cat >"$T/bin/claude" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$T/claude.starts"
echo "claude stand-in ready"; exec sleep 600
EOF
chmod +x "$T/bin/claude"; export PATH="$T/bin:$PATH"

"$SL" start t1 "$T/work" >"$T/start1.log" 2>&1
G="$T/spaces/sloth-t1"
check "start: the task is made with no session running" 'grep -q "start its sessions from +" "$T/start1.log" && [ "$(jq -c .agents "$G/group.json")" = "{}" ] && [ ! -e "$T/claude.starts" ]'
"$HERE/group.sh" helper sloth-t1 new sonnet medium normal >"$T/new.log" 2>&1; sid="$(jq -r .sessions.chat1 "$G/group.json")"
check "a typed session runs in the pty host, started new with its own session id" 'until_ok "\"$HCMD\" read sloth-t1-chat1 | grep -q \"claude stand-in ready\"" && grep -q -- "--session-id $sid" "$T/claude.starts" && "$SL" ls | grep -q "^t1 .*chat1: idle"'
: >"$T/projects/p/$sid.jsonl"
"$HCMD" shutdown >/dev/null
check "quitting the app ends the host and the session; ls says stopped" 'until_ok "! \"$HCMD\" ping >/dev/null 2>&1" && "$SL" ls | grep -q "^t1 .*chat1: stopped" && ! pgrep -f "sleep 600" -u "$(id -u)" -a | grep -q "$T"'
"$SL" start t1 "$T/work" >"$T/start2.log" 2>&1
check "the next start resumes it with its history: claude --resume <its id>, in a new host" 'grep -q "resumed t1" "$T/start2.log" && until_ok "tail -1 \"$T/claude.starts\" | grep -q -- \"--resume $sid\"" && until_ok "\"$SL\" ls | grep -q \"^t1 .*chat1: idle\""'
echo "resume: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
