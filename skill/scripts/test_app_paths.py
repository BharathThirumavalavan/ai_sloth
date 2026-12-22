#!/usr/bin/env python3
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import system

HERE = Path(__file__).resolve().parent
T = Path(tempfile.mkdtemp(prefix="paths.", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
NAMES = ("AI_SLOTH_ROOT", "AI_SLOTH_DESKTOP", "CLAUDE_GROUP_SKILL", "AI_SLOTH_PY", "HC", "AI_SLOTH_ELECTRON")
OUTSIDE = ("SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP")
PRINT = f"import app_paths, json, os; app_paths.prepare(); print(json.dumps([os.environ[n] for n in {NAMES}] + [os.environ['PATH']]))"
FROM_NPM = {"win32": "electron.exe", "darwin": "Electron.app/Contents/MacOS/Electron"}.get(sys.platform, "electron")
PACKAGED = {"win32": "ai_sloth.exe", "darwin": "MacOS/ai_sloth"}.get(sys.platform, "ai_sloth")
BANNED = re.compile(r"start-shared-space-group|\.local/share/claude-group|herdr-core|/home/[a-z]+/")
FINE = re.compile(r'"herdr-core send"|/\.local/bin/herdr-core send|"\$HOME/\.local/bin/hc send"|Bash\(/usr/bin/herdr-core send|talk-prefs\.json')
passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def program(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\n", encoding="utf-8", newline="\n")
    path.chmod(0o755)
    return path


def copy_of_engine(root: Path, window: str) -> Path:
    scripts = root / "skill/scripts"
    scripts.mkdir(parents=True)
    (root / window).mkdir()
    for name in ("app_paths.py", "system.py"):
        shutil.copy(HERE / name, scripts / name)
    program(system.python_in(root))
    return root


def resolve(root: Path, **env: object) -> list[str]:
    base = {**{k: os.environ[k] for k in OUTSIDE if k in os.environ}, "PATH": os.defpath, "HOME": str(T / "home"),
            "USERPROFILE": str(T / "home"), "PYTHONDONTWRITEBYTECODE": "1"}
    done = subprocess.run([sys.executable, "-c", PRINT], cwd=root / "skill/scripts", capture_output=True, encoding="utf-8",
                          env={**base, **{k: str(v) for k, v in env.items()}}, check=True)
    return json.loads(done.stdout)


def check_checkout() -> Path:
    c = copy_of_engine(T / "checkout", "desktop")
    got = resolve(c)
    check("checkout: root is the checkout", got[0], str(c))
    check("checkout: window folder is desktop/", got[1], str(c / "desktop"))
    check("checkout: engine is skill/", got[2], str(c / "skill"))
    check("checkout: Python is the bundled one", got[3], str(system.python_in(c)))
    check("checkout: the terminal command is the engine's own", got[4], str(c / "skill/scripts/hc"))
    electron = c / "desktop/node_modules/electron/dist" / FROM_NPM
    check("checkout: Electron is the one npm installed beside the window", got[5], str(electron))
    check("the engine's programs come first on PATH, once", [got[6].split(os.pathsep)[0], resolve(c, PATH=got[6])[6]],
          [str(c / "skill/scripts/bin"), got[6]])
    check("an empty setting counts as not set", resolve(c, AI_SLOTH_PY="", AI_SLOTH_ELECTRON="")[3:6:2], [got[3], got[5]])
    shutil.rmtree(c / "python")
    local = program(c / ".venv" / ("Scripts/python.exe" if system.WINDOWS else "bin/python"))
    check("checkout without a bundled Python: the local .venv", resolve(c)[3], str(local))
    check("another AppImage's APPIMAGE (a terminal run as one) is not taken for this app",
          resolve(c, APPDIR=T / "other", APPIMAGE=T / "other.AppImage")[5], str(electron))
    return c


def check_installed() -> None:
    contents = T / "installed"
    p = copy_of_engine(contents / "resources", "app")
    window = program(contents / PACKAGED)
    got = resolve(p)
    check("installed: window folder is resources/app, and nothing is copied",
          [got[1], (T / "home/.local/share/ai_sloth").exists()], [str(p / "app"), False])
    check("installed: the window program is found from the folder", got[5], str(window))


def check_app_image() -> None:
    p = copy_of_engine(T / "mnt/resources", "app")
    got = resolve(p, APPDIR=T / "mnt")
    check("packaged: window folder is resources/app", got[1], str(p / "app"))
    kept = list((T / "home/.local/share/ai_sloth/runtime").iterdir())
    check("packaged: one lasting copy of skill and python, outside the mount",
          [len(kept), sorted(f.name for f in kept[0].iterdir())], [1, ["python", "skill"]])
    check("packaged: Python, engine and terminal command come from the lasting copy", [got[3], got[2], got[4]],
          [str(system.python_in(kept[0])), str(kept[0] / "skill"), str(kept[0] / "skill/scripts/hc")])
    shutil.rmtree(T / "mnt")
    check("packaged: the copy outlives the mount", os.access(system.python_in(kept[0]), os.X_OK), True)
    p = copy_of_engine(T / "mnt/resources", "app")
    image = T / "ai_sloth.AppImage"
    check("packaged: the window program is the AppImage itself", resolve(p, APPDIR=T / "mnt", APPIMAGE=image)[5], str(image))
    (T / "full").write_text("not a folder", encoding="utf-8")
    check("packaged: when no copy can be made, the engine runs from the mount",
          resolve(p, APPDIR=T / "mnt", APPIMAGE=image, XDG_DATA_HOME=T / "full")[2:6:3], [str(p / "skill"), str(image)])


def check_launchers(c: Path) -> None:
    for name in ("paths.sh", "hc"):
        shutil.copy(HERE / name, c / "skill/scripts" / name)
    program(c / ".venv/bin/python").write_text('#!/bin/sh\nprintf "%s|" "$@"\n', encoding="utf-8")
    link = T / "elsewhere"
    link.symlink_to(c / "skill/scripts/hc")
    done = subprocess.run([str(link), "read", "two words"], capture_output=True, encoding="utf-8", env={"PATH": "/usr/bin:/bin"}, check=False)
    check("hc, also through a link, starts the engine's Python with its arguments as they are", done.stdout,
          f"-I|-X|utf8|{c / 'skill/scripts/ptyctl.py'}|read|two words|")


def old_names_in_app_code() -> list[str]:
    root = HERE.parents[1]
    files = [f for f in root.glob("desktop/**/*") if not {"node_modules", "dist", "monaco", "test"} & set(f.relative_to(root).parts)]
    files += [*(root / "skill/scripts").glob("**/*"), *(root / "skill/roles").glob("**/*")]
    kept = [f for f in files if f.is_file() and (f.suffix in (".js", ".py", ".sh", ".md") or f.name in ("ai_sloth", "hc"))
            and not f.name.startswith("test_") and f.name != "README.md"]
    return [f"{f.relative_to(root)}: {line.strip()}" for f in kept for line in f.read_text(encoding="utf-8").splitlines()
            if BANNED.search(line) and not FINE.search(line)]


(T / "home").mkdir()
checkout = check_checkout()
check_installed()
if sys.platform == "linux":
    check_app_image()
if not system.WINDOWS:
    check_launchers(checkout)
check("no fallback to ~/.claude/skills/start-shared-space-group, ~/.local/share/claude-group or herdr-core in app code",
      old_names_in_app_code(), [])
shutil.rmtree(T)
print(f"paths: {passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
