#!/usr/bin/env python3
import io
import json
import subprocess
import sys
import traceback
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

import group
import system


def run_group(*words: str, **options: object) -> subprocess.CompletedProcess:
    # A document can be longer than a command line may be (32,767 characters on Windows), so the words go in as input.
    return subprocess.run(system.script_command(Path(__file__).resolve()), input=json.dumps(words), capture_output=True,
                          encoding="utf-8", check=False, **options)


def run_here(*words: str) -> subprocess.CompletedProcess:
    said, wrong, code = io.StringIO(), io.StringIO(), 1
    with redirect_stdout(said), redirect_stderr(wrong):
        try:
            code = group.main(list(words))
        except SystemExit as e:
            code = e.code
        except Exception:
            traceback.print_exc()
    return subprocess.CompletedProcess(words, code or 0, said.getvalue(), wrong.getvalue())


if __name__ == "__main__":
    sys.exit(group.main(json.load(sys.stdin)))
