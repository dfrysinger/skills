---
name: pr-review
description: "Guided PR review. Use when someone wants a document that walks them through a pull request or stack, shows the real changes, and teaches the language as they read. For a findings-only review, use the usual code reviewer instead."
argument-hint: "PR, ordered PR stack, or local base and head; optional reader background and output path."
---

# pr-review

Give the human reviewer a local `review.html` they can read from start to
finish without opening a GitHub diff. Assume they understand the product but
not the repository or programming language unless they say otherwise. Use
`explain` for the prose. The deliverable is a reading guide, not a PR body,
an approval, a comment on the PR, or a request to change its code.

## 1. Freeze what the reader is reviewing

Resolve each PR's base and head to commits and obtain the complete patch,
including the changed-file inventory. In a stack, order chapters by dependency
and use **each PR's own comparison**, not the cumulative main-to-tip diff
in every chapter. For local
branches use the merge base and head for PR semantics. Read surrounding code,
callers and tests at those revisions where the diff alone cannot explain a line.
Recover a truncated web diff from the local Git objects or another complete
authorized source. If material is unavailable, name the gap and label the guide
partial; never reconstruct missing lines.

**Ready when:** each changed path has a revision, a chapter and a treatment:
annotated code/config, test, prose, generated, binary or unavailable. Record
renames and deletions too.

## 2. Teach the architecture before the code

Start from the [worked page template](templates/review.html). Replace its
illustrative content. Lead with the outcome in one sentence, then the
architecture diagrams and their numbered explanations, the language primer,
and finally one chapter per PR in dependency order.

- **Load `adr` for its diagram process.** Read the closest committed ADR and its
  diagram if there is one. Reuse its drawing and numbers where they match the
  reviewed code; redraw what differs. Embed the visuals in the offline guide.
  Borrow the diagram process, not the ADR's decision record or approval status.
- **Draw the comparison.** Show **Before** at the first PR's comparison base
  and **After** at the final reviewed head. These are code revisions, not
  deployment claims. Trace the same input to its result in both pictures.
  For a change to who owns a part, how many copies exist, or who can reach
  it, start from `adr`'s paired-architecture-maps template and its SVG, not
  the page template's inbox flow. Stack two full-width maps with the same landmarks;
  draw each instance once under its owner, with routes to the parts it uses.
  For a change to the steps of one journey, use side-by-side mapped flows.
  Show additions, removals and changed jobs in the drawing itself.
  A table or a description of Before beside an After-only picture is not a
  comparison. If the feature genuinely has
  no prior counterpart, say so and draw only the new architecture. If the
  baseline is unavailable, label that gap instead. For non-runtime changes,
  draw what the consumer reads or does. Link tests as evidence, not runtime calls.
- **Explain the elements.** Label each element with its job. Put a linked
  number on each part or interaction the reader needs explained; keep quiet
  context labeled in place. Matched jobs share a number across states. Below
  the diagrams give each number one matching heading: **what this part does**,
  what changed or stayed the same, and why that matters. Link the explanation
  to the exact PR chunk(s) that implement it; carry the same number back from
  the diff. Ground each link in the PR, file, symbol and lines, here or in a
  keyed code map. Add revision-pinned source links when available, citing
  removed code at its own revision. State real limits
  where they apply.
- **Reading the diffs.** Explain `+`, `-`, context and `@@` once. Make a
  compact **You see | It means here** table from syntax in these changes,
  not a general language tutorial. End with a sentence connecting those
  constructs to the behavior the reader is about to follow.

**Ready when:** before seeing a diff, the reader can trace the system in each
supported state, point to what changed, and follow any numbered callout to
its explanation and code (or a named evidence gap).

## 3. Teach each PR in reading order

1. **What this PR does and why.** Give the before and after in a short
   paragraph, a **Files in this PR** table (path, job, step), and where to
   start reading. Describe what is true *at this PR*. If a later PR changes
   a value, default or behavior, label both stages rather than silently
   rewriting the earlier diff. Distinguish a default from an override and an
   estimate from a measurement.
2. **Walk the real patch.** Group by file and job in the order a reader learns
   the system, not alphabetical diff order. Give each chunk a descriptive
   heading, stable anchor and linked **Step N** (or mark supporting work).
   Immediately above its unified diff, give two to five short sentences or
   bullets: who calls this, what changed, why it matters, and the concrete
   consequence without it. At a construct's first important use in each
   independently readable chapter, add a **Language note** naming the
   language and translating *this expression* into an action. Show one
   worked input/result when a formula or subtle branch needs it.
3. **Keep the code honest.** Include all non-test hand-written code and
   behavior-bearing configuration changes verbatim, both additions and
   removals. Use real hunk headers and surrounding context. Split long hunks
   at meaningful boundaries; keep the real header with the first piece and
   mark continuations outside the code. Never put an ellipsis, paraphrase or
   teaching comment inside the patch. Summarize mechanical/generated files,
   binaries and prose in the file table; excerpt behavior-bearing changes
   from those when they determine the outcome. State what was summarized.
4. **Tests.** List each changed test or table case and the behavior its
   assertion checks. Walk one representative changed test per chapter through
   its real setup, action and assertion next to the code. Say when a PR has
   no test change. A test existing is not evidence that it passed.
5. **Things worth a close look.** Link each material tradeoff, unanswered
   question or surprising edge to the exact chunk. Say when it matters and
   what the reader should decide or check. Distinguish observations from
   suspected bugs. Do not invent a finding to fill the section.

**Ready when:** someone unfamiliar with the language can explain the change
from the adjacent notes and then see it for themselves in the actual lines.

## 4. Assemble and check the page

Render locally. Escape patch lines, paths, and other source text as text
before inserting them into HTML. Keep the diff signs as well as red/green
highlighting. Namespace anchors by chapter so repeated filenames and headings
do not collide. Keep navigation visible on wide screens; on narrow screens
let it flow above the document and scroll long code blocks, not the page.

Compare the displayed, HTML-decoded `+` and `-` lines against the pinned
patch **per PR, file and hunk**, in order within a hunk, preserving duplicate
lines and whitespace. Account for all paths and for each documented exception
from step 3. Verify unique anchors, code-map links, step links and local
assets. Open the finished page offline at the top. The first section after
the title and outcome must be the architecture drawing, not review scope or
a commit table. Move revision inventories and coverage notes to the chapters
or an appendix; keep a missing-state label on the affected drawing.
Inspect every diagram at desktop and
narrow reading widths: labels and arrows stay legible and matches do not
look like calls. Trace one route in both states where both exist, then follow
a callout to its explanation, diff and test (or explicit test gap). For a stack,
check at least one transition between chapters against the final overview.

**Done when:** the checked page can be read locally, coverage and any gaps
are explicit, and the reader has its path. Keep private patches in the
requested local destination or session artifacts, not in the skill, an
external renderer or a public upload.
