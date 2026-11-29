#!/usr/bin/env python3
"""jq for the app's scripts, so the app needs no jq installed: real jq (libjq, through the `jq` package from PyPI in
the app's Python) behind the options the scripts use: -r -c -n -e -s -R -j, --arg, --argjson, --slurpfile, --rawfile,
-h. skill/scripts/bin/jq runs it; paths.sh puts that folder first on PATH.
  jq [options] <filter> [file...]"""
import json
import sys

import jq


def dumps(v, compact):
    return json.dumps(v, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(v, ensure_ascii=False, indent=2)


def main(argv):
    raw = compact = null_in = exit_status = slurp = raw_in = join = False
    named, rest, positional, pos_kind = {}, [], [], None  # pos_kind: after --args or --jsonargs, the words after the filter
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("-h", "--help"):
            print(__doc__)
            return 0
        if a in ("--args", "--jsonargs"):
            pos_kind = a
            i += 1
            continue
        if a in ("--arg", "--argjson", "--slurpfile", "--rawfile"):
            if i + 2 >= len(argv):
                print(f"jq: {a} takes a name and a value", file=sys.stderr)
                return 2
            name, val = argv[i + 1], argv[i + 2]
            try:
                if a == "--arg":
                    named[name] = val
                elif a == "--argjson":
                    named[name] = json.loads(val)
                elif a == "--slurpfile":
                    with open(val, encoding="utf-8") as f:
                        named[name] = [v for v in jq.compile(".").input_text(f.read()).all()]
                else:
                    with open(val, encoding="utf-8") as f:
                        named[name] = f.read()
            except (ValueError, OSError) as e:
                print(f"jq: invalid value for {a} {name}: {e}", file=sys.stderr)
                return 2
            i += 3
            continue
        if a.startswith("-") and len(a) > 1 and not a.startswith("--"):
            for ch in a[1:]:
                if ch == "r":
                    raw = True
                elif ch == "j":
                    raw = join = True
                elif ch == "c":
                    compact = True
                elif ch == "n":
                    null_in = True
                elif ch == "e":
                    exit_status = True
                elif ch == "s":
                    slurp = True
                elif ch == "R":
                    raw_in = True
                else:
                    print(f"jq: unknown option -{ch}", file=sys.stderr)
                    return 2
            i += 1
            continue
        if a in ("--raw-output", "--compact-output", "--null-input", "--exit-status", "--slurp", "--raw-input", "--join-output"):
            argv = argv[:i] + ["-" + {"--raw-output": "r", "--compact-output": "c", "--null-input": "n", "--exit-status": "e",
                                      "--slurp": "s", "--raw-input": "R", "--join-output": "j"}[a]] + argv[i + 1:]
            continue
        if rest and pos_kind:
            try:
                positional.append(json.loads(a) if pos_kind == "--jsonargs" else a)
            except ValueError as e:
                print(f"jq: invalid JSON text passed to --jsonargs: {e}", file=sys.stderr)
                return 2
        else:
            rest.append(a)
        i += 1
    if not rest:
        print(__doc__, file=sys.stderr)
        return 2
    program, files = rest[0], rest[1:]
    try:
        prog = jq.compile(program, args={**named, "ARGS": {"positional": positional, "named": named}})
    except ValueError as e:
        print(f"jq: error: {e}", file=sys.stderr)
        return 3
    try:
        if null_in:
            out = prog.input_value(None).all()
        else:
            text = "".join(open(f, encoding="utf-8").read() for f in files) if files else sys.stdin.read()
            if raw_in:
                lines = text.split("\n")
                if lines and lines[-1] == "":
                    lines.pop()
                out = prog.input_value(text if slurp else None).all() if slurp else [r for l in lines for r in prog.input_value(l).all()]
            else:
                out = prog.input_text(text, slurp=slurp).all()
    except OSError as e:
        print(f"jq: error: {e}", file=sys.stderr)
        return 2
    except ValueError as e:
        print(f"jq: error: {e}", file=sys.stderr)
        return 5
    write = sys.stdout.write
    for v in out:
        write(v if raw and isinstance(v, str) else dumps(v, compact))
        if not join:
            write("\n")
    if exit_status:
        if not out:
            return 4
        return 1 if out[-1] is None or out[-1] is False else 0  # `in` would take 0 for false (0 == False)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
