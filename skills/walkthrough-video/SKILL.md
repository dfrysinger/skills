---
name: walkthrough-video
description: Record, inspect, and attach a video of the real changed journey. Use when preparing a production PR with user-facing changes, including fixes, or when the user explicitly requests a walkthrough earlier.
---

# walkthrough-video

A production PR with user-facing changes carries a short movie of the real
changed journey. The movie helps a reviewer understand the behavior; it
complements rather than replaces end-to-end acceptance.

## 1. Confirm that video is required

Follow `development-loop`'s
[PR handoff](../development-loop/SKILL.md#prepare-the-pr-handoff) for when a video
is required. User-facing fixes are included, not just new screens or flows.
For a CLI journey, record the terminal; an internal-only API or service change
with no user-facing journey does not require a movie.

Record the classification in the change baton before creating or updating the
pull request. When required, name the journey the movie will show, its start
state, important interactions, terminal state, and forbidden surfaces. Plan
the journey early, but record the review-ready implementation rather than
delaying the first local run or staging test.

Complete when the baton says `walkthrough: required` or `walkthrough: not
required` with a reason, and a required walkthrough has a defined journey.

## 2. Bind and rehearse the real candidate

Use the product repository's existing journey runner, browser harness, terminal
or native recording path. Confirm that the running product loads the intended
changed implementation using an existing version, resolved path or observable
result. Complete authentication, MFA, protected account selection and any
other protected input before recording.

When no existing supported route can record the real surface, name the missing
capability and leave the required movie outstanding. A missing recorder is not
permission to build a new harness or app endpoint. A recording that cannot be
associated with the changed implementation does not satisfy the handoff.

Run the entire journey once without recording. A rehearsal failure is product
or harness evidence to diagnose and fix, not a reason to hide the failed step,
prewarm data, select friendlier data, or trim the error away. After any fix,
rerun affected checks and the complete rehearsal.

Complete when the current candidate finishes the ordinary journey with every
named checkpoint visible and no forbidden or sensitive surface exposed.

## 3. Record a reviewable walkthrough

Reset to the declared start state and record one continuous pass through the
supported journey. Keep it concise, but preserve enough time to read each
important state. Show the trigger, meaningful interactions, and terminal
result. Do not include passwords, tokens, private messages, one-time codes, or
authentication screens.

Prefer MP4 or MOV using a broadly supported H.264 or HEVC video stream. Store
the movie and its media receipt outside build inputs.

Complete when one final movie represents the full successful journey without
cuts that conceal product behavior.

## 4. Validate and inspect the movie

Run the bundled verifier:

```bash
python3 "<walkthrough-video-skill>/scripts/verify-walkthrough-video.py" \
  <movie.mp4> \
  --output <movie-receipt.json>
```

The verifier requires `ffprobe` and `ffmpeg`, fully decodes the video stream,
and records its hash, codec, dimensions, duration, and size. Then render and
inspect the beginning, every important interaction, and the terminal state.
Record falsifiable visual claims for those frames and confirm that no sensitive
or forbidden surface appears.

Extend the verifier's media receipt into a walkthrough receipt that also
contains:

- exact candidate and running-process identities;
- journey and checkpoint names;
- verifier receipt path and movie SHA-256;
- inspected frame times and pixel-derived claims;
- sensitive-content review result.

Complete when full decode passes, the inspected frames cover the journey, the
claims match the pixels, sensitive-content review passes, and the receipt binds
the movie to the exact candidate. The agent-written identity and claims are
evidence fields, not verifier conclusions.

## 5. Put the movie in the pull request

For an explicitly requested early video when no PR handoff is due, deliver the
inspected movie through an existing user-accessible route. Do not create a PR
merely to deliver that video. Apply the attachment steps below when preparing
the production PR.

Use the host's PR-media uploader. On GitHub, use the built-in
`github-pr-media` skill to upload the binary to the repository's user
attachments before creating the PR, or to update an existing PR. A local path,
CI artifact that reviewers cannot open, or prose saying a movie exists does not
satisfy this gate.

Create a `## Walkthrough` section in the PR body containing:

- the hosted video URL on its own line so GitHub renders the player;
- the journey shown;
- the exact candidate commit;
- a link or stable path to the walkthrough receipt when available.

Open the PR page and confirm the movie player or link is present and reachable.
If later edits change the demonstrated journey, record and attach a successor
movie from the changed implementation. Documentation-only or test-only deltas
that cannot affect the journey may retain the original movie when the receipt
records why.

Complete when an early requested movie is delivered, or, at the PR handoff,
the PR body visibly contains a reachable video for the current candidate and
identifies what the reviewer should watch.

## Pitfalls

- **A polished failure.** The movie is evidence; it cannot hide a broken product
  path.
- **Video replacing proof.** Pixels do not prove every tool call, persistence
  boundary, or forbidden outcome. Keep the actual end-to-end acceptance.
- **Recording authentication.** Prepare protected input before capture.
- **Stale candidate.** A movie from another commit is not current evidence.
- **Unattached artifact.** The PR must contain the hosted movie, not only a
  filesystem path.

## Verification

The walkthrough is complete when the intended changed implementation passes
rehearsal, the final movie fully decodes and has been visually and sensitivity
reviewed, and its receipt binds the artifact to the candidate. An early request
completes with delivery of the accessible movie. At production-PR handoff,
the PR's `## Walkthrough` section must contain the reachable movie and journey
description.
