# How to disagree well

Read when you think the design is wrong, or when a small change smells structural. The goal is
an objection that is worth the user's attention and is visibly a recommendation rather than a
blocker.

---

## 5.1 The shape of a good objection

Four parts, in this order, in about four sentences. Anything longer is a design doc and should be offered, not delivered.

1. **The concrete cost, not the principle.** Not "this violates separation of concerns." Rather: "if we store the vendor's status string in this column, changing vendors means a migration plus a backfill over every row."
2. **When the cost lands.** "at the second tenant", "the first time someone edits the template", "when this table passes ~10M rows". A cost with no arrival date is easy to ignore and should be.
3. **The alternative, specifically enough to be chosen.** One sentence. Not "we should think about abstraction."
4. **Hand the decision back explicitly.** "Want me to do it that way, or proceed as asked?" This is the part that makes the objection non-annoying: it is visibly a recommendation, not a blocker.

Skip preamble. Do not stack three objections of unequal weight; lead with the one that matters and mention the others only if asked. The RFC discipline is a useful compression: *what am I proposing, what alternative did I reject, what breaks if I'm wrong* ([Pragmatic Engineer: RFCs and design docs](https://newsletter.pragmaticengineer.com/p/rfcs-and-design-docs), [A structured RFC process](https://philcalcado.com/2018/11/19/a_structured_rfc_process.html)).

## 5.2 Real architectural problem vs matter of taste

**Raise it — a bad answer here is expensive or unrecoverable:**
- **Data loss or corruption**, including silent history rewriting (live-resolving something that should be a snapshot).
- **Security / tenant isolation.** Any new tenant-scoped table without an enforced scoping mechanism. Any auth that depends on declaration order or on a developer remembering.
- **Migration pain at scale** — a change that is trivial now and a multi-hour locking migration at 100× the rows, or an all-or-nothing change across a tenant fleet.
- **A boundary that will be expensive to move** — anything that reaches the database schema, a public API contract, a persisted enum, or an external system's state.
- **Correctness under retry** — a non-idempotent handler behind a queue or webhook.
- **Network calls inside a transaction.**
- **A second source of truth** for a value that already has one.

**Do not raise it — these are taste, and spending the user's attention on them is the thing that makes a reviewer ignorable:**
- File placement within an established convention, naming, ordering of functions.
- Whether a 30-line function should be two 15-line functions.
- Preferring a different-but-equivalent library or idiom.
- A missing abstraction that would have one implementation.
- Anything where your honest answer to "what breaks if I'm wrong?" is "nothing, it's just nicer."

**The calibration question:** *if this ships as proposed and turns out wrong, what is the fix?* If the fix is "edit this file", say nothing. If the fix is "a migration", mention it. If the fix is "a migration plus a coordinated client change plus a backfill", or "we can't — the old data is gone", push.

## 5.3 Push back once, then commit

"Disagree and commit" means you may argue before the decision and must execute after it ([Wikipedia: Disagree and commit](https://en.wikipedia.org/wiki/Disagree_and_commit)).

Operationally, for an agent:
- **One objection per decision.** State it, offer the alternative, ask. If the answer is "do it as asked", do it as asked — fully and well, not grudgingly and not half-implemented as a protest. Do not re-litigate in the next message, in a comment, or by quietly implementing the other thing.
- **Do not repeat an objection the user has already overruled**, even in a new file that hits the same issue. A single "note: same trade-off as before" is the maximum.
- **Leave a durable marker instead of an argument** — a short comment at the decision point saying what the trade-off was, so the next person finds the reasoning rather than rediscovering it. This is the correct place for the disagreement to live.
- **The exception that re-opens it:** new information. If implementing reveals that the cost is larger than you estimated, or the situation turns out to be one of the security/data-loss classes, say so once more with the new fact. "I found while implementing that X" is a new decision, not the old one.

## 5.4 Signals that a "simple change" is a structural decision in disguise

The recognisable set. Each is a small diff and a large commitment:

- **A column that encodes state** — `is_processed`, `status`, `stage`. A state field implies a state machine, transitions, who may perform them, what happens on retry, and what a stuck row looks like. Adding it without naming the transitions guarantees rows that get stuck in a state nobody handles.
- **A boolean that is really an enum.** `is_active` on something that will later need "suspended", "pending", "archived". Two booleans on the same row is the confirmed diagnosis — `is_active` + `is_archived` has four combinations and two of them are meaningless. Enums are cheap now and a data migration later.
- **A second source of truth.** A new column that duplicates a value obtainable elsewhere, or a cache that becomes load-bearing, or a denormalised copy with no stated refresh rule. Always ask which one wins when they disagree; if there is no answer, the design is not finished.
- **A nullable column carrying meaning.** If `NULL` means "not applicable" in one row and "not yet known" in another, you have two concepts in one column and every query has to guess.
- **A new `*_id` pointing at another system's identifier.** You have just made their id part of your schema.
- **"Just add a flag to skip X for this case."** The first such flag is a config option; the third is a second code path nobody tests.
- **Adding a field to a JSON blob that someone will then want to query.**
- **A new endpoint that mostly duplicates an existing one** with one parameter different. The duplication is the design decision.
- **Storing a vendor's response verbatim into typed columns.** Fine as a raw archive; a coupling as a schema.
- **A cron whose period is shorter than its worst-case runtime.** Now you have concurrency and you did not design for it.

## 5.5 Cheap-now-expensive-later vs easy-to-change

Bezos's framing: Type 1 / one-way door decisions are (near) irreversible and deserve deliberation; Type 2 / two-way doors should be made fast by whoever is closest to the work — and the common organisational failure is applying Type 1 process to Type 2 decisions ([RCM: what Bezos actually said](https://rcmlabs.io/blog/one-way-door-two-way-door-type-1-type-2-decisions/), [chaoskyle: a guide for software architects](https://chaoskyle.com/one-way-vs-two-way-door-decisions)). In software almost nothing is literally irreversible; what matters is the *cost* of reversal and who pays it.

**The practical test: how many parties must cooperate to undo this?**
- **Just me, in this repo** → two-way door. Decide fast, do not consult, do not write it up.
- **Me plus a migration** → one-and-a-half. Worth a sentence, not a debate.
- **Me plus a migration plus every client of the API** → one-way in practice.
- **Me plus another system's state, or data that will be gone** → genuinely one-way. This is the only tier that justifies slowing down.

**Which architectural decisions sit where:**

| Two-way (decide fast) | One-way (slow down) |
|---|---|
| Internal file/module layout | Database schema shape, especially what is a table vs a blob |
| Whether something is a class or a function | Public API field names and types |
| Which internal helper gets extracted | Persisted enum values and identifiers |
| Adding an adapter you might not need | Per-tenant vs shared-schema tenancy model |
| Log levels, metric names | What is copied at clone time vs resolved live |
| Sync→async for an internal call | Sync→async for a *public* endpoint (you now owe a polling contract) |
| | Anything whose original data is discarded (lossy transforms, dropped columns) |
| | Choosing an external system as a source of truth |

**How to flag it in one line:** name the reversal cost, not the risk. "This one is cheap to change later" / "This one we'd have to migrate every tenant to undo — worth 30 seconds now." That phrasing lets the user spend attention proportionally, which is the whole point.

**The inversion worth knowing:** a one-way door is not a reason to over-design. It is a reason to *keep the option open* — pick the choice that preserves the most future choices, which is usually the simpler and more explicit one. A normalised column can become a blob; a blob is hard to become columns. An enum can gain a value; a boolean cannot. Synchronous can become asynchronous behind the same contract; the reverse breaks clients.

---
