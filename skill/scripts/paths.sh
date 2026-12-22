# Sourced by the launchers: finds this copy's Python (AI_SLOTH_PY). Every other path comes from app_paths.py.
_sloth_root="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
for _sloth_py in python/bin/python3 python/python.exe .venv/bin/python .venv/Scripts/python.exe; do
  if [ -z "${AI_SLOTH_PY:-}" ] && [ -x "$_sloth_root/$_sloth_py" ]; then AI_SLOTH_PY="$_sloth_root/$_sloth_py"; fi
done
AI_SLOTH_PY="${AI_SLOTH_PY:-$_sloth_root/python/bin/python3}"
unset _sloth_root _sloth_py
