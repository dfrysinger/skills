---
name: adr
description: Diagram-led ADRs. Use when writing or revising an architecture decision record (ADR), including condensing a design write-up into a short visual decision record.
---

# adr

Record one decision, not a work order. The hero is the diagram; the text explains
its numbered parts. Aim for one page, or two when the diagram needs the space
to stay readable.

Use `explain` for prose. The Status line states the approval status once and is
how the ADR keeps a proposal distinct from a decision; write the body in plain
present tense, as the decision will read once accepted.

Implementation plans (other than a staged decision's own Rollout stages), test
results, proof status and review history belong in a separately requested
`design-doc` work order or the PR. Producing that work order, starting
implementation or running its review process is not part of writing an ADR.

Evidence decides what the ADR says; it is not ADR content. When new evidence,
test results or review findings arrive, change the ADR only where they change
the decision, its scope, a stated limit or its approval status, then repeat
steps 3 and 4.

## 1. Find the precedent and the decision

Read the repository's ADR instructions and the closest relevant **committed**
ADR and diagram. Follow its naming, metadata and visual conventions; a dirty
working copy is not evidence of the committed pattern. If there is no precedent,
use the shape below.

Establish the decision and the architecture it affects. Where a before state
exists, verify it from source or evidence. The before state is what is deployed
or accepted; an earlier unaccepted proposal is not a before state, so the ADR
neither compares against it nor links to it. A new feature may have no before
state; show its proposed architecture rather than inventing a baseline.

Research every gap before calling it open. When the decision depends on a piece
you have not confirmed, such as an API, auth path, data store, configuration or
earlier prototype, check the current implementation: the repository code,
recently merged PRs, sibling features that already solve the same problem, and
the team's recent discussion. Reuse or adapt what exists, and name it. A part is
an open question only when that research finds no existing answer and the
decision needs a choice nobody has made; state that choice and who makes it in
the numbered section it affects. When a source you need is out of reach, ask
the user for it before drafting that part.

**Complete when:** one decision and the known current/proposed states are
explicit, every gap has been checked against current implementations or raised
with the user, and each remaining open question names the choice and who makes
it.

## 2. Draw the decision

Make the diagram first. Choose the layout by what the reader needs to trace:

- **What happens to one request, and which steps change?** Use a mapped flow.
  Place Before and After side by side. Align the same jobs and link genuine
  matches across columns with dotted lines, distinct from solid execution
  arrows within each flow. Label moves and splits; leave a gap opposite an
  addition or removal. Parallel checks that rejoin one result can stay in a flow.
- **Which stage starts making the decision?** Use rollout columns when the
  intermediate state matters. Align jobs across stages and mark what only
  observes, what decides, and what disappears.
- **Which path produces the result?** Use a branching flow when the condition,
  fallback or join is the decision. Label each route and trace it to a result
  or stopping point. A check that only observes has no vote in the result.
- **Who runs each part, and who can reach whom?** Use the
  [architecture map template](templates/paired-architecture-maps.md) when a
  flow would repeat components per route, imply a false order, or hide which
  instances are separate or shared. Put all participants in the same map:
  columns are places or owners, not states. When comparing deployed with
  proposed behavior, stack a full-width map of each state with the same
  landmarks. If a mapped flow shows the same facts clearly, keep the flow.

With no deployed or accepted Before, draw only the proposed flow or map.
Use a sequence, state, deployment or other view when it explains the decision
more directly.

Align vocabulary across matched parts and repeated jobs, especially Before and
After. Use the same terms, verbs and sentence patterns for equivalent concepts
and actions; carry those terms into the numbered explanations. Preserve wording
differences that reflect real changes in actors, responsibility, scope or behavior.

Name the actual systems or behavior and label undeployed architecture
**Proposed** or **Selected**, as appropriate. Keep unchanged actors as quiet,
unnumbered context. Number the decision-relevant steps, components or
interactions consecutively in reading order; those numbers become the prose
headings. Show loops or failure branches when they change the decision's meaning.

Start with the closest accurate drawing and its generator. Reuse the art as
it stands if it answers the question; otherwise run the generator in a working
copy and adapt it. Keep the repository's diagram format. When no suitable
starting point exists, use the [illustrated pattern guide and editable
generators](templates/diagram-patterns.md). Borrow the visual style, not the
example's architecture. When placing or rerouting cards, use the
[connector rules](templates/diagram-patterns.md#route-the-lines-after-placing-the-cards)
even with an existing generator: align the direct path first and make the
incoming direction visible at every fork.

**Complete when:** the diagram alone makes the decision visible and shows who
does what. A comparison exposes its additions, removals and matches; a new
feature needs no invented before. Every number identifies a prose explanation.

## 3. Explain only the numbers

Use this document shape:

```markdown
# <The decision in ordinary words>

Status: <actual approval status>

<Optional: a short goals list, when the decision exists to meet stated goals.>

<Embed the decision diagram here.>

## 1. <First numbered part or operation>

- **<One job of this part, stated plainly.>** <Why, how, or what it covers.>
- **<Another job of this part.>** <Why, how, or what it covers.>

## 2. <Next numbered part or operation>

- **<One job of this part, stated plainly.>** <Why, how, or what it covers.>

## Rollout

- **<What one stage ships.>** <What changes from the previous stage, and what
  must hold before the next stage starts.>

## Risks

- **<A known weakness of this decision.>** <When it bites, what it costs, and
  what limits it or would make us revisit the decision.>
```

Continue for every diagram number. Retain additional metadata only when the
repository requires it or the reader needs it to identify the decision.

Write each numbered section as a few bullets, one job per bullet, so the
reader can skim:

- **The bold sentence says what is being built.** It states one thing the
  part does, owns or enforces, in plain words. Someone reading only the bold
  sentences should understand roughly what the decision builds.
- **The bold leads with the purpose, not the mechanism.** It names what
  gets confirmed, produced or prevented. The service, API, call count and
  query shape go in the plain text. Write "**Confirm the person can read
  every configured repository.** authzd checks them all in one batch call,"
  not "authzd checks, in one batch call, whether the person can read each
  configured repository."
- **The plain text says why, how or how far.** It gives the reason for the
  choice, how the job is done, or which cases it covers and what handles the
  rest. It adds to the bold sentence rather than restating it.
- **A limit is stated as what the part refuses or hands off.** Lead with a
  limit, unsupported case or non-goal only when it defines what the decision
  allows. The bold says what the part refuses or leaves to another part, and
  the plain text names the cases.

A goals list before the diagram, when the decision exists to meet stated
goals, uses the same style: the bold names the goal and the plain text names
the concrete cases it covers.

Add a **Rollout** section only when the decision is itself a staged plan
with an intermediate state, such as shipping a narrow change first and the
target architecture later. Show each stage in the diagram as a labeled column
or state, not a numbered part; the Rollout bullets, not numbered headings,
explain the stages. Give one bullet per stage: the bold says what that stage
ships, and the plain text says what changes from the previous stage and what
must hold before the next one.
Dates, owners, task lists and progress stay in the work order or the PR.

End with a **Risks** section listing the weaknesses the decision knowingly
accepts: what it gives up, what could go wrong, or what it depends on that
could change. Bold the weakness in plain words; the plain text says when it
bites, what it costs, and what limits it or would trigger a revisit. Include
only real weaknesses of the chosen design, each once. A limit that defines
what a numbered part allows stays at that part; Risks names its cost rather
than restating it. Omit the section when there are none.

Each numbered section adds, in ordinary words, the behavior or responsibility the
diagram cannot carry legibly. Write for an engineer reading the ADR a year from
now without the project's history: describe the architecture, not the project's
progress. Spend the words on what the decision changes, and name the existing
systems it reuses in a phrase. Summarize the chosen mechanism in one plain
phrase that names its steps rather than its functions, settings or test
fixtures, and state once which cases it covers and what handles the rest.
Describe each part and input by what it does or contributes. State a constraint
or failure behavior once, at the part that enforces it, when it changes
that numbered part or defines what the decision allows, even if it checks a
single input. Other detailed rules for individual fields, inputs or edge cases
belong in the work order. Put supporting detail behind a direct link only when
needed. The body after the diagram is the numbered breakout, any Rollout
section and the Risks section, not additional context, alternatives,
implementation plans, verification tables or Definition of Done sections.

**Complete when:** every diagram number has exactly one matching heading and
short bullet list; every bullet in a numbered section explains its part with a
bold job that leads with its purpose rather than the service or call that
does it, including any limit stated as what the part refuses or hands off, and
plain why, how or scope; every sentence in a numbered section states what a
part does, who owns it, which cases it covers, or why it was chosen; and each
risk is a real weakness of the chosen design, stated once, with when it bites,
its cost, and what limits it or would trigger a revisit.

## 4. Check the finished page

Render the diagram and inspect the complete image for clipped labels, ambiguous
arrows and readable text. Read the ADR in its normal viewer, checking image
links and the one-to-one match between diagram numbers and prose. Check
the depicted architecture against the evidence and the decision's status.
Compare matched labels for vocabulary drift. On paired maps, follow a
decision-relevant route from the same actor in both panels to its destination
or labeled stopping point. For an added or removed actor, check its presence
only in the applicable state. Can the reader see who owns the route and which
instances serve it without zooming?

Reread each bullet for
sentences that repeat the Status line, refute a straw man by denying a role or
risk no reader would assume, or call a part unsettled that step 1 research would
settle; cut or fix them.

When the ADR is shared through a branch or PR, remove any unaccepted ADR the
branch itself adds that this ADR replaces, with diagrams only that ADR uses,
rather than adding beside them; Git history keeps them. Leave accepted ADRs,
ADRs already on the base branch and other PR content in place, and mark a
superseded ADR by the repository's convention.

Target one readable page, allowing a second for the diagram. Cut unrelated
material or separate independent decisions before reducing readability. Page
count is a layout check, not a word-count claim.

**Complete when:** the diagram and numbered breakout agree, the architecture and
approval status are supported, the complete ADR fits the intended one- or
two-page reading experience, and any branch or PR carrying it adds no replaced
unaccepted ADR. Present the ADR and any separate diagram path; stop at the
decision record.
