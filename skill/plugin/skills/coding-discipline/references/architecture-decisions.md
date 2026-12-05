# Architecture decision heuristics

Where a thing should live and what shape it should take. Each entry gives the question to ask,
the signals pointing each way, the default under genuine ambiguity, and the cost of being wrong
in each direction — because the two directions are rarely equally expensive.

---

## 1. Storage and state

### 1.1 Database vs memory vs cache vs config file vs constant in code

**Ask: who writes it, how often, and who is allowed to disagree about the value?**

| Where | Signal that this is the right home |
|---|---|
| **Constant in code** | One value for the whole product, changing it is a code review, and a wrong value is a bug not a config error. Rate limits, retry counts, enum members, default page size. |
| **Config file / env** | Differs per deployment (region, environment, vendor account) but not per tenant and not per request. Changing it is a deploy or a restart. |
| **Cache (Redis/in-process)** | Derived from a slower source of truth, correct to lose, correct to be stale for a bounded window. If losing it causes wrong behaviour rather than slow behaviour, it is not a cache — it is a database with no durability. |
| **In-memory process state** | Lives for one request or one run, and a second process must never need to see it. The moment you scale to two instances, in-memory shared state is a bug. |
| **Database** | Someone will query it, audit it, or change it at runtime without a deploy; or it must survive a restart. |

**The recognisable failure, both directions:**
- *Config that should be a constant*: an env var nobody has ever set to anything but the default, that now has to be documented, defaulted, validated, and tested in two states. Cost: a whole matrix of configurations you do not test.
- *Constant that should be config/DB*: a customer-specific value hardcoded, discovered when the second customer arrives. Cost: a deploy per customer.
- *Cache used as a source of truth*: cache eviction produces a business-visible wrong answer, not a slow one. This is the expensive one — test by asking "if I `FLUSHALL` right now, is anything lost besides latency?" If yes, it belongs in the DB.
- *DB used as a cache*: a table that is fully rebuildable from another system and has no queries against it other than "get by key". Fine, but it needs a TTL/refresh story or it becomes stale-forever data that people start trusting.

**Default when ambiguous:** start as a constant in code. Promote to config when a second environment needs a different value. Promote to DB when a non-engineer needs to change it or you need to query across instances of it. Demoting is cheap; promoting is cheap; the expensive move is DB → constant, because you have to deal with the rows that already exist.

### 1.2 New table vs new column vs JSON blob on an existing row

**Ask three questions, in order:**
1. **Cardinality** — can one parent have many of these? If yes, it is a table. A column or a JSON array on the parent that grows unbounded is a table you refused to write.
2. **Query** — will anyone filter, sort, join, or aggregate on this? If yes, it is a column. Databases keep no statistics inside JSON values, so a predicate on a JSON key can be dramatically slower and will get bad plans ([Heap: When To Avoid JSONB](https://www.heap.io/blog/when-to-avoid-jsonb-in-a-postgresql-schema), [EDB: unnecessary json/hstore dynamic columns](https://www.enterprisedb.com/blog/postgresql-anti-patterns-unnecessary-jsonhstore-dynamic-columns)).
3. **Lifecycle** — does it have its own created/updated/deleted timeline, its own permissions, or its own audit trail? If yes, it is a table even if cardinality is 1:1.

**When a JSON column is genuinely the right call:**
- The shape is defined by *someone else* — a vendor's webhook payload, an LLM tool result, a user-defined form. You want the raw thing preserved verbatim even if your parser is wrong.
- The shape is genuinely per-row variable (per-tool config, per-template parameters) and no two rows share a schema, so columns would be a sparse mess.
- It is write-mostly / read-whole: you always load the entire object and never filter on its interior.
- The industry-standard shape is **hybrid**: promote every frequently-queried key to a real column, keep JSON as the catch-all for the variable tail.

**When a JSON column is a schema you are refusing to write** (the recognisable situation):
- You find yourself writing `WHERE json_extract(data, '$.status') = 'active'`. That key wanted to be a column.
- Two different code paths write different key sets into the same JSON column and neither validates. The contract is now enforced by application code that "changes, gets forgotten, and can silently corrupt data."
- You want a foreign key into it. JSON cannot hold referential integrity.
- Multi-megabyte blobs. JSON is for "a flexible part of a record," not a document store.

**Cost of getting it wrong:**
- *Blob when it should be columns*: no integrity, no index, no FK, and the migration out is a backfill over every row plus a dual-write window. This is the expensive direction.
- *Columns when it should be a blob*: a wide sparse table and a migration per new attribute. Annoying, but each fix is a one-line `ALTER TABLE`. This is the cheap direction.
- **So the default under ambiguity is columns.** JSON is the exception you justify, not the default you fall into.

### 1.3 Normalise vs denormalise — when duplicated data is correct

The single question that resolves almost every case: **is this a reference or a snapshot?**

- **Reference**: "which product is this?" — must stay in sync forever. Normalise. An FK.
- **Snapshot**: "what did this cost when they bought it?" — must *not* change when the source changes. Duplicate it. The canonical example is the price on an order line item: the product price may change later, the order price must not ([ndlab: normalization vs denormalization](https://ndlab.blog/posts/schema-design-normalization-denormalization-2026), [Codelit: denormalization patterns](https://codelit.io/blog/database-denormalization-patterns)).

**Duplicated data is correct when:**
- The record is immutable or append-only — logs, events, audit rows, invoices, run history. There are no updates, so there is no consistency risk.
- The business meaning is "as it was at time T" — the customer name printed on a shipped invoice, the policy text a user agreed to, the prompt an agent actually ran with.
- **Template → instance cloning.** This matters enormously for anything that instantiates from a master/template. When a user creates an agent/document/workflow *from a template*, the instance must capture the template's content at clone time, or a later template edit silently rewrites live customer behaviour. Conversely, anything that is *policy* (which tenants may use this template, whether it is deprecated) must stay a live lookup, or you will never be able to change it.

**The honest framing to offer someone who says "that's duplicated data, normalise it":** duplication for the sake of a join is a performance decision and usually premature. Duplication because the value *means something different* at a different time is a correctness decision and is mandatory. They look identical in the schema diagram and are opposites.

**Cost of getting it wrong:**
- *Normalised when it should be a snapshot*: a data-integrity bug that is invisible until someone edits the source, then silently rewrites history. Unrecoverable — the old value is gone. **This is the worst outcome in this whole section and always worth raising.**
- *Denormalised when it should be a reference*: stale copies. Fixable with a backfill, and the drift is at least detectable.

### 1.4 Computed on read vs stored on write

**Store on write when:**
- The inputs are gone or mutable afterwards (see snapshots above). If you cannot recompute the same answer next year, you must store it.
- You need to filter/sort/paginate on it. You cannot index a value that only exists after you have loaded every row.
- The computation is expensive and the read:write ratio is high.
- It is a decision, not a derivation — "we charged them X" is a fact, not a formula.

**Compute on read when:**
- It is a pure function of columns already on the row, and cheap. A stored copy is then a second source of truth that can disagree with the first.
- The rule is likely to change and you want old rows to pick up the new rule.
- You do not yet know if anyone needs to query it.

**The tell that someone is about to store something they should compute:** the proposed column is derivable from two other columns on the same row (`total = qty * price`, `is_expired = now() > expires_at`, `display_name = first || ' ' || last`). Now every writer has to remember to update it, and one that forgets creates a row that contradicts itself.

**The tell in the other direction:** a list endpoint that loads N rows to compute a field the user then sorts by. That field wanted to be stored (or a generated/materialised column).

**Default:** compute on read until you have a query that needs it or a snapshot semantics reason. Store-on-write is a one-way door in miniature: once the column exists, you must backfill it and keep every writer honest forever.

---

## 2. Boundaries and indirection

### 2.1 Ports/adapters — what actually warrants an interface

Cockburn's own framing is that a port typically has **multiple** adapters — real, mock, test harness, batch driver ([alistair.cockburn.us/hexagonal-architecture](https://alistair.cockburn.us/hexagonal-architecture), [AWS Prescriptive Guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/hexagonal-architecture.html)). The pattern was never "wrap every dependency."

**Real triggers for an adapter interface — at least one must be true:**
1. **A second implementation exists today.** Not "might exist." Two email providers, two storage backends, two LLM vendors, in the repo, now.
2. **A test seam you cannot otherwise reach.** The dependency is non-deterministic, costs money, sends real email, or needs network in CI, and the SDK offers no injectable client, no local emulator, and no HTTP-level stub. If you *can* inject a fake at the SDK's own seam or point it at a local container, you do not need your own interface.
3. **A vendor boundary you actually expect to cross**, with evidence — the contract ends, the vendor is being deprecated, compliance requires regional alternatives, pricing forces a migration. "Vendors change eventually" is not evidence.
4. **The vendor's model is hostile to yours** and you want translation, not substitution — that is an anti-corruption layer (§2.4), which is a different and often better justification than swappability.

**The very common mistake:** one interface, one implementation, one call site, methods that are a 1:1 rename of the SDK's methods, and a parameter list that is the SDK's parameter list. That is not decoupling — the vendor's model is still in your types, so the day you actually swap vendors the interface changes too. You paid for indirection and got none of the insulation. The `swap the vendor` argument empirically almost never cashes out ([codewithmukesh: Do you really need it?](https://codewithmukesh.com/blog/repository-pattern-do-you-really-need-it/)).

**Cost of getting it wrong:**
- *Adapter you didn't need*: one extra file and a jump-to-definition that lands on nothing interesting. Trivially deleted. **Cheap.**
- *No adapter when you needed one*: the vendor's types spread across N call sites; adding the second implementation becomes a refactor touching everything. **Expensive, but proportional to N** — and you can introduce the interface at the moment the second implementation appears, extracting it from the shape the first one actually needs. That is strictly better than guessing the shape up front.

**Default:** call the SDK directly. Introduce the port when the second implementation lands, and let the two implementations tell you what the interface is. The exception that inverts this: anything with a *side effect on the outside world in tests* — sending email, charging cards, posting to a customer's system. Put the seam in on day one, because the cost of not having it is a real email to a real customer.

### 2.2 Repository pattern over an ORM

Modern consensus is against it as a default: you still have to deal with transactions, change tracking and query optimisation, so the repository becomes a layer that forwards calls while also blocking the ORM's good parts ([CodeOpinion](https://codeopinion.com/avoiding-the-repository-pattern-with-an-orm/), [Hamid Mosalla](https://hamidmosalla.com/2018/11/25/stop-using-repository-pattern-with-an-orm/)).

**It earns its keep when:**
- It enforces an **invariant that must never be forgotten** — e.g. every query is tenant-scoped. Then the repository is a safety mechanism, not an abstraction.
- Its methods are named in **domain terms** and encapsulate a non-trivial query (`findAgentsDueForRerun()`), not `findById`/`save`.
- Multiple call sites need the exact same multi-step read/write and you want one place to change it.

**It is dead weight when:** every method is `getX`, `insertX`, `updateX`, `deleteX` taking the same arguments the ORM takes, with one caller.

**The better middle ground** (and a good thing to propose when pushing back): keep the ORM in the call site, but extract **named query/command functions** for the queries that are shared or that carry an invariant. You get the encapsulation without the layer.

### 2.3 Service/module boundary vs a plain function

**A plain function is the honest answer when:** it is stateless, it has no lifecycle, its dependencies are its arguments, and there is exactly one of it. Most "services" in most codebases are a class with no fields and one method.

**Introduce a module/boundary when at least one is true:**
- It owns state with a lifetime (a connection pool, a client with auth, a cache).
- It has **more than one entry point that must agree** on invariants — provisioning, deprovisioning and re-provisioning of the same resource belong together because they share the same failure model.
- There is a real ownership boundary — another team, another deployable, another release cadence.
- The set of exported functions is a *contract* someone else codes against.

**The tell that a boundary is wrong:** it exports one function; or callers have to call three of its functions in a fixed order to get a correct result (the order is the real abstraction and it is not encapsulated); or it needs to reach back into the caller's context to do its job.

**Default:** plain function in a file named after the behaviour. Promote to a module when a second entry point appears that shares invariants with the first.

### 2.4 Anti-corruption layers

Translate an external model at the edge when the external model **disagrees with yours in a way you would otherwise be forced to adopt** ([Azure: ACL pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer), [DevIQ](https://deviq.com/domain-driven-design/anti-corruption-layer/)).

**Concrete triggers:**
- The vendor's identifiers, enums, or status values start appearing in your database columns and your UI. Once a vendor's status string is persisted, you are married to their state machine.
- The vendor's optionality is wrong for you — everything nullable, or a field that is semantically required by your domain but optional in theirs.
- The vendor's nouns differ from your nouns (their "Contact" is your "Customer" plus part of your "Account"). Leaking this makes every future conversation ambiguous.
- Different regions/versions of the same vendor return different shapes.

**When you don't need one:** the vendor's model is a near-exact match for yours, the surface is one or two calls, and nothing from it is persisted. A translation layer there just means two sets of types that must be kept in sync.

**Cost of getting it wrong:** letting a vendor model leak is one of the genuinely expensive-to-reverse mistakes, because it reaches the *database* and the *API contract*, not just the code. Both require migrations and client coordination to undo. Raise this one.

---

## 3. Execution and flow

### 3.1 Synchronous vs background job vs cron vs event

Decide on four signals — **latency, failure ownership, retry semantics, and who is waiting.**

| Choose | When |
|---|---|
| **Synchronous** | The caller cannot proceed without the answer; the work is fast (sub-second-ish); and **failure must be the caller's problem** — they need the 4xx/5xx to decide whether to retry or show an error. Validation, auth, reads, small writes. |
| **Background job (queue)** | The work is slow, depends on a flaky external system, or should survive the request dying. The caller gets an id and polls or gets notified ([Azure: Async Request-Reply](https://learn.microsoft.com/en-us/azure/architecture/patterns/asynchronous-request-reply)). |
| **Cron / schedule** | Time is the trigger, not an action. Nobody is waiting. Late is acceptable; missed is recoverable by the next tick. |
| **Event** | Multiple independent consumers care, or the producer must not know who reacts. If there is exactly one consumer and it is you, an event is a queue with extra indirection. |

**The decisive question people skip: "who owns the failure?"** If the answer is "the user, right now, in the UI" it must be synchronous even if it is slow. If the answer is "us, later, from a dashboard" it must be async even if it is fast. A slow synchronous call that silently retries and an async job whose failure nobody ever sees are the two failure modes.

**The hybrid that is usually right:** validate synchronously (so bad input fails fast with a useful error), enqueue the slow part. This is the standard resolution and worth proposing when someone wants a fully-sync 30-second endpoint or a fully-async endpoint with no input validation.

**Cost of getting it wrong:**
- *Sync when it should be async*: timeouts, retries that duplicate work, request-scoped state lost on deploy. Expensive to fix only if the client contract is public (you now owe a polling API).
- *Async when it should be sync*: users see "submitted!" for operations that failed; errors arrive by email or not at all. Cheap to fix in code, **expensive in trust**.

### 3.2 Transaction boundaries

**Rule with no interesting exceptions: no network call inside a transaction.** Not an HTTP call, not a vendor SDK call, not a queue publish, not an email send, not an LLM call. A transaction holds locks; a third-party API can hang for a minute; the combination is a database-wide outage triggered by someone else's downtime.

**Concrete shape to insist on:**
1. Read/validate and resolve every foreign key you will need — **outside** the transaction (bad input then fails fast, before any locks).
2. Open the transaction. Do only local writes.
3. Commit.
4. Then do the network work.

**If the network work must not be lost**, use the transactional outbox: write the intent to an outbox table *in the same transaction* as the business change, and let a separate worker deliver it with retries ([AWS: transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [Milan Jovanović](https://milanjovanovic.tech/blog/implementing-the-outbox-pattern)). Without it, "commit then publish" can commit and fail to publish, and "publish then commit" can publish and fail to commit.

**Other transaction rules worth stating:**
- A transaction should cover **one business decision**, not one request. Two independent decisions in one transaction means one failing rolls back the other for no reason.
- Anything long-running or user-interactive must not be in a transaction. If the boundary spans a user's think-time, it is not a transaction, it is a lock the user is holding.
- **A transaction is not a substitute for idempotency.** It makes a single attempt atomic; it does nothing about the second attempt.

### 3.3 Idempotency

**Which operations require it — the recognisable list:**
- Anything behind a retrying client: queue consumers (almost all queues are at-least-once), webhooks, cron that can overlap, any endpoint a mobile client calls, anything behind a load balancer that retries on timeout.
- Anything with a side effect you cannot undo: money, email, provisioning an external account, posting to a customer's system.
- Anything whose failure mode is a *timeout* rather than a clean error. A timeout means "I don't know if it happened" — and the only safe response to "I don't know" is a safe retry.

**How it is actually implemented (in increasing cost):**
1. **Make the operation naturally idempotent.** `SET status = 'active'` is idempotent; `increment count` is not. Prefer absolute assignment over deltas. Prefer upsert over insert.
2. **A unique constraint on a natural key.** `UNIQUE (parent_id, source_id)` turns the second attempt into a harmless conflict. This is the cheapest durable answer and does not need a new subsystem.
3. **A claim key with a TTL** (e.g. Redis `SET NX EX`). Good for "has this event already been processed" where there is no natural key. Note the TTL is the correctness window — re-delivery after expiry is not caught.
4. **A stored idempotency-key record with the saved response** — Stripe's model: save the status code and body of the first request under the key and replay it for duplicates ([Stripe: designing robust APIs with idempotency](https://stripe.com/blog/idempotency), [docs.stripe.com/api/idempotent_requests](https://docs.stripe.com/api/idempotent_requests), [brandur.org/idempotency-keys](https://brandur.org/idempotency-keys)). Needed when the caller must get the *same answer*, not merely avoid a duplicate side effect.

**How to recognise an operation that will be retried:** it is behind a queue, a webhook, a cron, or a network boundary. That is the whole list, and it covers most of what a backend does. If a new handler is being written for any of those four and nobody has said the word idempotent, that is a design objection worth raising.

### 3.4 Failure and partial-failure design

**The question to force: "step 3 of 5 fails — what is true about the world?"** A good design has an answer that is one of:

1. **Atomic** — all local writes, one transaction, nothing happened. Only available when every step is in your own database.
2. **Idempotent-resumable** — every step is safely repeatable, so the whole chain can be retried from the top and previously-completed steps no-op. This is the right target for provisioning chains that span systems. It requires an *anchor*: a durable record that says how far you got.
3. **Compensated (saga)** — each completed step has an undo, executed in reverse. Expensive to write and the compensations themselves can fail; only worth it when leaving the partial state is genuinely unacceptable.
4. **Best-effort with a visible remainder** — the primary effect lands, the secondary effects are attempted, and failures are recorded somewhere a human will look. Legitimate and often correct — but only if there is a real "somewhere a human will look."

**The design smells:**
- No step identifier in the error. If the failure just says "provisioning failed", nobody can tell whether the external user was created. Every multi-step chain should report *which step*.
- Best-effort cleanup that nobody monitors, i.e. a leak with extra steps.
- A "critical path" that includes an optional enrichment. A nice-to-have lookup that throws will fail the whole operation. Optional steps must be explicitly non-throwing.
- Ordering that maximises damage: do the reversible local work first and the irreversible external work last, so a failure leaves the least mess.

---

## 4. Multi-tenancy (weighted heavily)

### 4.1 Per-tenant database vs shared schema with a tenant column

| | Per-tenant DB | Shared schema + `tenant_id` |
|---|---|---|
| **Leakage risk** | Structural. A missing filter cannot cross tenants. | Every query is a potential leak. One forgotten `WHERE tenant_id = ?` is a cross-tenant data breach. |
| **Migrations** | N executions, partial failure is normal, "what version is tenant 4179 on?" becomes a real question. Needs an orchestrator and a per-tenant version ledger. | One execution. But it must be online/non-blocking, because it locks the table for everyone at once. |
| **Backfills** | N independent jobs; can be staged tenant by tenant; a bad backfill hits one tenant. | One job over a table containing every tenant; a bad backfill hits everyone. Must be chunked. |
| **Noisy neighbour** | Isolated. | Shared; one tenant's 10M rows degrade everyone's queries. |
| **Cross-tenant queries** (admin, analytics, "how many companies use X") | Painful — fan-out or a separate warehouse. | Trivial — it's one `GROUP BY`. |
| **Per-tenant customisation / drift** | Possible, and therefore inevitable. Schema drift across tenants is the dominant long-term cost. | Impossible, which is a feature. |
| **Cost at small tenant sizes** | Poor — connection pools, backups and idle capacity per tenant. | Good. |
| **Onboarding a tenant** | A provisioning operation that can fail. | An `INSERT`. |

**Default when genuinely ambiguous: shared schema with a tenant column, plus a single enforced choke point for the filter.** Per-tenant databases are justified by *compliance/residency requirements* or *very large, very few tenants* — not by a general wish for isolation.

**The thing that makes shared-schema safe, and the only thing:** the tenant filter must not be something a developer remembers. It has to be a helper every query is required to use, a base query object, or row-level security. A convention that relies on discipline will fail exactly once and that once is a breach. **If someone proposes a new tenant-scoped table and the scoping is "we'll remember to filter", that is a security objection, not a style objection — raise it.**

**The hybrid that bites:** a shared database that *also* has per-tenant "master/template" rows and per-tenant copies. Then you have both failure modes — a forgotten tenant filter leaks, and the master/copy split drifts.

### 4.2 Applying schema changes and backfills across many tenants

Applies to per-tenant databases; the discipline is also useful for staged shared-schema rollouts.

1. **Migrations must be idempotent and re-runnable.** A run across N databases will partially fail; the recovery must be "run it again", not "figure out which ones".
2. **Every tenant database carries its own migration version row.** Without it there is no answer to "which tenants are behind".
3. **Expand → migrate → contract, always.** Add the new column nullable, deploy code that writes both and reads the old, backfill, switch reads, then drop. Never `ALTER` in a way that requires the deploy and the migration to land simultaneously across N databases — they will not.
4. **Backfills are jobs, not migrations.** Chunked, resumable, rate-limited, with progress recorded per tenant. A backfill inside a migration script is a migration that times out on your biggest tenant and leaves the fleet half-done.
5. **Roll out in waves** — internal tenants, then small, then large — and keep the code tolerant of both schema versions for the whole window. That tolerance window is the real cost of per-tenant databases, and it is the thing people underestimate.
6. **Drift detection is mandatory**, not optional: a periodic job that diffs each tenant's actual schema against the expected one. Without it, drift is discovered by a production error.

**The recognisable objection:** someone proposes a migration that is `ALTER TABLE ... NOT NULL` with a default backfill, in a fleet with per-tenant databases, in one step. That is a long lock on the largest tenant plus an all-or-nothing deploy coupling. The alternative is the three-phase version, and it is worth one comment.

### 4.3 Template/master → tenant clone patterns

This is where most multi-tenant systems accumulate their worst bugs. The governing question for **every field**: *copy at clone time, or resolve live?*

**Copy at clone time when:**
- The tenant is allowed to edit it. A field the tenant can change must be theirs, or their edit fights the master.
- It defines behaviour the tenant is now depending on. Changing the master must not silently change a running tenant instance.
- It is a point-in-time fact (see §1.3).

**Resolve live when:**
- It is *policy* — availability, entitlement, deprecation, allowlists. If you copy policy, you can never revoke it.
- It is *infrastructure* — endpoints, keys, region, model names.
- It is large and shared and read-only — copying it multiplies storage for no benefit. Point at the shared object and copy-on-write only when the tenant edits.

**How drift happens (all four of these, in order of frequency):**
1. The master is edited after clones exist. No mechanism propagates it. Clones are now permanently on the old version and nobody knows which.
2. A **new** master item is added. Existing tenants never receive it, because cloning only happened at onboarding.
3. The tenant edits their clone, so the clone can no longer be safely refreshed from the master.
4. The clone's schema changes but the master's does not, or vice versa — the two tables were supposed to be parallel and slowly stopped being.

**How systems keep clones refreshable — the patterns that work:**
- **Record the lineage.** Every clone stores `cloned_from_master_id` and, ideally, `cloned_from_version`. Without lineage there is no refresh, no diff, and no way to answer "which tenants have the old copy?"
- **Make the clone operation idempotent and re-runnable**, keyed on `(tenant, master_id)`. Then "seed missing items" can run repeatedly and safely — which turns problem (2) into a no-op, because a tenant self-heals to the current catalog on the next run.
- **Track "modified since clone"** (a dirty flag or a hash of the cloned fields). Unmodified clones can be refreshed automatically; modified ones need a human. Without this you must treat every clone as modified.
- **Version the master** and let clones opt in. This is the full-fidelity answer and the most expensive.

**The cheap trigger for the re-seed** (worth knowing because it is a genuinely good trade): running the idempotent "clone anything missing" on a read path — a list endpoint — rather than gating it behind an onboarding flag. It costs a query per request and it means a tenant can never be permanently missing a catalog item. The objection to it is real (a read path that writes, and a hot-path cost that grows with catalog size), so it is a legitimate thing to flag — but it is a considered trade, not an accident.

**Cost of getting the copy/resolve split wrong:**
- *Copied something that should be live*: you cannot revoke, deprecate, or fix it centrally. Every correction becomes an N-tenant backfill. **Expensive and permanent-feeling.**
- *Resolved something that should be copied*: editing the master silently changes live tenant behaviour, possibly mid-run, with no audit trail. **This is the data-integrity one.** It is also the one that gets discovered in production by a customer.

---
