# Keeping user and agent aligned: research findings

Read-only web research, 14 Dec 2026. Each line is one finding and its source. Where a claim comes from a search summary and the page itself was not opened, it is marked (summary).

## 1. Grounding and common ground

- Clark and Brennan: two people share understanding only once both believe the listener has understood "well enough for current purposes". Each new contribution is first presented, then accepted through acknowledgement, a relevant next turn or repair. https://web.stanford.edu/~clark/1990s/Clark,%20H.H.%20_%20Brennan,%20S.E.%20_Grounding%20in%20communication_%201991.pdf
- Least collaborative effort: the aim is to keep the combined effort of both people low, not the speaker's effort alone. People choose more effortful grounding when errors are likely or earlier cheap exchanges went wrong. https://en.wikipedia.org/wiki/Grounding_in_communication
- Different media give different grounding resources. A shared screen, for example, lets both people see the same thing. So the interface itself decides how cheap grounding is. (Same chapter.)
- Shaikh et al., NAACL 2024: LLMs produce about 77.5% fewer grounding acts than humans (clarifying, acknowledging, checking) and "presume common ground". Preference tuning (RLHF) reduced grounding further. https://arxiv.org/abs/2311.09144
- RIFTS, 2025: in real chat logs, early grounding failures predict later breakdowns of the conversation. https://arxiv.org/abs/2503.13975
- Poelitz et al., 2026: surface grounding acts do not prove that common ground exists. Measure it by whether the joint task succeeds. https://arxiv.org/abs/2602.21337

## 2. Approval fatigue

- Anthropic: Claude Code users accepted "93%" of permission prompts, which "leads to approval fatigue, where people stop paying close attention to what they're approving". Auto mode, where a classifier decides, was built in response. https://www.anthropic.com/engineering/claude-code-auto-mode
- A later Anthropic post gives 97% approval. In tests with more than 1,000 testers, the classifier caught 89% of dangerous commands and humans caught 13.6%. Auto mode became the default. https://claude.com/blog/auto-mode-default-in-claude-code (summary)
- OpenAI Codex moved from asking about every action (Suggest mode) to presets in which the sandbox is the safety mechanism. In Auto it edits and runs commands inside the workspace and asks only before leaving the workspace or using the network. https://developers.openai.com/codex/llms-full.txt (summary)
- VS Code Copilot agent: rules that approve some terminal commands and deny others, a switch to approve all tools globally, and an Autopilot mode. The docs say to use a sandbox rather than prompts as the safety barrier. https://code.visualstudio.com/docs/agents/approvals
- Automation bias: people shown the AI's answer first agree with it more often, even when it is wrong. Making them decide before they see the AI's answer reduces this, but people dislike that design. https://arxiv.org/pdf/2504.19076 (summary). Skitka 1999 and Parasuraman and Riley 1997 are the classic sources.
- Claude Code plan mode is read-only exploration, then one plan approval, then work. It is a single gate at the point of intent, not one prompt per action. https://lucumr.pocoo.org/2025/12/17/what-is-plan-mode/

## 3. Showing where the work stands

- GitHub Copilot Workspace: the spec has two editable bullet lists, "current state" and "proposed state". Then comes a per-file plan, and editing either list regenerates every later step. The user steers at the level of intent, not the diff. https://githubnext.com/projects/copilot-workspace
- Devin: a Progress tab of steps, each one linked to its commands, edits and thoughts, which you open only when a step looks wrong. Interactive planning is used to check Devin's understanding before it codes. https://docs.devin.ai/work-with-devin/devin-session-tools , https://docs.devin.ai/work-with-devin/interactive-planning
- Linear project updates: one health value (On track, At risk or Off track) plus a short written update. Only the latest is shown, and older updates sit in a tab. https://linear.app/docs/project-updates
- Microsoft's 18 Human-AI guidelines (CHI 2019): make clear what the system can do and how well, show contextually relevant information, support efficient correction, and scope services when in doubt. https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/

## 4. Explaining to someone whose background you do not know, and asking questions

- Curse of knowledge (Newton, 1990): tappers predicted listeners would name 50% of the songs they tapped, and listeners named 2.5%. The expert cannot "un-hear" what they know. https://en.wikipedia.org/wiki/Curse_of_knowledge
- ELI-Why, 2025: LLM explanations are one-size-fits-all. They were about 20% less informative than explanations written for the target learner, and matched the intended level 50% of the time against 79% for human-written ones. https://arxiv.org/abs/2506.14200
- Progressive disclosure (NN/g): show the core first and reveal detail on request. The main risk is assuming wrongly what the user needs. https://www.nngroup.com/articles/progressive-disclosure/
- BLUF (Army AR 25-50) puts the conclusion or recommendation first. Garner argues that "problem first, answer next" works better when the reader does not yet share the problem, which matches the user's working pattern of "what happened, what went wrong, why". https://en.wikipedia.org/wiki/BLUF_(communication) , https://www.abajournal.com/columns/article/should-the-bottom-line-be-up-front-only-with-context-says-bryan-garner
- Clarifying questions: prompt-based agents "over-clarify minor details and under-clarify critical gaps" (ClarifyBench). In 300 real sessions, models asked too many questions in 52% of sessions or never asked at all. https://arxiv.org/abs/2511.08798 , https://arxiv.org/abs/2605.07937 (summary)
- Laban et al. (ICLR 2026 best paper): when a task's requirements arrive over several turns, LLMs lose about 39% of their performance. They make assumptions early and do not recover. https://arxiv.org/abs/2505.06120

## 5. Distortion when one agent relays to another (telephone game)

- Cognition, "Don't build multi-agents": a subagent that gets only a summarised subtask misreads it. Even passing the original task along is not enough, because the parent's implicit decisions are lost. Share the full context, and keep writes single-threaded. https://cognition.ai/blog/dont-build-multi-agents
- Anthropic's multi-agent research system: early one-line briefs were vague enough that subagents misread the task or duplicated work. A brief needs the objective, the output format, the tools to use and clear boundaries. https://www.anthropic.com/engineering/multi-agent-research-system
- MAST (Berkeley, 2025): 14 failure modes for multi-agent systems, including "disobey task specification" and "information withholding" (one agent not passing on what another needs). https://arxiv.org/abs/2503.13657
- "LLM as a Broken Telephone", 2025: meaning distorts more with each rewriting step, and chains of rewriting drift. Restrictive prompts reduce the drift but do not remove it. https://arxiv.org/abs/2502.20258
- Perez et al.: text passed through a chain of LLMs drifts toward "attractor" states, and this pull is stronger under open-ended instructions. https://arxiv.org/abs/2407.04503

## Implications for our app (design rules)

1. **Pass the user's words verbatim.** Every brief one agent writes for another quotes the user's own messages in full. The agent's interpretation goes in a separate, labelled section, and the user can see both. (Sources: Cognition; Broken Telephone; MAST.)
2. **Use the user's words.** A reply may use a term or code identifier only if the user has used it or it was explained in plain words first. The default form is what a person did or saw, what went wrong, and why. (Sources: curse of knowledge; ELI-Why; Grounding Gaps.)
3. **Problem first, then answer, then a short next step.** Keep each reply to one short screen. Details sit behind a fold. Present it, let the user accept it ("go"), and treat their reply in their own words as the grounding signal. (Sources: Clark and Brennan; Garner's "problem first, answer next"; NN/g.)
4. **Ask only about things the user raised, or about decisions that change what they will see.** Ask at most 1 to 3 questions, before work starts, and never about internal details. If a detail does not change the outcome the user sees, decide it and mention it after. (Sources: ClarifyBench; Ask Early/Late; Laban.)
5. **One approval at the point of intent, not one per action.** Approve the plan, stated as current state and proposed state, in the user's words. Make actions safe with a sandbox, git or undo rather than with prompts, because people approve 93 to 97% of prompts unread. (Sources: Anthropic auto mode; Codex; VS Code; Copilot Workspace.)
6. **Keep one always-visible "where it stands" line: the goal in the user's words, the step now, and what comes next or is blocked.** Show a single health value, with history and logs only on request. (Sources: Linear; Devin Progress; Microsoft guidelines.)
7. **Check understanding by results, not by acknowledgements.** At each step's end, restate what the user will now see or be able to do, so a mismatch shows up early. Early grounding failures predict later breakdown. (Sources: RIFTS; Poelitz.)
8. **Prefer one agent that holds the whole conversation over a coordinator that paraphrases.** Subagents should be read-only helpers (search, test) that return evidence, not reworded intent. (Sources: Cognition; Anthropic multi-agent.)
