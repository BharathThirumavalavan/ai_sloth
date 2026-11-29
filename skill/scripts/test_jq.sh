#!/usr/bin/env bash
# The app's own jq (bin/jq) answers as jq does, for each way the scripts call it: literal expected outputs, and the
# exit codes of -e. Run: bash test_jq.sh
set -uo pipefail
J="$(cd "$(dirname "$0")" && pwd)/bin/jq"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "✅ $1"; pass=$((pass + 1)); else printf '❌ %s\n   got:  %s\n   want: %s\n' "$1" "$2" "$3"; fail=$((fail + 1)); fi; }
check "-r prints a string bare" "$(echo '{"a":"x y"}' | "$J" -r .a)" "x y"
check "-c prints one line" "$(echo '{"a": [1, 2]}' | "$J" -c .)" '{"a":[1,2]}'
check "pretty by default, two spaces" "$(echo '{"a":1}' | "$J" .)" $'{\n  "a": 1\n}'
check "-nc with --arg and --argjson" "$("$J" -nc --arg s 1 --argjson j '{"k":[true]}' '{s:$s, j:$j}')" '{"s":"1","j":{"k":[true]}}'
check "--args fills \$ARGS.positional" "$("$J" -nc '$ARGS.positional' --args a 'b c')" '["a","b c"]'
check "-s slurps a stream of values" "$(printf '{"n":1}\n{"n":2}\n' | "$J" -cs 'map(.n)')" '[1,2]'
check "-rs: the 2nd of several lines" "$(printf '{"t":"a"}\n{"t":"b"}\n' | "$J" -rs '.[1].t')" "b"
check "-R reads lines as strings" "$(printf 'a\nb\n' | "$J" -cR .)" $'"a"\n"b"'
check "a file argument is read" "$(f="$(mktemp)"; echo '{"x":5}' >"$f"; "$J" -r .x "$f"; rm -f "$f")" "5"
check "@tsv, // and select" "$(echo '[{"a":"x","b":null},{"a":"y","b":2}]' | "$J" -r '.[] | [.a, (.b // "-")] | @tsv')" $'x\t-\ny\t2'
check "test() regex, ascii_upcase, join" "$(echo '["pla-1","x"]' | "$J" -r 'map(select(test("^[a-z]+-[0-9]+$")) | ascii_upcase) | join(",")')" "PLA-1"
check "\$ENV reads the environment" "$(SLOTH_JQ_T=ok "$J" -nr '$ENV.SLOTH_JQ_T')" "ok"
echo '{"a":null}' | "$J" -e .a >/dev/null; n=$?; echo '{"a":1}' | "$J" -e .a >/dev/null; o=$?; echo '[]' | "$J" -e '.[]' >/dev/null; e=$?
check "-e: 1 for null or false, 0 for a value, 4 for no output" "$n $o $e" "1 0 4"
echo 'not json' | "$J" . >/dev/null 2>&1; check "input that is not JSON fails (5)" "$?" "5"
"$J" -n '{' >/dev/null 2>&1; check "a filter that does not compile fails (3)" "$?" "3"
check "unicode is kept as is" "$(echo '{"a":"café ✓"}' | "$J" -c .)" '{"a":"café ✓"}'
echo "jq: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
