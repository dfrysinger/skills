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

## 2. Give the reader a map and a short language primer

Start from the [worked page template](templates/review.html). Replace its
illustrative content. Keep its three destinations: **Architecture**, **Reading
the diffs**, then **one chapter per PR**. For one PR, keep one chapter.

- **Architecture.** Show the outcome first, then a numbered picture of one
  real journey from input to result. Draw the steps the product actually
  performs; link tests as evidence beside the steps they exercise, not as
  calls in the production path. Compare before and after if that
  explains the change; a new feature need not have a Before. For changes
  without a runtime path, map the affected contract, configuration or
  document to what its consumer sees. Reuse an accurate existing diagram's
  numbers. Explain each step briefly; name the real risks or limits.
- **Code map.** Annotate the after-state diagram with code callouts or put a
  keyed table directly below it: **Step | PR | file, symbol and lines | why
  here**. Link to the exact chunk in this page; add revision-pinned source
  links when available. Use final-tip locations for the assembled architecture
  and mark historical or removed code at the revision where it exists.
- **Reading the diffs.** Explain `+`, `-`, context and `@@` once. Make a
  compact **You see | It means here** table from syntax in these changes,
  not a general language tutorial. End with a sentence connecting those
  constructs to the behavior the reader is about to follow.

**Ready when:** the reader can pick a step, find its code without leaving the
page, and recognize the syntax needed to start reading it.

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
assets. Open the finished page at reading width and follow one step from map
to explanation to diff and test (or the explicit test gap). For a stack,
check at least one transition between chapters against the final overview.

**Done when:** the checked page can be read locally, coverage and any gaps
are explicit, and the reader has its path. Keep private patches in the
requested local destination or session artifacts, not in the skill, an
external renderer or a public upload.
