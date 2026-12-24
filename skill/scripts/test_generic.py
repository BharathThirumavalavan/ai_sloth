import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHIPPED = [ROOT / "skill", *(ROOT / "desktop" / part for part in ("renderer", "inspector", "main.js", "preload.js", "ptyhost.js", "package.json")),
           *(ROOT / "desktop").glob("*.py")]
TEXT = {".py", ".js", ".json", ".md", ".html", ".css", ".sh", ".txt", ".toml", ".yml"}
PRIVATE = re.compile(r"zuper|agent[ -]smith|bharath|\bpla-\d|\.claude/readable|/home/[a-z]+/|poteto-mode/", re.I)
OWN_REPOSITORY = "github.com/BharathThirumavalavan/ai_sloth"


def files() -> list[Path]:
    found = [f for place in SHIPPED for f in ([place] if place.is_file() else place.rglob("*"))]
    return [f for f in found if f.is_file() and f.suffix in TEXT and not f.name.startswith("test_")
            and f.name != "app_test_kit.py" and "node_modules" not in f.parts]


def private_words(f: Path) -> list[str]:
    lines = f.read_text(encoding="utf-8", errors="replace").replace(OWN_REPOSITORY, "").splitlines()
    return [f"{f.relative_to(ROOT).as_posix()}:{n}: {m[0]}" for n, line in enumerate(lines, 1) if (m := PRIVATE.search(line))]


assert PRIVATE.search("Zuper") and PRIVATE.search("task PLA-12") and not PRIVATE.search("a plan-2 step")
shipped = files()
assert len(shipped) > 100, f"only {len(shipped)} files were read"
found = [row for f in shipped for row in private_words(f)]
assert not found, "one company's or person's words in what ships:\n" + "\n".join(found)
print(f"ok   {len(shipped)} shipped files hold no company's or person's own words")
