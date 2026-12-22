import os
import subprocess
import sys
from pathlib import Path

import app_paths
import system

LONGEST_READ = 60


def shared_folder(spaces: Path) -> Path:
    return spaces / "shared-secrets"


def own_folder(group: Path) -> Path:
    return group / "credentials"


def saved_names(folder: Path) -> set[str]:
    return {f.stem for kind in ("keyring", "gpg") for f in folder.glob(f"*.{kind}")}


def read_secret(folder: Path, owner: str, name: str, errors: int | None = None) -> bytes:
    desktop = os.environ.get("AI_SLOTH_DESKTOP") or app_paths.desktop_of(Path(__file__).resolve().parents[2])
    if (folder / f"{name}.keyring").is_file():
        command = system.script_command(Path(desktop) / "keyring_helper.py", "get", f"{owner}/{name}")
    elif (folder / f"{name}.gpg").is_file():
        command = ["gpg", "--quiet", "--batch", "--decrypt", str(folder / f"{name}.gpg")]
    else:
        return b""
    try:
        return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=errors,
                              timeout=LONGEST_READ, check=False).stdout
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"{name} could not be read: {e}", file=sys.stderr)
        return b""


def load_secrets(group: Path, names: list[str]) -> dict[str, str]:
    group = Path(group).resolve()
    values = {name: os.environ[name] for name in names if name in os.environ}
    for folder, owner in ((shared_folder(group.parent), "shared"), (own_folder(group), group.name)):
        for name in sorted(saved_names(folder) & set(names)):
            value = read_secret(folder, owner, name, subprocess.DEVNULL).decode("utf-8", errors="replace").rstrip("\n")
            if value:
                values[name] = value
            else:
                print(f"Warning: the secret {name} could not be read, so it is not loaded.", file=sys.stderr)
    return values
