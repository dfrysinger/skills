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

Implementation plans, test results, proof status and review history belong in a
separately requested `design-doc` work order or the PR. Producing that work
order, starting implementation or running its review process is not part of
writing an ADR.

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
exists, verify it from source or evidence. A new feature may have no before
state; show its proposed architecture rather than inventing a baseline.

Research every gap before calling it open. When the decision depends on a piece
you have not confirmed, such as an API, auth path, data store, configuration or
earlier prototype, check the current implementation: the repository code,
recently merged PRs, sibling features that already solve the same problem, and
the team's recent discussion. Reuse or adapt what exists, and name it. A part is
an open question only when that research finds no existing answer and the
decision needs a choice nobody has made; state that choice and who makes it in
the numbered paragraph it affects. When a source you need is out of reach, ask
the user for it before drafting that part.

**Complete when:** one decision and the known current/proposed states are
explicit, every gap has been checked against current implementations or raised
with the user, and each remaining open question names the choice and who makes
it.

## 2. Draw the decision

Make the diagram first. Choose the form that best explains the decision:

- **Changing an existing architecture:** default to **Before** and **After**
  side by side. Align matched parts and connect them left to right with dotted
  correspondence lines, distinct from solid execution arrows. Leave a gap on
  the right for removals and on the left for additions. Label moves or splits;
  connect only genuine matches.
- **A new feature with no before:** show the proposed architecture alone.
  An empty Before column adds nothing.
- **Another view explains it better:** use a sequence, component, deployment,
  state or other suitable diagram. The comparison layout is a default, not a
  restriction; use correspondence lines and gaps only where they make sense.

Align vocabulary across matched parts and repeated jobs, especially Before and
After. Use the same terms, verbs and sentence patterns for equivalent concepts
and actions; carry those terms into the numbered explanations. Preserve wording
differences that reflect real changes in actors, responsibility, scope or behavior.

Name the actual systems or behavior and label undeployed architecture
**Proposed** or **Selected**, as appropriate. Keep unchanged actors as quiet,
unnumbered context. Number the decision-relevant steps, components or
interactions consecutively in reading order; those numbers become the prose
headings. Show loops or failure branches when they change the decision's meaning.

Reuse the repository's diagram format. Prefer SVG for editable, portable vector
diagrams when no format is established. Keep labels readable at normal document
width rather than shrinking a crowded flow to fit.

**Complete when:** the diagram alone makes the decision visible and shows who
does what. A comparison exposes its additions, removals and matches; a new
feature needs no invented before. Every number identifies a prose explanation.

## 3. Explain only the numbers

Use this document shape:

```markdown
# <The decision in ordinary words>

Status: <actual approval status>

<Embed the decision diagram here.>

## 1. <First numbered part or operation>

<One short paragraph explaining this part.>

## 2. <Next numbered part or operation>

<One short paragraph explaining this part.>
```

Continue for every diagram number. Retain additional metadata only when the
repository requires it or the reader needs it to identify the decision.

Each paragraph adds, in ordinary words, the behavior or responsibility the
diagram cannot carry legibly. Include a constraint, failure behavior or tradeoff
where it changes that numbered part. State each authority once, at the part that
holds it, such as "the service authorizes every query using the caller's
credential", and describe every other input by what it carries. When a check on
one input defines what the decision allows, state it once at the part that
enforces it; other field-level security rules belong in the work order. Write
for an engineer reading the ADR a year from now without the project's history:
describe the architecture, not the project's progress. Name the planned approach
and summarize its mechanism in a phrase, such as "three checks: org opt-in, org
membership, then one bulk repository-access lookup", rather than naming
functions, settings or test fixtures. Spend the words on what the decision
changes; name the existing systems it reuses in a phrase. State which cases the
approach covers once, as part of the decision, such as "user tokens use the new
path; app tokens keep the existing per-repository check". Put supporting detail
behind a direct link only when needed. The body after the diagram is the
numbered breakout, not additional context, alternatives, consequences,
implementation plans, verification tables or Definition of Done sections.

**Complete when:** every diagram number has exactly one matching heading and
short paragraph, every paragraph explains its numbered part, and every sentence
states what a part does, who owns it, which cases it covers, or why it was
chosen.

## 4. Check the finished page

Render the diagram and inspect the complete image for clipped labels, ambiguous
arrows and readable text. Read the ADR in its normal viewer, checking image
links and the one-to-one match between diagram numbers and prose. Check
the depicted architecture against the evidence and the decision's status.
Compare matched labels for vocabulary drift. Reread each paragraph for
sentences that repeat the Status line, refute a straw man such as an input
field no reader thought could grant access, or call a part unsettled that step 1
research would settle; cut or fix them.

Target one readable page, allowing a second for the diagram. Cut unrelated
material or separate independent decisions before reducing readability. Page
count is a layout check, not a word-count claim.

**Complete when:** the diagram and numbered breakout agree, the architecture
and approval status are supported, and the complete ADR fits the intended
one- or two-page reading experience. Present the ADR and any separate diagram
path; stop at the decision record.
