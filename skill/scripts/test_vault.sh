#!/usr/bin/env bash
# Self-test of token-vault (the store behind claude-group env-add -g): a throwaway gpg home, vault and task folders.
# Run: bash test_vault.sh. No real key, vault or task folder is touched; no value is printed.
set -uo pipefail
T="$(mktemp -d)"; trap 'gpgconf --homedir "$T/gpg" --kill gpg-agent 2>/dev/null; rm -rf "$T"' EXIT
mkdir -m 700 "$T/gpg"; mkdir -p "$T/root/worktree/t-1" "$T/root/worktree/t-1-test"
export GNUPGHOME="$T/gpg" VAULT_DIR="$T/vault" TASK_ROOT="$T/root"
export VAULT_GPG_OPTS="--batch --pinentry-mode loopback --passphrase-file /dev/null"  # no passphrase in the test
TV=token-vault; pass=0; fail=0
check() { if eval "$2"; then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1"; fail=$((fail + 1)); fi; }
jwt() { printf 'eyJhbGciOiJIUzI1NiJ9.%s.sig' "$(printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '=')"; }
future=$(( ($(date +%s) + 86400) * 1000 )); past=$(( ($(date +%s) - 86400) * 1000 ))
good="$(jwt "{\"expires\":$future,\"company_id\":1,\"user_id\":42}")"

o="$(printf '%s\n' "$good" | VAULT_ENV=staging $TV add ACCESS_TOKEN 2>&1)"
check "add saves with company and user read from the token" 'grep -q "saved staging-c1-ACCESS_TOKEN (ACCESS_TOKEN, staging, company 1, user 42, expires" <<<"$o"'
check "the value is never printed" '! grep -q "$good" <<<"$o"'
check "the value is stored encrypted, not in plain text" '! grep -rq "$good" "$VAULT_DIR"'
check "list shows the entry without the value" 'l="$($TV list)"; grep -q "staging-c1-ACCESS_TOKEN" <<<"$l" && ! grep -q "$good" <<<"$l"'
o="$(printf '%s\n' "$(jwt "{\"expires\":$past}")" | VAULT_ENV=local $TV add ACCESS_TOKEN 2>&1)"
check "an expired token is refused" 'grep -q "expired" <<<"$o" && [ "$($TV list --json | jq length)" = 1 ]'
o="$(printf '%s\n' "$good$good" | VAULT_ENV=local $TV add 2>&1)"
check "a token pasted twice is refused" 'grep -q "pasted twice" <<<"$o"'
o="$($TV pull t-1 t-1-test 2>&1)"
check "pull copies the one entry into both task folders" 'grep -q "t-1: ACCESS_TOKEN" <<<"$o" && grep -q "t-1-test: ACCESS_TOKEN" <<<"$o" && ! grep -q "$good" <<<"$o"'
check "the task folder gets the exact value" '( . "$TASK_ROOT/worktree/t-1/credentials/tokens.env"; [ "$ACCESS_TOKEN" = "$good" ] )'
printf '%s\n' "$good" | VAULT_ENV=live VAULT_COMPANY=7 $TV add ACCESS_TOKEN >/dev/null 2>&1
o="$($TV pull t-1 </dev/null 2>&1)"
check "with several entries and no terminal, pull asks for --id" 'grep -q "pass --id" <<<"$o"'
o="$($TV rm live-c7-ACCESS_TOKEN)"
check "rm deletes the entry and its value" 'grep -q deleted <<<"$o" && [ ! -e "$VAULT_DIR/credentials/live-c7-ACCESS_TOKEN.gpg" ] && [ "$($TV list --json | jq length)" = 1 ]'
echo "$pass of $((pass + fail)) pass"
[ "$fail" = 0 ]
