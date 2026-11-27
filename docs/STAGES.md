# The 9 task stages

Every task in ai_sloth moves through the same 9 stages. This page says what each stage takes in, what it gives out, who
says it is finished, and what sends it back. The engine keeps each task's stage in `stage.json` in its group folder
(skill/scripts/stages.py). Section 4 records the user's answers to the questions this page first asked.

| # | Stage | In one line |
|---|---|---|
| 1 | Gaps and dependencies | What is missing, what this task needs from other work, and what is needed to start |
| 2 | Plan | The change split into small steps, each one testable on its own |
| 3 | Implementation | One planned step built at a time |
| 4 | Testing | Each built step checked: it builds, lint passes, and the changed part works |
| 5 | Revisions | Plan and test again when something was wrong, until it is right |
| 6 | Review | Guidelines, lint, code review, SonarQube and the one full end-to-end run, on the whole change |
| 7 | Publish | Commit, push and pull request |
| 8 | Deploy to staging | The change running on staging, tested there |
| 9 | Deploy live | The change running where users are, tested there |

A task with no code (a research answer, a document) ends after stage 5.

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
| Who signs off | Per step: the agent says the step is built as planned; the user sees the diff and agrees |
| What moves it back | A build that changed more than the step said: the user keeps the extra (it joins the step) or has it undone. A step that cannot be built as planned goes to stage 5 |

### Stage 4: Testing

| | |
|---|---|
| What goes in | The built step |
| What comes out | The step builds, lint passes, and the tests for the changed part pass. Not every test case: the full run waits for stage 6 |
| Who signs off | The tester says those checks passed; the user approves |
| What moves it back | A failed check goes to stage 5. When every step has passed, the task moves on to stage 6 |

### Stage 5: Revisions

| | |
|---|---|
| What goes in | What went wrong: a failed check, a step that could not be built, or the user's change of mind |
| What comes out | A changed plan for the affected steps (back to stage 2's sign-off) or a fix inside the same step (back to stages 3 and 4) |
| Who signs off | The user approves the changed plan or the fix; the agent agrees it answers what went wrong |
| What moves it back | It loops: plan, build and test again until the checks pass. A revision that needs new facts goes back to stage 1 |

### Stage 6: Review

| | |
|---|---|
| What goes in | The whole change, every step together |
| What comes out | The findings of the user's guidelines, lint, a code review by an agent that did not write the code, and SonarQube; and the one full end-to-end run, once everything is built |
| Who signs off | The agent shows every finding fixed or explained and the full run passed; the user agrees what is left may stay |
| What moves it back | A finding or a failed case that needs a code change goes to stage 5. Publish stays blocked until this stage passes |

### Stage 7: Publish

| | |
|---|---|
| What goes in | The reviewed change |
| What comes out | A commit, a push and a pull request, each one exact and shown before it runs |
| Who signs off | The user approves each action on its own: the commit, then the push, then the pull request |
| What moves it back | A pull request review comment that needs a change goes to stage 5, then through stage 6 again |

### Stage 8: Deploy to staging

| | |
|---|---|
| What goes in | The merged change |
| What comes out | The change running on staging, with the end-to-end tests run there and their results |
| Who signs off | The user says it works on staging; the agent confirms the tests passed there |
| What moves it back | A failure on staging goes to stage 5 |

### Stage 9: Deploy live

| | |
|---|---|
| What goes in | The change that passed on staging |
| What comes out | The change running live, checked there |
| Who signs off | The user says it works where users are; the agent confirms the checks passed there |
| What moves it back | A failure live goes to stage 5. The task is finished only when this stage is signed off |

## 2. How a stage moves on, goes back or stops

A stage is finished only when both sides agree:

| Side | Says |
|---|---|
| The agent | "This stage's output is complete and checked" |
| The user | "I agree", after seeing that output, on a stage card |

One side alone moves nothing forward. The agent cannot start the next stage on its own say-so, and the user's yes does
not move on a stage the agent says is not ready: the agent says what is missing instead.

| What happens | Result |
|---|---|
| Both agree | The task moves to the next stage |
| A stage is not needed (a small task) | The user approves "not needed" for it on a stage card, with the reason; it is skipped |
| Either side finds a problem | The task moves back to any earlier stage, with the reason written down |
| The user moves it forward past a stage | Allowed only with an approved "not needed" for each stage passed over |
| The user stops the task | It stays at its stage, with the reason kept; nothing is undone unless the user asks |

Every move, forward or back, records why. A move back also lists its reason as work to pick up, open until the task
reaches that stage again and it is done.

### The Revisions loop

```
stage 2 Plan ──► stage 3 Implementation ──► stage 4 Testing ──► (every step passed) ──► stage 6 Review
      ▲                                           │
      │                                     a check failed
      │                                           ▼
      └──────── changed plan ◄────────── stage 5 Revisions ──── fix in the same step ──► stage 3
```

Stage 5 is the only stage that loops. Every turn of the loop is recorded: what failed, what changed, and the user's yes,
so the task's history shows each revision.

### Code edits

Code may be edited only in stage 3 (Implementation) and stage 5 (Revisions). In every other stage the write gate
refuses an edit to the task's code. Inside those stages the approach card still decides which files are open.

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
| (new) Stage card | Move the task to a stage, or mark a stage not needed, with the reason | Every stage move |

Approach, deviation, waiver and stage cards always need the user's own click ("Approve always" never answers them).

## 4. The user's answers (28 Nov)

| # | Question | The user's answer |
|---|---|---|
| 1 | Can a small task skip stages? | Yes, but only with an approved "not needed" for that stage |
| 2 | Is Implementation signed off per step or once? | Per step |
| 3 | What does Testing check? | "Testing can check the build and lint issues but not the every test case ... it can test just the element that was changed but get the approval, final e2e testing is once everything is done." |
| 4 | Which stages apply to a task with no code? | It ends after Revisions |
| 5 | Is there always a staging place? | "it is usually staging and live but we can have this as two stages": stages 8 and 9 |
| 6 | Can a task move to any stage? | "It can move forward and backward and note them why is being moved ... and we can work on that" |
