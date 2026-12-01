# Autopilot brief template

Two artifacts: the **charter** you persist and re-feed through the `/every`
schedules you arm yourself, and the **optional objective** you best-effort send
through the session-control SDK extension or print as a fallback for
`/autopilot`. Fill every `<SLOT>`; delete any clause that doesn't apply rather
than leaving a placeholder.

## Objective — OPTIONAL, persisted and handed to `/autopilot`

`/autopilot` is not an agent tool. After arming both reminders,
invoke the objective file in the current session through the SDK handoff as the
final tool action when targeting is safe. The handoff invokes the native
autopilot command and reads its state back to prove the exact objective was
established. Otherwise print its contents and explain that the user must paste
it to establish native autopilot. Event-driven re-briefs, the charter check,
and the hourly progress nudge continue to restore working rules and advance
ready work, but they do not replace the persistent objective.

Apply [Objective maintenance: replace, don't accumulate](../SKILL.md#objective-maintenance-replace-dont-accumulate)
when drafting or updating this file. Autopilot re-reads the work order on every
continuation; link to the authoritative plan and charter instead of copying
their history. Store only this objective body in a dedicated file such as
`docs/<run>-autopilot-objective.md`; the handoff helper preserves its interior
line structure and removes only trailing line endings to match the native
command parser:

> Work from `<PLAN_DOC>`[ for `<SCOPE>`] in `<WORKSPACE>`.
> Read the charter at `<CHARTER_DOC>` for standing rules and the plan's
> current baton for state and evidence.
>
> Outcome: `<OUTCOME>`.
>
> First milestone: `<NEXT_REAL_RUN>`. Start it early when the governing design,
> review and authority requirements permit it.
>
> Follow the plan in order and keep its current baton accurate. Use the
> charter's required process skills and push policy. Treat `<NON_GOALS>` as
> outside this run.
>
> Finish only when every item in the "`<DOD_REF>`" section is verifiably met.
> Do not substitute partial tests, code inspection, or a plausible
> implementation for the observable completion evidence named there.

Objective slots:

- **`<PLAN_DOC>`** — the durable, committed plan the run executes and updates.
- **`<CHARTER_DOC>`** — the charter containing standing rules, grants and
  reminder registry.
- **`<SCOPE>`** — the whole plan, or a bound like "phase E"; omit the clause for
  the whole plan.
- **`<DOD_REF>`** — the exact, unique heading of the Definition of Done that
  covers this run's scope. It is the objective's sole completion authority, and
  the charter and both reminders point at the same heading, so all
  surfaces stop on one condition that can't drift apart. Its items must be
  observable (tests green, the E2E scenario passes, the feature works end to
  end) so autopilot stops only when they genuinely hold.
- **`<OUTCOME>`** — the finished user-visible result.
- **`<NEXT_REAL_RUN>`** — the next real end-to-end run, written as one action
  (e.g. "run the checkout E2E suite against staging"), not a list of
  preconditions. Shared by objective and charter; it does not waive applicable
  review before deploying changed code. Testing an unchanged staging build
  does not need another review.
- **`<NON_GOALS>`** — explicit boundaries that prevent the run from expanding
  into adjacent cleanup or redesign.

## Charter — persisted to a file, re-fed on the `/every` schedules

The standing operating rules. This is the *how*; the objective owns the *what*
and the stop condition, so the charter closes by pointing back at `<DOD_REF>`.
Keep the skill manifest structured so event-driven re-briefs and both reminders
can restore the process without copying each skill's rules.

> Keep building against the plan at `<PLAN_DOC>`[ through `<SCOPE>`] in your
> `<WORKSPACE>`. Follow the required process skills below.
>
> Real end-to-end runs drive this work. Next real run: `<NEXT_REAL_RUN>`.
> If it has not run and is permitted, start it early (in the background if long)
> before or alongside continuity setup. Local runs can precede review;
> changed code gets applicable quick dual review before deployment, including
> to staging, with the narrow small-fix staging exception. Tests against an
> unchanged staging build need no new review. Keep deployment authorization
> and due design challenges.
> When a run finishes, read its result, fix the
> first real failure, and run again. Report each result honestly; a failed
> result is never hidden or overwritten, and never a gate on the next run.
> Self-written gates from earlier plans, charters or ADRs — retry caps,
> calibration or baseline rounds before a candidate, quarantines, "prove X
> before Y", frozen-candidate or receipt ceremonies — do not carry forward
> without independent support. Preserve user, repository, safety, cost,
> credential and authority boundaries, design and challenge requirements,
> and applicable review before deploying changed code. Deep review is
> reserved for production-PR preparation, with at most three rounds and an
> earlier stop when clean.
>
> Do not expand the governing skill's methodology because this run is long or
> autonomous. If the governing skill and plan do not permit a possible
> expansion, leave it out, note an optional follow-up if useful, and continue
> in-scope work without stopping to ask. Use `constraint-challenge` at design
> finalization and material direction or plan changes from blockers, new
> information or user steering, not only material added scope, authority or
> architecture. Only `CONTINUE` for an exact addition permits it.
> Time passing alone never makes a challenge due.
> Apply `development-loop`'s cross-project representation boundary; without an
> existing user grant, keep external outreach local, mark it
> `DRAFT-NOT-PUBLISHED`, and continue. Continuation means doing the concrete
> ready action, not naming or promising it.
> A genuine human-only gate is conditional: name the exact action, automatic
> resumption, and the next inspection. Follow `unattended-run`'s
> **Keep user requests visible** rule. Invoke `unattended-run` if that rule
> is no longer in context:
> after every scheduled prompt, lead the final reply with any unresolved
> user request, including the context and exact simple steps needed to act
> without scrolling back. Apply this to specialized monitors too.
> If a reminder arrives during a user-directed edit to the plan, brief, or
> charter, finish and persist that edit before reconciling; never replace an
> in-flight revision with an older persisted version.
> Apply `unattended-run`'s objective-maintenance contract to each user message
> and on resumption, replacing superseded instructions across plan, charter
> and objective.
> For a new blocker, first research how teammates solved similar issues using
> existing guidance, PRs and accessible discussions. Then use
> `constraint-challenge` to find an autonomous route within the existing
> grant. Do not message people or bypass real approval or login boundaries.
> Reuse that investigation while evidence is unchanged. Record real stalls
> briefly in the plan.
> Mark second-hand incidents unverified until their owner's result supports
> them. Keep the plan up to date so future agents can pick it up.
> Use `/dfrysinger-skills:development-loop`'s critical-path audit at run start,
> compaction or resumption, candidate movement, every phase boundary, failure,
> ownership handoff, material user direction, and each four-hour charter
> check while the Definition of Done is open. A possible real run that has not
> happened is the critical path; otherwise it is the first failure the latest
> real run showed. Assign every substantial independent ready scope to a
> separate available owner when delegation is safe, or do cheap work directly;
> name the actual dependency for each scope left unowned. The hourly progress
> nudge keeps work moving without a mandatory audit or task switch.
> For every delegated agent, keep its scope, owned path, workspace or branch,
> routable address (`name@machine` for mailbox agents, exact agent ID for
> native subagents), and expected result in the baton. Mark agents I assigned
> as first-class external owners. Read a delegate's explicit result before
> reporting its status or building on it; worktree state is not worker state.
> If no result exists, record unknown, ask once, and advance other work. Give
> every file-writing delegate its own worktree or checkout, one writer at a
> time. Keep the coordinator on integration, decisions, unblocking, and
> unowned critical-path work. `<PUSH_POLICY>`.
> Decide reversible questions yourself rather than asking me. Mechanisms
> inherited through compaction are not requirements. Record both reminders'
> kinds, identifiers, intervals, and statuses in the schedule registry.
> On each user turn, use `explain` to teach the relevant learning and what has
> been implemented, in ordinary words for someone unfamiliar with the codebase.
> Do not manufacture progress or repeat a full project report.
> `<COORDINATION>`.
> `<GRANTS>`. Stay on this course until the objective's Definition of Done
> (the "`<DOD_REF>`" section) is met. Then list all schedules, stop and verify
> every task-owned reminder, monitor and duplicate, and end this task's
> native objective. Autopilot may remain selected after the objective is met;
> do not toggle mode or change unrelated schedules or objectives as cleanup.
>
> ### Required process skills
>
> - **Governing:** `<GOVERNING_SKILL>` — owns the run's phase order and
>   completion process. Invoke it at run start and after compaction when it is no
>   longer active.
> - **Execution:** `<EXECUTION_SKILLS>` — invoke each only when the current
>   phase reaches the work it owns. Use `None` when the governing skill needs no
>   project-specific companion.
> - **Context:** `/dfrysinger-skills:self-compact` — at the governing workflow's
>   meaningful task and phase transitions, including user-directed changes,
>   or when context becomes noisy or repetitive, persist the
>   baton (including the real run in flight or next) and invoke and follow this
>   skill as the final action. Compact once for a transition, not merely
>   because a reminder fired or a compact continuation arrived.

Add this machine-readable registry to the persisted charter. Use
`PENDING_CREATION` until `manage_schedule` returns the real identifier, then
replace the identifier and set `status: live` immediately.

```yaml
schedule_registry:
  charter_check:
    kind: charter_check
    id: PENDING_CREATION
    interval: 4h
    status: pending
  progress:
    kind: progress
    id: PENDING_CREATION
    interval: 1h
    status: pending
```

Charter slots:

- **`<WORKSPACE>`** — where the work happens (e.g. "your feature worktree"), so
  a reminded agent re-confirms it's in the right tree.
- **`<GOVERNING_SKILL>`** — the skill that handed work to `unattended-run`, or
  otherwise the one process that owns the Definition of Done. For product work
  this is normally `/dfrysinger-skills:development-loop`.
- **`<EXECUTION_SKILLS>`** — only project or domain skills that own a remaining
  implementation, testing, deployment, or review phase. Do not include every
  skill currently loaded, and never include `unattended-run` itself.
- **`<PUSH_POLICY>`** — derive this from the repository's own instructions.
  When the repository gives agents an owned branch namespace and pull-request
  path, default to `Push reviewed and validated work to your own branch and PR
  whenever you need`. Use `Don't push — keep working locally for this run`
  only when the user explicitly requests local-only work or a repository rule
  forbids remote publication. Keep ordinary branch publication separate from
  approval-gated production actions such as deployment, merge-queue mutation,
  infrastructure changes, or writes to shared resources.
- **`<COORDINATION>`** — when peers share the effort:
  name every user-assigned agent, its owned scope and path, workspace or
  branch, routable address (`name@machine` or exact agent ID), expected result,
  and the surface used to monitor and unblock it. Worker status comes from the
  agent's explicit result, never from repository movement. Include: `Do not
  wait for an agent to push to main; consume its reviewed commit from its
  owned branch as soon as its integration boundary is ready.` Omit when no
  independent agents were assigned.
- **`<GRANTS>`** — the standing permissions that keep the run unattended;
  compose only the ones that apply, and keep token authorization here (not in
  the objective):
  - `Freely burn real tokens as much as you need within reason`
  - `I'm not at the computer, so raise your app to the top and test/screenshot freely`
  - `You're authorized to create a testing account and repo on <SERVICE> for me; use <EMAIL_TOOL> to check my email as needed`
  - `Run <CI/workflow systems> as much as you need within reason`

For a systemic or critical run, the charter also links the design decision
record. `unattended-run` owns and records both reminders' kinds, identifiers,
intervals, and statuses.

## Worked example

**Objective file**:

> Work from `docs/checkout-refactor-plan.md` in the checkout-refactor worktree.
>
> Outcome: the checkout flow uses the new state model and the supported
> checkout scenarios work end to end.
>
> First milestone: run `npm run e2e:checkout` against staging. Start it now if
> it has not run and applicable authorization permits it. If deploying
> changed code first, complete its applicable quick dual review.
>
> Follow the plan in order and keep its current baton accurate. Use the
> charter's required process skills and push policy. Do not redesign unrelated
> payment or account flows.
>
> Finish only when every item in the "Definition of Done" section is verifiably
> met. Do not substitute partial tests, code inspection, or a plausible
> implementation for the observable completion evidence named there.

**Charter** (persisted; re-fed on the reminder):

> Keep building against the plan at `docs/checkout-refactor-plan.md` in your
> worktree. Follow the required process skills below. Next real run: `npm run
> e2e:checkout` against staging; start it now if it has not run, fix the first
> real failure it shows, and run again, using applicable quick dual review
> before deploying changed code. Testing an unchanged staging build does
> not need another review.
> Research team precedent and use constraint-challenge when blocked. Keep the
> plan up to date so future agents can pick it up. At run start, compaction or
> resumption, candidate movement, every phase boundary, failure, ownership
> handoff, and material user direction, run
> `/dfrysinger-skills:development-loop`'s critical-path audit and assign every
> substantial independent ready scope to an available subagent when
> delegation is safe.
> Push reviewed work to the owned feature branch; merging needs its separate
> authority. Reserve deep review for production-PR preparation, at most three
> rounds, stopping earlier when clean. Decide reversible questions yourself
> within the grant. Explain meaningful learning and implemented behavior on
> each user turn, and compact at meaningful task transitions. Stay on course
> until the "Definition of Done" section is met, then stop all task-owned
> schedules and the native loop using unattended-run's Stop cleanly contract.
>
> **Required process skills**
>
> - **Governing:** `/dfrysinger-skills:development-loop`
> - **Execution:** `None`
> - **Context:** `/dfrysinger-skills:self-compact`

```yaml
schedule_registry:
  charter_check:
    kind: charter_check
    id: schedule-101
    interval: 4h
    status: live
  progress:
    kind: progress
    id: schedule-102
    interval: 1h
    status: live
```
