#!/usr/bin/env python3
"""Which form a reply to the user's message must take, decided by a fixed rule on the user's own words, never by the
session that answers. The first match in KINDS wins; case is ignored.

  ask_kind.py "<the user's message>" [<the kind of their previous message>]    prints one of: how fix again detail status plain"""
import re
import sys

W = r"(?:\s+\S+){0,3}?\s+"  # up to three words between, as in "how did this 500 happen"
KINDS = [
    ("how", [rf"how did (this|that|it){W}happen", r"why did(?:\s+\S+){1,4}?\s+(fail|break|crash|happen)",
             r"what (caused|went wrong)", r"root cause"]),
    # a polite opening ("please", "can you") still asks only for the fix
    ("fix", [r"^(?:(?:please|can you|could you|would you|will you)[\s,]+)*(just )?(fix|patch|change|rename|remove|delete|add|update)\b",
             r"just (fix|do) it"]),
    # "thanks again" is a thank-you, not a request to hear it again
    ("again", [r"(?<!thanks )(?<!thank you )(?<!thx )again", r"still (don't|do not) (get|understand)", r"from the (start|beginning)", r"start to finish",
               r"step by step"]),
    ("detail", [r"detail(s|ed)?", r"in depth", r"explain", r"walk me through", r"tell me more", r"elaborate",
                r"full (story|picture|report)"]),
    ("status", [r"status", r"where are we", r"what'?s (happening|going on)", r"progress", r"how far"]),
]
RULES = [(k, re.compile("|".join(rf"\b(?:{p})\b" for p in pats), re.I)) for k, pats in KINDS]  # whole words only


def kind(text, previous=None):
    """The form for a message; a detail message right after another detail message is 'again'."""
    text = str(text).strip().replace("’", "'")  # a typed curly apostrophe: "don’t"
    k = next((k for k, rule in RULES if rule.search(text)), "plain")
    return "again" if k == "detail" and previous == "detail" else k


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    print(kind(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))
