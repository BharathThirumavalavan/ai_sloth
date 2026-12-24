#!/usr/bin/env python3
import json
import sys

from note_words import blocks
from rich.console import Console
from rich.markdown import Markdown
from rich.text import Text

KINDS = {"info": ("Result", "bold green"), "question": ("Decision needed", "bold yellow"),
         "approve": ("Waiting for your yes", "bold magenta")}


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
