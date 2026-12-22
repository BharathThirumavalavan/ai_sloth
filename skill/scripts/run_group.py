#!/usr/bin/env python3
import json
import subprocess
import sys
from pathlib import Path

import group
import system


def run_group(*words: str, **options: object) -> subprocess.CompletedProcess:
    # A document can be longer than a command line may be (32,767 characters on Windows), so the words go in as input.
    return subprocess.run(system.script_command(Path(__file__).resolve()), input=json.dumps(words), capture_output=True,
                          encoding="utf-8", check=False, **options)


if __name__ == "__main__":
    sys.exit(group.main(json.load(sys.stdin)))
