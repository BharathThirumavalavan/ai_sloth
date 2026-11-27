#!/usr/bin/env bash
# Sessions live in the app's pty host. Quitting the app ends the host and every session in it; the next start
# brings each session back with its own history (claude --resume <its id>). A stand-in claude records how it was
# started; the pty host is real, on a socket of its own. Run: bash test_resume.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${SLOTH_TEST_TMP:-/tmp}/resume.XXXX")"
SOCK="$(mktemp -d /tmp/slp.XXXX)"  # a socket's path has 107 characters at most: a short folder of its own
export AI_SLOTH_PTY_SOCK="$SOCK/pty.sock" XDG_STATE_HOME="$T/state" SHARED_SPACE_ROOT="$T/spaces" CLAUDE_PROJECTS="$T/projects"
export CLAUDE_GROUP_CONFIG="$T/config/config.json" AI_SLOTH_NO_WINDOW=1 CLAUDE_GROUP_NO_LINEAR=1 CLAUDE_GROUP_CHECK_CMD=true
unset HC
SL="$HERE/../../desktop/ai_sloth"; HCMD="$HERE/hc"
trap '"$HCMD" shutdown >/dev/null 2>&1; rm -rf "$T" "$SOCK"' EXIT
pass=0; fail=0
check() { if (eval "$2"); then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1"; fail=$((fail + 1)); fi; }
until_ok() { for _ in $(seq 100); do eval "$1" && return 0; sleep 0.1; done; return 1; }
mkdir -p "$T/bin" "$T/spaces" "$T/work" "$T/projects/p"
# the stand-in Claude Code: one line per start with its arguments, then it waits like a session
cat >"$T/bin/claude" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$T/claude.starts"
echo "claude stand-in ready"; exec sleep 600
EOF
chmod +x "$T/bin/claude"; export PATH="$T/bin:$PATH"

"$SL" start t1 "$T/work" --low >"$T/start1.log" 2>&1
G="$T/spaces/sloth-t1"; sid="$(jq -r .sessions.coordinator "$G/group.json")"
check "start: the session runs in the pty host, started new with its own session id" 'until_ok "\"$HCMD\" read sloth-t1-coordinator | grep -q \"claude stand-in ready\"" && grep -q -- "--session-id $sid" "$T/claude.starts" && "$SL" ls | grep -q "^t1 .*idle"'
: >"$T/projects/p/$sid.jsonl"  # the session has history now, as a real one would after its first turn
"$HCMD" shutdown >/dev/null  # what quitting the app does
check "quitting the app ends the host and the session; ls says stopped" 'until_ok "! \"$HCMD\" ping >/dev/null 2>&1" && "$SL" ls | grep -q "^t1 *stopped" && ! pgrep -f "sleep 600" -u "$(id -u)" -a | grep -q "$T"'
"$SL" start t1 "$T/work" >"$T/start2.log" 2>&1
check "the next start resumes it with its history: claude --resume <its id>, in a new host" 'grep -q "resumed t1" "$T/start2.log" && until_ok "tail -1 \"$T/claude.starts\" | grep -q -- \"--resume $sid\"" && until_ok "\"$SL\" ls | grep -q \"^t1 .*idle\""'
echo "resume: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
