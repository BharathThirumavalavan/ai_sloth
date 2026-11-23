# Use a task's saved secrets inside one command. Each task's folder links to this file as secrets.sh:
#   source <task folder>/secrets.sh && curl -H "Authorization: Bearer $ACCESS_TOKEN" ...
# Every secret the user saved in the ai_sloth window becomes a variable of its own name, for that command only:
# first the ones saved for every task, then this task's own, so a task's own secret wins over a shared one of the
# same name. The values stay encrypted on disk (gpg); never print, echo or copy one.
_d="$(dirname "${BASH_SOURCE[0]}")"
for _f in "$(dirname "$(readlink -f "$_d")")/shared-secrets"/*.gpg "$_d/credentials"/*.gpg; do
  [ -e "$_f" ] || continue
  _n="$(basename "$_f" .gpg)"
  # one that cannot be unlocked is said and left out: an empty variable would pass for a real value
  if _v="$(gpg --quiet --batch --decrypt "$_f" 2>/dev/null)" && [ -n "$_v" ]; then export "$_n=$_v"
  else echo "Warning: the secret $_n could not be unlocked, so it is not loaded." >&2; fi
done
unset _f _n _d _v
