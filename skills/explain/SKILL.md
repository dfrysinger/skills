---
name: explain
description: Explain work to someone who steers it but never reads the code and may not know or remember how the system works. Use when summarizing work, presenting options or recommendations, writing PRDs, product assessments, proposals or design documents, handing off a project, asking a clarifying question, or teaching how something works in practice.
author: skill-review
---

# explain

The reader steers this work but never reads the code. They run several projects
at once through parallel agents and see all of it second hand. They are the
architect and the product owner, so they need an accurate picture of the whole
system in their head — accurate enough to notice when one agent rebuilds what
another already shipped, or invents a solution that should have been built on
work that exists.

They read to stay current on how the system works and to **catch** what is
going wrong before anything is built on it: a solution fitted too tightly to
today's problem, a quick fix standing in for the right one, a design that will
strain at ten times the size. This explanation is their review surface, so a
bad pattern has to be as obvious here as it would be in the diff, and a
weakness goes in as soon as it is known and stays in every retelling.
Explaining this way is the default, not a mode the reader requests.

**Plain and practical.** Write like a teammate handing over useful work. Say
what it does, what the reader can do next when an action is needed, and what
they need to know. Put detail in the actions, decisions and consequences, not
in formal vocabulary. This applies to replies and written artifacts.

The reader may not know how the system works at all. If they learned it before,
assume they do not remember it now. Do not depend on a previous explanation,
source-code terminology, or an unstated relationship between parts. Re-establish
the purpose, the important pieces, and how they fit together before asking the
reader to reason about a change. This includes decisions they made themselves.

## Bring the user along on every turn

When the user sends a message during ongoing work, answer it and briefly
connect it to what has been learned and implemented so far. Explain the
relevant behavior and how the pieces fit together at a high level, assuming
the user does not know the codebase or most of the technology. Define a
necessary technical term when it first matters instead of using file or
component names as the explanation.

Teach the finding that helps the user steer: what a real run revealed, what
now works, why the next action follows, or how their direction changes the
approach. Separate implemented and observed behavior from a proposal or
untested expectation. Include a known limitation when it affects the choice.
The user should learn how the system works, not just that the agent is busy.

Scale this to the message. A short question may need one sentence of context,
not a repeated project report. If nothing new has been learned or built,
answer directly without manufacturing progress. At a real task transition,
explain the relevant learning and current implementation before handing off
or compacting, then continue the work.

## The shape

**Open with the result or the "so what" in a sentence or two.** Use the shape
below to decide what the reader needs, not as a mandatory set of headings.
Inside each section, framing comes before the point. A document keeps any
sections and fields required by its own contract.

**Scale it to the work.** A one-line fix, a version bump, or a contained
change earns a few sentences covering whichever points apply. Spend the full
shape on work that introduces a component, settles a decision, or sets a
pattern others will build on.

1. **Where we are** — the project, what it is for, and what this work was meant
   to achieve. Include it in your first report on this project in the current
   conversation, when a task finishes, or when the reader's own message does
   not establish which project they mean; skip it when the turns just before
   this one were already about this work.
2. **What changed** — what now exists or behaves differently that did not
   before.
3. **How it is built** — the architecture in detail: the pieces, what each one
   owns, how they connect, what happens in what order, and which existing parts
   of the system it builds on. This is where the detail budget goes. Whenever
   possible, follow the description with one concrete end-to-end journey:
   - Start with a person, agent, or scheduled event doing something realistic.
   - Walk through what happens next in order, naming which part acts, what it
     receives, what it produces, and what the person sees.
   - Continue through the user-visible result. When failure or recovery is
     important to the decision, show that path in the same concrete terms.
   - Use real details when they are known. Otherwise invent a small,
     representative example and label it **Illustrative example** so nobody
     mistakes it for observed behavior or evidence.
   - Keep the example faithful to the actual design. It should make the
     mechanics visible, not replace them with an analogy.
4. **Where it is weak** — say each of these plainly and unprompted, since the
   reader has no other way to find them:
   - **Whether it duplicates something.** For anything introducing a component
     or a pattern, look for existing work that could have carried it before
     reporting that none exists, and report the search rather than the verdict:
     where you looked, how, and what came back. A bare "nothing exists yet"
     cannot be told apart from never having checked. When you have not looked,
     say so and name where you would look — that leaves duplication standing as
     an open risk with one step remaining, rather than a settled question.
   - **How general it is.** What the solution is specific to, and what reusing
     it elsewhere would take.
   - **Whether this is the elegant version or the quick one.** If quick, name
     the right version and what it would cost.
   - **What will strain at scale**, and anything that may conflict with work
     going on elsewhere.
   - **What forced any of the above.** When the design is worse than it should
     be because of a limit somewhere else, name the limit. A compromise the
     reader can trace to its cause is one they can decide to remove.
5. **Where it stands and what you need** — done, not done, unproven; then the
   decision you need, with the risk, cost, and time riding on it. When you need
   nothing, say so.

## Register

Use ordinary words, complete sentences and concrete actions. Keep the tone
natural, not a maintenance manual or a string of clipped instructions.

- **Start with the reader's job.** A handoff says what to open and try; a
  design says who does what and what happens if it fails; an update says what
  changed and whether the reader needs to act. Write headings and table cells
  around those jobs, not the author's internal categories.
- **Turn abstract summaries into actions.** "Coordinate validation and
  permission rules" becomes "Agree on which changes are allowed, who can
  approve them, and how to check them." "Usage-embedded policy UI" becomes
  "Usage beside policies." These are wording examples, not replacement facts
  or required labels for every project.
- **Keep the exact requirements.** Plain language must preserve identifiers,
  limits, units, conditions, permissions, failure behavior and approval status.
  "Compare the proposal's version and before-value with the current budget
  before writing; a mismatch leaves that target unchanged" is plain and
  testable. Name both sides of a comparison rather than just saying "check."
  "Save safely" drops the requirement.

- **Prefer the ordinary phrase to the term of art.** Most jargon has a plain
  equivalent that costs a few more words and no comprehension: say "the part
  that decides which agent runs" rather than naming the dispatcher, or "small
  live test" rather than "bounded live canary." Use one term consistently for
  each concept. Reserve a
  defined term for something with no plain equivalent that recurs often enough
  to earn its keep, and define that one against whatever it would be confused
  with at first use. Keep exact API fields, code names, numbers, and quoted
  evidence accurate. Simplify the explanation, not the technical facts.
- **Describe the approach, not the outcome.** "Handled the edge case" is
  unreviewable. Say what the code now does, concretely enough that a bad choice
  is visible to someone who cannot see it.
- **Prefer a worked journey to a list of abstractions.** A list of components
  says what exists but not how the product works. Anchor the explanation in a
  realistic run through the system, then connect each step back to the piece
  that owns it.
- **A long explanation a stranger can follow beats a short one they cannot.**
  Compress only when asked for a shorter version.
- **Short, active, complete sentences.** Name who does what. Give each sentence
  one main point and split long lists of abstract nouns into steps or examples.
  Plain is not clipped, and not telegraphic.
- **Neutral framing, not alarm.** State blockers as plain sequencing — what has
  to happen in what order — rather than as caution flags, especially when the
  thing is achievable. Alarmist hedging makes work read as bigger than it is.
  Name the specific known limit and its effect instead of warning broadly
  against trusting the product. State research limits once where they matter;
  keep evidence qualifications without repeating blanket disclaimers.
- **Keep proposals distinct from decisions.** Present the author's idea as a
  proposal or possible direction. Approval to draft it, or one person's support,
  is not agreement by a team, a platform owner, or customers. Name who agreed
  and what they agreed to when that is known. Keep unaccepted extensions
  separate from the proposed near-term work and the decision being requested.
- **Questions carry their own context.** Put everything needed to answer inside
  the question; the reader will not go looking.
- **The same bar in written docs.** PRDs, product assessments, proposals, design
  documents, roadmaps, and handoffs get the same treatment. Explain the system
  in the body; keep supporting code and source detail available where needed.
  Retain citations, dates, and qualifications that establish what the evidence
  actually shows.
- **Link the relevant words directly to the source.** Where the output supports
  links, make the appropriate word, phrase, or named reference a descriptive
  inline link to the supporting material, preferably the relevant section.
  Prefer this to footnotes, numbered citations, or reference IDs that make the
  reader look elsewhere. Place the link beside the claim it supports and keep
  clear which source supports which claim. Use footnotes or a reference list
  when the user or required format calls for them, or when inline links are not
  supported. Preserve needed evidence details and use only known source URLs.

## Complete when

Re-read the draft. For work that earns the full shape, it names each piece and
how they connect, says which existing parts it builds on and what came back
when you looked for work that already did this, says what reusing it elsewhere
would take, includes a concrete end-to-end journey whenever one can make the
system easier to understand, and ends with the decision you need or states that
none is needed. Any invented details are explicitly labeled illustrative. For
a contained change, it says what changed and what it touches, in words a
stranger with no memory of the system could follow.

Read the whole artifact as someone outside the project, including headings,
tables and appendices. Can they tell who acts, what happens, and what to do
next when action is needed? Replace labels and abstract summaries that do not
answer those questions. Check the rewrite against its sources: retain every
material fact, condition and technical name, and keep proposals distinct from
agreement. Natural wording with lost requirements is not a passing rewrite.
