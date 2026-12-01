---
name: unattended-run
description: Keep every work task moving with end-to-end runs, blocker recovery, user updates and task-owned cleanup. Use when starting any design, implementation, investigation or evaluation task, attended or unattended; maintain existing continuity instead of nesting it.
---

# unattended-run

## Core rule: real end-to-end runs drive the run

An unattended run makes progress by running the target behavior end to end
for real, fixing the first real failure, and running again. Everything else
here keeps that loop alive across compactions.

- **Start an allowed real run early.** If the existing target behavior can
  execute and has no real end-to-end run yet, run the smallest integrated
  case in this turn, before or alongside continuity setup. Background it when
  long. New implementation still follows the design work order. Deploying
  changed code needs quick `dual-review`, with its narrow small-fix staging
  exception, plus applicable authorization. Tests against an unchanged
  staging build do not need a new review.
- **Name the next real run as the first milestone.** The charter and objective
  state the next real end-to-end run as an action ("run X through Y"), not as
  a list of preconditions.
- **Drop unsupported self-written gates on starting a run.** When reconciling an existing
  plan, charter, brief or ADR, do not copy gates the agent wrote for itself
  that delay a real run: calibration or baseline-only rounds before a
  candidate, run-count caps, quarantines, "prove X before Y",
  frozen-candidate or receipt ceremonies. Do not discard required design,
  challenge or pre-deployment review as "self-written." Keep user,
  repository, safety, cost, credential and authority boundaries, keep the
  Definition of Done's acceptance as completion criteria (rerun only what a
  change could affect), and never silently retry an action whose external
  side effect is ambiguous.
- **Match review to the change.** Local end-to-end runs and already-reviewed,
  authorized operations can continue alongside unrelated reviews. Complete
  due design challenges before dependent implementation and applicable quick
  dual review before deploying changed code. Review follows code changes,
  not test invocations. Tests against an unchanged staging build do not
  trigger another review. Deep review
  belongs at production-PR preparation, not
  every staging iteration. An unrelated review does not stop independent work.
- **Reminders push real runs.** Each scheduled nudge checks that real runs
  are happening and starts the next one.

Report each run's result honestly. Do not overwrite or hide a failed result;
it is information for the next run, never a gate on it.

Four mechanisms keep the run alive:

- **Event-driven governance** — `development-loop`'s critical-path audit at
  task start, compaction or resumption, candidate movement, phase boundaries,
  failures, ownership handoffs, and material user direction. Use
  `constraint-challenge` at design finalization and material changes of
  direction or plan, including blockers, new information and user steering,
  as well as material scope, authority or architecture changes.
- An **hourly progress nudge** — keeps current work and real runs moving with
  safe parallelism, without interrupting a coherent task for a plan audit.
- A **four-hour charter check** — reads the plan and charter, reconciles owner
  handoffs and both schedule entries, and runs the critical-path audit. **Arm
  both reminders with `manage_schedule` before any same-session compact.**
- An **optional `/autopilot` objective** that drives the *what* until done,
  delivered through the session-control extension and read back to confirm,
  or printed as a fallback.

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
- Do not tell the agent to call `task_complete`; the objective defines
  observable completion and the CLI handles the transition.
- Completion includes ending this task's native objective and stopping every
  task-owned schedule. Leave selected autopilot mode on so the user can
  re-task the agent; do not change mode or global defaults as cleanup.
- The SDK request bypasses the native message FIFO. Run the helper detached and
  end the current turn; its 360-second maximum confirmation wait bounds the
  watcher. To self-compact during a run, use `self-compact`, which submits
  continuation only after the session's `summary_count` shows the compaction
  landed; then end your turn. Selected autopilot mode alone does not reliably
  create the post-compact turn.
- The run does **not** need `/autopilot` to proceed; the two reminders and
  event-driven re-briefs keep it on course.

Because the handoff ends the turn, launch any long real run in the background
earlier in the same turn so it keeps going.

## When to use

- Use this for every work task, including short attended tasks. Reuse an
  active compatible run; do not create a nested charter, objective or timer
  pair for each subtask or user reply. A short task can use the existing plan
  or a concise session baton rather than a new operational document.
- Greetings, acknowledgements and direct answers with no ongoing work do not
  need a background run. Completion still reconciles any existing task-owned
  continuity. Do not confuse a side question with completion of the work.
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
governing skill's methodology (for skill evaluation, `skill-evaluation` owns
test design). Do not add infrastructure, harnesses or dependencies because the
run is long. If the governing skill and plan do not permit a possible
expansion, leave it out, note an optional follow-up if useful, and keep
advancing in-scope work without stopping to ask. At design finalization or a material direction or plan change, including one
caused by a blocker, new information or user steering, use
`constraint-challenge` before dependent work. For a material expansion of
scope, authority or architecture, only `CONTINUE` for that exact addition
permits it. A narrower permitted action may proceed without the addition.

Apply `development-loop`'s cross-project representation boundary. Without an
existing user grant for an external action, keep any useful outreach artifact
local, mark it `DRAFT-NOT-PUBLISHED`, and continue in-scope work.

Continuation means performing the concrete ready action in the current turn —
usually the next real run — not naming or promising it.

A genuine human-only gate is a conditional wait, not the end of the run. Ask
for the exact action, say the run resumes automatically when it is observed,
and name what you will inspect next. Failed setup alone is not proof that user
approval is needed.

## Try to unblock the work before escalating

For a concrete new blocker, first research how teammates solved the same or
an analogous problem. Search existing repository guidance, issues, PRs,
runbooks and accessible team discussions; reuse a supported route rather than
building a replacement service or test framework. This is read-only research,
not permission to message people or request access. Keep the search bounded
to the missing fact; no useful precedent is an honest result, not a reason to
wait indefinitely.

Then use `/dfrysinger-skills:constraint-challenge` to question the blocking
assumption and compare the smallest route that stays within the user's grant.
Do not treat a real credential, approval or policy boundary as disposable.
A material change updates the design and active plan before affected work.
Record the precedent or search result, challenge decision and next action in
the existing baton. One bounded rubber-duck pass may help with a remaining
technical question; it does not replace the challenge.

If no autonomous route remains, give the user simple, exact numbered steps:
where to go, what to select or run, and what result unlocks progress. Say what
you already tried and what will resume. Do not ask for passwords in chat.
Each scheduled response repeats the unresolved instructions as required
below. Reuse the investigation while evidence is unchanged; do not repeat
searches, brainstorms or blocked side effects on every tick.

An exclusive owner applies only to its overlapping lane; continue disjoint
ready work. Remediation is complete when the observable operational outcome
holds, not when a procedure has run.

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

Apply this rule to every run-related schedule, including specialized
monitors; instructions to avoid repetitive status reports do not suppress it.
Keep independent work moving, preserve each schedule's suspension and stop
rules, and do not create extra reminders merely to repeat a request.

## Steps

Step order is for continuity setup only. If a real end-to-end run is
permitted and has not happened, launch it early (backgrounded if long), then do
steps 1–3 while it runs.

### 1. Draft the charter and the objective
Fill both artifacts in [`references/brief-template.md`](references/brief-template.md):
the **charter** (the standing *how* — required process skills, push policy,
autonomy mandate, plan hygiene, critical-path audit, delegated ownership,
coordination, standing grants) and the **objective** (plan doc, scope,
outcome, next real end-to-end run, boundaries, and observable done-condition).

#### Objective maintenance: replace, don't accumulate

Keep the objective a concise current work order, aiming for 150-300 words.
Include the outcome, workspace, plan and charter paths, critical boundaries,
the exact Definition-of-Done heading, and the next real end-to-end run.
Keep detailed state, run results, schedules, exact owner quotes and history in
the plan or baton, not in the objective.

At each user message, assess whether it changes the outcome, scope, priority,
acceptance, authority, workspace or next action; preserve consequential
direction verbatim in the decision record. Questions and tactical suggestions
do not change the grant.

Answer the user's message and use `explain` to bring them along: briefly say
what was learned, what has been implemented and how the relevant pieces fit
together. Assume no knowledge of the codebase or technology. Distinguish
observed behavior from plans, do not invent progress, and scale the teaching
to the question rather than repeating an unchanged project tour.

When direction changes the contract, replace superseded clauses in ALL active
instruction surfaces (plan, charter, objective), moving history to linked
non-operative records while keeping unresolved requirements, owner boundaries
and valid grants. Rewrite an inaccurate objective in place and refresh it
through the SDK handoff; routine progress belongs in the baton.

For a material direction or plan change, run `constraint-challenge` against
the new route. At the resulting task transition, persist the current decision,
owners, next action and any user request, then use `self-compact` before
starting the new phase. Compact once for that transition, not again merely
because the continuation or a reminder arrived. Preserve live operations and
their owners rather than restarting them.

When reconciling an inherited plan, charter or ADR, apply the core rule: drop
self-written gates that delay a real run instead of copying them forward.
Record what was dropped in one line of the baton.

After interruption or resumption, reconcile the latest user direction,
plan/charter and native objective. Finish an incomplete objective update
through the handoff confirmation/fallback path; a file write or older receipt
does not show current activation. Preserve failed request identities and their
no-retry boundaries; leave unrelated objectives and schedules alone.

A correction about disproportionate work, or repeated internal repairs without
a better real run, requires actual recovery: find the first divergence,
replace the implicated instructions, and make the next real end-to-end run the
next action. A new priority paragraph above old instructions is not recovery.

Before each handoff, check there is one current instruction per decision,
every pointer resolves, and no historical override chain remains. A shorter
objective is not permission to narrow acceptance.

Derive the push policy from the repository's instructions. With owned agent
branches and a pull-request workflow, publishing reviewed work to that branch
is the default; local-only needs an explicit user request or repository rule.

The charter's skill manifest records one **governing skill** (the caller that
handed work here, or else the skill that owns the Definition of Done),
**execution skills** needed only in the phases they own, and `self-compact`
as the **context skill**. Planning, explanation and one-time investigation
skills are not standing dependencies. `unattended-run` never belongs in the
execution-skill manifest; invoke it when either schedule must be armed,
migrated, repaired, or stopped.

Every charter includes the `/dfrysinger-skills:development-loop` critical-path
audit, even when another skill governs the run. Run it at the events listed
under event-driven governance and on each four-hour charter check. The hourly
nudge keeps work moving without a mandatory audit or task switch. The audit:

- marks the critical path. If the target behavior can run but no real
  end-to-end run has happened yet, that run is the critical path; do it next.
  Otherwise the critical path is the first failure the latest real run showed;
- assigns every substantial independent ready scope to an available subagent
  with a separate ownership boundary, or executes cheap direct work;
  for every scope left unowned, names its actual dependency. An active owner on one lane
  does not close the audit on other ready lanes. Reviews run alongside
  permitted work, but applicable quick dual review precedes deployment of
  changed code, not tests against an unchanged staging build;
- for every delegated agent, records scope, owned path, workspace or branch,
  expected result, and a routable address (`name@machine` for mailbox agents,
  exact agent ID for native subagents) in the baton. Preserve user-assigned
  agents as first-class external owners;
- reads each delegate's explicit result before reporting its status or
  building on it, never inferring state from worktree changes. With no
  result, record `unknown`, ask once through the recorded address, and
  advance other work; with no address, record the routing gap;
- gives every file-writing delegate its own worktree, one writer at a time;
- keeps the coordinator on integration, decisions, unblocking, and unowned
  critical-path work.

When genuinely stuck, follow **Try to unblock the work before escalating**:
research team precedent, then use `constraint-challenge` for an autonomous
route. Record each real stall in
the plan in a line or two: expected, observed, first divergence, next real
run. Label second-hand reports unverified until the owner's result supports
them. "Use subagents liberally" alone is not a delegation contract; the
charter names any user-assigned roster and its coordination surface.

If the run uses skill-evaluation's efficiency projections, follow that skill's
`audit-efficiency` reference at result and failure events. It does not replace
the governing skill's authorization or experiment-design boundaries.

The plan must carry a plain **Definition of Done** covering exactly this run's
scope, under a unique heading both artifacts point at, stated as observable
results. If it is missing, write it first, normally with `design-doc`; a
bounded task gets a short design rather than a default exemption. Link its
decision record; mechanisms
inherited through compaction are not binding requirements.

Existing charters may still name a two-hour charter reminder, an eight-hour
challenge schedule, or a four-hour liveness check without an hourly nudge.
Migrate at the next safe phase boundary without interrupting a real run:
list schedules and keep legacy registry entries until replacements are live.
Reuse a matching four-hour charter check or create and confirm one; create and
confirm the hourly progress nudge separately. Persist both returned IDs and
`live` statuses, then stop superseded charter/challenge reminders and remove
their legacy entries. Re-list and require exactly one matching schedule at
each cadence before compacting. If the hourly creation fails, keep the
confirmed four-hour check live as the recovery path, mark progress pending,
and retry; do not compact yet. If the four-hour check cannot be confirmed,
keep prior schedules and their registry entries.
Time passing alone never makes a challenge due, and neither does migration.
To roll back a completed migration, use
[`references/legacy-schedule-rollback.md`](references/legacy-schedule-rollback.md)
to recreate and confirm the prior schedules before stopping both replacements,
then restore their registry entries. Existing event triggers remain valid
throughout rollback.

Persist the objective body in its own file, without the `/autopilot` prefix,
because the detached helper sends the whole file. Persist the charter
separately so either reminder can re-read the standing operating rules.

**Complete when** both files exist, no `<SLOT>` remains, both point at the same
Definition-of-Done heading, both name the next real end-to-end run as an
action, every skill in the manifest owns work that remains in this run, and the
charter contains the critical-path audit and any assigned-agent roster.

**Before compacting.** Do not compact yet. A bare compact returns to an idle prompt;
before step 2 there are no reminders or objective to create the next turn.

For a same-session handoff, complete step 2 first. Once both reminders are
live and any possible first real run is started, self-hand-off with a **soft
reset**. Build this private `self_compact` tool argument using
`self-compact`'s brief protocol:

```text
Keep: Replace the conversation with a standing brief pointing at <charter-path>,
<objective-file>, their shared Definition of Done, and the real run in flight
or next to start.

Drop: Planning history and tool output already captured by the charter.

After compaction: Check the in-flight real run or start the next one, continue this charter at step 3, invoke the objective as the last action of that turn, then end the turn so it fires; do not compact again.
```

Call `self_compact` with that one `brief` argument as the final action. Its
detached verifier submits the compact and resumes only after the matching
compaction event and checkpoint land. Missing either reminder or the verifier
makes the handoff incomplete.

Use `/new` instead only if the planning conversation must remain separately
resumable. The new-session prompt itself must invoke `unattended-run` and arm
both reminders:

```
/new Use /dfrysinger-skills:unattended-run against <brief-path>, start the
next real end-to-end run, arm the four-hour charter check and hourly progress
nudge, and keep working.
```

See the `handoff` skill for both recipes.

### 2. Arm the four-hour charter check and hourly progress nudge
Create these without the user. Persist the charter, including its **Required
process skills** manifest, where both reminders can read it — beside the plan
(e.g. `docs/<feature>-autopilot.md`) or in a session file for a throwaway run.

For a new charter, register `charter_check` (4h) and `progress` (1h), each
with `kind`, `id`, `interval`, and `status`. Run `manage_schedule action=list`.
Reuse an existing reminder only when its prompt matches the corresponding
contract below. Otherwise create and confirm each missing reminder, and
persist its returned ID and `live` status before stopping superseded
reminders. Follow the migration above for legacy charters; leave unrelated
schedules alone.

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
  the latest real end-to-end run and its result, owner routes or explicit
  blockers, and ALL independent ready scopes. If no real end-to-end run has
  happened since the last check and one is permitted, start it now. Keep
  design and challenge requirements, applicable quick dual review before
  deploying changed code, and deployment authorization. Tests against an
  unchanged staging build need no new review. Drop only unsupported self-written gates.
  For a new blocker, research how teammates solved it and use
  constraint-challenge to find an autonomous route before asking the user.
  Repair stale, missing, duplicated, or inconsistent state without disturbing a run in flight.
  If the charter records an unresolved implementation-objective handoff, repair it from its durable
  state. For `prepared`, verify native objective state and inspect the SDK
  request store by its recorded deduplication identity; record a matching
  request as `submitted`, or submit once when no request or active objective
  exists. For `submitted`, wait for the receipt to become terminal. Record
  `resolved` only after the exact objective has native `idle` or `steering`
  activation evidence. After a terminal failed receipt without that evidence,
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
  charter plus every task-owned specialized monitor; list all schedules and
  verify their absence without stopping unrelated work. Follow Stop cleanly
  to end the task-owned autopilot loop. Apply the Keep user requests visible rule:
  if a user action remains unresolved, lead the final reply with
  Action needed from you and repeat the self-contained request."
```

Arm the separate hourly progress nudge with `manage_schedule`:

```
manage_schedule action=create interval=1h \
  prompt="Keep going on the work already underway. Check that real
  end-to-end runs are happening: if one finished, read its result, fix the
  first real failure, and start the next run; if none has run and one is
  permitted, start it now. Review changed code before deployment, not each
  test run. Tests against an unchanged staging build need no new review.
  Use safe parallelism when independent work is ready or the current
  action is waiting. This hourly nudge does not interrupt a coherent task or
  require a plan audit; the four-hour charter check owns that audit. If
  genuinely stuck on a concrete new blocker, first research how teammates
  solved it, then use constraint-challenge to find an autonomous route within
  existing authority. One bounded rubber-duck pass can help with a technical
  question. Do not repeat unchanged searches or brainstorms.
  If an unresolved implementation-objective handoff is already recorded,
  invoke unattended-run and repair it exactly as its four-hour charter check
  prompt specifies; never automatically retry the same deduplication
  identity, including an `ambiguousSideEffect` receipt.
  Report each run's result honestly; a failed result is never hidden or
  overwritten, and never a gate on the next run. When the shared Definition
  of Done is verified, stop BOTH registered schedules and every task-owned
  monitor or duplicate; list all schedules and verify absence. Follow Stop
  cleanly to end the task-owned autopilot loop.
  Apply the Keep user requests visible rule: if a user action remains
  unresolved, lead the final reply with Action needed from you and repeat
  the self-contained request."
```

The charter remains authoritative for skill and compaction policy. Both
reminders carry the same off-switch; the four-hour check reconciles both
registry entries. Do not let the hourly nudge start a duplicate of a run
already in flight.

**Complete when** the registry holds both returned IDs and `manage_schedule
action=list` shows exactly one matching reminder at each cadence and no legacy
challenge schedule pointed at the charter. Do not compact in the same session
until both reminders are live.

### 3. Hand off `/autopilot` through native command invocation
After the charter exists, both reminders are live, and any possible first real
run is started, invoke the persisted objective in your own Copilot CLI session
when all of these hold:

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

It rejects empty, slash-prefixed, permission-changing, or unresolved
objectives; caps the receipt wait at 360 seconds; requires `objectiveSet: true`
and `delivery: "idle"` or `"steering"`; keeps the request output and objective
under `~/.copilot/autopilot-enqueue/`; and notifies the user if delivery cannot
be confirmed.

If neither target can be identified or the request helper is unavailable,
print this fallback and continue without blocking:

```
The native autopilot objective could not be established automatically.
Without it, the /every charter check and progress nudge repair stale state and
keep ready work moving, but do not provide the same persistent objective:

Paste `/autopilot ` followed by the complete contents of <objective-file>.
```

If `/allow-all` is needed, print it for the user; never include it in the SDK
handoff. The detached helper reports post-launch failure through its receipt and
macOS notification.

**Complete when** the detached handoff was launched as the last action, or the
fallback was printed because SDK targeting was unavailable.

### 4. Stop cleanly when the Definition of Done is met
When every Definition-of-Done item is met by its required observable result:

1. List all active schedules, not only the two registered IDs. Stop every
   task-owned schedule with `manage_schedule action=stop`: progress, charter,
   design, specialized monitors, duplicates and superseded entries, including
   any missing from the registry. Identify ownership from the task or charter
   pointers; do not stop unrelated work or guess ownership.
2. Re-list to verify every identified task-owned schedule is absent and
   persist their stopped state. An empty registry alone is not verification.
3. Finish the native objective with the host's normal completion mechanism.
   The objective being met ends the current work; autopilot may remain selected.
   Leave it selected so the user can re-task the agent.
   Do not enqueue `/autopilot off`, change `stayInAutopilot`, or otherwise
   change the user's selected mode or global defaults as cleanup. Do not
   disable a newer or unrelated objective.

**Complete when** all task-owned schedules are verified absent and the verified
task's native objective has finished. Selected autopilot mode is not unfinished
cleanup.
