#!/usr/bin/env python3
"""Copy the few Material Icon Theme pictures the window uses (file and folder icons, as in VS Code's explorer) into
renderer/icons/, and write renderer/icons.js, the table that names a file's or folder's picture. Run it again to change
the set:  python3 tools/vendor_icons.py <material-icon-theme folder>   (the VS Code extension, e.g.
~/.vscode/extensions/pkief.material-icon-theme-5.39.0). Material Icon Theme is MIT licensed; its licence is copied too."""
import json
import shutil
import sys
from pathlib import Path

EXTENSIONS = "js mjs cjs ts tsx jsx json jsonl yaml yml md py sh bash zsh css scss less html htm txt log toml ini conf cfg xml svg png jpg jpeg gif webp ico pdf csv sql go rs java rb php c h cpp hpp cs kt swift lock zip gz tar diff patch vue svelte graphql proto pem key mp4 woff2 ttf lua dart tf".split()
NAMES = "package.json package-lock.json readme.md license makefile dockerfile .gitignore tsconfig.json changelog.md docker-compose.yml yarn.lock pnpm-lock.yaml requirements.txt pyproject.toml go.mod .editorconfig .nvmrc .npmrc".split()
FOLDERS = "src test tests docs node_modules .git .github dist build scripts public assets config lib components images .vscode utils api styles app server client fixtures reports vendor fonts icons hooks types tools examples .claude logs data db templates .venv __pycache__ coverage packages".split()
EXTRA = ["file", "folder", "folder-open", "tune"]  # the defaults, and an environment file's picture (named by pattern in icons.js)


def main(src, out_dir):
    table = json.loads((src / "dist/material-icons.json").read_text())
    pick = lambda m, keys: {k: m[k] for k in keys if k in m}
    ext, names, folders = pick(table["fileExtensions"], EXTENSIONS), pick(table["fileNames"], NAMES), pick(table["folderNames"], FOLDERS)
    opened = {k: table["folderNamesExpanded"][k] for k in folders if k in table["folderNamesExpanded"]}
    used = set(EXTRA) | set(ext.values()) | set(names.values()) | set(folders.values()) | set(opened.values())
    icons = out_dir / "icons"
    shutil.rmtree(icons, ignore_errors=True)
    icons.mkdir(parents=True)
    for name in sorted(used):
        shutil.copy(src / "icons" / Path(table["iconDefinitions"][name]["iconPath"]).name, icons / f"{name}.svg")
    shutil.copy(src / "LICENSE.txt", icons / "LICENSE.txt")
    data = {"ext": ext, "names": names, "folders": folders, "opened": opened}
    (out_dir / "icons.js").write_text(
        "// Made by tools/vendor_icons.py from Material Icon Theme (MIT): which picture in icons/ a file or folder gets, as in\n"
        "// VS Code's explorer. Files.iconFor reads it.\n"
        f"window.ICON_TABLE = {json.dumps(data, sort_keys=True)};\n")
    print(f"{len(used)} icons in {icons}")


if __name__ == "__main__":
    main(Path(sys.argv[1]).expanduser(), Path(__file__).resolve().parent.parent / "renderer")
