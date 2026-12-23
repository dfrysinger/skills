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

Load `adr` for the opening architecture overview and its annotated code map.
Use its diagram workflow, not its decision-record format: the deliverable is
still a PR reading guide. The [worked page template](templates/review.html)
owns the reading order: outcome, architecture, code map, language primer,
then one chapter per PR in dependency order. Its sample flow is not the
default artwork.

- **Find the original drawing and what produced it.** Follow the
  reviewed PRs and their ADRs to the actual diagrams, editable sources,
  generator scripts, local imports and data. A prior guide or handoff named
  by the reader may hold the generator even when the repo has only the SVG.
  Check the drawing against the pinned revisions. If it fits, embed the
  actual artwork with its labels, routes, legend and numbers intact. A
  matching exported image is still the first choice if its source is missing.
- **Treat generators as editable templates.** To reproduce or extend a map,
  copy its script, inputs and helpers into a private working directory.
  Check the generator, its imports and inputs before running it. Treat
  PR-controlled code as untrusted: run it only in an isolated environment
  with no network, credentials or host mounts beyond read-only inputs and a
  disposable output directory. A private folder alone is not isolation. If
  isolation is unavailable, use an accurate static export or redraw with the
  installed `adr` kit outside the checkout using plain labels and routes.
  When a generator can run safely, reproduce the original before editing it.
  If the guide needs different inputs, another lane, or code links, change the inputs
  first, then edit or extend the copied script as needed. Keep the original
  intact. If no drawing fits, use `adr`'s [illustrated pattern guide and
  editable generators](../adr/templates/diagram-patterns.md), or a suitable
  kit from the project or the reader's optional `~/.local/share/adr-diagrams/`.
  Let the reader's question select the layout. Follow `adr`'s connector and
  legibility rules when adapting a drawing, including the code-map overlay.
  Borrow conventions, not another project's facts or private links.
- **Draw the comparison.** Show **Before** at the first PR's comparison base
  and **After** at the final reviewed head. These are code revisions, not
  deployment claims. Trace the same input to its result in both pictures.
  If the original is stale, adapt only the parts that differ and identify
  the result as a view of the reviewed code. Label any intermediate state
  with the revision or flag condition that supports it.
  Show additions, removals and changed jobs in the drawing itself.
  A table or a description of Before beside an After-only picture is not a
  comparison. If the feature genuinely has
  no prior counterpart, say so and draw only the new architecture. If the
  baseline is unavailable, label that gap instead. For non-runtime changes,
  draw what the consumer reads or does. Link tests as evidence, not runtime calls.
- **Explain the elements.** Label each element with its job. Put a linked
  number on each part or interaction the reader needs explained; keep quiet
  context labeled in place. Matched jobs share a number across states. Give
  each number one matching heading: **what this part does**, what changed or
  stayed the same, and why it matters.
- **Annotate the same After view.** Use its existing code map if accurate;
  otherwise add callouts to a second rendering of the same layout. Keep the
  landmarks, numbers and routes recognizable. Each callout names the PR,
  file, symbol and lines and leads to the corresponding chunk in the local
  guide; link back from the chunk. Keep revision-pinned source links as a
  second destination. If adding labels would crowd a small drawing, put
  the callouts in a keyed list beside it. For removed code, key the callout
  to Before and the revision where the code exists.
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
look like calls. Compare reused or adapted artwork with the source drawing:
unrelated components, stale links and accidental changes to the route do not
belong in the guide. Trace one route in both states where both exist, then follow
a callout to its explanation, diff and test (or explicit test gap). For a stack,
check at least one transition between chapters against the final overview.

**Done when:** the checked page can be read locally, coverage and any gaps
are explicit, and the reader has its path. Keep private patches in the
requested local destination or session artifacts, not in the skill, an
external renderer or a public upload.
