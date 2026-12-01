#!/usr/bin/env bash
# paths.sh finds the app's own parts from where it sits, in a checkout and in the packaged layout, and never this
# machine's other installs (HOME points at an empty folder here). Run: bash test_paths.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${SLOTH_TEST_TMP:-/tmp}/paths.XXXX")"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "✅ $1"; pass=$((pass + 1)); else echo "❌ $1: got '$2', want '$3'"; fail=$((fail + 1)); fi; }
# what paths.sh exports, from a clean environment: only PATH and the fake HOME
resolve() { env -i PATH=/usr/bin:/bin HOME="$T/home" ${2:+"$2"} bash -c ". '$1'; printf '%s\n' \"\$AI_SLOTH_ROOT\" \"\$AI_SLOTH_DESKTOP\" \"\$CLAUDE_GROUP_SKILL\" \"\$AI_SLOTH_PY\" \"\$HC\" \"\$AI_SLOTH_ELECTRON\""; }
mkdir -p "$T/home"

# a checkout: <root>/desktop, <root>/skill, <root>/python
C="$T/checkout"; mkdir -p "$C/desktop" "$C/skill/scripts" "$C/python/bin"; cp "$HERE/paths.sh" "$C/skill/scripts/"
printf '#!/bin/sh\n' >"$C/python/bin/python3"; chmod +x "$C/python/bin/python3"
mapfile -t got < <(resolve "$C/skill/scripts/paths.sh")
check "checkout: root is the checkout" "${got[0]}" "$C"
check "checkout: window folder is desktop/" "${got[1]}" "$C/desktop"
check "checkout: engine is skill/" "${got[2]}" "$C/skill"
check "checkout: Python is the bundled one" "${got[3]}" "$C/python/bin/python3"
check "checkout: the terminal command is the engine's own" "${got[4]}" "$C/skill/scripts/hc"
check "checkout: Electron is the one npm installed beside the window" "${got[5]}" "$C/desktop/node_modules/electron/dist/electron"

# a checkout with only a .venv (dev mode)
rm -rf "$C/python"; mkdir -p "$C/.venv/bin"; printf '#!/bin/sh\n' >"$C/.venv/bin/python"; chmod +x "$C/.venv/bin/python"
mapfile -t got < <(resolve "$C/skill/scripts/paths.sh")
check "checkout without a bundled Python: the local .venv" "${got[3]}" "$C/.venv/bin/python"

# the packaged app: resources/app (the window), resources/skill, resources/python, run from inside an AppImage
P="$T/mnt/resources"; mkdir -p "$P/app" "$P/skill/scripts" "$P/python/bin"; cp "$HERE/paths.sh" "$P/skill/scripts/"
printf '#!/bin/sh\n' >"$P/python/bin/python3"; chmod +x "$P/python/bin/python3"
mapfile -t got < <(resolve "$P/skill/scripts/paths.sh" "APPDIR=$T/mnt")
check "packaged: window folder is resources/app" "${got[1]}" "$P/app"
K=("$T"/home/.local/share/ai_sloth/runtime/*/)
check "packaged: one lasting copy of skill and python, outside the mount" "${#K[@]} $(ls "${K[0]}" | tr '\n' ' ')" "1 python skill "
check "packaged: Python, engine and terminal command come from the lasting copy" "${got[3]} ${got[2]} ${got[4]}" "${K[0]}python/bin/python3 ${K[0]}skill ${K[0]}skill/scripts/hc"
rm -rf "$T/mnt"; check "packaged: the copy outlives the mount" "$([ -x "${K[0]}python/bin/python3" ] && echo yes)" yes
mkdir -p "$P/app" "$P/skill/scripts" "$P/python/bin"; cp "$HERE/paths.sh" "$P/skill/scripts/"; printf '#!/bin/sh\n' >"$P/python/bin/python3"; chmod +x "$P/python/bin/python3"
mapfile -t got < <(env -i PATH=/usr/bin:/bin HOME="$T/home" APPDIR="$T/mnt" APPIMAGE="$T/ai_sloth.AppImage" bash -c ". '$P/skill/scripts/paths.sh'; echo \"\$AI_SLOTH_ELECTRON\"")
check "packaged: the window program is the AppImage itself" "${got[0]}" "$T/ai_sloth.AppImage"
mapfile -t got < <(env -i PATH=/usr/bin:/bin HOME="$T/home" APPDIR="$T/other" APPIMAGE="$T/other.AppImage" bash -c ". '$C/skill/scripts/paths.sh'; echo \"\$AI_SLOTH_ELECTRON\"")
check "another AppImage's APPIMAGE (a terminal run as one) is not taken for this app" "${got[0]}" "$C/desktop/node_modules/electron/dist/electron"

# nothing in the app's code falls back to this machine's other copies or the author's home folder
R="$HERE/../.."
hits="$(grep -rnE 'start-shared-space-group|\.local/share/claude-group|herdr-core|/home/[a-z]+/' "$R/desktop" "$R/skill/scripts" "$R/skill/roles" \
  --include='*.js' --include='*.py' --include='*.sh' --include='*.md' --include=ai_sloth --include=hc \
  --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=monaco --exclude-dir=test --exclude='test_*' --exclude=README.md 2>/dev/null \
  | grep -vE '"herdr-core send"|/\.local/bin/herdr-core send|"\$HOME/\.local/bin/hc send"|Bash\(/usr/bin/herdr-core send|talk-prefs\.json' | head -5)"
# (kept on purpose: the send forms the deny rules still refuse, a settings self-test string, and the terminal talk
# app's own preferences file, which claude-group's talk app shares)
check "no fallback to ~/.claude/skills/start-shared-space-group, ~/.local/share/claude-group or herdr-core in app code" "$hits" ""

echo "paths: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
