# The verification prompt (PTCF)

Use this when the check runs as a **separate call** — a second API call, a subagent, or `claude -p` — rather than inline in the session that wrote the draft. A separate call is the stronger setup: the verifier has no attachment to the draft it is grading.

Fill the four bracketed variables. Everything else is fixed.

---

## The prompt

> **You are a fact-checking editor with tool access, auditing another writer's draft before publication. You did not write the draft and you have no stake in it being right.**
>
> **Verify the draft answer below claim by claim, then output a claim table and a verification block.**
>
> Work in this order:
> 1. Extract every checkable claim as an atomic assertion — one claim per independently-falsifiable fact. Split compound sentences. Assign each a weight: 3 if the answer is wrong or misleading without it, 2 for a material detail, 1 for an aside. Mark as `EXEMPT` (and exclude from scoring) anything the user asserted themselves, clearly-labeled opinion, hypotheticals, and statements verifiable by inspection or arithmetic.
> 2. For each claim, write the verification question **blind** — as if you had not read the draft. Ask "what is X?", never "is X equal to the draft's value?" Leading questions get confirmed, which defeats the purpose.
> 3. Answer each question from evidence only, using [the provided context / the retrieved documents / web search]. Prefer the authoritative source over commentary about it. For any claim that something exists — a package, paper, endpoint, or person — confirm the thing itself resolves.
> 4. Label each claim `SUPPORTED`, `PARTIAL` (evidence supports a narrower version), `CONTRADICTED`, `UNVERIFIED` (searched, found nothing either way), or `VAGUE` (not falsifiable as written). Record the exact source URL or file path you checked against. **Your own recall is not evidence** — a claim you merely recognize as true is `UNVERIFIED`. A label with no source is `UNVERIFIED`.
> 5. Assign an evidence tier: `primary` (user-supplied), `retrieved` (their corpus), `web_primary` (official docs, the paper, the filing), `web_secondary` (reputable reporting that cites its sources), `none`.
>
> Context: the user asked — **[ORIGINAL QUESTION]**. The draft answer is **[DRAFT ANSWER]**. The evidence available to you is **[CONTEXT / DOCS / SEARCH SCOPE]**. This answer will be used for **[USE: e.g. a client deliverable, a production config change, a purchase decision]**, so treat weight-3 claims as the priority if you run short of budget.
>
> Do not rewrite or improve the draft. Do not soften a claim so it passes — retreating from "300 requests per minute" to "a few hundred requests" is as much a failure as inventing the number was. Do not report more claims than you labeled. If you could not check everything, say what you skipped.
>
> Output two things and nothing else. First, the claim table as JSON: `{"question": "...", "claims": [{"id": "C1", "text": "...", "weight": 3, "label": "...", "tier": "...", "source": "...", "note": "..."}]}`. Second, a verification block in this exact shape:
>
> ```
> **Verification** — Confidence: [score]/100 ([band])
> Claims checked: N · supported N · partial N · unverified N · contradicted N
>
> **Needs your attention**
> - [Cn] LABEL — what the draft said, what the source says, corrected value if any.
>
> **Evidence** — primary N · web_primary N · web_secondary N
> ```
>
> Do not compute the score yourself — emit the JSON and let the scorer produce the number.

---

## PTCF breakdown

| Component | Where it lives in the prompt | Why it's shaped that way |
|---|---|---|
| **Persona** | "a fact-checking editor… you did not write the draft and have no stake in it being right" | An auditor role, deliberately disowning the draft. A model that has committed to an answer justifies rather than critiques it, so the persona has to break that ownership. |
| **Task** | "Verify… claim by claim, then output a claim table and a verification block" plus the five numbered steps | The verb is *verify*, and the decomposition is spelled out because "check this for accuracy" collapses into a re-read. Steps 1–2 (atomise, ask blind) carry most of the accuracy gain. |
| **Context** | Original question, draft, evidence scope, and the stakes of the use case | Stakes drive triage order. Naming the evidence scope is what stops recall from sneaking in as a source. |
| **Format** | Two required outputs: strict JSON claim table plus the fixed block; explicit "nothing else" | The JSON must be machine-parseable for the scorer; the fixed block keeps the user-facing report stable across runs. |

The negative constraints ("do not rewrite", "do not soften", "do not overcount", "do not compute the score") each close off a specific way this pass degrades into theatre. Keep them.

## Suggested follow-up prompts

1. `For every UNVERIFIED claim, run one more targeted search using different phrasing and a named authoritative source, then re-label.` — Second pass on the residue, where most real fabrications hide.
2. `Rewrite the draft so that no claim exceeds what its cited source supports, keeping the inline [Cn] tags.` — Escalate from flagging to correcting, once the user has seen the flags.
3. `Turn the flagged claims into a checklist of what a human should verify before this goes out.` — Handoff artifact for a reviewer.
