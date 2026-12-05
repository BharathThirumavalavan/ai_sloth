_d="$(readlink -f "$(dirname "${BASH_SOURCE[0]}")")"
_app="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
_py="${AI_SLOTH_PY:-}"
for _c in "$_app/../python/bin/python3" "$_app/../.venv/bin/python"; do [ -n "$_py" ] || { [ -x "$_c" ] && _py="$_c"; }; done
for _f in "$(dirname "$_d")/shared-secrets"/*.keyring "$(dirname "$_d")/shared-secrets"/*.gpg "$_d/credentials"/*.keyring "$_d/credentials"/*.gpg; do
  [ -e "$_f" ] || continue
  _n="$(basename "$_f")"; _n="${_n%.*}"
  case "$_f" in
    */shared-secrets/*.keyring) _v="$("$_py" "$_app/keyring_helper.py" get "shared/$_n" 2>/dev/null)" ;;
    *.keyring) _v="$("$_py" "$_app/keyring_helper.py" get "$(basename "$_d")/$_n" 2>/dev/null)" ;;
    *) [ -e "${_f%.gpg}.keyring" ] && continue
       _v="$(gpg --quiet --batch --decrypt "$_f" 2>/dev/null)" ;;
  esac
  if [ -n "$_v" ]; then export "$_n=$_v"
  else echo "Warning: the secret $_n could not be read, so it is not loaded." >&2; fi
done
unset _f _n _d _v _app _py _c
