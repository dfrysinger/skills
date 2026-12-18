---
name: self-compact
description: Keep working context lean while preserving decisions, active state, drafts, and session-bound resources through deliberate compaction. Use when a task finishes, work changes phase, a review round ends, tool history grows, the agent becomes stuck or repetitive, a durable work order enables a soft reset, or a long-lived session needs retirement.
---

# self-compact

In OpenCode, first save the current decisions, pending work, verification
state, and exact next action in the durable work order or handoff. Then
ask the user to run **Compact session** from the command palette. Give
them the next prompt to send after compaction, with a link to the saved
state. The Copilot procedure below does not apply to OpenCode.

## Antigravity CLI (`agy`)

In Google Antigravity CLI (`agy`), first save current decisions, pending work,
verification state, and the exact next action in the durable work order or
handoff (and verify any `agy-goal.mjs` goal state and `schedule` task IDs are
recorded in the plan). Then ask the user to run `/compact` (slash commands are
user-only in `agy`) and provide a short continuation prompt linking to the
saved state. Active `schedule` tasks and `agy-goal.mjs` state survive
in-conversation compaction. Do not run Copilot's `self_compact` tool from
`agy`.

Compact a Copilot CLI conversation through the plugin's `self_compact`
extension tool. The tool queues `/compact` with a private brief behind the
current turn, then queues one fixed continuation, so compaction runs as soon as
the turn ends and work resumes right after it. Autopilot does not need to be
paused: the queue runs before autopilot's next turn.

## Prerequisites

- Copilot CLI with the plugin's `self-compact` extension loaded.
- A durable plan, design, issue, handoff, or charter for any state that must
  survive independently of the conversation.
- `handoff` for session retirement or a soft reset built around a standing
  brief.

## Procedure

### 1. Choose what survives

The compactor already reads and summarizes the conversation. The brief is a
steering delta for facts the summary might not preserve precisely; it is not a
second session summary.

Prefer one durable baton pointer plus only exceptional live state:

- the authoritative plan, charter, issue, handoff, or receipt path;
- the active workspace or branch only when the pointer does not establish it;
- session-bound resources that cannot be recovered from the baton, such as a
  live PID, paused watcher, authenticated profile, or running agent;
- one exact next action.

Update the baton with completed work, review findings, validation results, and
decisions before compacting, and leave them out of the brief. Drop resolved
investigation and tool output generically rather than enumerating it.

**Complete when** the baton is current and you know the one next action.

### 2. Build the brief

Write one `brief` string with this structure:

```text
Keep: <load-bearing baton>

Drop: <resolved and disposable context>

After compaction: <exact next action>; do not compact again.
```

Keep it under 800 characters unless unrecoverable session-bound state cannot
fit. The `After compaction` line is addressed to the agent that resumes; the
tool tells the compactor to record it rather than carry it out.

Keep the brief inside the tool argument only; the visible reply carries no copy
of it.

### 3. Call `self_compact` as the final action

Call `self_compact` with `{"brief": "<the brief>"}` as the last tool call of
the turn. When it reports that compaction is queued, end the turn with no
further tool calls or narration.

After the turn ends, `/compact` runs with the brief, a checkpoint is written,
and the continuation arrives as a user message:

```text
Self-compact has run. If a compaction summary is above, continue from its After compaction step; otherwise compaction did not apply, so continue the work from where it stopped. Do not call self_compact again for this work.
```

Resume from the summary's next action. Until that resumed turn ends, or a new
user or autopilot turn starts, the tool refuses another compaction.

**Complete when** the tool reported the compaction as queued and the turn ended.

## Failure handling

- **Missing brief:** write the brief and call the tool again.
- **"Could not be queued":** the session cannot queue commands (for example a
  remote session). Nothing was submitted. Save the baton and ask the user to
  run `/compact` with the brief.
- **"Compaction is queued, but the automatic resume message could not be
  queued":** end the turn. After compaction, the session waits for the next
  prompt instead of resuming on its own.
- **"Already queued" or "just ran":** a compaction is pending or was attempted.
  End the turn, or continue the work.
- **No continuation after compaction:** check the session for a
  `session.compaction_complete` event whose instructions contain the brief. If
  it is there, continue from the summary. Native threshold compactions never
  send this continuation.

## Verification

- The visible reply does not contain the brief.
- `self_compact` was the last tool call of the turn.
- One `session.compaction_complete` event carries the brief, followed by one
  continuation message.
