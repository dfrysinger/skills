---
name: multi-review
description: Bound multi-family review by evidence, scope, material risk, and a fixed round budget. Runs latest Claude Opus, latest non-mini/non-codex GPT (preferring Sol), and latest flagship Gemini (when available) in parallel, with finding-level verification only for disputed blockers. Use when a non-trivial diff needs review before landing, or when a systemic or critical design and its guards need pre-implementation review.
---

# multi-review

Run independent reviewers from distinct model families against the same change,
then use evidence and risk to decide what actually blocks landing. The goal is
**no verified, in-scope, material defects**, not zero comments and not perfect
code.

This protocol follows four review principles:

- A change may land when it definitely improves the codebase, even if optional
  improvements remain.
- Risk is a combination of impact and likelihood.
- Problems outside the current change do not become mandatory work merely
  because a reviewer noticed them.
- Re-review verifies fixes; it is not an invitation to restart an unbounded
  repository audit every round.

## When to invoke

Use for a non-trivial diff involving multiple files, behavior changes, error
paths, shared state, persistence, concurrency, security, or domain logic.

Do not use for typo-only, formatting-only, generated-only, dependency-only, or
other trivial changes already covered by a deterministic check. Use a security
specialist in addition to this skill when the user explicitly requests a
security review.

## Reviewer panel

| Slot | Model family | Availability |
|---|---|---|
| A | latest Claude Opus | required |
| B | latest full GPT, preferring **Sol** | required |
| C | latest flagship Gemini reasoning model | included when Gemini is available |

Resolve the highest-numbered available model in each family at session start.
For Slot B, prefer Sol; Terra and Luna are valid fallbacks, and exclude mini
and codex variants. For Slot C, select the latest flagship Gemini reasoning
model (a Pro release or the host's flagship reasoning tier, such as `pro` or
Neon on `agy`); exclude flash, flash-lite, fast-executor (e.g. Hydrogen), and
Orchestrator variants from full-diff review. The scope and execution budgets,
not the model tier, bound the review.

Resolve the active panel before dispatch:

- **Three families (A, B, C):** whenever the host exposes an eligible flagship
  Gemini model or an authenticated `agy` / `gemini` CLI.
- **Two families (A, B):** when Gemini is unavailable on the host. Record
  `Slot C (Gemini): unavailable (<reason>)` once in the review report and run
  the required Claude + GPT pair. Never duplicate Claude or GPT to fill Slot C.

Every multi-review uses this resolved panel, whether the user invokes it or
another skill requires it. Choosing each slot's model is this skill's job, so
pass each resolved model ID explicitly in its dispatch and start the review
immediately. A dispatch that omits its model inherits the parent session's
model, which collapses slots into one family.

An explicit user model choice or host policy takes precedence. If either blocks
a slot, report the concrete restriction once and keep any completed eligible
reviews.

Launch all active reviewers with medium reasoning effort and default context.
They run in parallel in separate fresh contexts and receive the same scope
contract. Confirm each reviewer's family from host dispatch or execution
metadata, not reviewer self-labels. If a slot ran on the wrong family, keep
the eligible completed reviews and rerun only that slot with its resolved
model.

If any active reviewer fails, retry it once. If Slot A (Claude) or Slot B
(GPT) fails after retry, stop and report the multi-review as incomplete. Never
call a single-family result a multi-review. If Slot C (Gemini) fails after one
retry (and one attempt on the next-highest eligible flagship Gemini model, when
available), re-resolve the active panel to A + B, record
`Slot C (Gemini): unavailable (<concrete failure>)` once in the review report,
and evaluate the completion gate against the re-resolved Claude + GPT panel.

## Transport

All three families are reachable from these hosts; only the dispatch differs,
and the protocol is identical whichever runtime carries it. Resolve the host
at session start and use its row.

| Host | Slot A (Claude) | Slot B (GPT) | Slot C (Gemini, when available) |
|---|---|---|---|
| Copilot CLI | `code-review` agent, `model: <resolved Opus ID>`, `background` | `code-review` agent, `model: <resolved GPT ID>`, `background` | `code-review` agent, `model: <resolved Gemini ID>`, `background` |
| Claude Code | `Agent` tool, model `opus`, background | `codex exec -m <model> --sandbox read-only`, or the `codex` plugin's `codex-companion.mjs task --model <model> --effort medium` | `agy --model <model> --effort medium --mode plan --sandbox -p "<prompt>"` or `gemini -m <model> --approval-mode plan -p "<prompt>"` |
| Codex CLI | `claude -p --model <model>` | native subagent, `background` | `agy --model <model> --effort medium --mode plan --sandbox -p "<prompt>"` or `gemini -m <model> --approval-mode plan -p "<prompt>"` |
| OpenCode | `claude -p --model <model>` | `codex exec -m <model> --sandbox read-only` | `agy --model <model> --effort medium --mode plan --sandbox -p "<prompt>"` or `gemini -m <model> --approval-mode plan -p "<prompt>"` |
| Antigravity CLI (`agy`) | `claude -p --model <model>` (via async `run_command`) | `codex exec -m <model> --sandbox read-only` (via async `run_command`) | native read-only subagent (`invoke_subagent` `research`, `Model: "pro"`) |

A host lacking a native agent type for another family still satisfies the
protocol through that family's own CLI, so a missing agent type is a dispatch
detail rather than grounds to skip an available family.

Run reviewers read-only wherever the transport offers it. `--sandbox read-only`
and read-only subagents convert the static-review rule in the prompt contract
from an instruction the reviewer can drift from into a mechanical guarantee.
For external CLI transports without a read-only filesystem sandbox (such as
`agy --mode plan --sandbox`, where `--sandbox` restricts terminal commands, or
`gemini --approval-mode plan`), pair plan mode with working-tree verification
if drift is suspected.

Model identifiers move between generations, so discover them rather than
trusting a written example: query the host's model list at session start for
the current Opus, full GPT (preferring Sol), and flagship Gemini releases, and
treat any example identifier as illustrative.

## Review packet

Before dispatch, prepare a packet containing:

- repository and base commit;
- the complete review subject and its path;
- current diff path and changed-file list;
- the user-visible objective and acceptance criteria;
- explicit non-goals;
- the governing skill or process contract when it supplies review or
  completion rules;
- directly relevant design/invariant documents;
- directly relevant discovery evidence, such as a `scout` report, issue
  decisions, or repository conventions that constrained the chosen direction;
- for a design review, its constraint-provenance record and recorded revisit
  conditions;
- latest targeted tests and live proof, when available;
- prior kept findings for round 2 or 3;
- for later rounds, the delta since the preceding review round.

Keep the packet small. Do not paste unrelated roadmaps, historical PR
descriptions, or broad repository context. Reviewers may inspect a directly
called dependency to prove a claim, but must not recursively audit adjacent
subsystems without evidence that the changed path reaches them.

If the human-written diff exceeds roughly 400 lines or mixes independent
behaviors, split it into reviewable slices before dispatch where practical.

### Design review branch

When the subject is a design document or work order, load and give all active
reviewers
[`references/design-scope-lens.md`](./references/design-scope-lens.md).
For a systemic or critical design, first ensure there is one current focused
independent review from
[`constraint-challenge`](../constraint-challenge/SKILL.md). When no current
record has a gate that permits this design review, stop and return to the
governing `design-doc` process to invoke that skill. Include the current result
in every reviewer's evidence packet.

Architecture and scope are reviewed before implementation detail. The lens is
the single source of truth for supported-caller, inherited-constraint,
duplication, simplification, enforcement, and reframe questions; do not copy
its checklist into each reviewer prompt. Put its complete contents in the
reviewer template's authoritative `<DESIGN_SCOPE_LENS>` slot. For non-design
reviews, fill that slot with `Not applicable: this is not a design review.`

If the architecture/scope pass finds a material defect, fix that defect before
reviewing lower-level implementation choices. A later round verifies the prior
finding and its fix delta rather than restarting design discovery.

## Reviewer prompt contract

Use [`references/reviewer-prompt-template.md`](./references/reviewer-prompt-template.md).
The prompt must enforce:

1. **Skeptical, evidence-focused review.** The reviewer finds defects, not
   compliments, but zero findings is valid. Never tell a reviewer that a clean
   result is a failure; that instruction rewards invention.
2. **Diff causality.** A blocking candidate must be introduced or materially
   worsened by the diff, or directly violate an acceptance criterion or
   load-bearing invariant the diff claims to satisfy.
3. **Reachability.** State the supported input, state, event sequence, or caller
   that reaches the defect. Pure speculation is not a blocking finding.
4. **Impact and likelihood.** Every finding carries severity and likelihood.
5. **Verbatim evidence.** Every code claim includes a quote of at least 12
   source tokens from the cited range.
6. **Static review.** Read, search, and reason from the candidate and supplied
   evidence. Reviewers never build, test, lint, install, format, generate,
   launch, or mutate. Missing runtime evidence produces
   `review_complete: false` plus the smallest requested check; it does not
   authorize reviewer-side execution.
7. **Round budget.**
   - discovery: at most 30 tool calls or 25 minutes;
   - fix-verification: at most 12 tool calls or 10 minutes;
   - resolution-only: at most 8 tool calls or 8 minutes.
   Returning incomplete is correct when the budget cannot cover the slice.
   These are reviewer instructions and landing gates, not guaranteed runtime
   kill switches.
8. **Round discipline.**
   - Round 1 is the broad discovery pass.
   - Round 2 verifies prior fixes and reviews the fix delta plus directly
     affected paths.
   - Round 3 may verify unresolved material findings only. It must not introduce
     unrelated latent issues from untouched code.
9. **Design-lens acknowledgement.** Every output carries
   `design_scope_lens`. Design reviewers set `applicable` and `applied` to
   `true` and summarize the areas checked; other reviewers keep both false.

## Finding schema

```json
{
  "reviewer": "claude-opus-latest",
  "round": 1,
  "review_complete": true,
  "incomplete_reason": null,
  "design_scope_lens": {
    "applicable": false,
    "applied": false,
    "summary": "Not applicable: this is not a design review."
  },
  "findings": [
    {
      "file": "path/to/file.ts",
      "line_range": [10, 20],
      "severity": "blocker | high | medium",
      "likelihood": "likely | possible | hypothetical",
      "scope": "introduced | contract-regression | adjacent-preexisting",
      "category": "security | correctness | data-integrity | error-handling | concurrency | resource-management | auth | ux | other",
      "title": "Short defect title",
      "trigger": "Concrete supported input, state, caller, or event sequence",
      "body": "Explanation with a verbatim quote of at least 12 source tokens.",
      "suggested_fix": "Specific bounded fix"
    }
  ],
  "acknowledgements": [
    "Important suspected risk checked and ruled out, with a short reason."
  ]
}
```

Round 2 and 3 also include `prior_resolution`, with one evidence-backed entry
for every previously kept finding.

## Merger: verify, classify, then act

The main agent is the adjudicator by default. Reviewer output is evidence, not
an instruction to edit code.

For every finding:

1. Verify the quote in the cited range. If the citation is wrong or missing,
   inspect the cited code and direct context yourself. Keep the finding at the
   severity proved by the code and replace the citation, or drop it when the
   claim cannot be proved. Citation quality does not change product risk.
   Multiple bad citations make that reviewer result unreliable and require one
   corrected response.
2. Verify diff causality. Keep `introduced` and genuine `contract-regression`
   findings. `adjacent-preexisting` findings are non-blocking unless the diff
   makes them newly reachable or materially worse.
3. Verify the trigger is supported today. A future architecture, unsupported
   caller, or purely theoretical sequence is `hypothetical`.
4. Assign one disposition:

| Disposition | Rule |
|---|---|
| `must-fix` | Blocker with likely/possible reachability; high + likely; any verified violation of an explicit acceptance criterion; or a verified security, auth, data-loss, corruption, or common-path contract regression |
| `verify` | High + possible, reviewer disagreement on a potential blocker, unclear causality, or a finding whose fix would materially expand scope |
| `follow-up` | Medium; high + hypothetical; adjacent/pre-existing; or a real improvement not required for the stated objective |
| `drop` | Hallucinated, duplicate, style-only, unsupported, or below the signal threshold |

A medium finding may be fixed opportunistically only when it is likely, clearly
inside scope, low-risk, and does not broaden the architecture. It never forces
another review round by itself unless it is a verified violation of an explicit
acceptance criterion.

The existing disposition table remains authoritative for design reviews. A
lens finding is an acceptance-criterion violation only when it directly
contradicts the work order's stated criteria or the governing `design-doc`
completion rubric; otherwise medium simplification findings remain
non-blocking follow-ups.

For security, authentication, authorization, and data integrity, difficulty of
reproduction does not make a finding hypothetical. Use `hypothetical` only when
the path is demonstrably unreachable in the supported system, such as dead code
or an impossible input/state combination.

Do not automatically file an issue for every follow-up. Record one only when the
repository workflow expects it, the user asked for it, or the risk is important
enough that losing it would be irresponsible.

## Structural merge

Findings from different reviewers collapse only when all are true:

- same file;
- overlapping ranges;
- same category;
- at least 12 shared verbatim source tokens within the overlap.

Highest severity and likelihood win inside a collapsed bucket. Single-reviewer
findings remain candidates and pass through the same disposition gate rather
than automatically becoming mandatory work.

If another active reviewer explicitly ruled the same area acceptable, mark the
candidate disputed and use the selective verifier only if it could be
`must-fix`.

## Selective finding verifier

Do **not** add an extra full-diff reviewer beyond the resolved panel. The
selective verifier checks one disputed finding only and never searches for new
issues.

Use the prompt in
[`references/finding-verifier-prompt.md`](./references/finding-verifier-prompt.md)
only when:

- one reviewer alone raises a potential `must-fix` finding and the main agent
  cannot verify it deterministically;
- reviewers explicitly disagree on a potential `must-fix`;
- causality or likelihood is unclear;
- the proposed fix would expand beyond the stated objective; or
- round 3 surfaces a supposedly new material defect.

The verifier receives only the finding, cited code, smallest necessary direct
dependency context, diff hunk, and acceptance/non-goal contract. It cannot
search for new defects. Its output is `must-fix`, `follow-up`, or `drop` plus a
confidence score and evidence.

Before dispatch, copy the `must-fix` rule from the merger disposition table
verbatim into the verifier prompt's `<DISPOSITION_GATE>` placeholder. That
table is authoritative; the verifier may apply it but may not relax or replace
it.

Prefer a fast, cheaper model from a different family than the raising reviewer
when available. Skip the verifier when tests, code tracing, or a minimal
reproduction already settle the claim more cheaply.

## Incomplete or runaway reviewers

`review_complete: false` blocks the review gate. Split the diff or narrow the
assigned slice, then rerun that reviewer once. If the narrowed retry remains
incomplete, split once more or use the next-highest available model in the same
family. Land only slices completed by every active family in the resolved
panel. A complete safe slice may land independently while an unreviewable
slice is deferred. Continue recovery under the autonomous completion budget
below when the deferred slice is required for the acceptance criteria.

Reviewers are static consumers of evidence, never validation workers. A queued
compiler, unavailable runner, or missing dependency is therefore irrelevant to
their execution: they report the missing evidence and return.

When the runtime exposes elapsed time, tool-call count, or cancellation:

- inspect discovery reviewers at 15 minutes and focused reviewers at 7;
- request immediate conclusion at the round limit;
- discard over-budget output as incomplete;
- split or narrow before one retry rather than granting more search time.

Runtime counters are authoritative. Reviewer-reported counters are telemetry,
not proof of compliance. When the runtime cannot expose or enforce tool-call
limits, the call ceiling remains a review-acceptance rule rather than a hard
spend cap. When it cannot cancel a running reviewer, do not launch competing
reviewers or builds behind it. Mark its eventual over-budget output incomplete,
then use one narrowed retry.

The default ceilings assume a review slice of at most roughly 400 human-written
lines. Keep the ceilings and split an incomplete slice rather than raising
them. Use completed review telemetry to recalibrate downward when all active
families consistently finish below half a ceiling; do not claim the ceilings
are hard enforcement unless runtime counters and cancellation prove it.

## Bounded iteration loop

Default budget: **two substantive rounds plus one resolution-only round**.

Design documents use the default budget. For an executable guard that must
exist before implementation, use a narrower budget: **one discovery round plus
one fix-verification round only**. There is no third pre-build guard round.
Remaining non-material suggestions become follow-ups; unresolved material
guard defects enter the autonomous completion ladder below before
implementation.

```text
round 1: broad independent review
         -> verify and disposition findings
         -> fix must-fix only

round 2: verify prior fixes + inspect fix delta
         -> verify and disposition findings
         -> fix remaining must-fix only

round 3: resolution-only, if material findings remain
         -> no new adjacent audit
         -> stop
```

Exit successfully as soon as there are no `must-fix` findings. Follow-ups may
remain and should be reported as non-blocking.

Round 3 ends broad reviewer discovery, not the responsibility to finish. At its
end:

- medium, hypothetical, and adjacent findings become non-blocking follow-ups;
- high possible findings use deterministic investigation or the selective
  verifier;
- verified blocker/high likely findings enter autonomous completion.

## Autonomous completion

For each remaining `must-fix` finding:

1. Prove or disprove it with code tracing, a targeted test, or a minimal
   reproduction. Drop disproved findings.
2. Apply the smallest fix that preserves the objective and non-goals.
3. Run affected validation, then ask every active reviewer family for a
   finding-scoped closure check over that fix only. The check may report only
   the unresolved prior finding or a material regression introduced by the fix
   delta; it cannot restart unrelated discovery.
4. If it remains open, make one more bounded repair attempt.
5. If a direct fix still fails, simplify, revert, or split the risky behavior
   and land the safe slice when it still satisfies the acceptance criteria.

The autonomous completion budget covers reviewer recovery and finding closure.
It allows two repair attempts per finding, one redesign restart, and up to 120
additional minutes or 120 tool calls after the normal review budget is
exhausted, when the runtime exposes those counters. A finding-scoped closure
check does not reopen broad review.

Continue autonomously while a safe path remains inside that budget. Escalate
only when at least one hard boundary is reached:

- a verified blocker survives both repair attempts and scope reduction;
- the next fix requires a new subsystem or public contract, more than roughly
  200 additional human-written lines, or a second redesign restart;
- post-round-3 closure exceeds 120 minutes or 120 tool calls;
- acceptance criteria conflict, required authority or credentials are
  unavailable, or the next action is destructive or irreversible.

Escalation must state the remaining concrete risk, attempted fixes, safe
fallbacks, and estimated additional effort. Reaching round 3 alone is never a
reason to escalate.

If a review fix materially redesigns the change, end the current reviewable
slice. First simplify or split it. When the core acceptance criteria require
the redesign and it fits the closure budget, define one new slice and run one
fresh bounded review budget. A second redesign restart crosses the escalation
threshold.

## Out-of-scope findings

Adjacent issues are useful information, not free scope. Keep them out of the
current fix loop. A nearby issue becomes in scope only when the diff:

- introduces it;
- worsens it;
- relies on the broken behavior;
- makes it newly reachable; or
- claims to repair that exact contract.

Otherwise label it `follow-up` and continue.

## Reporting

After each round, report:

- resolved panel (2 or 3 families, including `Slot C (Gemini): unavailable (<reason>)`
  whenever Slot C was unavailable or re-resolved after failure), reviewer
  completion status, and elapsed time;
- counts by `must-fix`, `verify`, `follow-up`, and `drop`;
- prior finding resolution;
- whether another round is actually required.

Lead with the landing decision: `blocked by N material findings`, `verification
needed for N disputed findings`, or `review gate passed with N non-blocking
follow-ups`.

## Verification

The normal multi-review protocol is complete when:

1. every active model family in the resolved panel completed the required round
   (Claude + GPT required; Gemini included whenever available, or explicitly
   re-resolved to A + B with its failure recorded after retry);
2. every kept finding has verified evidence and diff causality;
3. no `must-fix` finding remains;
4. any verifier was finding-scoped and introduced no new issue;
5. the review and autonomous closure budgets were respected;
6. for a design review, every active reviewer applied the architecture and
   scope lens and recorded `design_scope_lens.applied: true`; and
7. for a systemic or critical design, a fresh-context constraint challenge
   produced a current record whose gate permits this review, and that record is
   included in the review packet.

`constraint-challenge` completes independently; it does not require any
multi-review panel family or finding round.
