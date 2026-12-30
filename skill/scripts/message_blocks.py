import re
from collections.abc import Callable, Iterator

DEEPEST, MOST_BLOCKS, MOST_PROBLEMS = 8, 500, 10
Check = Callable[[object], str]
APPROVES = re.compile(r"\b(approv(e|es|ed|al)|allow(s|ed)?|commit(s|ted)?|push(es|ed)?|merged?|publish(ed)?|deploy(ed)?|"
                      r"pull requests?|PR)\b|^\W*post\b", re.IGNORECASE)
RIGHT_CARD = ("a button or an option never approves a commit, a push, a pull request, a merge, a post, a plan or a "
              "command. Ask for those with ask_approval, whose card only the user can approve, and use other words here.")


def one_of(*names: str) -> Check:
    return lambda value: "" if value in names else f"one of {', '.join(names)}"


def words(most: int | None = None) -> Check:
    def check(value: object) -> str:
        if not isinstance(value, str) or not value.strip():
            return "words, not empty"
        return f"{most} characters at most" if most and len(value) > most else ""
    return check


def yes_or_no(value: object) -> str:
    return "" if isinstance(value, bool) else "true or false"


def icon_name(value: object) -> str:
    named = isinstance(value, str) and re.fullmatch(r"[a-z0-9_]+", value)
    return "" if named else "the name of a Material Symbols icon, as check or arrow_forward"


def some(value: object) -> str:
    return "" if isinstance(value, list) and value else "a list, not empty"


def number(value: object) -> str:
    return "" if type(value) in {int, float} and 0 <= value < 1e12 else "a number, 0 or more"


def line_numbers(value: object) -> str:
    return "" if isinstance(value, list) and all(type(n) is int for n in value) else "a list of line numbers, as [3]"


def different_words(value: object) -> str:
    good = isinstance(value, list) and value and not any(words(80)(x) for x in value) and len(set(value)) == len(value)
    return "" if good else "a list of different words, each 80 characters at most"


def picture_json(value: object) -> str:
    return "" if isinstance(value, dict) else "the same picture JSON as send_message's chart"


TONE, GAP, LABEL = one_of("neutral", "primary", "good", "bad", "warning"), one_of("small", "large"), words(40)
ITEMS = {"items": some}
MAY_LEAVE_OUT = {"gap", "equal", "surface", "role", "tone", "icon", "main", "hint", "arrow",
                 "language", "marked", "of", "many", "picked", "says"}
ANSWER_FIELDS = ("textbox", "choice")
BLOCKS: dict[str, dict[str, Check]] = {
    "row": {**ITEMS, "gap": GAP, "equal": yes_or_no},
    "column": {**ITEMS, "gap": GAP},
    "card": {**ITEMS, "surface": one_of("filled", "outlined")},
    "pages": ITEMS,
    "text": {"text": words(), "role": one_of("title", "body", "label", "quiet"), "tone": TONE},
    "fold": {"text": words(80), **ITEMS},
    "code": {"text": words(), "language": words(20), "marked": line_numbers, "tone": TONE},
    "progress": {"text": words(80), "value": number, "of": number},
    "chart": {"picture": picture_json},
    "choice": {"text": words(80), "options": different_words, "many": yes_or_no, "picked": different_words},
    "icon": {"name": icon_name, "tone": TONE, "says": LABEL},
    "label": {"text": LABEL, "tone": TONE, "icon": icon_name},
    "mark": {"text": words(3), "tone": TONE},
    "button": {"text": LABEL, "icon": icon_name, "main": yes_or_no},
    "textbox": {"text": LABEL, "hint": words()},
    "image": {"path": words(), "text": words()},
    "table": {"columns": some, "rows": some},
    "divider": {},
    "flow": {"boxes": some},
}
FLOW_BOX: dict[str, Check] = {"text": words(), "tone": TONE, "arrow": LABEL}


def listed(value: object) -> list:
    return value if isinstance(value, list) else []


def kind_of(block: object) -> str:
    return "text" if isinstance(block, str) else str(block.get("type")) if isinstance(block, dict) else ""


def children(block: object) -> list[tuple[str, object]]:
    if not isinstance(block, dict):
        return []
    if kind_of(block) == "table":
        return [(f".rows[{r}][{c}]", cell) for r, cells in enumerate(listed(block.get("rows")))
                for c, cell in enumerate(listed(cells))]
    holds = "items" in BLOCKS.get(kind_of(block), {})
    return [(f".items[{i}]", item) for i, item in enumerate(listed(block.get("items")))] if holds else []


def walk(tree: object) -> Iterator[tuple[str, object, int]]:
    left = [(f"blocks[{i}]", block, 1) for i, block in enumerate(listed(tree))][::-1]
    while left:
        place, block, depth = left.pop()
        yield place, block, depth
        left += [(place + step, child, depth + 1) for step, child in children(block)][::-1]


def of_kind(tree: object, kind: str) -> list[tuple[str, dict]]:
    return [(place, block) for place, block, _ in walk(tree) if isinstance(block, dict) and kind_of(block) == kind]


def pictures(tree: object) -> list[dict]:
    return [block for _, block in of_kind(tree, "image") if isinstance(block.get("path"), str)]


def buttons(tree: list) -> list[str]:
    return [block["text"] for _, block in of_kind(tree, "button")]


def title_of(item: object) -> str:
    texts = [(block, "") if isinstance(block, str) else (block["text"], block.get("role"))
             for _, block, _ in walk([item]) if kind_of(block) == "text"]
    return next((text for text, role in texts if role == "title"), texts[0][0] if texts else "")


def answer_pages(tree: object) -> list[tuple[str, dict]]:
    return [(place, block) for place, block in of_kind(tree, "pages")
            if sum(bool(of_kind([item], "button")) for item in listed(block.get("items"))) > 1]


def questions(tree: list, title: str) -> list[dict]:
    paged = answer_pages(tree)
    asked = [(title_of(item) or f"Page {n}", buttons([item])) for n, item in enumerate(paged[0][1]["items"], 1)
             ] if paged else [(title, buttons(tree))]
    return [{"question": question, "answer": {"type": "one", "choices": choices}} for question, choices in asked if choices]


def wrong_properties(place: str, given: dict, known: dict[str, Check], name: str) -> list[str]:
    said = [f'{place}: {name} has no "{key}"; it takes {", ".join(known) or "nothing but its type"}.'
            for key in given if key not in known and key != "type"]
    for key, check in known.items():
        if key in given and (must := check(given[key])):
            said.append(f"{place}.{key} must be {must}.")
        elif key not in given and key not in MAY_LEAVE_OUT:
            said.append(f'{place}: {name} needs "{key}".')
    return said


def wrong_table(place: str, block: dict) -> list[str]:
    columns = listed(block.get("columns"))
    said = [f"{place}.columns[{i}] must be {must}." for i, c in enumerate(columns) if (must := words()(c))]
    said += [f'{place}{at}: an icon alone in a cell needs "says", the words for who cannot see it, as Passed.'
             for at, cell in children(block) if kind_of(cell) == "icon" and not cell.get("says")]
    return said + [f"{place}.rows[{r}] must be a list of {len(columns)} cells, one for each column."
                   for r, cells in enumerate(listed(block.get("rows"))) if len(listed(cells)) != len(columns)]


def wrong_code(place: str, block: dict) -> list[str]:
    lines = str(block.get("text")).count("\n") + 1
    return [f"{place}.marked: there is no line {n}; the code has {lines}." for n in listed(block.get("marked"))
            if type(n) is int and not 1 <= n <= lines]


def wrong_progress(place: str, block: dict) -> list[str]:
    value, of = block.get("value"), block.get("of", 100)
    if number(value) or number(of) or 0 <= value <= of != 0:
        return []
    return [f'{place}: "value" is what is done of "of" (100 when left out); {value} of {of} cannot be.']


def wrong_choice(place: str, block: dict) -> list[str]:
    options, picked = listed(block.get("options")), listed(block.get("picked"))
    said = [f'{place}.picked: "{name}" is not one of the options.' for name in picked if name not in options]
    if len(picked) > 1 and not block.get("many"):
        said.append(f'{place}.picked holds several; add "many": true, or pick one.')
    return said + [f'{place}.options ("{name}"): {RIGHT_CARD}' for name in options if APPROVES.search(str(name))]


def wrong_flow(place: str, block: dict) -> list[str]:
    said = []
    for i, step in enumerate(listed(block.get("boxes"))):
        for n, box in enumerate(step if isinstance(step, list) else [step]):
            at = f"{place}.boxes[{i}]" + (f"[{n}]" if isinstance(step, list) else "")
            if isinstance(box, dict):
                said += wrong_properties(at, box, FLOW_BOX, "a flow's box")
            elif must := words()(box):
                said.append(f'{at} must be {must}, a box as {{"text": …}}, or a list of boxes that stand side by side.')
        if step == []:
            said.append(f"{place}.boxes[{i}] holds no box.")
    return said


def wrong_block(place: str, block: object) -> list[str]:
    if isinstance(block, str):
        return [] if block.strip() else [f"{place} is empty."]
    kind = kind_of(block)
    if kind not in BLOCKS:
        named = f'there is no block called "{kind}"' if kind and kind != "None" else 'a block is {"type": …} or a plain text'
        return [f"{place}: {named}. The types are {', '.join(BLOCKS)}."]
    more = {"table": wrong_table, "flow": wrong_flow, "code": wrong_code, "progress": wrong_progress,
            "choice": wrong_choice}.get(kind, lambda *_: [])
    return wrong_properties(place, block, BLOCKS[kind], f"a {kind}") + more(place, block)


def wrong_answers(places: list[str], pressed: list[tuple[str, str]], boxes: dict[str, str], where: str) -> list[str]:
    inside = [(place, text) for place, text in pressed if place.startswith(tuple(places))]
    names = [text for _, text in inside]
    said = [f'{place}: another button also says "{text}"; the answer could not tell them apart.'
            for n, (place, text) in enumerate(inside) if text in names[:n]]
    alone = next((place for place in boxes if place.startswith(tuple(places))), None)
    return said + ([f"{alone}: a {boxes[alone]} needs a button {where}; the button sends it."]
                   if alone and not inside else [])


def wrong_buttons(tree: list) -> list[str]:
    pressed = [(place, str(block.get("text"))) for place, block in of_kind(tree, "button")]
    boxes = {place: kind for kind in ANSWER_FIELDS for place, _ in of_kind(tree, kind)}
    paged = answer_pages(tree)
    said = [f'{place} ("{text}"): {RIGHT_CARD}' for place, text in pressed if APPROVES.search(text)]
    if not paged:
        return said + wrong_answers(["blocks["], pressed, boxes, "in the same blocks")
    pages, block = paged[0]
    outside = [place for place in [*(p for p, _ in pressed), *boxes] if not place.startswith(f"{pages}.items[")]
    if outside or len(paged) > 1:
        said.append(f"{(outside or [paged[1][0]])[0]}: with buttons on several pages, each page gets its own answer, so every "
                    f"button, textbox and choice belongs on a page of {pages}.")
    return said + [line for n, _ in enumerate(block["items"])
                   for line in wrong_answers([f"{pages}.items[{n}]"], pressed, boxes, "on the same page")]


def problems(tree: object) -> list[str]:
    if some(tree):
        return ['blocks is a list of blocks, each {"type": …} or a plain text.']
    said = []
    for count, (place, block, depth) in enumerate(walk(tree), 1):
        if count > MOST_BLOCKS:
            return [*said[:MOST_PROBLEMS], f"There are more than {MOST_BLOCKS} blocks. Show less, or write a report."]
        said += wrong_block(place, block)
        if depth == DEEPEST + 1:
            said.append(f"{place} is {depth} levels deep; {DEEPEST} at most.")
    return (said + wrong_buttons(tree))[:MOST_PROBLEMS]


def picture_problems(tree: object) -> list[str]:
    return problems(tree) or [f"{place}: a {kind} has no place here; the approval card has its own buttons and text box."
                              for kind in ("button", *ANSWER_FIELDS) for place, _ in of_kind(tree, kind)]


def flow_words(block: dict) -> str:
    said = []
    for step in block["boxes"]:
        boxes = [{"text": b} if isinstance(b, str) else b for b in (step if isinstance(step, list) else [step])]
        said.append(" / ".join((f"({b['arrow']}) " if b.get("arrow") else "") + b["text"] for b in boxes))
    return " → ".join(said)


def code_words(block: dict) -> str:
    fence, marked = "````" if "```" in block["text"] else "```", block.get("marked")
    return f"{fence}{block.get('language', '')}\n{block['text']}\n{fence}" + (f"\n(marked: line {', '.join(map(str, marked))})" if marked else "")


def progress_words(block: dict) -> str:
    of = block.get("of", 100)
    return f"{block['text']}: {block['value']}" + ("%" if of == 100 else f" of {of}")


def choice_words(block: dict) -> str:
    on, off = ("[x]", "[ ]") if block.get("many") else ("(x)", "( )")
    options = [f"{on if name in block.get('picked', []) else off} {name}" for name in block["options"]]
    return f"{block['text']}: {', '.join(options)}"


OWN_WORDS = {"flow": flow_words, "code": code_words, "progress": progress_words, "choice": choice_words}


def words_of(block: str | dict) -> str:
    if isinstance(block, str):
        return block
    kind, text = block["type"], block.get("text", "")
    if kind in OWN_WORDS:
        return OWN_WORDS[kind](block)
    if kind == "chart":
        return f"(picture: {block['picture'].get('title')}. {block['picture'].get('summary')})"
    shapes = {"mark": f"{text}." if text.isdigit() else text, "button": f"[{text}]", "textbox": f"[{text}: …]",
              "image": f"(picture: {text})", "icon": block.get("says", "")}
    return shapes.get(kind, text)


def cell_words(cell: str | dict) -> str:
    said = " ".join(filter(None, (words_of(block) for _, block, _ in walk([cell]))))
    return re.sub(r"\s+", " ", said).replace("|", "/")


def table_lines(block: dict) -> list[str]:
    rows = [block["columns"], ["---"] * len(block["columns"]), *block["rows"]]
    return [f"| {' | '.join(cell_words(cell) for cell in row)} |" for row in rows]


def plain(tree: list) -> str:
    lines, left = [], tree[::-1]
    while left:
        block = left.pop()
        kind, items = kind_of(block), [child for _, child in children(block)]
        if kind == "table":
            lines += table_lines(block)
        elif kind == "row" and not any(children(item) or kind_of(item) in OWN_WORDS for item in items):
            lines.append(" ".join(filter(None, map(words_of, items))))
        elif kind == "pages":
            left += [x for n, item in enumerate(items, 1) for x in (f"Page {n} of {len(items)}:", item)][::-1]
        else:
            lines.append(words_of(block))
            left += items[::-1]
    return "\n".join(line for line in lines if line.strip())
