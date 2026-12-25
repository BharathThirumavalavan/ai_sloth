#!/usr/bin/env python3
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import system

LAUNCHER = str(Path(__file__).resolve().parent / "bin/jq")
passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def run(text: str, *args: str) -> tuple[int, str]:
    # Git's bash reads a bare word like .[] from a Windows program as a file pattern, so bash gets one command, as sessions give it.
    command = system.shell_command([LAUNCHER, *args])
    done = subprocess.run([system.bash_program(), "-c", command], input=text.encode(), capture_output=True, env={**os.environ, "SLOTH_JQ_T": "ok"}, check=False)
    return done.returncode, done.stdout.decode()


def output(text: str, *args: str) -> str:
    return run(text, *args)[1]


check("-r prints a string bare", output('{"a":"x y"}', "-r", ".a"), "x y\n")
check("-c prints one line", output('{"a": [1, 2]}', "-c", "."), '{"a":[1,2]}\n')
check("pretty by default, two spaces", output('{"a":1}', "."), '{\n  "a": 1\n}\n')
check("-nc with --arg and --argjson", output("", "-nc", "--arg", "s", "1", "--argjson", "j", '{"k":[true]}', "{s:$s, j:$j}"),
      '{"s":"1","j":{"k":[true]}}\n')
check("--args fills $ARGS.positional", output("", "-nc", "$ARGS.positional", "--args", "a", "b c"), '["a","b c"]\n')
check("-s slurps a stream of values", output('{"n":1}\n{"n":2}\n', "-cs", "map(.n)"), "[1,2]\n")
check("-rs: the 2nd of several lines", output('{"t":"a"}\n{"t":"b"}\n', "-rs", ".[1].t"), "b\n")
check("-R reads lines as strings", output("a\nb\n", "-cR", "."), '"a"\n"b"\n')
with tempfile.TemporaryDirectory(dir=os.environ.get("SLOTH_TEST_TMP")) as folder:
    file = Path(folder) / "x.json"
    file.write_text('{"x":5}\n', encoding="utf-8")
    check("a file argument is read", output("", "-r", ".x", str(file)), "5\n")
check("@tsv, // and select", output('[{"a":"x","b":null},{"a":"y","b":2}]', "-r", '.[] | [.a, (.b // "-")] | @tsv'), "x\t-\ny\t2\n")
check("test() regex, ascii_upcase, join",
      output('["pla-1","x"]', "-r", 'map(select(test("^[a-z]+-[0-9]+$")) | ascii_upcase) | join(",")'), "PLA-1\n")
check("$ENV reads the environment", output("", "-nr", "$ENV.SLOTH_JQ_T"), "ok\n")
check("-e: 1 for null or false, 0 for a value, 4 for no output",
      [run('{"a":null}', "-e", ".a")[0], run('{"a":1}', "-e", ".a")[0], run("[]", "-e", ".[]")[0]], [1, 0, 4])
check("input that is not JSON fails (5)", run("not json", ".")[0], 5)
check("a filter that does not compile fails (3)", run("", "-n", "{")[0], 3)
check("unicode is kept as is", output('{"a":"café ✓"}', "-c", "."), '{"a":"café ✓"}\n')
print(f"jq: {passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
