---
name: development-loop
description: Build and ship one non-trivial code change by running it end to end for real as early as possible, fixing what the real run shows, and repeating until it works, then reviewing and landing. Use when fixing bugs, building features, refactoring, changing UI, or changing apps, services, agent workflows, pipelines or SDKs, and before claiming work is ready, opening a PR or landing. For risky architecture, security, auth or data changes, write a `design-doc` first.
---

# development-loop

The loop is short:

1. Understand the goal.
2. Make the change.
3. Run it end to end for real.
4. Fix what the real run shows.
5. Repeat 3–4 until the real run does what the user asked.
6. Review once, then land.

Real runs early and often are the whole method. Everything else in this
skill supports that loop or keeps it safe.

## Run it end to end first

As soon as the changed behavior can execute, make the next action the
cheapest real run through the whole user-visible path. In order of
preference:

- the project's existing end-to-end test,
- a staging deploy or canary,
- one real case pushed through the existing runner, CLI, app or tools.

Use the real model, real service and real data path when the behavior depends
on them. Do this before writing new harnesses, fixtures, mocks, unit tests,
receipt formats, validators, calibration rounds, readiness checks,
challenges or reviews.

The run must exercise the changed behavior. A run of only the control or
baseline arm, a mock, or a path that skips the new code is not the end-to-end
run. When the goal is a comparison, the first run includes the candidate and
its reference side by side, even at small scale.

Shrink the case count, not the integration path. An existing helper that
bypasses the missing service, adapter or authorization boundary is not the
first slice. If that connection is missing, make only that connection and run
one case through it. Don't rerun an already-proven component while leaving
the requested integration disconnected.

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
a real run. Only the user, the repository's own policy, or a genuine safety,
cost, credential or authority boundary can block a run. If one does, name it,
and run the closest real path that is allowed.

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
- leave a small durable regression test for a bug you fixed.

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

For a UI bug, capture the failing screen with `visual-proof` before editing.

## Size the change

Most changes are bounded: they reuse the existing architecture and have an
obvious real-world check. Just build them.

Use `design-doc` first when the change touches authentication or
authorization, public contracts, schema, migrations or stored data, shared
concurrency, security or privacy boundaries, or production infrastructure,
or when it adds a new subsystem. Keep the design short and get to a real run
as soon as the first slice can execute.

Read the nearest sibling code before adding a handler, model or test, and
match its patterns. Keep unrelated refactors out of the diff.

Use `constraint-challenge` only when the work is about to materially expand
scope, authority or architecture beyond what the user asked for. It is never
a precondition for running a test, deploying to staging, or trying the real
path.

## Critical-path audit

At task start, resumption, phase/candidate movement, failure, handoff, material
direction or a wait, audit the critical path. Keep it quick:

1. If no real end-to-end run has happened yet and one is possible, that run
   is the critical path. Do it next.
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
  accounts beyond what the user authorized. Staging and test environments
  you own are fair game.
- Login, MFA, JIT and account selection are a human handoff. Get the real
  sign-in page up and working, then ask the user to act, then check the
  result. Don't inspect cached credentials or switch accounts to get around
  it. If the user is away and `agent-help` is available, notify once and keep
  working on other things.
- Repository-local branches, commits and PRs follow the repository's rules
  and the run's push policy.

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

Say what you actually ran and what it showed. Don't claim something works if
you haven't run it for real. A command that exited 0, an API that returned
success, or a deploy that "completed" is not proof the effect happened;
check the resulting state. Name anything still untested or unexplained.

## Review once

When the real end-to-end run passes, run the repository's normal checks
(lint, type check, existing tests, CI) and do one review pass of the diff.
Fix verified must-fix findings, rerun the real path if the fix touched
runtime behavior, and move on. Use `dual-review` only for risky changes:
security, auth, data integrity, shared concurrency or public contracts.

For a CI failure, check whether it also fails on main before changing your
code. Rerun a flaky job once; don't change the change just to get green.

For UI changes, attach before/after screenshots with `visual-proof` and look
at them. Use `walkthrough-video` only when the user asked for one.

## Land

Land when the real run does what the user asked, normal checks pass, the
review has no open must-fix, and the diff is scoped. Follow the repository's
commit, PR and merge rules. If the deliverable is a package or installed app,
run the installed result once for real before calling it done.

Treat verified PR review comments as small fixes, not a reason to restart the
loop.

## Long or unattended work

For long or unattended work, `unattended-run` owns the initial handoff, one
four-hour liveness backstop and its schedule registry. Event-driven
critical-path audits and material challenges remain immediate, not timer
jobs. Each liveness tick checks that real runs are still happening; it does
not schedule new proving work.

Before a reset or compaction, save a short baton: goal, what the last real
run showed, the next real run to do, open failures, branch, owners, and any
user decisions in their exact words. Use `self-compact` only when the user's
instructions allow it.

Stop expanding scope when work starts adding subsystems the user didn't ask
for, repeating the same internal fix without a better real run, or reviewing
adjacent issues. If you can't finish, report the blocker and the next real
run to try, not a claim of completion.
