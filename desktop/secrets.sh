# A task's saved secrets as variables. Each task's folder links to this file as secrets.sh; a session's use_secret
# tool (skill/scripts/notepad_mcp.py) loads it for one command, and the guard refuses a session sourcing it itself.
# Every secret the user saved in the ai_sloth window becomes a variable of its own name, for that command only:
# first the ones saved for every task, then this task's own, so a task's own secret wins over a shared one of the
# same name. The values are in the desktop keyring (a <NAME>.keyring file says so), or in a gpg file where there was
# no keyring; never print, echo or copy one.
_d="$(readlink -f "$(dirname "${BASH_SOURCE[0]}")")"
_app="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
_py="${AI_SLOTH_PY:-}"
for _c in "$_app/../python/bin/python3" "$_app/../.venv/bin/python"; do [ -n "$_py" ] || { [ -x "$_c" ] && _py="$_c"; }; done  # the app's own, as paths.sh finds it
for _f in "$(dirname "$_d")/shared-secrets"/*.keyring "$(dirname "$_d")/shared-secrets"/*.gpg "$_d/credentials"/*.keyring "$_d/credentials"/*.gpg; do
  [ -e "$_f" ] || continue
  _n="$(basename "$_f")"; _n="${_n%.*}"
  case "$_f" in
    */shared-secrets/*.keyring) _v="$("$_py" "$_app/keyring_helper.py" get "shared/$_n" 2>/dev/null)" ;;
    *.keyring) _v="$("$_py" "$_app/keyring_helper.py" get "$(basename "$_d")/$_n" 2>/dev/null)" ;;
    *) [ -e "${_f%.gpg}.keyring" ] && continue  # moved into the keyring: the gpg copy is gone or stale
       _v="$(gpg --quiet --batch --decrypt "$_f" 2>/dev/null)" ;;
  esac
  # one that cannot be read is said and left out: an empty variable would pass for a real value
  if [ -n "$_v" ]; then export "$_n=$_v"
  else echo "Warning: the secret $_n could not be read, so it is not loaded." >&2; fi
done
unset _f _n _d _v _app _py _c
