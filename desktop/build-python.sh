#!/usr/bin/env bash
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$D/../python}"
VERSION=3.12.14
command -v uv >/dev/null || { echo "build-python: needs uv (https://docs.astral.sh/uv/) to fetch the Python" >&2; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
uv python install --install-dir "$tmp/py" --no-bin "$VERSION" >&2
src="$(find "$tmp/py" -maxdepth 1 -type d -name "cpython-$VERSION-*" | head -1)"
[ -x "$src/bin/python3" ] || { echo "build-python: uv put no Python in $tmp/py" >&2; exit 1; }
rm -rf "$OUT.new"; cp -a "$src" "$OUT.new"
rm -f "$OUT.new"/lib/python3*/EXTERNALLY-MANAGED
uv pip install --python "$OUT.new/bin/python3" --no-config --only-binary :all: -r "$D/requirements.txt" >&2
for d in test idlelib tkinter turtledemo ensurepip lib2to3 site-packages/pip site-packages/pip-*; do rm -rf "$OUT.new"/lib/python3*/$d; done
rm -rf "$OUT.new"/lib/libtcl* "$OUT.new"/lib/libtk* "$OUT.new"/lib/tcl* "$OUT.new"/lib/tk* "$OUT.new"/lib/itcl* "$OUT.new"/lib/libpython3* "$OUT.new"/share "$OUT.new/include"
find "$OUT.new/bin" -mindepth 1 ! -name 'python3*' ! -name python -delete; rm -f "$OUT.new"/bin/python3*-config
find "$OUT.new" -name __pycache__ -type d -prune -exec rm -rf {} +
"$OUT.new/bin/python3" -I -c 'import rich, keyring, jq, json, sqlite3, ssl' || { echo "build-python: the new Python cannot import its packages" >&2; exit 1; }
rm -rf "$OUT"; mv "$OUT.new" "$OUT"
echo "$OUT ($("$OUT/bin/python3" -V), $(du -sh "$OUT" | cut -f1))"
