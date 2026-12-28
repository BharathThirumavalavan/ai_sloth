#!/usr/bin/env python3
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "skill/scripts"))
import system

ROOT = Path(__file__).resolve().parents[2]
USAGE = "build_python.py [folder]: puts ai_sloth's own Python, with its packages, in python/ or in the folder named"
VERSION = "3.12.14"
LIBRARY = "Lib" if system.WINDOWS else "lib/python3*"
UNUSED_MODULES = ("test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "site-packages/pip",
                  "site-packages/pip-*")
UNUSED_UNIX = ("lib/libtcl*", "lib/libtk*", "lib/tcl*", "lib/tk*", "lib/itcl*", "lib/libpython3*", "share", "include",
               "bin/python3*-config")
UNUSED_WINDOWS = ("tcl", "include", "libs", "Scripts", "DLLs/tcl*", "DLLs/tk*", "DLLs/_tkinter.pyd")


def fail(message: str) -> None:
    sys.exit(f"build-python: {message}")


def run(command: list[str]) -> None:
    done = subprocess.run(command, stdout=sys.stderr, check=False)
    if done.returncode:
        sys.exit(done.returncode)


def delete(path: Path) -> None:
    if path.is_dir() and not system.is_folder_link(path):
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def delete_matches(folder: Path, patterns: list[str]) -> None:
    for pattern in patterns:
        for path in list(folder.glob(pattern)):
            delete(path)


def fetch_python(work: Path) -> Path:
    run(["uv", "python", "install", "--install-dir", str(work / "fetched"), "--no-bin", VERSION])
    found = next((work / "fetched").glob(f"cpython-{VERSION}-*"), None)
    if not found:
        fail(f"uv put no Python in {work / 'fetched'}")
    return found.rename(work / "python")


def trim(python: Path) -> None:
    delete_matches(python, [f"{LIBRARY}/{module}" for module in UNUSED_MODULES])
    delete_matches(python, list(UNUSED_WINDOWS if system.WINDOWS else UNUSED_UNIX))
    if not system.WINDOWS:
        for program in list((python / "bin").iterdir()):
            if program.name != "python" and not program.name.startswith("python3"):
                delete(program)
    delete_matches(python, ["**/__pycache__"])


def build(target: Path) -> None:
    if not shutil.which("uv"):
        fail("needs uv (https://docs.astral.sh/uv/) to fetch the Python")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="python-build-", dir=target.parent) as folder:
        python = fetch_python(Path(folder))
        program = str(system.python_in(Path(folder)))
        delete_matches(python, [f"{LIBRARY}/EXTERNALLY-MANAGED"])
        run(["uv", "pip", "install", "--python", program, "--no-config", "--only-binary", ":all:",
             "-r", str(ROOT / "desktop/requirements.txt")])
        trim(python)
        check = [program, "-I", "-c", "import rich, keyring, jq, json, sqlite3, ssl"]
        if subprocess.run(check, check=False).returncode:
            fail("the new Python cannot import its packages")
        delete(target)
        python.rename(target)
    size = sum(file.stat().st_size for file in target.rglob("*") if file.is_file() and not file.is_symlink())
    print(f"{target} (Python {VERSION}, {size // 1024 ** 2}M)")


if __name__ == "__main__":
    if {"-h", "--help"} & set(sys.argv):
        print(USAGE)
    else:
        build(Path(sys.argv[1]).absolute() if len(sys.argv) > 1 else ROOT / "python")
