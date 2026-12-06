#!/usr/bin/env python3
"""Compute an evidence-derived confidence score from a labeled claim table.

Usage:
    python3 score_claims.py claims.json [--json]

The score is deliberately computed, not estimated: same labels in, same number
out. See SKILL.md for the label and tier definitions.
"""

import argparse
import json
import sys

CREDIT = {
    "SUPPORTED": 1.0,
    "PARTIAL": 0.5,
    "CONTRADICTED": 0.0,
    "UNVERIFIED": 0.0,
    "VAGUE": 0.0,
}

TIER = {
    "primary": 1.00,
    "retrieved": 0.95,
    "web_primary": 0.90,
    "web_secondary": 0.75,
    "none": 0.00,
}

BANDS = [
    (90, "verified"),
    (75, "mostly grounded"),
    (50, "partially grounded"),
    (0, "low confidence — treat as a draft"),
]

LOAD_BEARING = 3


def band(score):
    for floor, label in BANDS:
        if score >= floor:
            return label
    return BANDS[-1][1]


def validate(claims):
    errors = []
    seen = set()
    for i, c in enumerate(claims):
        cid = c.get("id", f"#{i}")
        if cid in seen:
            errors.append(f"{cid}: duplicate id")
        seen.add(cid)
        if c.get("label") not in CREDIT and c.get("label") != "EXEMPT":
            errors.append(f"{cid}: unknown label {c.get('label')!r}")
        if c.get("label") != "EXEMPT" and c.get("tier") not in TIER:
            errors.append(f"{cid}: unknown tier {c.get('tier')!r}")
        if c.get("weight") not in (1, 2, 3):
            errors.append(f"{cid}: weight must be 1, 2 or 3")
        if c.get("label") == "SUPPORTED" and not str(c.get("source", "")).strip():
            errors.append(f"{cid}: SUPPORTED with no source — label should be UNVERIFIED")
        if c.get("label") == "SUPPORTED" and c.get("tier") == "none":
            errors.append(f"{cid}: SUPPORTED at tier 'none' — model memory is not evidence")
    return errors


def score(claims):
    scored = [c for c in claims if c.get("label") != "EXEMPT"]
    total_weight = sum(c["weight"] for c in scored)
    if not total_weight:
        return None

    earned = sum(
        c["weight"] * CREDIT[c["label"]] * TIER[c["tier"]] for c in scored
    )
    raw = 100.0 * earned / total_weight

    caps = []
    for c in scored:
        if c["weight"] == LOAD_BEARING and c["label"] == "CONTRADICTED":
            caps.append((40, f"{c['id']} contradicted (load-bearing)"))
        elif c["weight"] == LOAD_BEARING and c["label"] in ("UNVERIFIED", "VAGUE"):
            caps.append((70, f"{c['id']} {c['label'].lower()} (load-bearing)"))

    final = raw
    applied = None
    if caps:
        cap, reason = min(caps, key=lambda x: x[0])
        if cap < final:
            final, applied = float(cap), reason

    counts = {}
    for c in claims:
        counts[c["label"]] = counts.get(c["label"], 0) + 1
    tiers = {}
    for c in scored:
        tiers[c["tier"]] = tiers.get(c["tier"], 0) + 1

    return {
        "score": round(final),
        "raw_score": round(raw, 1),
        "band": band(final),
        "cap_applied": applied,
        "claims_scored": len(scored),
        "claims_total": len(claims),
        "label_counts": counts,
        "tier_counts": tiers,
        "flagged": [
            {"id": c["id"], "label": c["label"], "text": c["text"], "note": c.get("note", "")}
            for c in scored
            if c["label"] in ("CONTRADICTED", "UNVERIFIED", "PARTIAL", "VAGUE")
        ],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path")
    ap.add_argument("--json", action="store_true", help="emit machine-readable output")
    args = ap.parse_args()

    with open(args.path) as fh:
        data = json.load(fh)
    claims = data.get("claims", [])

    errors = validate(claims)
    if errors:
        print("Claim table rejected — fix these before scoring:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)

    result = score(claims)
    if result is None:
        print("No scorable claims (all EXEMPT). No verification block needed.")
        return

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print(f"Confidence: {result['score']}/100 ({result['band']})")
    if result["cap_applied"]:
        print(f"  cap applied: {result['cap_applied']} — uncapped average was {result['raw_score']}")
    counts = " · ".join(f"{k.lower()} {v}" for k, v in sorted(result["label_counts"].items()))
    print(f"Claims: {result['claims_scored']} scored of {result['claims_total']} — {counts}")
    print("Evidence: " + " · ".join(f"{k} {v}" for k, v in sorted(result["tier_counts"].items())))
    if result["flagged"]:
        print("\nNeeds attention:")
        for f in result["flagged"]:
            note = f" — {f['note']}" if f["note"] else ""
            print(f"  [{f['id']}] {f['label']}: {f['text']}{note}")
    else:
        print("\nNothing flagged.")


if __name__ == "__main__":
    main()
