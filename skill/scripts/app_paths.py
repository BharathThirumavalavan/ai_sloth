import hashlib
import os
import shutil
import sys
import tempfile
from pathlib import Path

import system

HERE = Path(__file__).resolve().parent
FROM_ENGINE = ("CLAUDE_GROUP_SKILL", "AI_SLOTH_PY", "HC")


def inside(path: str | Path, folder: str) -> bool:
    return bool(folder) and Path(path).is_relative_to(folder)


def fingerprint(root: Path) -> str:
    digest = hashlib.sha256()
    files = [*(root / "skill").rglob("*"), *(root / "python/bin").rglob("*")]
    for file in sorted(f for f in files if f.is_file() and "__pycache__" not in f.parts):
        digest.update(str(file.relative_to(root)).encode() + b"\0" + file.read_bytes())
    return digest.hexdigest()[:12]


def lasting_copy(root: Path) -> Path:
    data = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share")
    keep = data / "ai_sloth/runtime" / fingerprint(root)
    if keep.is_dir():
        return keep
    keep.parent.mkdir(parents=True, exist_ok=True)
    fresh = Path(tempfile.mkdtemp(prefix=f"{keep.name}.", dir=keep.parent))
    try:
        for name in ("skill", "python"):
            shutil.copytree(root / name, fresh / name, symlinks=True)
        fresh.rename(keep)
    except OSError:
        shutil.rmtree(fresh)
        if not keep.is_dir():
            raise
    return keep


def leave_the_mount(root: Path, mount: str) -> Path:
    if not inside(root, mount) or os.environ.get("AI_SLOTH_RUNTIME_PREPARED") == mount:
        return root
    os.environ["AI_SLOTH_RUNTIME_PREPARED"] = mount
    try:
        keep = lasting_copy(root)
    except OSError as e:
        print(f"warning: ai_sloth's engine could not be copied out of {mount}, so it runs from there: {e}",
              file=sys.stderr)
        return root
    for name in FROM_ENGINE:
        if inside(os.environ.get(name, ""), mount):
            del os.environ[name]
    return keep


def python_of(root: Path) -> Path:
    local = root / ".venv" / ("Scripts/python.exe" if system.WINDOWS else "bin/python")
    bundled = system.python_in(root)
    return local if local.exists() and not bundled.exists() else bundled


def desktop_of(root: Path) -> Path:
    return root / ("desktop" if (root / "desktop").is_dir() else "app")


def program_for(windows: str, macos: str, linux: str) -> str:
    return windows if system.WINDOWS else macos if system.MACOS else linux


def electron_of(desktop: Path) -> Path:
    image = os.environ.get("APPIMAGE")
    if image and inside(desktop, os.environ.get("APPDIR", "")):
        return Path(image)
    packaged = desktop.parent.parent / program_for("ai_sloth.exe", "MacOS/ai_sloth", "ai_sloth")
    if desktop.name == "app" and packaged.is_file():
        return packaged
    from_npm = program_for("electron.exe", "Electron.app/Contents/MacOS/Electron", "electron")
    return desktop / "node_modules/electron/dist" / from_npm


def fill(name: str, value: Path) -> Path:
    os.environ[name] = os.environ.get(name) or str(value)
    return Path(os.environ[name])


def prepare() -> None:
    root = Path(os.environ.get("AI_SLOTH_ROOT") or HERE.parents[1])
    desktop = fill("AI_SLOTH_DESKTOP", desktop_of(root))
    root = leave_the_mount(root, os.environ.get("APPDIR", ""))
    os.environ["AI_SLOTH_ROOT"] = str(root)
    skill = fill("CLAUDE_GROUP_SKILL", root / "skill")
    fill("AI_SLOTH_PY", python_of(root))
    fill("HC", skill / "scripts/hc")
    fill("AI_SLOTH_ELECTRON", electron_of(desktop))
    programs = str(skill / "scripts/bin")
    if programs not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = os.pathsep.join([programs, os.environ.get("PATH", "")])
