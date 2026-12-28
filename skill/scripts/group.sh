#!/usr/bin/env bash
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
for python in "${AI_SLOTH_PY:-}" "$root/python/bin/python3" "$root/python/python.exe" "$root/.venv/bin/python" "$root/.venv/Scripts/python.exe"; do
  if [ -x "$python" ]; then exec "$python" -X utf8 "$here/group.py" "$@"; fi
done
echo "error: this copy has no Python of its own in $root/python, and every command runs in it" >&2
exit 1
