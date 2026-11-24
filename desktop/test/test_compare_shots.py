#!/usr/bin/env python3
"""compare_shots.py's rules, on pictures this test draws: a small change passes, a large one fails with a red copy,
a missing or resized picture fails, a new one is named, and nothing is compared before anything is approved.
Run:  python3 test/test_compare_shots.py"""
import os
import shutil
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import compare_shots  # noqa: E402

D = Path(tempfile.mkdtemp(prefix="sloth-shots-", dir=os.environ.get("SLOTH_TEST_TMP")))
SHOTS, APPROVED, DIFF = D / "shots", D / "approved", D / "diff"
passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r:.400}\n     want {want!r:.400}")


def picture(name, box=None, size=(200, 100)):
    """A dark screen, with a light box drawn where asked (a change)."""
    img = Image.new("RGB", size, (26, 27, 30))
    if box:
        ImageDraw.Draw(img).rectangle(box, fill=(230, 230, 230))
    SHOTS.mkdir(exist_ok=True)
    img.save(SHOTS / name)


check("nothing approved yet: no failure, and it says what to do", compare_shots.compare(SHOTS, APPROVED, DIFF)[1], True)
for name in ("same.png", "tiny.png", "big.png", "gone.png", "resized.png"):
    picture(name)
check("approve copies every picture", compare_shots.approve(SHOTS, APPROVED), 5)

picture("tiny.png", box=(0, 0, 9, 9))       # 100 of 20000 pixels: a clock time's worth, within the allowance
picture("big.png", box=(0, 0, 99, 49))      # a quarter of the screen
(SHOTS / "gone.png").unlink()
picture("resized.png", size=(200, 120))
picture("new.png")
picture("failed-3.png")
lines, ok = compare_shots.compare(SHOTS, APPROVED, DIFF)
check("a large change fails the run", ok, False)
check("each failure named, the small change passes", sorted(l.split(":")[0] for l in lines if l.startswith("FAIL")),
      ["FAIL big.png", "FAIL gone.png", "FAIL resized.png"])
check("the large change is told as a share", any(l.startswith("FAIL big.png: 25.00% of it changed") for l in lines), True)
check("a red copy of the changed picture", sorted(p.name for p in DIFF.glob("*.png")), ["big.png"])
check("a new picture is named, a failure picture is not", [l for l in lines if l.startswith("not approved")], ["not approved yet: new.png"])
check("the total", lines[-1].startswith("2 of 5 pictures as approved"), True)

shutil.rmtree(D)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
