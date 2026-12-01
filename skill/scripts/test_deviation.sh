#!/usr/bin/env bash
# deviation.py against stand-in models (CLAUDE_GROUP_CHECK_CMD answers per --model); no real model is called.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
DEV="$HERE/deviation.py"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export CLAUDE_GROUP_CONFIG="$T/config.json" CLAUDE_GROUP_CHECK_CMD="$T/stub" DSTATE="$T/stub-state" CLAUDE_GROUP_DEVIATION_TIMEOUT=3 HERE
pass=0 fail=0
ok() { if eval "$2"; then pass=$((pass + 1)); echo "ok   $1"; else fail=$((fail + 1)); echo "FAIL $1"; fi; }

cat >"$T/stub" <<'EOF'
#!/usr/bin/env bash
m=""; for ((i = 1; i <= $#; i++)); do [ "${!i}" = --model ] && { j=$((i + 1)); m="${!j}"; }; done
{ printf '%s\n' "$@"; cat; } >"$DSTATE/$m.args"
[ -f "$DSTATE/$m.sleep" ] && sleep "$(cat "$DSTATE/$m.sleep")"
cat "$DSTATE/$m.out" 2>/dev/null || echo '{"verdict": "match", "items": []}'
EOF
chmod +x "$T/stub"

answer() {  # answer <card> approve|reject: the user's click, as the window writes it
  jq -c --arg c "$2" '{id, version, hash, choice: $c, at: "now"}' "$G/cards/$1.v$(ls "$G/cards" | grep -c "^$1\.")".json >>"$G/card-answers.jsonl"
}

approve() {  # approve <path>...: an approach card for these files of repository app, approved and acted on (baseline saved)
  python3 - "$G" "$@" <<'PY'
import json, os, sys
from pathlib import Path
sys.path.insert(0, os.environ["HERE"])
import cards, deviation as D
g = Path(sys.argv[1])
spec = {"type": "approval", "kind": "approach", "title": "Point 1 approach", "why": "How point 1 is built", "scope": "main issue",
        "what_will_happen": ["Edit the files below"], "what_else_changes": [], "after_approve_you_will_be_asked": [],
        "exact": {"plan_version": 1, "point": 1, "rows": [1], "steps": [{"step": 1, "what": "change a", "how": "edit"}],
                  "files": [{"repo": "app", "path": p, "change": "edit", "why": "row 1", "step": 1} for p in sys.argv[2:]],
                  "commands": [{"cmd": "curl -X DELETE https://staging.example/agents/<id>", "where": "staging", "effect": "delete", "count": 2, "ids_saved_to": "notes/ids"}],
                  "systems": "none", "constants": "none", "data_changed": ["none"], "data_deleted": ["none"], "test_data": "keep",
                  "undo": "git restore", "check": [{"case": "a", "input": "x", "expected": "y"}], "effort": "S: one file",
                  "blast_radius": "nobody: one test file", "untouched": "everything else"}}
made = cards.new(g, spec)
assert "id" in made, made
card = json.loads((g / "cards" / f"{made['id']}.v1.json").read_text())
with open(g / "card-answers.jsonl", "a") as fh:
    fh.write(json.dumps({"id": card["id"], "version": 1, "hash": card["hash"], "choice": "approve", "at": "now"}) + "\n")
D.baseline(g, card["id"])
cards.mark_used(g, card)
PY
}

fresh() {  # a task folder with repository app (api/a.ts, api/b.ts, a tracked .env), and an approach for api/a.ts
  rm -rf "$T/w" "$T/g" "$T/other" "$DSTATE"; mkdir -p "$T/w/app/api" "$T/g" "$DSTATE"
  G="$T/g" R="$T/w/app"
  git init -q "$R"; echo 'export const a = 1' >"$R/api/a.ts"; echo 'export const b = 1' >"$R/api/b.ts"; echo 'TOKEN=TRACKED_SECRET' >"$R/.env"
  git -C "$R" add -A; git -C "$R" -c user.email=t@t -c user.name=t commit -qm init
  jq -n --arg d "$T/w" '{cwd: {coordinator: $d, builder: $d, tester: $d}}' >"$G/group.json"
  printf 'version: 1\n---\n| What changes | Why | Side effect |\n|---|---|---|\n| Change a | asked | none |\n' >"$G/plan.md"
  approve api/a.ts
}
check() { OUT="$(python3 "$DEV" check "$G" "$@")"; RC=$?; }
items() { jq -r '.items[] | "\(.source) \(.kind) \(.path // "") \(.what)"' <<<"$OUT"; }

# D1: a.ts approved, b.ts also edited: b.ts flagged, paused, a deviation card issued, both models saw b.ts
fresh; echo '// more' >>"$R/api/a.ts"; echo '// extra' >>"$R/api/b.ts"; check
ok "D1 paused (exit 3)" '[ "$RC" = 3 ] && [ -f "$G/approach/paused.json" ]'
ok "D1 b.ts flagged, a.ts not" 'items | grep -q "^mechanical file api/b.ts" && ! items | grep -q "api/a.ts"'
ok "D1 deviation card issued" '[ "$(jq -r .kind "$G/cards/c2.v1.json")" = deviation ] && [ "$(jq -r .card "$G/approach/paused.json")" = c2 ]'
ok "D1 both models saw b.ts in the diff" 'grep -q "api/b.ts" "$DSTATE/sonnet.args" && grep -q "api/b.ts" "$DSTATE/opus.args"'
ok "D1 models called as the design says" 'grep -qx -- "--no-session-persistence" "$DSTATE/opus.args" && grep -qx -- "--setting-sources" "$DSTATE/opus.args"'
ok "D1 the builder is told, asked for its reason per item, and not stopped: an approved file can still be written" 'jq -r .message <<<"$OUT" | grep -q "^DEVIATION: deviation card c2 .*api/b.ts.*Work goes on.*REASON c2" && python3 -c "
import sys; sys.path.insert(0, sys.argv[1]); import cards; from pathlib import Path
sys.exit(cards.code_refusal(Path(sys.argv[2]), Path(sys.argv[3]), \"builder\") is not None)" "$HERE" "$G" "$R/api/a.ts"'
echo 'export const a2 = 2' >>"$R/api/a.ts"; check
ok "D1 the same item found again asks nothing twice: no message, the card is not reissued" '[ "$(jq -r ".message // empty" <<<"$OUT")" = "" ] && [ "$(jq -r .fresh <<<"$OUT")" = "[]" ] && [ ! -e "$G/cards/c2.v2.json" ] && [ "$RC" = 3 ]'

# D2: only a.ts changed, both models match: no pause, clean record
fresh; echo '// more' >>"$R/api/a.ts"; check
ok "D2 not paused" '[ "$RC" = 0 ] && [ ! -e "$G/approach/paused.json" ]'
ok "D2 record clean, both models ran" '[ "$(jq ".items | length" "$G/approach/checks/1.json")" = 0 ] && [ "$(jq -r ".models.sonnet.verdict + .models.opus.verdict" "$G/approach/checks/1.json")" = matchmatch ]'
check
ok "D2 unchanged tree: no second model call" '[ "$RC" = 0 ] && [ "$(jq ".models | length" "$G/approach/checks/2.json")" = 0 ]'

# D3: one model says mismatch, the other match: paused (OR, not AND)
fresh; echo 'export const LIMIT = 15' >>"$R/api/a.ts"
echo '{"verdict": "mismatch", "items": [{"kind": "constant", "what": "LIMIT is now 15", "evidence": "api/a.ts:2", "approach_row": "1"}]}' >"$DSTATE/sonnet.out"
check
ok "D3 paused on one model's item" '[ "$RC" = 3 ] && items | grep -q "^sonnet constant  LIMIT is now 15"'

# D4: a model times out: paused, "check could not run"
fresh; echo '// more' >>"$R/api/a.ts"; echo 10 >"$DSTATE/opus.sleep"; check
ok "D4 timeout pauses" '[ "$RC" = 3 ] && items | grep -q "^opus check  check could not run: opus took over 3 s"'
echo 'not json' >"$DSTATE/sonnet.out"; rm "$DSTATE/opus.sleep"; echo '// again' >>"$R/api/a.ts"; check
ok "D4 an invalid answer pauses" '[ "$RC" = 3 ] && items | grep -q "^sonnet check  check could not run"'

# D5: a change made by sed -i is caught
fresh; sed -i 's/1/2/' "$R/api/b.ts"; check
ok "D5 sed -i caught" '[ "$RC" = 3 ] && items | grep -q "^mechanical file api/b.ts"'

# D6: a new untracked file is caught
fresh; echo 'export const c = 1' >"$R/api/c.ts"; check
ok "D6 untracked c.ts caught as added" '[ "$RC" = 3 ] && items | grep -q "^mechanical file api/c.ts app/api/c.ts added"'

# D7: env files and credentials/ never reach the diff, the records or the models
fresh
mkdir -p "$R/credentials" "$R/api/credentials" "$R/config"
echo 'TOKEN=PLANTED_SECRET' >"$R/.env"; echo 'X=PLANTED_SECRET' >"$R/api/.env.local"; echo 'X=PLANTED_SECRET' >"$R/config/prod.env"
echo PLANTED_SECRET >"$R/credentials/tokens.env"; echo PLANTED_SECRET >"$R/credentials/key.json"; echo PLANTED_SECRET >"$R/api/credentials/k"
check
ok "D7 env-only changes: clean, no model call" '[ "$RC" = 0 ] && [ ! -e "$DSTATE/sonnet.args" ]'
echo '// more' >>"$R/api/a.ts"; check
ok "D7 models called for a.ts" '[ -s "$DSTATE/sonnet.args" ] && [ -s "$DSTATE/opus.args" ]'
ok "D7 no secret and no env path in check.args" '! grep -qE "SECRET|\.env|credentials" "$DSTATE/sonnet.args" "$DSTATE/opus.args"'
ok "D7 no secret and no env path in the records" '! grep -rqE "SECRET|\.env|credentials/" "$G/approach" "$G/cards"'

# D7b: an env file git ignores does not stop the baseline (git add refused it before)
fresh; echo '.env' >"$R/.gitignore"; echo 'X=IGNORED_SECRET' >"$R/.env"
git -C "$R" rm -q --cached .env; git -C "$R" add .gitignore; git -C "$R" -c user.email=t@t -c user.name=t commit -qm ignore
approve api/a.ts 2>"$T/err"
ok "D7b ignored env file: baseline saved" '[ ! -s "$T/err" ] && [ "$(ls "$G/approach" | grep -c "base.json")" = 2 ]'
echo '// more' >>"$R/api/a.ts"; check
ok "D7b check still runs" '[ -s "$DSTATE/sonnet.args" ] && ! grep -q IGNORED_SECRET "$DSTATE/sonnet.args"'

# D7c: a broken repository is skipped, a deleted one forgotten; neither blocks the baseline or pauses the check
fresh; mkdir -p "$T/w/broken"; : >"$T/w/broken/.git"
approve api/a.ts 2>"$T/err"
ok "D7c broken repository: baseline still saved" '[ ! -s "$T/err" ] && [ "$(ls "$G/approach" | grep -c "base.json")" = 2 ]'
check
ok "D7c broken repository skipped, no pause" '[ "$RC" = 0 ] && jq -e ".skipped | keys | length == 1" "$G/approach/checks/$(ls "$G/approach/checks" | sort -n | tail -1)" >/dev/null'
rm -rf "$T/w/broken"; check
ok "D7c deleted repository forgotten" '[ "$RC" = 0 ] && ! grep -q broken "$G/approach/repos.json"'

# D8: an edit in a second worktree named by a cd in the transcript is caught; its older uncommitted work is not
fresh; O="$T/other"; git init -q "$O"; echo 'x = 1' >"$O/x.ts"; echo 'y = 1' >"$O/y.ts"
git -C "$O" add -A; git -C "$O" -c user.email=t@t -c user.name=t commit -qm init
echo 'y = 2' >"$O/y.ts"; touch -d '1 hour ago' "$O/y.ts"
echo 'x = 2' >"$O/x.ts"
jq -nc --arg c "cd $O && sed -i s/1/2/ x.ts" --arg w "$T/w" '{type: "assistant", cwd: $w, message: {content: [{type: "tool_use", name: "Bash", input: {command: $c}}]}}' >"$T/builder.jsonl"
check --transcript "$T/builder.jsonl"
ok "D8 second worktree edit caught" '[ "$RC" = 3 ] && jq -e --arg o "$O" "[.items[] | select(.repo == \$o and .path == \"x.ts\")] | length == 1" <<<"$OUT" >/dev/null'
ok "D8 work there from before the approval is not flagged" '! items | grep -q "y.ts"'
ok "D8 the repository stays watched" 'jq -e --arg o "$O" "index(\$o)" "$G/approach/repos.json" >/dev/null'

# D9: Undo restores b.ts byte for byte and removes c.ts; a.ts (approved) stays
fresh; cp "$R/api/b.ts" "$T/b.orig"; printf 'changed\x00bytes\n' >"$R/api/b.ts"; echo new >"$R/api/c.ts"; echo '// ok' >>"$R/api/a.ts"; check
CARD="$(jq -r .card <<<"$OUT")"
ok "D9 undo refused before the user's answer" '! python3 "$DEV" undo "$G" "$CARD" 2>/dev/null && [ -f "$R/api/c.ts" ]'
answer "$CARD" reject; U="$(python3 "$DEV" undo "$G" "$CARD")"
ok "D9 b.ts restored byte for byte" 'cmp -s "$T/b.orig" "$R/api/b.ts"'
ok "D9 c.ts removed, a.ts kept, pause cleared" '[ ! -e "$R/api/c.ts" ] && grep -q "// ok" "$R/api/a.ts" && [ ! -e "$G/approach/paused.json" ]'
ok "D9 undo reports what it did" '[ "$(jq -r ".restored | length" <<<"$U")$(jq -r ".removed | length" <<<"$U")" = 11 ]'

# D10: Keep: b.ts joins the allowed files; a later edit of b.ts passes
fresh; echo '// extra' >>"$R/api/b.ts"; check; CARD="$(jq -r .card <<<"$OUT")"
answer "$CARD" approve; python3 "$DEV" keep "$G" "$CARD" >/dev/null
ok "D10 keep clears the pause" '[ ! -e "$G/approach/paused.json" ]'
ok "D10 b.ts is allowed now" 'python3 "$DEV" allowed "$G" | jq -e "map(.path) | index(\"api/b.ts\")" >/dev/null'
echo 'export const later = 1' >>"$R/api/b.ts"; check
ok "D10 a later edit of b.ts passes" '[ "$RC" = 0 ]'
R1="$(python3 "$DEV" report "$G")"
ok "R1 the build note comes from the records" '[ "$(jq -r .note <<<"$R1" | head -1)" = "Build: changed from the plan" ] && jq -r .note <<<"$R1" | grep -q "api/b.ts changed, not on the approach (mechanical): kept"'
ok "R1 the next note starts after the last one" '[ "$(python3 "$DEV" report "$G" | jq -r .note)" = "Build: as planned" ]'

# D11: a coordinator Stop after its helper (a subagent) edited a repo file: paused; inputs read, secrets masked
fresh; echo '// helper' >>"$R/api/b.ts"; mkdir -p "$T/coord/subagents"
jq -nc --arg w "$T/w" '{type: "assistant", cwd: $w, message: {content: [{type: "tool_use", name: "Bash", input: {command: "ls"}}]}}' >"$T/coord.jsonl"
{ jq -nc --arg w "$T/w" --arg f "$R/api/b.ts" '{type: "assistant", cwd: $w, message: {content: [{type: "tool_use", name: "Edit", input: {file_path: $f}}]}}'
  jq -nc --arg w "$T/w" '{type: "assistant", cwd: $w, message: {content: [{type: "tool_use", name: "Bash", input: {command: "curl -H \"Authorization: Bearer abc123live\" http://localhost:3000/x"}}]}}'
  jq -nc '{type: "user", message: {content: [{type: "tool_result", content: "OUTPUT_NEVER_READ"}]}}'; } >"$T/coord/subagents/agent-1.jsonl"
check --transcript "$T/coord.jsonl"
ok "D11 helper's edit pauses the coordinator's Stop" '[ "$RC" = 3 ] && items | grep -q "^mechanical file api/b.ts"'
ok "D11 subagent inputs read, outputs not, Bearer masked" 'jq -e ".commands | index(\"ls\") != null and (map(test(\"Bearer \\\\*\\\\*\\\\*\")) | any) and (tostring | test(\"abc123live|OUTPUT_NEVER_READ\") | not)" "$G/approach/checks/1.json" >/dev/null'
check --transcript "$T/coord.jsonl"
ok "D11 a transcript is read once" '[ "$(jq ".commands | length" "$G/approach/checks/2.json")" = 0 ]'

# D12: before a commit card, a staged file with no approach row is refused; unstaged work is not judged
fresh; echo '// more' >>"$R/api/a.ts"; echo '// extra' >>"$R/api/b.ts"; git -C "$R" add api/a.ts; check --staged
ok "D12 only a.ts staged: clean" '[ "$RC" = 0 ]'
git -C "$R" add api/b.ts; check --staged
ok "D12 staged b.ts refused" '[ "$RC" = 3 ] && items | grep -q "^mechanical file api/b.ts"'

# The diff cap: over 4000 lines pauses without calling the models
fresh; seq 4100 >"$R/api/a.ts"; check
ok "CAP over 4000 lines: paused, no model call" '[ "$RC" = 3 ] && items | grep -q "over the 4000-line cap" && [ ! -e "$DSTATE/sonnet.args" ]'

# Commands: a data write on the approach (with <id>) passes; one not on it is a finding; a missing classifier fails closed
fresh
C="$(python3 - <<'PY'
import json, os, sys
sys.path.insert(0, os.environ["HERE"])
import deviation as D
missing = D.command_findings(["ls"], [])
D.cards.data_write = lambda c: "DELETE" in c
found = D.command_findings(["curl -X DELETE https://staging.example/agents/7", "curl  -X DELETE https://staging.example/schedules/7", "ls"],
                           ["curl -X DELETE https://staging.example/agents/<id>"])
print(json.dumps({"missing": missing, "found": found}))
PY
)"
ok "C1 a listed command passes, an unlisted data write is a finding" '[ "$(jq -r "[.found[].cmd] | join(\"|\")" <<<"$C")" = "curl  -X DELETE https://staging.example/schedules/7" ]'
ok "C1 no classifier in the guard (the command gate is parked): no mechanical finding, the commands go to the models" '[ "$(jq -c .missing <<<"$C")" = "[]" ]'
fresh; echo '// more' >>"$R/api/a.ts"
jq -nc --arg w "$T/w" '{type: "assistant", cwd: $w, message: {content: [{type: "tool_use", name: "Bash", input: {command: "pnpm test"}}]}}' >"$T/b.jsonl"
check --transcript "$T/b.jsonl"
ok "C1 an ordinary command does not pause; both models saw it" '[ "$RC" = 0 ] && grep -qx "pnpm test" "$DSTATE/sonnet.args" && grep -qx "pnpm test" "$DSTATE/opus.args"'

# Nothing approved yet: no comparison, no pause (the guard keeps the code closed then)
fresh; rm -f "$G"/card-used.jsonl; echo '// extra' >>"$R/api/b.ts"; check
ok "N1 no approved approach: skipped, not paused, no record" '[ "$RC" = 0 ] && [ "$(jq -r .skipped <<<"$OUT")" != null ] && [ ! -e "$G/approach/paused.json" ] && [ ! -d "$G/approach/checks" ]'

# Reject: the pause stays; the builder puts back what the card lists; the next clean check ends the pause
fresh; cp "$R/api/b.ts" "$T/b.orig"; echo '// extra' >>"$R/api/b.ts"; check; CARD="$(jq -r .card <<<"$OUT")"
answer "$CARD" reject
ok "J1 a rejected deviation card keeps the pause" '[ -f "$G/approach/paused.json" ]'
cp "$T/b.orig" "$R/api/b.ts"; echo '// more' >>"$R/api/a.ts"; check
ok "J1 put back: the clean check ends the pause, recorded as fixed" '[ "$RC" = 0 ] && [ ! -e "$G/approach/paused.json" ] && jq -e "select(.choice == \"fixed\")" "$G/approach/decisions.jsonl" >/dev/null'
fresh; echo '// extra' >>"$R/api/b.ts"; check; CARD="$(jq -r .card <<<"$OUT")"; answer "$CARD" reject; echo '// more' >>"$R/api/b.ts"; check
ok "J2 not put back: still paused, and a new deviation card goes to the user" '[ "$RC" = 3 ] && [ "$(jq -r .card "$G/approach/paused.json")" != "$CARD" ]'

# Granular: the user approves the card but rejects step 2: the files only step 2 names stay closed to the check
fresh; python3 - "$G" <<'PY'
import json, os, sys
from pathlib import Path
sys.path.insert(0, os.environ["HERE"])
import cards
g = Path(sys.argv[1])
spec = json.loads(next((g / "cards").glob("c1.v1.json")).read_text())
spec = {k: spec[k] for k in cards.TOP if k in spec}
spec["exact"]["steps"].append({"step": 2, "what": "change b", "how": "edit"})
spec["exact"]["files"].append({"repo": "app", "path": "api/b.ts", "change": "edit", "why": "row 1", "step": 2})
spec["exact"]["check"].append({"case": "b", "input": "x", "expected": "y"})
made = cards.new(g, spec, replaces="c1")
card = json.loads((g / "cards" / "c1.v2.json").read_text())
with open(g / "card-answers.jsonl", "a") as fh:
    fh.write(json.dumps({"id": "c1", "version": 2, "hash": card["hash"], "choice": "approve", "steps": {"2": "reject"}, "at": "now"}) + "\n")
cards.mark_used(g, card)
PY
ok "S1 step 2 rejected: only a.ts is allowed" '[ "$(python3 "$DEV" allowed "$G" | jq -c "map(.path)")" = "[\"api/a.ts\"]" ]'
echo '// extra' >>"$R/api/b.ts"; check
ok "S1 a change to step 2's file pauses" '[ "$RC" = 3 ] && items | grep -q "^mechanical file api/b.ts"'

# Fail closed: an approach card with no baseline breaks the check, which pauses
fresh; rm "$G"/approach/c1.base.json; check
ok "F1 a broken check pauses" '[ "$RC" = 3 ] && items | grep -q "check could not run: RuntimeError: approach card c1 has no baseline"'

# The code rules of the user's notepads (rules.py): what a step added by any means, and the guidelines for the models
fresh; sed -i 's#^export const a = 1#// a\n// b\nexport const a = 1#' "$R/api/a.ts"; check
ok "D13 a two-line comment made by sed: rule C1 found, paused" '[ "$RC" = 3 ] && items | grep -q "^rules rule api/a.ts rule C1 \"A comment is one line at most, a /\*\* \*/ doc block or a Python docstring too.\": app/api/a.ts lines 1-2"'
ok "D13b the step's lint run is a chat note, and what could not be checked comes back for the builder once" 'grep -q "Lint after the build step: not all checked" "$G/inbox.jsonl" && jq -e ".lint_tell | startswith(\"Lint: \")" <<<"$OUT" >/dev/null'
fresh; echo 'export const a3 = 3' >>"$R/api/a.ts"; HOOK="$(echo '{}' | python3 "$DEV" check "$G" --hook)"
ok "D13c the coordinator's own Stop hook blocks with that lint reason once; the next check is quiet" 'jq -e ".decision == \"block\" and (.reason | contains(\"npm install --save-dev eslint\"))" <<<"$HOOK" >/dev/null && echo "{}" | python3 "$DEV" check "$G" --hook | jq -e "has(\"decision\") | not" >/dev/null'
fresh; echo 'export const a2 = 2' >>"$R/api/a.ts"
echo '{"verdict": "mismatch", "items": [{"kind": "rule", "rule": "C7", "what": "a2 repeats a", "evidence": "api/a.ts:2", "approach_row": "1"}]}' >"$DSTATE/sonnet.out"
check
ok "D14 a model's rule item goes on the deviation card" '[ "$RC" = 3 ] && jq -e ".exact.items[] | select(.kind == \"rule\" and .rule == \"C7\")" "$G/cards/c2.v1.json" >/dev/null'
ok "D15 both models read the user's guidelines" 'grep -q "C7 Search for an existing function" "$DSTATE/sonnet.args" && grep -q "P4 Each step is small" "$DSTATE/opus.args"'
fresh; cp "$R/api/a.ts" "$T/a.orig"; sed -i 's#^export const a = 1#// a\n// b\nexport const a = 1#' "$R/api/a.ts"; check; CARD="$(jq -r .card <<<"$OUT")"
answer "$CARD" approve; python3 "$DEV" keep "$G" "$CARD" >/dev/null; check
ok "D16 kept: the same text passes the next check, and the rule item opens no file" '[ "$RC" = 0 ] && [ "$(python3 "$DEV" allowed "$G" | jq -c "map(.path)")" = "[\"api/a.ts\"]" ]'
cp "$T/a.orig" "$R/api/a.ts"
gate_edit() { jq -nc --arg f "$R/api/a.ts" --arg w "$T/w" --arg n "$1" '{tool_name: "Edit", cwd: $w, tool_input: {file_path: $f, old_string: "export const a = 1", new_string: $n}}' \
  | python3 "$HERE/cards.py" gate "$G" sloth-t "$HERE/group.sh" | jq -r '.hookSpecificOutput.permissionDecisionReason // empty'; }
ok "D16 kept: the guard lets exactly that text through, and refuses another" '[ -z "$(gate_edit "$(printf "// a\n// b\nexport const a = 1")")" ] && gate_edit "$(printf "// c\n// d\nexport const a = 1")" | grep -q "C1"'

echo "test_deviation: $pass passed, $fail failed"
[ "$fail" = 0 ]
