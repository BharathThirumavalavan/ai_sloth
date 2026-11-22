#!/usr/bin/env python3
"""Print notes (inbox.jsonl lines on stdin) as markdown in the terminal: a header line per note, then the note."""
import json
import sys

from rich.console import Console
from rich.markdown import Markdown
from rich.text import Text

# The word carries the meaning; the colour only helps (never meaning by colour alone).
KINDS = {"info": ("Result", "bold green"), "question": ("Decision needed", "bold yellow"),
         "approve": ("Waiting for your yes", "bold magenta")}


def blocks(text):
    """Notes are written one part per line; markdown would join them, so every line is its own block except runs of
    bullets or table rows."""
    kind = lambda l: "-" if l.lstrip().startswith(("- ", "* ")) else "|" if l.lstrip().startswith("|") else l
    out = []
    for line in (l for l in text.splitlines() if l.strip()):
        if out and not (kind(line) in "-|" and kind(line) == kind(out[-1])):
            out.append("")
        out.append(line)
    return "\n".join(out)


def render(console, note):
    label, style = KINDS.get(note["kind"], (note["kind"], "bold"))
    console.print()
    console.print(Text(f"── {label}, from the {note['from']}, {note['at'][11:16]} UTC ──", style=style))
    if note.get("asked"):
        console.print(Text(f'You asked: "{note["asked"]}"', style="dim"))
    console.print(Markdown(blocks(note["text"])))
    if note.get("report"):
        console.print(Text("Full report: ", style="bold") + Text(note["report"]))


if __name__ == "__main__":
    con = Console()
    for line in sys.stdin:
        if line.strip():
            render(con, json.loads(line))
