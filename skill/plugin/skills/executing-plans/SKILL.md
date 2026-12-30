---
name: executing-plans
description: Use in a Build session that starts from a plan handoff, to implement the plan yourself, task by task, in this session
---

# Executing Plans

Execute the plan yourself, task by task, in this session: no implementer
subagent per task, no reviewer per task. Work in the open; never hand a
task to a hidden helper agent.

**Why inline:** Each task's work stays where your human partner can see
it. This skill keeps a per-task gate and a record by other means: the brief
is the spec, the `progress` items and decisions are your memory, TDD is
the per-task gate, and a Review session is the second pair of eyes.

**Core principle:** The plan already did the thinking. Execute it exactly,
prove each step with a test you watched fail and then pass, and leave a
record that survives your own forgetting.

**Narration:** between tool calls, narrate at most one short line — the
`progress` items and the tool results carry the record.

**Continuous execution:** Do not pause to check in with your human partner
between tasks. Execute all tasks from the plan without stopping.

**Rulings, not stalls.** Conflicts, ambiguities, plan defects — decide them.
The spec is the binding authority, the plan is its argument, and your
judgment settles what neither answers. Record every decision with
`decision_add` as `Ruling: <what you decided> — <why> — <what it costs if
wrong>`, and keep going. Deviating from the plan without a recorded ruling
is a decision made in secret.

Four things stop you, and only these: an irreversible or destructive
operation; a security-sensitive action; a side effect outside this worktree
that norms say you ask about first (a commit, a merge, a push, a publish);
and a plan so broken that every path forward is a guess. For those, stop
and ask.

## When to Use

- The session started from a handoff whose plan (usually `doc:plan`,
  written with the writing-plans skill) your human partner approved.
- Tasks are mostly independent and each ends in a test.

## The Process

```dot
digraph process {
    rankdir=TB;

    subgraph cluster_per_task {
        label="Per Task";
        "Take the task: read its brief; mark it in progress" [shape=box];
        "Work the steps in order: TDD, run every verification, read every output" [shape=box];
        "Step output matches plan's Expected?" [shape=diamond];
        "Plan wrong? Rule and record. Code wrong? systematic-debugging" [shape=box];
        "Completion contract met?" [shape=diamond];
        "Run the task's tests; mark it done in progress" [shape=box];
    }

    "Setup: read handoff, plan + spec, progress; pre-flight scan" [shape=box];
    "More tasks remain?" [shape=diamond];
    "Ask the user to start a Review session" [shape=box];
    "Stop: the user commits, pushes and publishes" [shape=box style=filled fillcolor=lightgreen];

    "Setup: read handoff, plan + spec, progress; pre-flight scan" -> "Take the task: read its brief; mark it in progress";
    "Take the task: read its brief; mark it in progress" -> "Work the steps in order: TDD, run every verification, read every output";
    "Work the steps in order: TDD, run every verification, read every output" -> "Step output matches plan's Expected?";
    "Step output matches plan's Expected?" -> "Plan wrong? Rule and record. Code wrong? systematic-debugging" [label="no"];
    "Plan wrong? Rule and record. Code wrong? systematic-debugging" -> "Work the steps in order: TDD, run every verification, read every output";
    "Step output matches plan's Expected?" -> "Completion contract met?" [label="yes, last step"];
    "Completion contract met?" -> "Work the steps in order: TDD, run every verification, read every output" [label="no - finish the task"];
    "Completion contract met?" -> "Run the task's tests; mark it done in progress" [label="yes"];
    "Run the task's tests; mark it done in progress" -> "More tasks remain?";
    "More tasks remain?" -> "Take the task: read its brief; mark it in progress" [label="yes"];
    "More tasks remain?" -> "Ask the user to start a Review session" [label="no"];
    "Ask the user to start a Review session" -> "Stop: the user commits, pushes and publishes";
}
```

## Setup

The plan arrives in the handoff, not as a file in the repository: call
`handoff_read`, then `read` the plan it names (usually `doc:plan`). ai_sloth
has already set up the task's worktree and branch; never create a worktree
or a branch.

Conversation memory does not survive compaction. An executor that loses
its place re-implements tasks it already finished. Track progress in
`progress`, one item per task, not only in your head; record rulings with
`decision_add`. They are the record, and your human partner sees them.

- Before Task 1, `list` this session's progress items and decisions. A
  task already marked done is DONE — do not redo it; resume at the first
  task that is not. After compaction, trust `progress`, the decisions and
  `git log` over your own recollection.
- Add one progress item per task of the plan that has none yet.

Read the plan once, note its context and Global Constraints. If the plan
names a Spec, read that too: the spec is the authority the plan argues
from, and conflicts inside the plan resolve against it. A plan with no
reachable spec gets a decision saying so — rulings made without one are
provisional.

**REQUIRED SUB-SKILL:** load the `tdd` skill now, before Task 1. It governs
every step of every task below; a plan whose steps already say "write the
failing test first" does not exempt you from reading it.

Before Task 1, scan the plan for conflicts between tasks. The plan's
Interfaces blocks tell you where to look: for every task that consumes
what an earlier task produces, one note — the two tasks, what one
produces against what the other consumes, and what you found. Tasks that
share nothing get no note; a plan whose tasks share nothing gets the single
note `Pre-flight: no shared interfaces`. Rule on each conflict a note
surfaces with the spec as the binding authority, record the ruling with
`decision_add`, and start Task 1. Each task's own text is checked when you
read its brief, not here.

## The Task Loop

Everything you print, and every tool result, stays resident in your
context for the rest of the session. Redirect long test output to a file
and read its tail; read the task's own section, not the whole plan.

### 1. Take the task

- Read the task's section of the plan every time, including ones you
  remember from setup: what you remember is a summary, the plan has the
  exact values, signatures, and test cases.
- Mark the task's progress item in progress and keep `doing_now` current.

### 2. Work the steps

The plan's steps are already in RED-GREEN order; follow them in that
order under the `tdd` skill, loaded at setup. A test step's code is written
first and run first. Watching it fail is a step, not a formality — a test
that passes before the implementation exists is a finding about the test.

Every step that runs a command has an `Expected:` line. Run the command,
read its output, and compare. Three outcomes:

- **Matches.** Next step.
- **The code is wrong.** Use the `systematic-debugging` skill. Find the
  cause; never patch the symptom to make the step's output match.
- **The plan is wrong** — a step contradicts the spec, an interface from an
  earlier task doesn't match what this task consumes, a command that
  cannot work. Rule on the smallest change that satisfies the spec, record
  it with `decision_add` as `Task <N>: Ruling: <finding> — <what you decided
  and why>`, note "Plan said X, I did Y because Z" on the task's progress
  item, and continue. The ruling is carried, not remembered: later tasks
  that touch the same interface read it from the decisions.

Do not commit. The user commits through ai_sloth's cards.

### 3. The completion contract

Before a task is marked done, all of the following are true, with evidence
in this session — not inferred from the diff looking right:

- Every test the brief names exists and ran in this task, and you read
  the output.
- The final test run for the task passed, and its command and result are
  in the task's progress note.
- Every `Expected:` line in the brief was compared against real output.
- Every deviation from the brief has a recorded `Ruling:`.

**REQUIRED SUB-SKILL:** the `principle-prove-it-works` skill governs the
claim. If any item is missing, the task is not complete: finish it.

### 4. Complete the task

Run the test command the brief names for the whole task. Only if it
passes, mark the task's progress item done with the note
`tests: <command> → <result>`. A failing run marks nothing; the task is not
complete. Then take the next task.

## Review

When every task is done, ask your human partner to start a Review session.
Do not review your own diff in place of it: same author, same blind spots.
Pass on the plan's Review Focus section, if it has one, and point at your `Ruling:`
decisions so the reviewer can weigh the calls you made.

Findings come back as the user's "Send comments" message or a Review
session's findings. Handle them with the `receiving-code-review` skill.

## Finish

Collect every `Ruling:` decision into your final message under "Rulings I
made", in the order you made them, each with what it costs if wrong. The
list is exhaustive. Your final message is where the decisions you took on
your human partner's behalf reach them.

Then stop. The user commits, pushes and publishes through ai_sloth's cards
and Publish button.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "I remember what Task N says" | You remember a summary. The plan has the exact values. Read it. |
| "The plan's code is right, skip watching the test fail" | A test you never saw fail proves nothing. It is one step. Run it. |
| "I'll run the full suite at the end instead of per step" | Per-step runs are how you learn which step broke it. The end-of-task run is the contract, not a substitute. |
| "The plan is wrong here, I'll just do the right thing" | Do the right thing and record the ruling. An unrecorded deviation is a decision made in secret. |
| "I'll update progress after a few tasks" | Compaction does not wait for a convenient moment. One update per task, as you finish it. |
| "Let me check in before the next task" | Progress prompts spend your partner's time. Only the four stops stop you. |
| "I read my own diff carefully; a Review session is redundant" | Same author, same blind spots. The Review session is the fresh context. |
| "Tests should pass, the change was trivial" | "Should" is not evidence. The contract requires the command and its output. |
| "I'll hand this task to a helper agent" | Sessions work in the open. Do it here, where your partner can see it. |
