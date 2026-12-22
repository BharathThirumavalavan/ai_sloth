#!/usr/bin/env python3
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "skill/scripts"))
import system

SCRIPTS = Path(__file__).resolve().parents[2] / "skill/scripts"
LONGEST_RUN = 1500


def run_test(test: Path) -> tuple[bool, str]:
    python = str(system.python_in(SCRIPTS.parents[1]))
    try:
        done = subprocess.run([python, *system.UTF8, str(test)], cwd=SCRIPTS, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace",
                              timeout=LONGEST_RUN, check=False)
    except subprocess.TimeoutExpired as e:
        return False, f"{e.stdout!r}\n{e}"
    return done.returncode == 0, done.stdout


def main() -> int:
    tests = sorted(SCRIPTS.glob("test_*.py"))
    failed = []
    with ThreadPoolExecutor(os.cpu_count()) as pool:
        for test, (passed, output) in zip(tests, pool.map(run_test, tests), strict=True):
            print(f"{'ok    ' if passed else 'FAILED'} {test.name}", flush=True)
            if not passed:
                failed.append(test.name)
                print(output, flush=True)
    print(f"{len(tests) - len(failed)} of {len(tests)} test files passed")
    print("".join(f"failed: {name}\n" for name in failed), end="")
    return 1 if failed or not tests else 0


if __name__ == "__main__":
    sys.exit(main())
