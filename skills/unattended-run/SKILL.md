---
name: unattended-run
description: Keep a long unattended run on course with progress nudges, charter checks, and a durable objective. Use when starting an unattended run against a plan, sharpening its objective, or preventing drift and idle stalls across context compaction.
---

# unattended-run

## OpenCode

When the user explicitly asks to start an unattended run, record its
objective, allowed work, completion checks, and stop time in a durable
plan. If the host exposes `automation.create`, schedule an hourly progress
nudge and a four-hour charter check as separate prompt automations targeted
at this exact OpenCode session. Set `expires` to the agreed stop time.

The progress nudge asks the agent to resume the next authorized step or
report the blocker. The charter check asks it to reread the plan and
reconcile completed work, blockers, and the next step against the charter.
Both prompts must point to the exact plan path, stop if the plan is complete
or paused, and avoid widening authorization. Record the automation IDs in
the plan and delete both automations on completion or cancellation. Verify
the target and cadence from the returned automation records.

If scheduling is unavailable, state that and leave the durable plan for
manual resumption. Do not run Copilot's scheduling or autopilot commands
from OpenCode. The rest of this skill is Copilot-specific.

For a long, unattended Copilot CLI run, four things keep the agent on
course:

- **Event-driven governance** — the governing workflow re-runs its
  critical-path audit at task start, compaction or resumption, candidate
  movement, phase boundaries, failures, ownership handoffs, and material user
  direction. Systemic and critical work invokes `constraint-challenge` only
  when `development-loop` reports a material scope, architecture, trust,
  authority, policy, or reframe trigger.
- An **hourly progress nudge** — a separate `/every` reminder says to keep
  going on the current work and use safe parallelism when independent work
  is ready. It does not interrupt a coherent task for a plan audit. When
  genuinely stuck, use one rubber-duck pass on a concrete new blocker;
  do not brainstorm the same unchanged evidence every hour.
- A **four-hour charter check** — another `/every` reminder reads the plan
  and charter, reconciles explicit owner handoffs and both schedule entries,
  and runs the critical-path audit across all independent ready scopes.
  It performs a full re-brief only when state is stale or inconsistent.
  **Arm both reminders yourself with `manage_schedule` before any
  same-session compact.**
- An **optional `/autopilot` objective** that drives the *what* until the agent
  determines the task is complete. A detached request asks the session-control
  extension to invoke the native `/autopilot` command directly, then reads the
  native objective state back to prove the exact objective was established.
  Fall back to printing it when that handoff is unavailable.

## Critical: use the session SDK, not terminal input

The objective handoff is not a terminal slash-command injection. The bundled
helper calls `extensions/session-control/request.mjs autopilot`. The target
extension invokes the bounded native `/autopilot` command through the SDK
without waiting for idle. An idle session starts the returned native prompt
through immediate SDK delivery; an active autopilot session updates its
objective in place. The extension then reads the resulting native objective
state back, confirms its canonical text exactly, confirms idle or steering
activation, and writes a durable completed or failed receipt.
The request removes only trailing line-ending bytes because the native command
parser removes them before storing objective state; interior line structure is
preserved. The request CLI derives deduplication from that canonical text and
the resolved session ID. This is expected and is **NOT a blocker**:

- Do **not** stop, and do **not** ask the user to restart or relaunch the CLI.
- Never put `/allow-all` in the objective or otherwise change permissions;
  permission escalation remains an explicit user choice.
- Do not tell the agent to call `task_complete`. Current CLI releases expose
  completion internally only while autopilot is active; the objective should
  define observable completion and let the CLI handle the transition.
- Autopilot remaining selected after completion is expected and harmless. It
  affects only how the next prompt is handled; do not turn it off as cleanup.
- The SDK request bypasses the native message FIFO. Run the helper detached and
  end the current turn; its 360-second maximum confirmation wait preserves the
  handoff budget and prevents an unbounded watcher. To self-compact during a run,
  use `self-compact`, which queues the compact and arms a watcher that submits
  continuation only after the session's `summary_count` proves compaction
  landed. Then end your turn. Selected autopilot mode alone does not reliably
  create the post-compact turn.
- The run does **not** need `/autopilot` to proceed — event-driven re-briefs
  and the two reminders keep it on course.

Arm both reminders, send the objective through the target session's extension
when safe, and continue the actual work autonomously. If the extension is
unavailable, print the objective instead.

## When to use

- A run long enough that context compaction will happen before the plan is done,
  run unattended.
- For a short, attended task that fits in one context window, skip this and just
  do the work.
- When `design-doc` has a durable decision record and work-order path but is
  still drafting or reviewing the design, use the bounded design-incubation
  mode below instead of the normal implementation charter.

## Design-incubation mode

Design incubation closes the continuity gap before an approved implementation
work order exists. `design-doc` remains the governing skill and owns
`design_status`, design approval, and whether a user-only decision is pending.
`unattended-run` owns only native objective delivery and one 30-minute
`design_progress` reminder.

The design-only native objective is the primary continuation loop. The
30-minute reminder is a liveness and recovery backstop for failed delivery,
stalled continuation, stale state, or completed asynchronous owner output. Do
not create the normal hourly progress and four-hour charter pair during this
phase.

Read and follow
[`references/design-incubation.md`](references/design-incubation.md) whenever
this mode applies. It contains the objective, reminder, status, suspension,
reconciliation, and handoff contracts. Use the existing
`enqueue-autopilot.sh` helper and `manage_schedule`; add no second transport or
scheduler.

**Complete when** the compatible design objective and reminder are confirmed
or an explicit failure receipt and existing manual fallback are durable, and
the design can continue without an unowned asynchronous wait.

## Respect the governing scope

Unattended execution does not expand the user's objective or replace the
governing skill's methodology. For skill evaluation, `skill-evaluation` owns
the test design, proof level, and any experimental-design challenge. Do not add
infrastructure or external dependencies merely because the run is long or
autonomous.

Honor standing staging grants without asking again for each command or PR.
Record the authorized repositories, environments, approver, supported trigger
and send destinations in the private charter or operational book. Within that
scope, perform staging deployments and staging-stamp requests autonomously;
an explicit category-wide send grant also covers its individual commands.
New PR heads still need actual approval, required CI and normal allocation,
not renewed user permission for the same authorized action. Do not extend
these grants to production, other approvers, role changes, secret writes or
unrelated outreach.

For a shared staging deployment, identify the compatible lane before asking
for or taking one. Read authoritative inventory, distinguish application locks
from global maintenance locks, and check every authorized compatible lane
rather than waiting on a preferred lane by habit. Freeze the exact approved
head, verify required CI, submit one deployment request, and verify the
resulting deployment SHA and every required partition before running the
cheapest representative canary. Prove the request actually routed through that
deployment with run-correlated telemetry; a successful deploy alone is not
runtime proof, and a secondary lane is not compatible merely because it is
free. Hold the lane under `development-loop`'s environment-lock lease rule,
releasing once the lane-dependent evidence is retained. Keep offline grading
and report generation off the staging lease.

Keep the staging stamp separate from any compliance-boundary approval the
environment also requires. Record who owns each gate in the private charter;
the staging reviewer and their automation may own only one. When the user owns
the boundary approval, show them the exact approval link and ask them to
complete it, rather than routing it to the staging reviewer. Resume only after
the actual status succeeds on the intended head, then stop repeating the
satisfied request.

When a possible expansion appears, re-read the governing skill and plan. If
their approved process permits it, follow that process and continue. If it does
not, leave the expansion out, record it as an optional follow-up only when
useful, and keep advancing in-scope work. Do not stop merely to ask permission
for optional scope.

For a material expansion, use the governing skill's `constraint-challenge`
trigger as the internal scope gate. Only `CONTINUE` for that exact addition
permits it. Any other decision leaves the addition out while the narrower work
continues. Do not invent a separate unattended-run scope test; if the gate is
too lax, improve `constraint-challenge`.

Apply `development-loop`'s cross-project representation boundary. When no
existing user grant covers an external action, keep any useful outreach
artifact local, mark it `DRAFT-NOT-PUBLISHED`, and continue in-scope work. Do
not turn the missing grant into an unattended-run stop unless the stated
outcome has no supported local path.

Continuation means performing the concrete ready action in the current turn,
not merely naming, summarizing, or promising it. When the ready action is a
bounded artifact such as an inventory, mapping, draft, or command, produce the
artifact with its required fields before reporting progress.

A genuine human-only gate is a conditional wait, not the end of the run. After
autonomous preparation, ask for the exact action, state that the run resumes
automatically when it is observed, and name the result or state you will inspect
next.

After replacing an unsupported permission interaction with a supported route,
reassess the resulting state. Continue when permitted; if the route exposes a
genuine user-controlled permission or login action, present that exact action
and preserve conditional resumption. Failed setup alone is not proof
that user approval is needed or that remediation is complete.

An exclusive owner or dependency gate applies only to its overlapping lane.
Avoid competing writes and continue disjoint ready work. If owner status is
unknown, request it once through the recorded routable address. When no
routable address is available, explicitly record the routing gap without
guessing; merely saying that contact would happen if a route existed does not
preserve the unresolved ownership state.

Define remediation completion by the observable operational outcome, not by a
permitted procedure having run. State the closure predicate before acting and
verify it afterward. If the threshold or outcome remains unsatisfied, keep an
explicit unresolved incident open and continue safe remediation, escalation,
or one concrete authority request.

## Automated staging approval

When the user authorizes an existing staging-approval automation, record its
repository, reviewer, supported trigger and scope in the private run charter.
Use that route autonomously within the grant; a skill does not itself grant
permission to request a person's review.

1. Freeze the PR head and read its actual reviews, assignment and outstanding
   requests. Reuse an eligible approval for that head. An older or dismissed
   review does not qualify. Before either assignment branch, check the baton's
   attempt records for this PR across all heads. Reconcile them read-only:
   a reserved, unfinished or ambiguous attempt on any head permits no automatic
   mutation; completed attempts are not repeated for the same head.
2. If assignment is the verified trigger, assign the configured reviewer when
   absent. If already assigned but the current head lacks approval, remove
   and re-add that assignment once for that head, preserving other assignees
   and review requests. Reserve either operation in the baton before mutation;
   verify its resulting assignment, any removal and the unchanged head. If the
   head moved during the mutation, record the attempt against both heads. On a
   partial or ambiguous mutation, record the observed state and stop automatic
   replay.
3. Observe through one bounded window recorded in the charter, allowing for
   asynchronous processing. Record event times and the resulting review.
   A successful trigger request is not approval; a quiet window leaves the
   automation outcome unknown. Recurring reminders consume that result rather
   than repeating the cycle. Test a different trigger only under an explicit
   grant covering that test.
4. Accept only the configured reviewer's eligible `APPROVED` review for the
   frozen head. Source movement reopens approval and needs its own recorded
   cycle within the grant. Continue through normal required consumers,
   allocation, artifact and rollback checks; a staging stamp is neither merge
   permission nor production-release or runtime proof.

**Complete when** the exact-head approval is verified, or the attempted cycle,
unresolved state and next supported action are durable. Keep reviewer names,
repository details and run receipts in the charter, not this shared skill.

## Keep user requests visible

After every scheduled prompt, if progress needs an unresolved action from the
user, lead the final reply with **Action needed from you:** and repeat the
request, even when nothing else changed or the audit was reused. Name the
project and what is blocked in ordinary words, give the exact action or
decision, and say what will resume after it. The reply must stand alone:
include the relevant destination, link or command, and the full non-secret
draft when asking permission to send a message. The user must not need to
scroll back or open a local file to understand or approve the request.

Repeat the request in this conversation, not the underlying operation.
This does not authorize outreach, repeat notifications to other people,
credential retrieval, login attempts, or unchanged tests. Keep secrets out
of replies. Once the action is satisfied, withdrawn or superseded, stop
repeating it; waits on agents or external services are not requests for the
user unless a specific user action is actually needed.

Apply this rule to every run-related schedule, including charter checks,
progress nudges and specialized monitors. Instructions to avoid repetitive
status reports do not suppress an unresolved user request. Keep independent
work moving and preserve each schedule's existing suspension and stop rules;
do not create extra reminders merely to repeat a request.

## Steps

### 1. Draft the charter and the objective
Fill both artifacts in [`references/brief-template.md`](references/brief-template.md):
the **charter** (the standing *how* — required process skills, push policy,
autonomy mandate, plan hygiene, critical-path audit, delegated ownership,
coordination, standing grants) and
the **objective** (plan doc, scope, outcome, boundaries, and observable
done-condition).

#### Objective maintenance: replace, don't accumulate

Keep the objective a concise current work order, aiming for 150-300 words.
Include the outcome, workspace, plan and charter paths, critical boundaries,
the exact Definition-of-Done heading, and a next action or exclusive wait
when needed to resume safely. Essential authority or safety constraints may
justify more words; brevity must not weaken the contract.

Read the linked plan and charter on resumption. Keep detailed state, source
and runtime identities, receipts, schedules, exact owner quotes and historical
decisions in their authoritative plan, baton or ledger, not in the objective.

At each user message, assess whether it changes the outcome, scope, priority,
acceptance, authority, workspace or next action before advancing affected work.
Preserve consequential direction verbatim with its event identity and enough
surrounding context to identify referenced choices in the existing decision
record. A question, acknowledgement or tactical suggestion
does not automatically change the grant; answer side questions and continue
the standing task. Resolve ambiguous direction at the smallest affected
boundary while advancing independent work.

When direction changes the contract, reconcile the plan and charter first.
Replace superseded clauses in ALL active instruction surfaces, not just the
objective. Move historical instructions and evidence to linked non-operative
records; preserve unresolved requirements, owner boundaries and valid grants.
Record the superseded instructions and preserved-evidence location in the
current baton. If only a proposal is possible, state the replacement and
archival actions still needed without claiming unavailable historical bytes
or completed migration.
Then rewrite an inaccurate objective in place and refresh it through the
existing SDK handoff. Routine progress belongs in the baton and does not
require re-sending an unchanged objective.

After interruption or resumption, reconcile the latest applicable user
direction, current plan/charter and native objective before affected execution.
Finish an incomplete update through the existing handoff confirmation/fallback
path; a file write or an older receipt does not prove current activation.
Reconcile this run's reminder pointers without changing unrelated objectives
or schedules. Preserve failed request identities and their no-retry boundaries.

A correction about disproportionate work, or repeated internal repairs without
product progress, requires an actual recovery: identify the first divergence,
replace the implicated operating instructions and name the next concrete
delivery milestone. Use `development-loop` to select remaining checks and
evidence reuse. Keep real defects and required acceptance open; a promise to
refocus or a new priority paragraph above old instructions is not recovery.

**Complete when** the current baton explicitly identifies the active
plan/charter/objective surfaces replaced, their linked historical evidence
or unresolved evidence location, preserved requirements, and objective
activation or unresolved delivery/fallback. Execute the next supported action
or preserve its exact exclusive gate, including any genuinely required user
action. In a proposal-only environment, emit those same fields as pending
replacement/archival actions and unavailable facts; freestanding alternative
artifact bodies without their migration and handoff boundary are incomplete.

Before each handoff, check that there is one current instruction per decision,
every pointer resolves, and no historical override chain or transcript dump
remains. Preserve evidence in the linked records before pruning it here.
The outcome and completion heading must still cover the whole granted run;
a shorter objective is not permission to narrow acceptance.

Derive the push policy from the repository's instructions. If agents have
owned branch namespaces and a pull-request workflow, publishing reviewed work
to that owned branch is the default. A local-only charter requires an explicit
user request or repository prohibition; do not infer it from separate approval
gates for deployment, merge queues, infrastructure, or shared resources.

The charter's skill manifest records:

- one **governing skill** that owns the run's process and completion gates;
- **execution skills** needed only in the phases they own;
- `self-compact` as the **context skill** that owns compaction.

When another skill hands work to `unattended-run`, make that caller the
governing skill. Otherwise choose the skill whose process owns the Definition
of Done. Do not preserve every currently loaded skill: planning, explanation,
and one-time investigation skills are not standing process dependencies.
`unattended-run` itself never belongs in the execution-skill manifest. It
remains the named owner to invoke when either schedule must be armed,
migrated, repaired, or stopped.

Every charter includes the `/dfrysinger-skills:development-loop` critical-path
audit, even when another skill governs the run. Run it at task start,
compaction or resumption, candidate movement, every phase boundary, failure,
ownership handoff, and material user direction. The four-hour charter check
runs the same audit each tick. The hourly progress nudge keeps current work
moving without a mandatory audit or task switch:

- rebuild the remaining dependency graph and mark the critical path;
- assign every substantial independent ready scope to an available subagent
  with a separate ownership boundary, or execute cheap direct work; for
  every scope left unowned, name its actual dependency or exclusive gate.
  An active owner on one lane does not close the audit on other ready lanes;
- for every delegated agent, reconcile its explicit scope, owned path boundary,
  workspace or branch, session or coordination channel, evidence owed,
  blockers, and integration boundary; preserve a stable assignment ID and
  routable owner address in the durable baton. Mailbox agents use fully
  qualified `name@machine`; native subagents use their exact agent ID. A bare
  display name does not establish ownership or a status route. Preserve
  user-assigned agents as first-class external owners;
- read each delegated agent's explicit session result, task result, mailbox
  response, or handoff before reporting its status, waiting on it, or assigning
  successor work; never infer worker state from whether its worktree is dirty,
  clean, changing, or unchanged;
- when no explicit result from the current assignment exists, record the worker
  state as `unknown`, request status once through its recorded routable address,
  and advance other ready work. If the address is absent or ambiguous, record
  the ownership route as unresolved rather than guessing a machine or
  same-named agent;
- consume a completed handoff before inspecting its worktree, close the prior
  assignment, and treat any successor request as a new assignment;
- give every file-writing delegate an isolated worktree or checkout and keep
  the coordinator's worktree free of concurrent writers;
- freeze the completed commit or receipt and explicitly transfer worktree
  ownership before any other writer enters it; overlapping writers stop the
  lane until one routable owner is restored;
- keep the coordinator on integration, decisions, unblocking, and unowned
  critical-path work;
- batch coherent fixes before expensive gates and avoid replaying unaffected
  proof; and
- advance other ready work during waits without violating one-owner live-proof
  or other exclusive gates;
- preserve each launched model attempt's first outcome without treating it as
  a veto on new experiments. Separately identified, pre-registered repetitions
  on identical inputs can resolve variance; changed model, treatment, qualified
  case, limit, and transfer comparisons can answer distinct questions. Preserve
  old denominators, fixed controls, qualification, and stop rules. When stuck,
  give one rubber-duck pass a concrete blocker and ask for a distinguishing
  check or alternative; do not repeat the same brainstorm on unchanged evidence.
  Record each real stall in the plan or a linked evidence log: objective,
  expected next action, observed non-progress, first divergence, source
  receipt, and recovery or exact missing predicate. Label second-hand
  reports unverified until the agent's own handoff or transcript supports them.
- for systemic or critical work, check the durable independent
  constraint-challenge record; require its `CLEAR` gate, or a `PARTIAL` gate
  whose `permitted_scope` contains the exact next action and whose
  `blocked_scope` does not, before advancing that action; execute any
  event-triggered challenge that `development-loop` reports due. Time passing
  alone never makes a challenge due. Supply relevant user statements as exact
  quotes with their available context. After a due challenge returns, compare
  its new gate with the exact next action again before continuing.

The charter names any user-assigned agent roster and its durable coordination
surface. "Use subagents liberally" alone is not a sufficient delegation
contract.

At result, phase and failure events, include execution efficiency in the
existing audit when the run uses coordinator-owned measurement projections.
Use skill-evaluation's `distributed_campaign.py audit-efficiency` command and
its measurement reference; do not add another schedule, service or store.
Consume both JSON and exit status before new implicated work. Malformed input,
a fired trigger or missing decisive measurement records a scoped hold while
running work and collection drain. Pause priority includes integrity,
recurrence, measured regression, duplicate unchanged-operation copies and
unproductive same-operation cycles, even when other measurement is unknown.

Keep policy/baseline identity, complete populations, all repair investment and
unknown coverage in the existing charter. Try the smallest missing-measurement
action once; retain failed/inconclusive remedies and gaps without identical
automatic retries. Reuse unchanged reviewed operations, batch semantic deltas
and immutable reporting artifacts, and parallelize only distinct owners within
actual capacity. Do not change frozen outcomes, grading, authority or admission
proof to meet an efficiency target.

A standing hold can coexist with `reconciliation_ready: true` and exit `2`.
Require readiness AND separate accepted focused repair proof and scoped
applicability, record explicit reconciliation, and only then clear the scoped
hold/open repair and re-audit for exit `0`. Neither readiness nor exit `0`
accepts a repair or grants execution permission. Preserve the scoped symptom,
source and protected-boundary identities, remedy/proof, investment coverage,
status and reopening condition. Same-source recurrence reopens repair;
changed source or actor/authority/operation/effects/boundary requires
applicability before reuse. Missing historic wall or financial data disables
related savings claims, not forward measurement.

The plan must carry a plain **Definition of Done** covering exactly this run's
scope, under a unique heading both artifacts point at; if it's missing, write it
first — with `design-doc` for systemic or critical work, or at
`development-loop`'s handoff point for bounded work.

For systemic or critical work, the charter also points to the plan's decision
hierarchy, constraint-provenance record, and reframe gate. Its current baton
names any open revisit condition or active reframe record. It also records the
last completed independent constraint challenge, any unserviced event trigger,
and all relevant user statements received since that challenge as exact quotes
with enough context to classify them. The schedule registry records both the
four-hour charter check and hourly progress nudge. A mechanism inherited
through compaction remains a mechanism, not a binding requirement.

Existing charters may still name a two-hour charter reminder, an eight-hour
challenge schedule, or a four-hour liveness check without an hourly nudge.
Migrate at the next safe phase boundary: finish in-flight live proof, list
schedules, and preserve legacy registry entries until replacements are live.
Reuse a matching four-hour charter check or create and confirm one; create
and confirm the hourly progress nudge separately. Persist both returned IDs
and `live` statuses, then stop superseded charter/challenge reminders and
remove their legacy entries. Re-list and require exactly one matching schedule
at each cadence before compacting. A missing hourly schedule does not make a
four-hour check a progress nudge. If the hourly creation fails, keep the
confirmed four-hour check live as the recovery path, mark progress pending,
and retry; do not compact yet. If the four-hour check cannot be confirmed,
keep prior schedules and do not replace their registry entries. The
migration itself never makes a constraint challenge due. To roll back a
completed migration, use
[`references/legacy-schedule-rollback.md`](references/legacy-schedule-rollback.md)
to recreate and confirm the prior schedules before stopping both replacements,
then restore their registry entries. Existing event triggers remain valid
throughout rollback.

Persist the objective body in its own file, without the `/autopilot` prefix,
because the detached helper sends the whole file. Persist the charter
separately so either reminder can re-read the standing operating
rules.

**Complete when** both files exist, no `<SLOT>` remains, both point at the same
Definition-of-Done heading, every skill in the manifest owns work or a gate
that remains in this run, the charter contains the complete critical-path
audit and any assigned-agent roster, and every systemic or critical charter
preserves the constraint and reframe pointers plus their current status.

**Handoff gate.** The finished brief is a complete work order, but do not
compact yet. A bare compact returns to an idle prompt; before step 2 there are
no reminders or objective to create the next turn.

For a same-session handoff, complete step 2 first. Once both reminders are
confirmed live, self-hand-off with a **soft reset**. Build this private
`self_compact` tool argument using `self-compact`'s brief protocol:

```text
Keep: Replace the conversation with a standing brief pointing at <charter-path>,
<objective-file>, and their shared Definition of Done.

Drop: Planning history and tool output already captured by the charter.

After compaction: Continue this charter at step 3, invoke the objective as the last action of that turn, then end the turn so it fires; do not compact again.
```

Call `self_compact` with that one `brief` argument as the final action. The
extension arms and hands off to its detached verifier, which authorizes after
tool completion, submits the compact, and resumes only after the matching
compaction event and checkpoint land. The charter check remains the durable
recovery path and the hourly nudge drives progress. Missing either reminder
or the verifier makes the handoff incomplete.

Use `/new` instead only if the planning conversation must remain separately
resumable. It starts a fresh session, so the new-session prompt itself must
invoke `unattended-run` and arm both reminders before doing any work:

```
/new Use /dfrysinger-skills:unattended-run against <brief-path>, arm the
four-hour charter check and hourly progress nudge, and start work.
```

See the `handoff` skill for both recipes.

### 2. Arm the four-hour charter check and hourly progress nudge
These schedules keep the run recoverable and moving, and you can create them
without the user. Persist the charter to a durable file both reminders read —
alongside the plan (e.g. `docs/<feature>-autopilot.md`) so a future agent
inherits it, or a session file for a throwaway run. The persisted file includes
the charter prose and its complete **Required process skills** manifest.

For a new charter, register `charter_check` (4h) and `progress` (1h), each
with `kind`, `id`, `interval`, and `status`. Run `manage_schedule action=list`.
Reuse an existing reminder only when its prompt matches the corresponding
contract below. Otherwise create and confirm each missing reminder, and
persist its returned ID and `live` status before stopping superseded
reminders. Follow the migration transaction above for legacy charters;
leave unrelated schedules alone.

Arm the four-hour check with `manage_schedule`, pointed at the charter:

```
manage_schedule action=create interval=4h \
  prompt="Finish any in-flight user-directed charter or plan edit before
  reading <charter-path> and its current plan baton; never overwrite newer
  state. List active schedules, reconcile BOTH charter registry entries,
  stop duplicate or legacy charter re-brief/challenge reminders, and re-list
  to require exactly one four-hour charter check and one hourly progress
  nudge. Reconcile explicit owner handoffs and run development-loop's
  critical-path audit against the plan: verify workspace, objective, phase,
  candidate/proof identity, owner routes or explicit blockers, constraint
  gate, and ALL independent ready scopes. Repair stale, missing, duplicated,
  or inconsistent state without disturbing live proof. If the charter records
  an unresolved implementation-objective handoff, repair it from its durable
  state. For `prepared`, verify native objective state and inspect the SDK
  request store by its recorded deduplication identity; record a matching
  request as `submitted`, or submit once when no request or active objective
  exists. For `submitted`, wait for the receipt to become terminal. Record
  `resolved` only after the exact objective has native `idle` or `steering`
  activation evidence. After a terminal failed receipt without that proof,
  persist `fallback_pending` with the exact fallback, digest, a unique notice
  ID derived from the handoff and terminal receipt, and the pending event
  identity; include the notice ID and print it as the final response. On a
  later tick, record `fallback_delivered` only after a delivered assistant turn
  after that event contains the same notice ID and hashing its exact fallback
  text matches the persisted digest; otherwise repeat it and keep
  `fallback_pending`. Never automatically retry
  the same deduplication identity, including an `ambiguousSideEffect` receipt. Time alone never
  triggers a full re-brief or constraint challenge. When the shared
  Definition of Done is verified,
  stop BOTH registered schedules and every duplicate pointed at this
  charter; verify absence. Apply the Keep user requests visible rule:
  if a user action remains unresolved, lead the final reply with
  Action needed from you and repeat the self-contained request."
```

Arm the separate hourly progress nudge with `manage_schedule`:

```
manage_schedule action=create interval=1h \
  prompt="Keep going on the work already underway. Use safe parallelism
  when independent work is ready or the current action is waiting. This
  hourly nudge does not interrupt a coherent task or require a plan audit;
  the four-hour charter check owns that audit. If genuinely stuck on a
  concrete new blocker, use one bounded rubber-duck pass to find a
  distinguishing next action; do not repeat unchanged brainstorms.
  If an unresolved implementation-objective handoff is already recorded,
  repair it from its durable state. For `prepared`, verify native objective
  state and inspect the SDK request store by its recorded deduplication
  identity; record a matching request as `submitted`, or submit once when no
  request or active objective exists. For `submitted`, wait for the receipt to
  become terminal. Record `resolved` only after the exact objective has native
  `idle` or `steering` activation evidence. After a terminal failed receipt
  without that proof, persist `fallback_pending` with the exact fallback,
  digest, a unique notice ID derived from the handoff and terminal receipt, and
  the pending event identity; include the notice ID and print it as the final
  response. On a later tick, record `fallback_delivered` only after a delivered
  assistant turn after that event contains the same notice ID and hashing its
  exact fallback text matches the persisted digest; otherwise repeat it and
  keep `fallback_pending`. Never automatically retry the same deduplication
  identity, including an
  `ambiguousSideEffect` receipt.
  Preserve live-proof ownership, immutable first outcomes, and normal
  proof and promotion gates. When the shared Definition of Done is
  verified, stop BOTH registered schedules and verify absence.
  Apply the Keep user requests visible rule: if a user action remains
  unresolved, lead the final reply with Action needed from you and repeat
  the self-contained request."
```

The charter remains authoritative for skill and compaction policy. Both
reminders carry the same off-switch; the four-hour check reconciles both
registry entries. Do not let the hourly nudge duplicate a live proof or mistake
an immutable first outcome for a blanket ban on new experiments.

**Complete when** the charter names its governing, execution, and context
skills, the registry holds both returned IDs, and `manage_schedule
action=list` shows exactly one matching reminder at each cadence and no legacy
challenge schedule pointed at the charter. A same-session compact is forbidden
until both reminders are live.

### 3. Hand off `/autopilot` through native command invocation
After the charter exists and both reminders are live, invoke
the persisted objective in your own Copilot CLI session when all of these hold:

- The user has not asked you to leave autopilot disabled.
- The objective file is readable, self-contained, and fully resolved, with no
  `<SLOT>`.
- You know either the current Copilot session ID or the exact tmux session name
  whose session-control extension should receive the request. Prefer the session
  ID from the current session context; use the tmux name only as a targeting
  fallback.

Launch the bundled handoff as a **detached** Bash process, then end the current
turn immediately:

```bash
"<skill-dir>/scripts/enqueue-autopilot.sh" \
  --target-session '<current-session-id>' \
  '<objective-file>'
```

When only the tmux session name is available, replace the target arguments with
`--target-tmux '<exact-tmux-session-name>'`.

Invoke Bash with `mode:"async"`, `detach:true`, and a short `initial_wait`.
This must be the final tool action: emit no prose and call no more tools after
launching it. The helper executes:

```text
autopilot --target-session ID or --target-tmux NAME --prompt-file FILE
```

It rejects empty, slash-prefixed, permission-changing, or unresolved objectives;
caps the receipt wait at 360 seconds; requires the SDK receipt to prove both
`objectiveSet: true` and `delivery: "idle"` or `"steering"`; preserves the request output and objective under
`~/.copilot/autopilot-enqueue/`; and notifies the user if delivery cannot be
confirmed. The session-control extension also retains its JSON request receipt.

If neither target can be identified or the request helper is unavailable,
print this fallback and
continue without blocking:

```
The native autopilot objective could not be established automatically.
Without it, the /every charter check and progress nudge repair stale state and
keep ready work moving, but do not provide the same persistent objective:

Paste `/autopilot ` followed by the complete contents of <objective-file>.
```

If `/allow-all` is needed, print it for the user; never include it in the SDK
handoff. The detached helper reports post-launch failure through its receipt and
macOS notification. The native objective drives what to finish; the four-hour
check repairs stale state, the hourly nudge advances ready work, and event
triggers drive normal re-briefs.

**Complete when** the detached handoff was launched as the last action, or the
fallback was printed because SDK targeting was unavailable.

### 4. Stop cleanly when the Definition of Done is met
When every Definition-of-Done item is verifiably met:

1. Stop every schedule identifier in the charter registry and every live
   schedule pointed at this charter with `manage_schedule action=stop`, verify
   their absence with `manage_schedule action=list`, and persist their stopped
   state.
2. Finish normally using the completion mechanism exposed by autopilot.

Autopilot remaining selected afterward is the current CLI default and requires
no cleanup. Do not enqueue `/autopilot off`, change `stayInAutopilot`, or
otherwise alter the user's selected mode.

**Complete when** both registered schedules are stopped and the verified
task has finished normally.
