#!/usr/bin/env bash
# The app's own Python: a relocatable CPython from python-build-standalone (fetched by uv), with exactly the packages
# in requirements.txt installed into it, at <root>/python. A checkout uses it from there (skill/scripts/paths.sh); the
# AppImage carries it as resources/python. No venv: a venv names its interpreter by absolute path and would break
# when the app moves; packages go into the runtime's own site-packages instead.
#   desktop/build-python.sh [out folder]      (default: <root>/python, replaced)
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$D/../python}"
VERSION=3.12.14  # python-build-standalone's CPython, as uv names it
command -v uv >/dev/null || { echo "build-python: needs uv (https://docs.astral.sh/uv/) to fetch the Python" >&2; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
# its own install folder, no link in ~/.local/bin, no change to uv's own list of Pythons
uv python install --install-dir "$tmp/py" --no-bin "$VERSION" >&2
src="$(find "$tmp/py" -maxdepth 1 -type d -name "cpython-$VERSION-*" | head -1)"
[ -x "$src/bin/python3" ] || { echo "build-python: uv put no Python in $tmp/py" >&2; exit 1; }
rm -rf "$OUT.new"; cp -a "$src" "$OUT.new"
rm -f "$OUT.new"/lib/python3*/EXTERNALLY-MANAGED  # uv marks its Pythons as not for pip; this one is the app's own
uv pip install --python "$OUT.new/bin/python3" --no-config --only-binary :all: -r "$D/requirements.txt" >&2
# What the app never runs: the test suite, IDLE, Tk, pip, headers, compiled caches, and the bin/ scripts (their
# first line names this build folder, so they would break once moved), and libpython's shared copy: the python3
# program has it built in and is the only thing that runs. (strip is not used: it breaks these builds' symbols.)
for d in test idlelib tkinter turtledemo ensurepip lib2to3 site-packages/pip site-packages/pip-*; do rm -rf "$OUT.new"/lib/python3*/$d; done
rm -rf "$OUT.new"/lib/libtcl* "$OUT.new"/lib/libtk* "$OUT.new"/lib/tcl* "$OUT.new"/lib/tk* "$OUT.new"/lib/itcl* "$OUT.new"/lib/libpython3* "$OUT.new"/share "$OUT.new/include"
find "$OUT.new/bin" -mindepth 1 ! -name 'python3*' ! -name python -delete; rm -f "$OUT.new"/bin/python3*-config
find "$OUT.new" -name __pycache__ -type d -prune -exec rm -rf {} +
"$OUT.new/bin/python3" -I -c 'import rich, keyring, jq, json, sqlite3, ssl' || { echo "build-python: the new Python cannot import its packages" >&2; exit 1; }
rm -rf "$OUT"; mv "$OUT.new" "$OUT"
echo "$OUT ($("$OUT/bin/python3" -V), $(du -sh "$OUT" | cut -f1))"
