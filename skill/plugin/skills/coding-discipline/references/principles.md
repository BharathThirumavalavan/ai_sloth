# Principles — and where each one stops applying

Read when deciding whether to extract, abstract, split, or leave code alone. Every entry names
the failure it prevents, how it is *actually* violated in practice, and the point at which
applying it makes things worse. The "when it does NOT apply" clause is load-bearing.

---

## 1. DRY — Don't Repeat Yourself

**One line.** Every piece of *knowledge* has one authoritative representation; the original
formulation (Hunt & Thomas) is about knowledge, not about character sequences.

**Failure it prevents.** A rule changes, you update three of the five places that encode it,
and the system now holds two contradictory beliefs at once. The classic form is a validation
rule, a status enum, or a URL shape that drifts.

**How it is actually violated.** Not by pasting a block. By *encoding the same decision twice
in different syntax*: a Zod schema that lists allowed statuses and a `switch` elsewhere that
lists them again; a DB column default and a TypeScript default on the same field; a regex in
the backend and a lookalike regex in the frontend. These never look like duplication in a diff.

**When it does NOT apply.** When the two copies are *coincidentally* identical — same shape
today, different reasons to change tomorrow. Merging those freezes a coincidence into the
architecture ([javil.substack.com](https://javil.substack.com/p/the-gravity-of-coupling-why-wet-and)).
Also does not apply across a deliberate boundary: API request types and DB row types *should*
diverge; sharing them couples the wire format to the schema.

**Sources.** [Don't repeat yourself (Wikipedia)](https://en.wikipedia.org/wiki/Don't_repeat_yourself)

---

## 2. The counter-pressure: WET / rule of three / the wrong abstraction

**One line.** "Duplication is far cheaper than the wrong abstraction" — Sandi Metz, RailsConf
2014 ([sandimetz.com](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction)).

**The mechanism Metz describes, verbatim in structure:**
1. Programmer A sees duplication.
2. A extracts it and gives it a name.
3. A replaces the duplication with the new abstraction.
4. Time passes.
5. A new requirement appears for which the current abstraction is *almost* perfect.
6. Programmer B is tasked with it — feels honour-bound to keep the abstraction, so adds a
   parameter and a conditional.
7. Another requirement arrives. Another parameter. Another conditional.
8. The abstraction is now "a condition-laden procedure which interleaves a number of vaguely
   associated ideas."

**Failure it prevents.** Helper functions that take `opts: { mode, skipX, legacy, asAdmin }`
and whose body is a decision tree. Every caller pays the cost of every other caller's needs.

**How it is actually violated by an AI agent specifically.** The agent is *very good* at
spotting surface similarity and is rewarded for producing a tidy diff. So it: (a) extracts on
the second occurrence, and (b) when the extraction doesn't quite fit the third caller, adds a
boolean flag rather than backing out. Boolean-flag parameters on a shared helper are the single
most reliable signature of this failure.

**The remedy Metz prescribes** (use this, it is concrete): re-inline the abstraction back into
every caller; in each caller use the arguments it was passing to delete the branches it never
took; *then* look again for the real abstraction. "When the abstraction is wrong, the fastest
way forward is back."

**Rule of three.** Two occurrences → leave them. Three → consider extracting. Popularised by
Fowler, attributed to Don Roberts
([Wikipedia](https://en.wikipedia.org/wiki/Rule_of_three_(computer_programming)),
[understandlegacycode.com](https://understandlegacycode.com/blog/refactoring-rule-of-three/)).
Kent C. Dodds' AHA ("Avoid Hasty Abstractions") is the same idea stated as a preference:
optimise for change, prefer duplication until the axis of variation is known.

**When the rule of three does NOT apply — extract at two, or even at one:**
- The duplication is a *security or tenancy* decision (a company-scope filter, an auth check).
  Two copies is already one too many; a missed copy is a data leak.
- The duplication is a *protocol constant* (queue name, event name, header name, status enum).
- The two copies are already known to be the same knowledge, not similar-looking code.

---

## 3. YAGNI

**One line.** Build what the current requirement needs; not the generalised version you can
foresee.

**Failure it prevents.** Carrying the maintenance and comprehension cost of code that never
gets a second caller, and of abstractions shaped for an imagined future rather than the real one.

**How it is actually violated.** The tells, in rough order of frequency for a model: adding a
config/options object to a function that has one caller; adding an `id?: string` "for later";
writing a generic `<T>` version of a function used at exactly one concrete type; adding a
plugin/registry indirection for two hardcoded cases; writing a `BaseX` class for one `X`.
Also: writing tests for hypothetical inputs the code never receives, which then pin behaviour
nobody asked for.

**When it does NOT apply.** YAGNI is about *speculative features*, not about *one-way doors*.
Decisions that are expensive to reverse later — public API shape, DB column semantics, on-disk
or on-wire formats, whether an operation is idempotent — deserve the forward-looking version
now, because "add it later" is not cheap for them. Also does not apply to error handling and
observability: those are not speculative, they are load-bearing on day one.

---

## 4. KISS

**One line.** Prefer the least clever mechanism that satisfies the requirement.

**How it is actually violated.** Not by long functions. By *unnecessary indirection*: a factory
producing one product; an event emitter where a direct call would do; a state machine for three
states; recursive generic types where a union of four literals would be clearer; a `Proxy` or
decorator to do what an explicit wrapper does. Complexity that is hard to *read* rather than
hard to write is the expensive kind.

**When it does NOT apply.** When the simple version is simple only for the author. A dense but
*standard* construct (a discriminated union + exhaustive `switch`) beats a "simpler" bag of
optional fields, because the compiler can check the first and not the second. Simplicity is a
property of the reader's model, not the token count.

---

## 5. SOLID, restricted to what matters in TypeScript

TS is not Java; three of the five letters mostly dissolve into "use unions and functions".
What survives:

**SRP — one reason to change.** The usable test is not "does this do one thing" (unanswerable)
but **"who would file the bug that forces this file to change?"** If two different stakeholders
(the API consumer and the DB owner) can each force a change to the same function, it has two
responsibilities. This is the test that catches route handlers that also shape DTOs, and DTO
shapers that also do tenancy filtering.

*When it does NOT apply:* splitting until every file has one exported function produces class
(or module) proliferation and a call graph nobody can hold in their head. Over-applied SRP is a
named failure mode ([strapi.io](https://strapi.io/blog/solid-design-principles-javascript-typescript-guide)).
Cohesion beats granularity: code that changes together should live together.

**DIP — depend on abstractions, not concretions.** In TS this almost never means an `interface`
+ DI container. It means: a function takes the *data or the narrow port* it needs, not the
ambient client. `function send(mail: Mailer, ...)` is testable; `import { resend } from '...'`
inside the body is not. The practical form is **parameterise the boundary, import the pure stuff.**

*When it does NOT apply:* inverting a dependency you will never substitute buys nothing and
costs a layer. A module-level singleton for a genuinely process-wide resource (a DB pool, a
logger) is correct; do not inject it through twelve call frames to satisfy the letter of DIP.

**OCP / LSP / ISP in TS.** OCP in practice = discriminated unions + exhaustive switch, so
adding a variant produces a compile error at every site that must handle it. LSP in practice =
don't widen a union member's contract so an existing consumer's assumption breaks. ISP in
practice = accept the narrowest structural type (`{ id: number }`, not the whole row) so callers
aren't forced to construct irrelevant fields.

---

## 6. Separation of concerns

**One line.** Each layer knows only its own vocabulary: transport, domain, persistence.

**How it is actually violated.** The recognisable version is a *vocabulary leak across a
boundary*: HTTP status codes computed inside a DB helper; SQL fragments assembled inside a
React component's hook; `res` passed into a domain function so it can write the response;
a DB row object returned straight to the client (which also leaks internal ids — see Half 2).

**When it does NOT apply.** A thin CRUD endpoint does not need a service layer and a repository
layer to reach one table. Layers you add "for separation" but always change together are not
separation, they are ceremony. Add a layer when two concerns have *demonstrated* different rates
of change.

---

## 7. Principle of least astonishment (POLA)

**One line.** A construct should behave the way its name and its neighbours imply
([Wikipedia](https://en.wikipedia.org/wiki/Principle_of_least_astonishment)).

**For an agent working in someone else's repo this is the highest-value principle**, because
the "expectation" is set by the *surrounding code*, not by general good taste.

**How it is actually violated.**
- A `get*` / `find*` function that also writes (creates a row, mutates a cache, sends an event).
- A function that returns `null` in a file where every sibling throws, or throws where every
  sibling returns a result object.
- Introducing a new naming convention (`camelCase` API keys in a `snake_case` payload;
  `Service` suffix in a repo that uses bare verbs).
- A "small improvement" that changes an existing function's return shape.
- Silently swallowing an error in a codebase that logs-and-rethrows everywhere else.

**Operational rule:** before writing a new file, read two existing files of the same kind and
copy their *shape* — import order, error idiom, naming, export style, comment density. Local
consistency beats global best practice. If you deviate, say so out loud in the response.

**When it does NOT apply.** When the surrounding convention is actively wrong (a security bug,
a swallowed error). Then match the convention's *style* but not its defect, and flag the
divergence explicitly rather than silently fixing the neighbours too.

---

## 8. Fail fast

**One line.** Detect a bad state at the point it becomes detectable, and stop with a message
that names the input ([deviq.com](https://deviq.com/principles/fail-fast/)).

**How it is actually violated.** The named anti-pattern: "returning 0 when a value is None,
swallowing a connection error and returning an empty result, catching Exception and logging a
warning" — these "move the failure from the origin to a distant consequence, where it will be
much harder to diagnose"
([Python in Plain English](https://python.plainenglish.io/fail-fast-the-defensive-programming-principle-youre-applying-backwards-a0cb2d55fd75)).
In TS specifically: `catch {}`; `?? []` on a fetch result; `as any` to get past a type error;
`?.` chains that turn a missing required object into `undefined` three frames downstream.

**Note the tension with POLA** — they answer different questions. Fail fast governs the error
path; least astonishment governs the normal path
([principles-wiki.net](http://principles-wiki.net/principles:principle_of_least_surprise)).

**When it does NOT apply.** At a *trust boundary you don't control* and at the top of a
long-running loop: a webhook handler, a queue consumer, a batch job. There, one poison record
must not kill the process — catch, log with enough context to reproduce, and continue or
dead-letter. Also: optional side-features (analytics, a non-critical notification) should
degrade, not abort the primary operation. The rule is *fail fast on programmer error and on
violated invariants; degrade on foreign input and on optional effects.*

---

## 9. Composition over inheritance

**One line.** Assemble behaviour from small independent pieces rather than inheriting it.

**How it is actually violated in a TS codebase.** Rarely via `class extends` these days. The
modern equivalents are: a "base" options object that every variant spreads and then overrides;
a generic wrapper function that grows `mode` flags; React HOC stacks; a mega-hook that every
component calls and then ignores 80% of.

**When it does NOT apply.** A framework that *requires* a base class or a shared error
hierarchy (`class NotFoundError extends Error`) is a legitimate, valuable inheritance use — the
`instanceof` check at the boundary is exactly the point. Don't rewrite it into a discriminated
union for purity.

---

## 10. Boy-scout rule vs. scope creep

**One line.** Leave the code cleaner than you found it — but a change that does two things is
no longer reviewable as one thing.

**The tension, sourced.** Mixing a feature with refactoring makes the diff harder to parse and
makes it harder for a reviewer to tell what actually changed; the change stops being atomic and
risks "unbounded growth which may delay primary goal delivery"
([dev.to](https://dev.to/anton9/boy-scout-rule-and-its-limitations-5404),
[erangoldin.medium.com](https://erangoldin.medium.com/balancing-the-boy-scout-rule-with-the-do-one-thing-rule-41fffa466cec)).

**The workable boundary (adopt this verbatim):**
- **In scope:** lines you were already editing. Fix a typo in a comment you touched, align a
  name inside the function you rewrote, delete a variable you just orphaned.
- **Out of scope:** anything in a file you didn't otherwise need to open; renaming across call
  sites; reformatting; "while I was here" extractions; upgrading an idiom repo-wide.
- **When you see something out of scope:** report it in the response ("noticed X at
  `file.ts:120`, did not touch it"), don't fix it.

**The AI-specific failure.** A model asked to fix one bug returns a 400-line diff that also
renames three things and reorganises imports. The correct behaviour is to produce the small
diff and *list* the rest. A reviewer who cannot tell the fix from the tidy-up will either
rubber-stamp or reject everything.

**When the rule DOES apply aggressively.** When the mess is the direct cause of the bug you
were asked to fix — you cannot fix a duplicated-invariant bug without consolidating the
invariant. Then the refactor *is* the task; say so.

---

---

## Sources (Half 1)

- [The Wrong Abstraction — Sandi Metz](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction)
- [Rule of three (computer programming) — Wikipedia](https://en.wikipedia.org/wiki/Rule_of_three_(computer_programming))
- [Don't make Clean Code harder to maintain, use the Rule of Three — understandlegacycode.com](https://understandlegacycode.com/blog/refactoring-rule-of-three/)
- [Don't repeat yourself — Wikipedia](https://en.wikipedia.org/wiki/Don't_repeat_yourself)
- [The Gravity of Coupling: Why WET and "Ugly" Code Beat Premature DRY](https://javil.substack.com/p/the-gravity-of-coupling-why-wet-and)
- [Characterization test — Wikipedia](https://en.wikipedia.org/wiki/Characterization_test)
- [Characterization Tests — DaedTech](https://daedtech.com/characterization-tests/)
- [The key points of Working Effectively with Legacy Code — understandlegacycode.com](https://understandlegacycode.com/blog/key-points-of-working-effectively-with-legacy-code/)
- [Dive into an unfamiliar codebase from its edges — understandlegacycode.com](https://understandlegacycode.com/blog/dive-into-an-unfamiliar-codebase-from-its-edges/)
- [Understanding Your Codebase — Cursor Learn](https://cursor.com/learn/understanding-your-codebase)
- [Changing TypeScript library functions while keeping backwards compatibility — Michael's Coding Spot](https://michaelscodingspot.com/typescript-api-change/)
- [API Breaking Changes — microsoft/TypeScript Wiki](https://github.com/microsoft/TypeScript/wiki/API-Breaking-Changes)
- [Your "Backward-Compatible" API Change Can Still Break Every Strict Client — daily.dev](https://daily.dev/posts/your-backward-compatible-api-change-can-still-break-every-strict-client-b3shc1xc3)
- [References from dynamic imports not recognized — microsoft/TypeScript#61366](https://github.com/microsoft/TypeScript/issues/61366)
- [Refactoring barrel files with codemods — Matteo Mazzarolo](https://mmazzarolo.com/blog/2024-11-10-removing-barrel-file-references-with-a-codemod/)
- [Fail Fast — DevIQ](https://deviq.com/principles/fail-fast/)
- [Defensive Programming — DevIQ](https://deviq.com/practices/defensive-programming/)
- [Fail Fast: The Defensive Programming Principle You're Applying Backwards](https://python.plainenglish.io/fail-fast-the-defensive-programming-principle-youre-applying-backwards-a0cb2d55fd75)
- [Principle of least astonishment — Wikipedia](https://en.wikipedia.org/wiki/Principle_of_least_astonishment)
- [Principle Of Least Surprise — principles-wiki.net](http://principles-wiki.net/principles:principle_of_least_surprise)
- [SOLID Design Principles Guide for JavaScript and TypeScript — Strapi](https://strapi.io/blog/solid-design-principles-javascript-typescript-guide)
- [Applying SOLID principles to your TypeScript code — wanago.io](http://wanago.io/2020/02/03/applying-solid-principles-to-your-typescript-code/)
- [Boy Scout Rule and its limitations — dev.to/anton9](https://dev.to/anton9/boy-scout-rule-and-its-limitations-5404)
- [Balancing the boy scout rule with the "do one thing" rule — Eran Goldin](https://erangoldin.medium.com/balancing-the-boy-scout-rule-with-the-do-one-thing-rule-41fffa466cec)
- [The boy scout rule and git in practice — Schneide Blog](https://schneide.blog/2022/01/13/the-boy-scout-rule-and-git-in-practice/)
