from pathlib import Path

import system


def stand_in_program(path: Path, script: str) -> Path:
    path.write_text(script, encoding="utf-8", newline="\n")
    path.chmod(0o755)
    if not system.WINDOWS:
        return path
    # Windows starts no "#!" script, so a .cmd file of the same name hands it to Git's bash, which does.
    starter = path.with_name(f"{path.name}.cmd")
    starter.write_text(f'@"{system.bash_program()}" -c "exec \\"$0\\" \\"$@\\"" "%~dpn0" %*\n', encoding="utf-8", newline="\r\n")
    return starter
