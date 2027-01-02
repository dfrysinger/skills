---
name: prototype
description: Prototype what a screen should look like in throwaway HTML before it is built. Use when work introduces an entirely new screen or sweepingly changes existing ones, and when `scout` routes a chosen option here. Send contained or component-level UI changes to `development-loop` instead.
---

# prototype

Prototype the interface in a throwaway file, where a change costs seconds,
rather than in a real implementation, where it costs days. This skill ends when
the user approves the sketch, and hands that file to `development-loop`
as the picture its durable record is written against.

Two fidelities, in order. A **wireframe** shows structure only — navigation,
page chrome, where things sit. A **mockup** shows the thing actually being
decided, dressed enough to judge. Wireframe first to establish the canvas, then
mockup the part in question.

Every sketch is one self-contained `.html` file: inline styles, hard-coded
data, opened straight from disk. Anything that needs installing is out of
scope.

Put every version in front of the user's eyes and name the file path
alongside it. `visual-proof` owns that ladder.

## 1. Name the decision

State in one sentence what the user will decide by looking at the sketch —
which screens are in play, and what question the picture has to answer.
Fidelity follows from that sentence: dress only what the decision depends on.

Complete when the decision sentence and the list of screens are both stated.

## 2. Survey what already exists

Dispatch an `explore` subagent to inventory anything worth starting from, so
the search stays out of your context: existing sketches or prototypes, design
documents and screenshots, component libraries, style tokens, and the live
screens nearest to the ones in play.

Ask it to return file paths, the fonts, colors, spacing, and components the
product already uses, and one line on whether each find is usable as a
starting point.

Complete when you have either named a specific artifact to start from, or
established that nothing usable exists after searching design assets, existing
markup, and the component library.

## 3. Lay the canvas

When step 2 found a usable sketch, start from it and skip to step 4.

Otherwise, wireframe the interface as it stands today: navigation, page
structure, the chrome that surrounds the area in question, and the nearest
existing screens. Structure only — boxes labelled with real product nouns.
Nothing here is being proposed yet; this is the blank canvas the proposal will
sit on.

Complete when the user confirms the wireframe reads as their product, before
any new interface is drawn on it.

## 4. Iterate in rounds

Keep the sketch a **cumulative** picture of the whole surface. Each round
settles one named decision: say which decision you are taking and what you
propose, rewrite the active section and only what depends on it, and carry
forward every other settled screen, approved choice, and non-happy-path state
(empty, loading, error, overflow, and fallback). Show the result with a short
**changed / unchanged / open** list and one question whose answer opens the
next round.

When feedback spans navigation, layout, and content at once, offer those as
separate rounds unless the user asks for a combined pass.

Show alternatives side by side when a choice is genuinely open — two variants
in one file beats two rounds of guessing.

Keep a carry-forward `<!-- decisions -->` comment at the top of the file,
seeded from the starting sketch on round 1 and copied forward from the prior
round's comment on every later round:

- `round`: current round number;
- `screens_and_states`: every screen and non-happy-path state carried forward
  from prior rounds plus any added this round;
- `settled`: choices explicitly approved by the user, plus single presented
  choices from a prior round after the user moves past that round's question
  without objecting (keeping deferred or unaddressed `open` items, unchosen
  side-by-side variants, and wireframe placeholders out of `settled`);
- `retired`: screens, variants, edge states, or settled choices moved out of
  `screens_and_states`, `settled`, or `open` only after the user explicitly
  rejects or replaces them (choosing one variant retires its alternatives),
  with the round number and reason, carried forward as history; and
- `open`: decisions and side-by-side alternatives still unsettled.

That comment is what survives a compacted session; the conversation is not.
Before showing any round, reconcile the new HTML and `<!-- decisions -->`
comment against the prior round's `<!-- decisions -->`: every entry in the
prior `screens_and_states` and `settled` lists must still render in the file
unless it moved to `retired` with explicit user authorization, and every
prior `retired` entry stays recorded.

Complete when that reconciliation passes and the user explicitly approves the
sketch as final. Appreciation is not approval: when the feedback is warm but
settles nothing, ask whether to treat the sketch as final and hand it to
development.

## 5. Hand it to the build

Run the step 4 `<!-- decisions -->` reconciliation one final time, then commit
the file at a path that will still make sense in a year, named for the screen
rather than the round.

Hand off to `development-loop` with the sketch linked at the top of the
durable record its lane produces — the design document for systemic or
critical work, the change note for bounded work. Every interface claim in that
record should be checkable against the file.

Invoke `self-compact` before handing off. The committed file and its
`<!-- decisions -->` comment carry everything the build needs; the rounds that
produced them do not.

Complete when the final reconciliation passes, the file is committed, the
handoff names both its path and the record it was linked into, and the compact
is submitted.

## Pitfalls

- **Sketching the happy path only.** Empty, loading, error, overflow, and
  fallback states are where a new screen is really decided, and they are the
  states an implementation discovers too late.
- **Implementing instead of sketching.** Wiring real data or making it work is
  the build's job. The sketch only has to show.
