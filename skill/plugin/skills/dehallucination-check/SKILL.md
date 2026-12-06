---
name: dehallucination-check
description: Post-generation factual verification pass that extracts every checkable claim from a drafted answer, verifies each one against user-provided context, retrieved documents, or live web search, flags unsupported spans inline, and prints a computed confidence score. Run this immediately after drafting any answer containing facts, figures, dates, names, citations, quotes, API/library/package references, version numbers, prices, statistics, or claims about how a system behaves — and always before delivering research summaries, factual explanations, competitive or vendor comparisons, medical/legal/financial information, or anything the user will forward, publish, or act on. Also use whenever the user asks to fact-check, verify, ground, source, audit, sanity-check, or "are you sure about" an answer, asks for a confidence score, or says an earlier answer looked wrong or made-up. When in doubt about whether an answer needs checking, run the check — a skipped check on a fabricated claim costs far more than an unnecessary pass.
---

# De-hallucination Check

A structured verification pass that runs **after** an answer is drafted and **before** it is delivered. It does not rewrite the answer's substance. It marks what is grounded, marks what is not, and attaches a confidence score derived from evidence — never from the model's own feeling of certainty.

## Why this exists

Self-reported confidence is unreliable. Models report high confidence on low-accuracy claims, and once a model has committed to an answer it is biased toward justifying it rather than critiquing it. So this skill never asks "how confident am I?" It asks "which specific claim is supported by which specific piece of evidence?" and computes the number from those labels. The score is a **ranking and triage signal**, not a probability.

The second reason it exists: narrow verification questions get answered more accurately than long-form generations do. Breaking a paragraph into atomic claims and checking each one separately is what produces the gain — not re-reading the draft and asking whether it seems right.

## When to run

Run on any drafted response containing checkable claims (see scope gate). Skip entirely for: pure code logic with no factual claims, creative writing, opinion or preference questions, arithmetic you can recompute directly, and content where every fact came from the user in this conversation and is only being restated.

If the answer is long, check the load-bearing claims first, then work outward. A partial check with an honest note about what was checked beats no check.

## Making it run automatically

This skill is model-invoked — it loads when the description matches the situation, not on a timer. For deterministic "always runs at the end" behaviour in Claude Code, pair it with a `Stop` hook. See `references/auto-run.md` for the hook config and the two-call API pattern.

---

## The scope gate

**Always check (claim types that fabricate silently and cost the most):**
- Numbers, statistics, percentages, prices, dates, durations, versions
- Proper nouns: people, companies, products, laws, papers, standards
- Citations and references — including whether the cited thing exists at all
- Quotes attributed to anyone
- API surfaces, library/package names, function signatures, CLI flags, config keys
- Claims about current state ("X is now the default", "Y was deprecated", "Z is the current CEO")
- Causal and comparative claims ("X causes Y", "A is faster than B")

**Exempt (label `EXEMPT`, exclude from scoring, do not flag):**
- Statements the user asserted in this conversation
- Clearly-marked opinion, recommendation, or judgment
- Hypotheticals, analogies, illustrative examples
- Definitional or arithmetic statements verifiable by inspection
- Instructions and procedures the user is expected to test themselves

Do not let a claim escape the gate by being vague. If a sentence has been softened into something unfalsifiable ("many experts suggest", "performance is generally better"), that is not a pass — flag it as `VAGUE` and either sharpen it into a checkable claim or cut it.

## Evidence tiers

Evidence ranks strictly. Anything below `none` is not evidence.

| Tier | What qualifies | Multiplier |
|---|---|---|
| `primary` | Document, file, or data the user provided in this conversation | 1.00 |
| `retrieved` | Document pulled from the user's own corpus / repo / knowledge base | 0.95 |
| `web_primary` | Live fetch of the authoritative source: official docs, the paper itself, the company's own filing or changelog, the government site | 0.90 |
| `web_secondary` | Reputable reporting or a well-maintained third-party reference that clearly cites its own sources | 0.75 |
| `none` | Model memory, plausibility, "I know this", the draft itself, or an SEO aggregator with no sourcing | 0.00 |

**Model memory is never evidence.** A claim supported only by recall is labeled `UNVERIFIED`, not `SUPPORTED`. This is the single rule that makes the score mean anything.

## The verification loop

Work claim by claim. For each claim:

**1. Extract it atomically.** One claim = one assertion that could independently be true or false. "Released in March 2024 with a 200k context window" is two claims. Assign a weight:
- `3` — load-bearing: the answer is wrong or misleading if this is wrong
- `2` — supporting: material detail
- `1` — incidental: colour, aside

**2. Write the verification question blind.** Formulate the question as if you had not seen the draft: "What is X's context window?" — not "Is X's context window 200k?" Leading questions get confirmed. This is deliberate: a check that carries the draft's answer into the question tends to return the draft's answer.

**3. Gather evidence with tools.** Search or fetch. Prefer the authoritative source over commentary about it. For existence claims (a package, a paper, an endpoint), check that the thing resolves — a plausible name is the classic fabrication.

**4. Label it.** Judge the claim against the evidence only.

| Label | Meaning |
|---|---|
| `SUPPORTED` | Evidence directly entails the claim |
| `PARTIAL` | Evidence entails a weaker or narrower version; the claim overstates |
| `CONTRADICTED` | Evidence asserts something incompatible |
| `UNVERIFIED` | Searched, found nothing that speaks to it either way |
| `VAGUE` | Not falsifiable as written |
| `EXEMPT` | Out of scope per the gate |

Keep `CONTRADICTED` and `UNVERIFIED` distinct. Both are ungrounded, but they mean different things to the reader and they get different treatment: a contradiction must be corrected, an unverified claim must be marked. Collapsing them into one bucket is a common way these systems mislead.

**5. Record the source.** A label with no URL, file path, or quote-anchor is not a verification. If you cannot name what you checked against, the label is `UNVERIFIED`.

## Scoring

Do not estimate the score. Write the claim table to JSON and run the script — a computed number is reproducible and cannot be talked upward mid-response.

```bash
python3 scripts/score_claims.py claims.json
```

Input shape:

```json
{
  "question": "What the user asked",
  "claims": [
    {"id": "C1", "text": "Atomic claim as asserted in the draft", "weight": 3,
     "label": "SUPPORTED", "tier": "web_primary",
     "source": "https://... or /path/file.pdf", "note": ""}
  ]
}
```

The formula, so its behaviour is predictable: credit is `SUPPORTED` 1.0, `PARTIAL` 0.5, everything else 0. Each claim's credit is multiplied by its evidence tier and its weight, summed, and divided by total weight. Then caps apply — one contradicted load-bearing claim caps the whole answer at 40, and an unverified load-bearing claim caps it at 70, because an average cannot be allowed to hide a broken foundation.

Bands: **90–100** verified · **75–89** mostly grounded · **50–74** partially grounded · **<50** low confidence, treat as a draft.

## Output contract

Deliver the answer, then the verification block. **Keep the answer** — flag, do not delete. The user chose flagging over rewriting, so the job is transparency, not suppression.

Mark flagged claims inline in the answer with a bracketed tag at the end of the sentence: `[C3 unverified]`, `[C7 contradicted — see below]`. Corrections to contradicted claims go in the block, and the inline sentence gets the tag rather than being silently edited, so the user can see what changed.

Then append exactly this structure:

```
---
**Verification** — Confidence: 72/100 (partially grounded)
Claims checked: 11 · supported 7 · partial 1 · unverified 2 · contradicted 1

**Needs your attention**
- [C7] CONTRADICTED — draft said the limit is 500 req/min; the official rate-limit page states 300. Corrected figure: 300.
- [C3] UNVERIFIED — no source found for the 40% adoption figure. Treat as unsupported.
- [C9] UNVERIFIED — could not confirm this function exists in the current API surface.

**Evidence** — primary 2 · web_primary 6 · web_secondary 3
Score is evidence-derived, not self-assessed; it ranks grounding, it is not a probability of correctness.
```

If nothing was flagged, collapse to a single line: `**Verification** — Confidence: 96/100 (verified) · 8 claims checked, all supported · sources: [list]`.

## Anti-gaming rules

These exist because every one of them is a way the check quietly becomes theatre:

- Never cite the draft, the conversation, or your own reasoning as evidence for a claim in the draft.
- Never round the score upward, and never adjust it after seeing it. If it looks low, the answer is under-sourced — say so.
- Never widen a claim into vagueness to make it pass. Bluffs tend to be specific and confident ("September 30" rather than "sometime in autumn"); the mirror-image dodge is retreating to "sometime in autumn" to survive the check. Both are failures.
- Never mark `SUPPORTED` on partial evidence. If the source supports a narrower statement, the label is `PARTIAL` and the note says what the source actually supports.
- Never suppress a flag because the claim is probably true. Probably-true-but-unsourced is exactly the population this check exists to surface.
- Never report a claim count higher than the number of claims you actually extracted and labeled.

## Gotchas

- **Claim extraction quality gates everything.** If claims are missed or several facts are lumped into one, the aggregate score is meaningless. On long answers, re-read the draft once specifically hunting for unextracted numbers and names.
- **Absence of contradiction is not support.** A search that returns nothing relevant yields `UNVERIFIED`.
- **Semantic similarity is not grounding.** A source that discusses the same topic in similar vocabulary does not thereby support the specific claim. Check entailment, not topical overlap.
- **Stale sources.** For "current state" claims, check the source's date. An accurate 2023 page does not support a claim about today.
- **Cost control.** Batch searches by topic rather than one per claim, and check weight-3 claims before weight-1 ones so a truncated pass still covers what matters.
- **Report what you couldn't check.** A check that ran out of budget says so explicitly; it does not present partial coverage as complete.

## Reference files

- `references/verification-prompt.md` — the PTCF-structured prompt for running this pass as a standalone second call (API pipeline, subagent, or `claude -p`). Read it when the check runs outside this session.
- `references/auto-run.md` — Stop-hook config and orchestration patterns for making the pass fire automatically.
- `scripts/score_claims.py` — deterministic scorer. Always use it instead of estimating.
