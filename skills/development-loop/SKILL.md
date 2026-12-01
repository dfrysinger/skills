---
name: development-loop
description: Build and ship a change with a proportionate durable design, early end-to-end runs, targeted fixes, and quick dual review before deploying changed code. Use when fixing bugs, building features, refactoring, changing UI, apps, services, agent workflows, pipelines or SDKs, and before claiming readiness or landing.
---

# development-loop

The loop is short:

1. Start `unattended-run` by default and understand the goal.
2. Write or update a proportionate `design-doc`, then make the first slice.
3. Run it end to end for real on an authorized local path as soon as possible.
4. Fix what the real run shows and repeat until it does what the user asked.
5. Complete quick `dual-review` before deploying changed code.
6. Finish acceptance, review the production-ready PR, then land.

Real runs early and often are the whole method. Everything else in this
skill supports that loop or keeps it safe.

## Run it end to end first

As soon as the changed behavior can execute, make the next action the
cheapest real run through the whole user-visible path. In order of
preference:

- the project's existing end-to-end test,
- a small integrated canary on an already-authorized path,
- one real case pushed through the existing runner, CLI, app or tools.

Prefer a local run through the integrated path when practical. Review changed
code before deploying it to staging, using `dual-review`'s small-fix exception
when applicable. Tests against an unchanged staging build
do not need a new review. Review follows code changes, not test invocations.

Use the real model, real service and real data path when the behavior depends
on them. Do this before writing new harnesses, fixtures, mocks, unit tests,
receipt formats, validators, calibration rounds or extra readiness checks.
Do the proportionate design and its finalization challenge, but do not wait
for review to finish before an otherwise authorized local run.

The run must exercise the changed behavior. A run of only the control or
baseline arm, a mock, or a path that skips the new code is not the end-to-end
run. When the goal is a comparison, the first run includes the candidate and
its reference side by side, even at small scale.

When changing a consumer of saved results, include a representative pre-change
result through its supported reuse/cache path and check the meanings it must
retain. Keep that input before editing if needed; fresh output alone doesn't
check compatibility.

When changing a wait, guard or completion decision, distinguish pending,
confirmed absence, success and terminal failure. Use current evidence; missing
or stale observations are not success. Exercise the affected completion order
through the real owning path so a new wait cannot hide an independent terminal
result.

Shrink the case count, not the integration path. An existing helper that
bypasses the missing service, adapter or authorization boundary is not the
first slice. If that connection is missing, make only that connection and run
one case through it. Don't rerun an already-proven component while leaving
the requested integration disconnected.

If a build, wrapper or install can select different code, confirm what the real
consumer assembled or loaded using an existing resolved path, version, load
observation or distinguishing result.

Put only prerequisites for that first observation ahead of it. Initial
startup and required access may be necessary; restart testing, rollback
qualification and scale testing normally belong after the first canary.
Keep those completion requirements, but don't turn them into startup gates.

Prefer an already-authorized route. Any approval for a particular revision,
deployment, resource or scope stays limited to it. Before changing that target,
check the authority for the exact proposed operation; if it is missing, keep
that operation pending and advance the allowed local integration instead.

When the production-grade setup for the real path (infrastructure as code,
secret backends, networking, permissions) isn't ready, get a first real
result through the quickest safe temporary route the user has authorized: a
throwaway test resource, a manual step, an offered login. Productionize after
the real run shows the code works. Don't make the permanent setup a
prerequisite for testing the code.

A failed or partial run is progress. It tells you what is actually broken.
Read the output, fix the first real failure, and run again. Do not answer a
failed run by adding another prerequisite before the next run.

Rules you wrote yourself in a plan, charter, brief or schedule are not
requirements for starting a run. Run-count caps, calibration before a
candidate, quarantines, "prove X before Y", "frozen candidate", "complete
acceptance set" and similar self-made gates should be dropped when they delay
an authorized local run. Preserve required design finalization, material-change
challenges, applicable pre-deployment review, and final acceptance. The user,
repository policy, and genuine safety, cost, credential or authority boundaries
still govern every run. If one blocks a path, name it and run the closest real
path that is allowed.

Running early doesn't lower the bar for finishing. The user's Definition of
Done still decides when the work is complete; check it proportionately,
rerunning only what a change could affect. Never silently retry an action
whose external side effect is ambiguous.

Days of preparation with no real end-to-end run is a defect. Stop and run
the real thing.

## When smaller tests are worth it

Write intermediate tests, harnesses, fixtures, probes or unit tests only to:

- diagnose a specific failure that a real run showed, when the real run is
  too slow or too coarse to pinpoint it, or
- leave a small durable regression test for a bug you fixed, checking it
  detects the original failure using retained input or pre-fix behavior when
  practical.

Reuse the project's existing test setup. Don't build a new framework, ledger
or evidence format. A helper that prints PASS, a mocked success, or a call
that returned 200 is not evidence the user-visible result happened. Check the
actual result.

## Diagnose to the real cause

When something fails, find where it actually goes wrong before changing code:

1. Read the real run's output, logs and resulting state.
2. Trace the input through the code to the first place the result diverges.
3. Use existing debug surfaces (console, logs, API, CDP) before editing.
4. Add one small probe only for a question the first three can't answer.

Stop at the earliest verified divergence, not a label like "caching is
broken." Don't weaken the success criterion to make a failure go away. If you
can't find the cause, say so plainly and keep it labeled as a hypothesis. A
`rubber-duck` pass can help with one stubborn hypothesis.

For a UI bug, capture the failing screen with `visual-proof` before editing,
under the screenshot scope in "Review changes before deployment" below.

## Size the change

Use `design-doc` for almost every change. Bounded work gets a short durable
design covering the outcome, existing path to extend, scope, risks and real
acceptance check. Only genuinely trivial fixes, such as a typo or mechanical
correction with no design decision, may skip it; record why. Always honor an
explicit request for a design document.

Use the fuller design for authentication or authorization, public contracts,
schema, migrations or stored data, shared concurrency, security or privacy
boundaries, production infrastructure, or a new subsystem. Get to a real run
as soon as the first slice can execute.

**Reuse before extending; extend before creating.** Look for the existing
helper, component, state owner, API or test setup that can carry the current
need. Prefer a small extension of the appropriate existing owner over a new
abstraction or service. Create something new only for a concrete gap that
reuse or a reasonable extension cannot address; explain that gap, not a
hypothetical future use.

Follow the repository's existing architecture and patterns. Read the nearest
sibling code before adding a handler, model or test, and match its naming,
validation, error handling and data-access conventions. Make a necessary
architectural departure explicit in the design rather than introducing a
parallel pattern inside a local fix. Keep unrelated refactors out of the diff.

Use `constraint-challenge` at design finalization and before following a
material change in direction or plan, whether it expands, narrows or replaces
the approach. Blockers, new evidence and user steering can all trigger it.
Update the design and challenge the changed decision, not the whole task
after every failed test. Continue unchanged, authorized local runs while that
decision is pending; a changed trust boundary needs its own clearance.

Apply the challenge's decision to the exact next action, not merely the same
project. Reuse its result while the actors, authority, operation, effects and
protected boundary are unchanged. When the decision narrows or reframes the
approach, update the work order before affected implementation. An unresolved
addition blocks that addition, not independent authorized work. The
[`constraint-challenge` decision rule](../constraint-challenge/SKILL.md#decision-rule)
owns these judgments; do not add another gate-label scheme or ledger here.

Repeated repairs that only move a failure between internal boundaries without
end-to-end progress are a reason to revisit the approach, not add another
subsystem. Diagnose the failure before challenging the proposed response.

## Critical-path audit

At task start, resumption, phase/candidate movement, failure, handoff, material
direction or a wait, audit the critical path. Keep it quick:

1. If no real end-to-end run has happened yet and an authorized path is
   possible, that run is the critical path. Do it next. If the run requires
   deploying changed code, complete applicable review and authority
   prerequisites first. An unchanged staging build needs no fresh review
   merely to run tests against it.
2. Otherwise, the critical path is the first failure the latest real run
   showed. Fix it and run again.
3. List other ready work. Do cheap items directly; delegate substantial
   independent items.

Don't re-audit when nothing has changed. An audit is not progress; a real run
is.

## Delegation and ownership

Give every writing delegate its own isolated worktree or checkout. One owner
writes each scope at a time. Record each assignment's owner, scope, branch
and expected result.

Read a delegate's actual returned result before reporting its status or
building on its work. A clean or changing tree tells you nothing about
whether a worker succeeded. If a result is missing, mark it unknown, ask once
through the known route, and keep going on other work.

## Safety and authority

- Don't write to production, touch real credentials, or act on real users'
  accounts beyond what the user authorized. Owned staging and test environments
  still require authority for the exact operation, revision and effects, plus
  the applicable pre-deployment review.
- Real-account login, MFA, JIT and account selection are a human handoff. Get
  the real sign-in page up and working, then ask the user to act, then check the
  result. Don't inspect cached credentials or switch accounts to get around
  it. If the user is away and `agent-help` is available, notify once and keep
  working on other things.
- Repository-local branches, commits and PRs follow the repository's rules
  and the run's push policy.

Before adding a security control, name the protected asset, the actual actor
and who controls its choices, the operation to prohibit, and the independent
requirement or policy that makes it unauthorized. Classify control per
operation and influence path, not an entire process merely because it calls
a model. Owner-reviewed deterministic orchestration remains owner-controlled
unless another actor can alter or invoke it outside that approval.

Distinguish an attacker or model expanding its authority from an owner's
deliberately authorized action. A deliberate owner grant is not privilege
escalation; preserve independently required mediation and external policy
limits without inventing a blanket restriction on the owner's choices.
If that distinction is unresolved, return to design and `constraint-challenge`
rather than inventing a guard. That skill owns the detailed
[actor and authority analysis](../constraint-challenge/SKILL.md#method).

Preserve consequential user decisions verbatim with stable event identifiers
in the existing decision record; summaries do not replace their authority.

Representing the user in another project is a separate external action.
Creating or commenting on cross-project issues, tagging people, contacting
teams, requesting platform changes, or opening legal, privacy, security or
compliance consultations requires an explicit standing or task-specific user
grant covering that action. `constraint-challenge` cannot supply this grant.
Without one, prepare a draft or optional follow-up and continue all in-scope
work; do not stop merely to request permission for optional outreach. Hand off
to the user only when the stated outcome truly requires the external action
and no supported local alternative remains.

## Report honestly

Use `explain` each user turn to describe meaningful system context learned or
implemented: what owns the behavior, what changed, and any known limits.
Scale the explanation to what changed; do not repeat an unchanged report.

Say what you actually ran and what it showed. Don't claim something works if
you haven't run it for real. A command that exited 0, an API that returned
success, or a deploy that "completed" is not proof the effect happened;
check the resulting state. Name anything still untested or unexplained.

## Review changes before deployment

When the real end-to-end run passes, run the repository's normal checks
(lint, type check, existing tests, CI) and review the diff.
Fix verified must-fix findings, rerun the real path if the fix touched
runtime behavior, and move on.

Complete quick `dual-review` before deploying changed code, including to
staging, with that skill's narrow small-fix exception for staging.
Reuse review for unchanged code; running tests or canaries against an
unchanged staging build does not trigger a new review. A different
operation still needs its own applicable authority, not automatically another
code review. Review never supplies authority or replaces E2E acceptance.

Use the deep `code-review` skill only when the PR is ready for production
review, not as a local-test or staging gate. Run at most three rounds and stop
earlier when clean. Three is a ceiling, not a quota; do not reset it merely
to continue reviewing the same PR.

For a CI failure, check whether it also fails on main before changing your
code. Rerun a flaky job once; don't change the change just to get green.

For UI changes, attach before/after screenshots with `visual-proof` and look
at them. For screenshot work, use its capture, loaded-candidate checks and
inspection guidance only; its receipt and new-infrastructure requirements do
not apply. If no existing supported route captures the needed state, name the
visual acceptance left unverified. Screenshot capture does not itself trigger
a movie; walkthrough timing belongs to the PR handoff below.

## Prepare the PR handoff

When cutting a production PR for a user-facing change, use `walkthrough-video`
to attach a short video of the real changed journey, including fixes to
existing behavior. Record it for the review-ready implementation, not as a
prerequisite for early local runs or staging tests. An explicit user request
can require a video earlier.

For any architectural PR, include a simple, human-readable diagram in the PR
body or a directly linked document. Show the affected components, their
responsibilities and the main request or data flow with ordinary labels.
Reuse the design's diagram where it fits; Mermaid or a simple text diagram is
enough. Skip this only for a disposable staging PR explicitly not for merging;
staging destination or draft status alone does not qualify.

## Land

Land when the real run does what the user asked, normal checks pass, the
review has no open must-fix, the diff is scoped, and required PR-handoff videos
and diagrams are attached. A missing required artifact stays outstanding; do
not report the handoff complete or land without it. Follow the repository's
commit, PR and merge rules. If the deliverable is a package or installed app,
run the installed result once for real before calling it done.

Treat verified PR review comments as small fixes, not a reason to restart the
loop.

## Long or unattended work

At task start, use `unattended-run` by default; it owns continuity and any
liveness schedule. Reuse compatible state rather than rearming on every
resumption. Event-driven critical-path audits and material challenges remain
immediate, not timer jobs. Each liveness tick checks that real runs are still
happening; it does not schedule new proving work.

Use `self-compact` at meaningful task, phase or user-directed transitions,
after preserving the next action. A resumption is not itself a reason to
compact again; avoid compaction/resumption loops.

Before a reset or compaction, save a short baton: goal, what the last real
run showed, the next real run to do, open failures, branch, owners, and any
user decisions in their exact words.

Stop expanding scope when work starts adding subsystems the user didn't ask
for, repeating the same internal fix without a better real run, or reviewing
adjacent issues. If you can't finish, report the blocker and the next real
run to try, not a claim of completion.
