# Planning guidelines

How plans and approach cards are written in every task. A line that ends in a `check:` tag is checked by machine when
the card is issued; a break shows on the card as a warning, and a rule set to Blocks on the Rules page refuses the card.
Two models also read each plan and approach card against these
guidelines, and their notes show on the card before you approve it.

- P1 Every step says how it is tested: case, input and expected result. The approach card's form always checks this.
- P2 No step touches a file outside the task's repositories. The approach card's form always checks this.
- P3 Effort and blast radius each carry a reason: effort as "S, M or L: why", blast radius as "who: what". `check: effort-reason`
- P4 Each step makes one behaviour work end to end, carries its own test and is small enough to check on its own: aim for about 100 changed lines per plan step; near 1000 the plan splits it; renames and moves are their own step. A larger step says why it cannot be split. Size is a prompt to split, not a review finding.
- P5 The plan is the smallest one that solves the stated problem: no step for a need nobody has today. Every option, setting, interface or extension point names the second user that exists today; with only one user it is left out. Clear names, clean boundaries, tests and the reshaping step (P16) are never cut on this ground.
- P6 Each step names the existing code it reuses, or says what was searched for and not found.
- P7 A step that adds a file or folder says where it goes and why there.
- P8 A plan with a real design choice lists each choice as a numbered line: "D1 <choice>, because <reason>, instead of <alternative that lost>. Cost: <what it costs>." A plan with no real choice says "No design choice: follows <existing pattern at file>". The D-lines carry the why that code comments would otherwise hold.
- P9 Each new or changed module is written as its callers see it: name, what goes in, what comes back, which errors it raises, plus one "Hides:" line. A caller makes one call per operation, not a fixed sequence of calls. Prefer deep modules (a small interface hiding a lot); no interface before a second implementation exists, and no split so fine that two pieces have to be read together.
- P10 Every piece of stored state the plan touches names one owner, the only module that writes it; every other part reads it or asks the owner. One list is kept in one place, each task has one way to do it, and code is grouped by what it knows, not by the order it runs in.
- P11 The plan gives the data path in one line, from entry to stored result, and marks the one place where outside input (user typing, a file, the network, another process) is checked and turned into the app's own shape.
- P12 For each failure the user can hit, the plan says what they see; a design where the failure cannot happen is preferred over handling it. A network or child-process call states its time limit and whether running it twice is safe, and any retry lives in one place.
- P13 A new way to do something removes the old way in the same plan: the step names the callers it moves and the code it deletes. If something outside the task's repositories still calls the old way, the plan says who and when it goes.
- P14 A log line or measurement is planned together with the question it answers after a failure; with no question, it is left out.
- P15 The plan is as long as the choice is unclear. Obvious way: one way, with its files and tests. Real choice: at least two ways that differ as a whole, compared on interface size and on where future changes would land. Signatures and test names, not function bodies.
- P16 When the code is not shaped for the change, the reshaping is its own first step, with no behaviour change and its tests unchanged.
- P17 Every decision goes through decision_add in one line with its reason; a hard-to-undo decision (data shape, public interface, storage) also says what it costs.
- P18 The plan fits the size agreed in Brainstorm (small, medium or large), or asks for a bigger one with push_back.
- P19 A pull request is one self-contained change with its tests; when notes cannot make it reviewable, it is split here, at Plan.
