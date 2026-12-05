# Reuse, regression prevention, and blast radius

The three disciplines that keep a change from breaking working code. Read before touching
anything with more than a couple of callers.

---

## 11. DEEP DIVE 1 — Reuse before writing

The user's first priority. The question is: *how do you reliably find the function that already
exists, in a codebase you didn't write?*

### The failure this prevents
The most-cited AI coding failure mode: "the agent might create a new utility function when one
already exists, or use a different pattern than the rest of your codebase"
([cursor.com/learn](https://cursor.com/learn/understanding-your-codebase)). The cost is not the
wasted lines — it is that the codebase now has two implementations of one rule, and the next bug
fix will only reach one of them. Every unnecessary new helper is a future DRY violation with a
delayed fuse.

### Search strategies that actually work, in priority order

1. **Search by the domain noun, not by your function name.** You are about to write
   `formatRunDate`. Grepping `formatRunDate` finds nothing; that proves nothing. Grep the *noun*
   (`run`, `Date`, `iso`, `Datetime`) and the *output shape* (`toISOString`, `T00:00`, `Z'`).
   Existing code is named in the vocabulary of the person who wrote it, not yours.
2. **Search for the literal, not the concept.** Constants, magic strings, error messages,
   header names, regex fragments, SQL column names, status literals. A string literal is the
   highest-signal search term in any codebase because it can't be renamed by refactoring tools
   without being noticed.
3. **Search the call sites of the thing you need to interact with.** If you need to write to
   table `X`, grep `X` and read what the three existing writers do. This finds the helper *and*
   the convention at once. This is the "dive in from the edges" technique
   ([understandlegacycode.com](https://understandlegacycode.com/blog/dive-into-an-unfamiliar-codebase-from-its-edges/)).
4. **Read the directory, don't just grep it.** `ls src/lib/` costs one call and reveals helpers
   whose names you'd never have guessed. Do this once per unfamiliar area; it has the best
   ratio of information to tokens of any search you can run.
5. **Read the tests.** `tests/` is a name index of every behaviour someone thought worth pinning.
   A test file named for a concept proves a module for that concept exists.
6. **Check the barrel / index file** of the nearest package or folder — it is the curated list
   of what the area intends to expose.
7. **Check git log for the feature name.** `git log --oneline --grep=<noun>` finds the commit
   that added the thing, and its diff names the file.

### Near-match vs. false friend — the actual discriminator

Extend an existing function when:
- It already has **≥2 callers with different needs** — it is a proven abstraction, its shape has
  survived contact with reality.
- Your case differs only in **data**, not in **decisions**: same control flow, different value.
- The change you'd make is **purely additive** and every existing caller is untouched (see §12).
- Its **name would still be honest** afterwards. If you must rename it to describe what it now
  does, you are not extending it, you are replacing it.

Write a new one when *any* of these are true — these are the false-friend signals:
- You would need to add a **boolean or mode parameter**. This is the Metz mechanism starting.
  A flag parameter means the function now does two things and every caller must know which.
- The two uses share a **shape but not a reason to change** (coincidental duplication). Ask:
  "if requirement A changes, does B have to change too?" If no — keep them separate.
- The existing function lives in a **different layer** (you're in a route, it's a DB helper that
  happens to format a string) — reusing it couples your layer to theirs.
- It is **generic-looking but has exactly one caller**. That is not an abstraction, it is one
  person's helper. Reusing it promotes a private function to a shared contract without anyone
  deciding to.
- Reusing it forces you to **construct a fake argument** (`{ user: {} as AuthRequest }`,
  `undefined as any`) to satisfy a parameter you don't have. That is the type system telling
  you the fit is wrong.
- It is in **another package** across a deliberate boundary (backend helper → frontend). Copy
  the six lines; do not create a cross-package dependency to save them.

### The rule to encode
Before writing any function longer than ~5 lines: run at least **two** searches (one by domain
noun, one by a literal or an output artefact), and **list the directory** of the most plausible
home. If those three turn up nothing, write it — and say in the response what you searched for,
so a human can correct you cheaply.

---

## 12. DEEP DIVE 2 — Regression prevention

The user's second priority. "Not breaking working code," made concrete.

### Step 1 — Characterise before you change
A **characterization test** "does not check whether the code is correct. It pins what the code
actually does right now" (Michael Feathers, *Working Effectively with Legacy Code*;
[Wikipedia](https://en.wikipedia.org/wiki/Characterization_test),
[daedtech.com](https://daedtech.com/characterization-tests/)).

Concretely, before modifying an existing function:
1. Find its existing tests. If there are none for the path you're changing, **write one that
   asserts today's behaviour — including behaviour you think is wrong** — and see it pass.
2. If a test is impractical, characterise by reading and *writing down* the observable contract:
   what it returns for the normal input, what it returns/throws for empty/null/missing, what it
   writes (DB, log, network), and what it does on error.
3. Only then change. The pinned test is what tells you whether your change was
   behaviour-preserving. Without it you are asserting, not knowing.

Feathers' related tools, worth naming: **seams** (a place you can substitute a dependency
without editing the code under test — in TS, a parameter, a module boundary, or an injected
client), **sprout** (write the new behaviour as a *new* function and call it from the old one,
leaving the old body untouched), and **wrap** (rename the old function, write a new one with the
old name that calls it plus your addition). Sprout and wrap are how you add behaviour to code
you're afraid of, and they are the default move when the existing function has no tests.

### Step 2 — Know which kind of change you are making

| | Additive | Mutative |
|---|---|---|
| What | new function, new file, new optional field, new union member, new route | changed signature, changed return shape, changed default, changed control flow, changed error type |
| Existing callers | unaffected by construction | each one is a hypothesis to verify |
| Test burden | test the new thing | test the new thing **and** re-verify every caller |
| Review framing | "does the new code work?" | "does the old code still work?" |

The discipline is: **prefer a shape that makes the change additive**, and when it cannot be
additive, say so explicitly and do the caller audit (§13). Most "I need to change this shared
function" instincts can be converted into an additive change with five minutes of thought.

### Step 3 — Backward-compatible extension patterns in TypeScript

- **Optional parameter with a default** — `function f(a: A, b: B = DEFAULT)`. Safe *only* if
  `DEFAULT` reproduces the previous behaviour exactly. TS requires optional params last, which
  constrains the shape
  ([michaelscodingspot.com](https://michaelscodingspot.com/typescript-api-change/)).
- **Options object** — `function f(a: A, opts: { b?: B } = {})`. Better than a third positional
  param once you have two optional knobs; avoids the "pass `undefined` to reach the next arg"
  smell. Careful: this is also the vehicle by which the wrong abstraction accumulates flags.
- **Widening a parameter type** (`string` → `string | number`) is backward compatible for
  *callers*; **widening a return type is not** — every consumer of the return value must now
  narrow. Narrowing a parameter type breaks callers; narrowing a return type is safe.
- **Adding a member to a discriminated union** is safe for producers and breaks consumers *only
  if* they exhaustively switch — which is exactly what you want, because the compiler then
  points at every site that must decide. Make your unions exhaustive (`default: assertNever(x)`)
  so this protection exists.
- **Adding an optional property to an interface** is compile-safe but *not* behaviour-safe:
  code doing `Object.keys()`, spreading into a payload, snapshot-testing, or serialising the
  object will observe the new key. An added response field is "backward compatible" only if no
  consumer rejects unknown properties — strict schema deserialisation, exhaustive enum switches
  and webhook routers that 500 on unknown types are the documented failure points
  ([daily.dev](https://daily.dev/posts/your-backward-compatible-api-change-can-still-break-every-strict-client-b3shc1xc3)).
- **Overloads** — add a new overload signature above the existing ones, keep the implementation
  signature permissive. Good for genuinely different call shapes. Note TS has no real
  overloading (one implementation), so the body still needs a branch — which means overloads
  can hide the same flag-parameter problem behind nicer types.
- **Deprecate rather than delete** — keep the old export as a thin wrapper marked
  `@deprecated`, migrate callers in a separate change. Two small diffs beat one large one.

### Step 4 — Is my change behaviour-preserving? A checklist that actually catches things

For the function you changed, answer each explicitly:
1. **Same return value for every input the old code accepted?** Including `[]`, `''`, `0`,
   `null`, `undefined`, and the empty-result case.
2. **Same *shape*?** Added keys, changed key order in a serialised payload, `null` → `undefined`,
   `Date` → string, array → readonly array. Key order matters for snapshot tests and for
   anything hashed.
3. **Same errors?** Same exception type, same message where a caller matches on it, same
   HTTP status, thrown at the same point relative to side effects.
4. **Same side effects, same order?** Writes, logs, events, cache invalidation. A reordering
   that looks harmless breaks anything that depends on the DB write landing before the event.
5. **Same performance class?** A loop that became a per-item `await` inside a request handler is
   a regression even though every test passes.
6. **Same behaviour under concurrency / repeat?** Did an idempotent operation become
   non-idempotent (a new `INSERT` without the uniqueness guard)?
7. **Same defaults?** A changed default is a silent behaviour change for every caller that
   relied on it — and the type checker is completely blind to it.

---

## 13. DEEP DIVE 3 — Blast radius on shared code

The user's rule: **touch a common function → check regression in ALL directions, 100% of the
time.** Here is what doing that properly means.

### 13.1 Why TypeScript's confidence is misleading

`tsc` passing after you edit a shared function proves less than it feels like it proves.

**What `tsc` reliably catches:** removing a required parameter; narrowing a parameter type;
removing a property from a return type; changing a return type to something incompatible;
adding a required parameter; renaming an export.

**What `tsc` silently misses — the list to actually worry about:**
- **Adding an optional parameter.** Zero errors, by design. Every caller compiles; behaviour may
  change for all of them if the default isn't the old behaviour.
- **Changing a default value.** Invisible to the type system. This is the highest-risk,
  lowest-visibility edit that exists.
- **Same signature, different runtime behaviour.** Reordering side effects, adding a write,
  changing a sort, changing rounding, adding a cache, changing a retry count. `tsc` has nothing
  to say.
- **Widening a return type** (`User` → `User | null`) *is* caught; but widening a type
  *inside* a structure the caller spreads and re-emits often is not, and widening to `any`
  destroys checking downstream silently.
- **`any` at any point in the chain.** A single `db: any` parameter or `catch (err: any)` makes
  everything downstream unchecked. Repos with many `any`s have a type checker that is
  structurally unable to find your regressions (see Half 2 §22 for the counts here).
- **Type assertions** (`as X`, `as unknown as X`, non-null `!`). Each one is a place where a
  changed type produces no error and a runtime failure instead.
- **Structural typing surprises.** TS matches shapes, not names. Adding a field to type A can
  make it accidentally assignable where type B was expected, silencing an error that used to
  protect you. Excess-property checking only fires on object *literals*, not on variables.
- **Runtime-validated boundaries.** Anything that crosses Zod/JSON/HTTP/DB is typed by
  assertion, not by proof. A DB row typed as `any` and a request body typed from a Zod schema
  are only as correct as the schema — change the schema and `tsc` will confirm nothing about the
  data actually arriving.
- **Anything reached dynamically.** Registry lookups by string key, `await import()`,
  `Record<string, Fn>` dispatch tables, string-keyed route tables. The compiler cannot connect
  the key to the implementation.
- **Test files excluded from the build.** If `tsconfig` excludes `tests/`, `tsc` does not check
  your tests at all — they only fail when run.

### 13.2 A genuine call-site audit vs. a lazy grep

**The lazy version** (do not accept this as done): `grep -r "myFunction" src/` , eyeball the
list, conclude "3 call sites, all fine."

**Why it's insufficient:**
- Misses **renamed imports**: `import { f as g }` — the call site says `g(`.
- Misses **re-exports through barrels**: `export * from './x'` means callers import from
  `'../lib'`, and the function name may appear nowhere near the module path you searched. TS's
  own "find references" also has gaps —
  **references from dynamic imports are not recognised** by find-all-references
  ([microsoft/TypeScript#61366](https://github.com/microsoft/TypeScript/issues/61366)).
- Misses **dynamic dispatch**: the function is a value in a `Record<string, Fn>` and is called
  as `registry[slug](args)`.
- Misses **indirect callers**: you found the 3 direct callers, but the real question is who
  depends on the *behaviour*, which includes the callers of those callers.
- Misses **non-code consumers**: tests, seed scripts, migration scripts, docs/examples, Postman
  collections, the frontend that consumes the endpoint this function feeds.
- Misses **call sites in other packages** of the monorepo, and in `scripts/`.

**The genuine audit — a repeatable procedure:**
1. **Grep the symbol across the whole repo, not just `src/`** — include `tests/`, `scripts/`,
   the other package, and non-TS files (`.json`, `.md`, `.http`).
2. **Grep the module path too**, in both specifier forms the repo uses (`'../lib/x.js'` and
   `'./x.js'`), to catch renamed imports and namespace imports (`import * as x`).
3. **Check for barrel re-export**: does any `index.ts` re-export this module? If yes, grep the
   barrel's path as well. Re-exports are transitive — follow them until you reach leaves.
4. **Check for dynamic reachability**: is the function (or its module) referenced by string
   anywhere — a registry object, a `await import(`, a slug→handler map, a config value? Grep for
   the function's *slug/key* name as a string literal, not just its identifier.
5. **Classify each call site** by what it assumes: (a) the return value's shape, (b) the error
   behaviour, (c) the side effects, (d) the defaults. Your checklist from §12 step 4 is applied
   *per call site*, not once globally.
6. **Walk one level out** from each call site: what does *that* function return to *its* caller,
   and does your change alter it? Stop when you reach a boundary that is independently tested or
   an HTTP/queue edge.
7. **Run the full test suite, not the file you touched.** Then note which call sites had *no*
   test covering them — those are the ones to verify by reading, and to report as unverified.
8. **Report the audit.** "Changed `f`; 7 call sites (list); 5 covered by tests; 2 unverified:
   `a.ts:40`, `b.ts:88` — both pass the default, behaviour unchanged for them because …"

### 13.3 Cheap tactics that convert a risky change into a safe one
- **Don't change it — add beside it.** New function, old one untouched. Migrate callers later
  or never. This is Feathers' *sprout*, and it makes the blast radius literally zero.
- **Make the compiler do the audit for you.** If you must change a shared function, *temporarily
  make the change breaking* — rename the function, or make the new parameter required — compile,
  and let the error list be your exhaustive call-site inventory. Then decide per site. Revert to
  the compatible shape at the end if you want. This converts silent risk into a checkable list,
  and it is the single most effective technique on this page.
- **Add the exhaustiveness guard.** When touching a union, add `default: assertNever(x)` so
  future additions fail loudly.
- **Pin the old behaviour first** (characterization test), then change — so any deviation shows
  up as a red test rather than a production incident.

---
