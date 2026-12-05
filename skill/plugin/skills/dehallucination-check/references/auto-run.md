# Making the check fire automatically

A skill loads when its description matches the situation — it is not a post-processing hook. If you want the pass to run on *every* factual answer regardless of whether the model decided to reach for it, add one of these layers.

## Option A — Stop hook (Claude Code)

A `Stop` hook fires when the assistant finishes its turn. Use it as a reminder trigger rather than as the verifier itself: the hook injects the instruction, the skill supplies the procedure.

`.claude/settings.json`:

```json
{
  "hooks": {
    "Stop": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "python3 .claude/skills/dehallucination-check/scripts/stop_gate.py"
          }
        ]
      }
    ]
  }
}
```

`stop_gate.py` should read the transcript path from the hook's stdin payload, decide whether the last message contains checkable claims (numbers, proper nouns, citations, version strings are a decent cheap heuristic), and if so exit with the code that returns a message to the model asking it to run the `dehallucination-check` skill before finalising. Keep the heuristic cheap and biased toward triggering — a false trigger costs one pass, a miss costs a fabricated fact.

Two things to know: hook behaviour varies across harnesses, so anything you rely on absolutely should live in the script rather than in the hook wiring, and a hook that blocks every turn will exhaust anyone using it. Gate it to the claim types that matter.

## Option B — Two-call pipeline (API)

The most reliable pattern, and the one worth using for anything customer-facing:

1. **Call 1 — draft.** Normal generation.
2. **Call 2 — verify.** Fresh call with `references/verification-prompt.md`, passing the original question, the draft, and the evidence scope. Enable search or pass the retrieved documents. Critically, do **not** include the drafting call's reasoning — the verifier should see the claims, not the rationalisations.
3. **Score.** Parse the JSON claim table and run `scripts/score_claims.py --json`.
4. **Assemble.** Attach the block, insert inline `[Cn]` tags, deliver.

Using a different model for call 2 than call 1 removes correlated blind spots and is worth the swap where budget allows. Ensembling two verifiers and taking the lower score is the conservative variant.

## Option C — Subagent

In Claude Code, dispatch the draft to a verifier subagent with its own context window. Equivalent isolation to Option B without the second endpoint, and it keeps the search results out of the main conversation's context.

## What to log

Log per answer: score, band, claim count, label distribution, cap applied, and time/token cost. Then periodically sample answers and check actual correctness against the band you assigned. Two failure signatures to watch for:

- **Bands that don't separate.** If 90+ answers are wrong as often as 60s, the labels are being assigned loosely — usually `SUPPORTED` on topical-similarity evidence rather than entailment.
- **Everything scores 85–95.** The check has become decorative. Look for vagueness creep in the drafts, which is the classic adaptation to being graded.

Recalibrate the thresholds against that data. Until you have it, the score ranks answers against each other; it does not estimate a probability of correctness.
