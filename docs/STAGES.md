# The 8 task stages

Every task in ai_sloth moves through the same 8 stages. This page says what each stage takes in, what it gives out, who
says it is finished, and what sends it back. It is written for checking before the engine builds the stages, so the
open questions at the end matter as much as the stages.

| # | Stage | In one line |
|---|---|---|
| 1 | Gaps and dependencies | What is missing, what this task needs from other work, and what is needed to start |
| 2 | Plan | The change split into small steps, each one testable on its own |
| 3 | Implementation | One planned step built at a time |
| 4 | Testing | Each built step checked against its cases |
| 5 | Revisions | Plan and test again when something was wrong, until it is right |
| 6 | Review | Guidelines, lint, code review and SonarQube on the whole change |
| 7 | Publish | Commit, push and pull request |
| 8 | Deploy and test | The change running where users are, tested there |

## 1. The stages

### Stage 1: Gaps and dependencies

| | |
|---|---|
| What goes in | The task as asked: the user's words, the Linear issue if there is one |
| What comes out | A short list: what the request leaves open (with a question for each), which other work this task waits on or touches, and what is needed to start (access, tokens, test data, a running server) |
| Who signs off | The user answers the open questions and agrees the list is complete; the agent agrees nothing else blocks the plan |
| What moves it back | Nothing: this is the first stage. A new gap found later sends the task back here |

### Stage 2: Plan

| | |
|---|---|
| What goes in | The agreed list from stage 1 |
| What comes out | The plan: small steps in order, each with what changes, which files, what else it changes (side effects), and how it will be tested |
| Who signs off | The user approves the plan; the agent confirms each step can be built and tested on its own |
| What moves it back | A step that depends on an open question goes back to stage 1 |

### Stage 3: Implementation

| | |
|---|---|
| What goes in | One approved step of the plan, and how it will be built (files, commands, systems it touches, how to undo it) |
| What comes out | The code for that step, and nothing outside it |
| Who signs off | The agent says the step is built as planned; the user sees the diff and agrees |
| What moves it back | A build that changed more than the step said: the user keeps the extra (it joins the step) or has it undone. A step that cannot be built as planned goes to stage 5 |

### Stage 4: Testing

| | |
|---|---|
| What goes in | The built step and its test cases |
| What comes out | Each case's result: what went in, what came out, passed or failed |
| Who signs off | The tester says every case passed; the user agrees the cases cover the step |
| What moves it back | A failed case goes to stage 5. When every step has passed, the task moves on to stage 6 |

### Stage 5: Revisions

| | |
|---|---|
| What goes in | What went wrong: a failed case, a step that could not be built, or the user's change of mind |
| What comes out | A changed plan for the affected steps (back to stage 2's sign-off) or a fix inside the same step (back to stages 3 and 4) |
| Who signs off | The user approves the changed plan or the fix; the agent agrees it answers what went wrong |
| What moves it back | It loops: plan, build and test again until the cases pass. A revision that needs new facts goes back to stage 1 |

### Stage 6: Review

| | |
|---|---|
| What goes in | The whole change, every step together |
| What comes out | The findings of four checks: the user's guidelines, lint, a code review by an agent that did not write the code, and SonarQube |
| Who signs off | The agent shows every finding fixed or explained; the user agrees what is left may stay |
| What moves it back | A finding that needs a code change goes to stage 5. Publish stays blocked until this stage passes |

### Stage 7: Publish

| | |
|---|---|
| What goes in | The reviewed change |
| What comes out | A commit, a push and a pull request, each one exact and shown before it runs |
| Who signs off | The user approves each action on its own: the commit, then the push, then the pull request |
| What moves it back | A pull request review comment that needs a change goes to stage 5, then through stage 6 again |

### Stage 8: Deploy and test

| | |
|---|---|
| What goes in | The merged change |
| What comes out | The change running on staging, then live, with the end-to-end tests run there and their results |
| Who signs off | The user says it works where users are; the agent confirms the tests passed there |
| What moves it back | A failure on staging or live goes to stage 5. The task is finished only when this stage is signed off |

## 2. How a stage moves on, goes back or stops

A stage is finished only when both sides agree:

| Side | Says |
|---|---|
| The agent | "This stage's output is complete and checked" |
| The user | "I agree", after seeing that output |

One side alone moves nothing. The agent cannot start the next stage on its own say-so, and the user's yes does not skip a
stage the agent says is not ready: the agent says what is missing instead.

| What happens | Result |
|---|---|
| Both agree | The task moves to the next stage |
| Either side finds a problem | The task goes back to the stage the table above names |
| The user stops the task | It stays at its stage, with the reason kept; nothing is undone unless the user asks |

### The Revisions loop

```
stage 2 Plan ──► stage 3 Implementation ──► stage 4 Testing ──► (every step passed) ──► stage 6 Review
      ▲                                           │
      │                                     a case failed
      │                                           ▼
      └──────── changed plan ◄────────── stage 5 Revisions ──── fix in the same step ──► stage 3
```

Stage 5 is the only stage that loops. Every turn of the loop is recorded: what failed, what changed, and the user's yes,
so the task's history shows each revision.

## 3. What the stages replace in today's approvals

Today a task asks for the user's yes through approval cards in the ai_sloth window
(skill/scripts/cards.py, skill/scripts/deviation.py, skill/scripts/plan.py).

| Today | What the user says yes to today | With the stages |
|---|---|---|
| Plan agreed | The coordinator's plan, one version at a time | Stage 2's sign-off |
| Approach card | How one point will be built: files, commands, systems, undo, check | Stage 3's input: the user's yes on it starts the step |
| Deviation card | A build that changed beyond the approach: keep it or undo it | Stage 3's "what moves it back" |
| Commit, push and pull request cards | One exact action, run once | Stay as they are, inside stage 7 |
| Linear comment and Slack message cards | One exact post, run once | Stay as they are, at whichever stage posts |
| Rule waiver card | One text let through a rule as a false alarm | Stays as it is, at stages 3 and 6 |
| Permission card | A session's own permission prompt, shown in the window | Stays as it is, at any stage |

Approach, deviation and waiver cards always need the user's own click today ("Approve always" never answers them).
That stays true for their stage sign-offs.

## 4. Open questions for the user

| # | Question | Why it matters | What the answer changes |
|---|---|---|---|
| 1 | Does every task go through all 8 stages, or can a small one skip some (for example a one-line fix skipping stage 1)? | Eight sign-offs for a typo is a lot of clicks | Whether the engine allows a stage to be marked "not needed" |
| 2 | Is stage 3's sign-off per step or once for the whole plan? | Per step is safer but slower | How many times the user is asked during building |
| 3 | Does stage 4 need the user's agreement, or is the tester's pass enough? | The user may not want to check every case | Whether stage 4 has one side or two |
| 4 | Which stages apply to a task with no code (a research answer, a document)? | Stages 6 to 8 assume code | Whether those tasks finish at stage 4 or 5 |
| 5 | Where is stage 8 run: does every project have a staging place to deploy to? | Some projects have only live | Whether stage 8 can be "live only" |
| 6 | Can the user send a task back to any earlier stage, or only to the ones the tables name? | Free moves are flexible but harder to follow | How the board shows a task's path |
