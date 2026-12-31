import re


def read_plan(path):
    try:
        head, _, body = path.read_text(encoding="utf-8").partition("\n---\n")
    except OSError:
        return None
    meta = dict(l.split(": ", 1) for l in head.splitlines() if ": " in l)
    return {"version": int(meta.get("version", 0)), "written": meta.get("written", ""), "body": body.strip()}


PICTURE = re.compile(r"^```blocks +(\d+) *\n(.*?)^``` *$\n?", re.MULTILINE | re.DOTALL)


def split_pictures(written: str) -> tuple[str, list[tuple[int, str]]]:
    return PICTURE.sub("", written), [(int(m[1]), m[2]) for m in PICTURE.finditer(written)]


TITLE = re.compile(r"^# .*$\n?", re.MULTILINE)
CHANGE = re.compile(r"^## +(.+)$", re.MULTILINE)
ALSO = re.compile(r"^\**Also:\**[ \t]*(.+)$\n?", re.MULTILINE)
DIFFERS = re.compile(r"^\**Differs from what was agreed:\**[ \t]*(.*)$", re.MULTILINE)


def plan_parts(body: str) -> tuple[str, list[dict], str | None]:
    differs = DIFFERS.search(body)
    opening, *parts = CHANGE.split(DIFFERS.sub("", body))
    changes = [{"change": title.strip(), "text": ALSO.sub("", said).strip(), "also": " ".join(ALSO.findall(said))}
               for title, said in zip(parts[::2], parts[1::2], strict=True)]
    return TITLE.sub("", opening).strip(), changes, differs[1].strip() if differs else None
