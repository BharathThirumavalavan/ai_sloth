#!/usr/bin/env python3
"""Each picture the end-to-end test took (test/shots) against its approved copy (test/approved): a screen that changed
beyond a small allowance fails, and a copy with the changed pixels in red lands in test/shots-diff. Pictures depend on
this machine's fonts and graphics card: approve them on the machine that compares them.
Run after e2e.js:  python3 test/compare_shots.py     --approve: the pictures of the last run become the approved ones"""
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
TOLERANCE = 24   # a colour may differ this much in one channel: font smoothing, not a change
ALLOWED = 0.005  # share of a picture that may change: the clock times and the throwaway folder's name it shows


def changed(want, got):
    """The share of pixels that differ, and a mask of them. Pictures of different sizes differ everywhere."""
    if want.size != got.size:
        return 1.0, None
    mask = ImageChops.difference(want.convert("RGB"), got.convert("RGB")).convert("L").point(lambda v: 255 if v > TOLERANCE else 0)
    return mask.histogram()[255] / (want.width * want.height), mask


def compare(shots, approved, diff):
    """The lines to print, and whether every approved picture still matches."""
    if not approved.is_dir():
        return ["no approved pictures yet: look at a run's pictures, then run this with --approve"], True
    shutil.rmtree(diff, ignore_errors=True)
    wanted, lines, bad = sorted(approved.glob("*.png")), [], 0
    for want in wanted:
        got = shots / want.name
        if not got.exists():
            bad += 1
            lines.append(f"FAIL {want.name}: not taken in this run")
            continue
        with Image.open(want) as a, Image.open(got) as b:
            share, mask = changed(a, b)
            if share > ALLOWED:
                bad += 1
                lines.append(f"FAIL {want.name}: {share:.2%} of it changed" + ("" if mask else f" (size {a.size} is now {b.size})"))
                if mask:
                    diff.mkdir(exist_ok=True)
                    Image.composite(Image.new("RGB", b.size, (255, 0, 0)), b.convert("RGB"), mask).save(diff / want.name)
    new = sorted(p.name for p in shots.glob("*.png") if not (approved / p.name).exists() and not p.name.startswith("failed"))
    if new:
        lines.append(f"not approved yet: {', '.join(new)}")
    lines.append(f"{len(wanted) - bad} of {len(wanted)} pictures as approved" + (f"; the changes in red are in {diff}" if bad else ""))
    return lines, bad == 0


def approve(shots, approved):
    shutil.rmtree(approved, ignore_errors=True)
    shutil.copytree(shots, approved, ignore=shutil.ignore_patterns("failed*"))
    return len(list(approved.glob("*.png")))


if __name__ == "__main__":
    shots, approved, diff = HERE / "shots", HERE / "approved", HERE / "shots-diff"
    if sys.argv[1:] == ["--approve"]:
        print(f"approved {approve(shots, approved)} pictures in {approved}")
        sys.exit(0)
    if sys.argv[1:]:
        sys.exit(__doc__)
    lines, ok = compare(shots, approved, diff)
    print("\n".join(lines))
    sys.exit(0 if ok else 1)
