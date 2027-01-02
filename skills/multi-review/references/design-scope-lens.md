# Design architecture and scope lens

Use this lens only when the review subject is a design document or work order.
It supplements the normal evidence, causality, reachability, and round rules.
For a systemic or critical design, the independent constraint challenge in
[`constraint-challenge`](../../constraint-challenge/SKILL.md) runs first;
this lens then checks whether the resulting minimum-design comparison and
verdict are reflected honestly in the work order.

Set `design_scope_lens.applicable` and `design_scope_lens.applied` to `true` in
the review output. The short summary names the architecture and scope areas
actually checked; it is evidence that the lens ran, not a substitute for
findings.

## Review order

Judge architecture and scope before implementation detail. A design that
selects the wrong problem or preserves an unnecessary constraint is not made
acceptable by precise schemas and exhaustive tests.

Reviewers answer:

1. For a systemic or critical design, did a fresh-context challenger
   independently trace the product goal and security rules, derive a minimum
   design before seeing this architecture, and persist a current record whose
   gate permits this review?
   Did it receive exact user quotes, distinguish top-level direction from
   tactical approval, define the end user's job to be done, and surface any
   contradictory top-level goals rather than choosing one silently?
2. Does every component serve a supported caller and observable acceptance
   criterion today?
3. Which constraints come from user outcomes, policy, platform behavior,
   measured capacity, or compatibility, and which are inherited implementation
   defaults?
4. Does every hard numeric limit have measured evidence or a named policy
   owner?
5. Does an existing owner, helper, protocol, or proven predecessor satisfy the
   objective with fewer trusted components?
6. Can any proposed service, store, protocol, state machine, or persistence
   layer be removed without violating a hard invariant?
7. Does the design preserve an earlier mechanism as though it were the user
   outcome?
8. Are security, isolation, credential, durability, and enforcement claims
   tied to a real owner and observable refusal?
9. Are the three most load-bearing assumptions ranked by scope and risk
   leverage, and does each have independent evidence rather than an author
   label?
10. Did the challenger reverse-trace each substantial component and its
   enclosing architecture to a verified need, rather than stopping at the
   newest mechanism?
11. Did the challenger map each security control to the actor, asset,
   operation, and threat that justify it before reusing the control in another
   trust domain?
12. Are constraint revisit conditions and the reframe gate strong enough to
   stop implementation when the design's assumptions cease to hold?
13. Could an implementer who never saw the conversation identify the current
   integration points and distinguish binding decisions from historical
   context?

## Finding boundary

A material design finding identifies a reachable supported caller or required
completion path and proves one of:

- the architecture cannot satisfy a stated acceptance criterion;
- a proposed component exists mainly to preserve an unproven constraint;
- the design duplicates an existing owner without a concrete incompatibility;
- the design requires a hypothetical caller to justify present complexity;
- the stated security or durability posture lacks the enforcement or transport
  it claims;
- for a systemic or critical design, the independent challenge is missing,
  stale, or accepted a load-bearing premise without tracing its user need or
  security boundary;
- the design treats an interpreted or tactical user approval as a durable
  top-level requirement, or silently resolves contradictory top-level goals;
- substantial implementation or proof machinery has no reverse trace to a
  verified need, threat, obligation, or current compatibility promise;
- the challenger removed or questioned a leaf mechanism while leaving its
  unsupported enclosing architecture untouched;
- a security control justified for one actor or trust domain is imposed on a
  different actor without proving the same threat and authority boundary;
- the work order cannot be executed without missing conversation context.

Optional simplification, aesthetic preference, and alternative architecture are
not findings when the proposed design already satisfies the objective with
justified constraints.

For a missing challenge record, cite its required location and quote the
governing completion criterion from `constraint-challenge`. For a weak record,
cite the record itself. Classify either as `contract-regression`; the normal
subject-quote requirement does not apply when the required artifact is absent.

## Round discipline

Round 1 inspects the whole work order through this lens. Round 2 verifies the
prior architecture and scope fixes, then reads only their delta and directly
affected contracts. Round 3 resolves remaining material findings only.

The review passes under `multi-review`'s existing disposition gate when every
active family completes, each records that this lens was applied, every kept
finding has evidence and a supported trigger, and no `must-fix` architecture or
scope finding remains.
