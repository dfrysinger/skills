# Antigravity CLI (`agy`) Unattended-Run Reference

Google Antigravity CLI (`agy`) provides native scheduling (`schedule` + `manage_task`),
reactive background wakeups, a built-in `/goal` user slash command, and plugin lifecycle
hooks (`hooks.json`). This reference maps every `unattended-run` capability onto `agy`.

## 1. Durable Goal Enforcement

You have two complementary goal mechanisms in `agy`:

1. **Agent-settable durable goal (`agy-goal.mjs` + `unattended-goal` Stop hook)**:
   When the `dfrysinger-skills` plugin is installed in `agy`, its root `hooks.json`
   registers the `unattended-goal` `Stop` hook. Arm the goal yourself from the
   bundled helper:

   ```bash
   node <unattended-run-dir>/scripts/agy-goal.mjs set \
     --objective "<short, concrete objective and observable completion criteria>" \
     --plan "<exact-plan-path>"
   ```

   State is stored in `<ANTIGRAVITY_APP_DATA_DIR>/brain/<ANTIGRAVITY_CONVERSATION_ID>/scratch/unattended-goal.json`
   (writable inside `agy`'s standard sandbox). While `status` is `active`:
   - If the agent tries to stop with `terminationReason: "NO_TOOL_CALL"` and `fullyIdle: true`,
     the `Stop` hook returns `{"decision": "continue", "reason": "..."}` to keep execution moving.
   - If background tasks, subagents, or `schedule` timers are waiting (`fullyIdle: false`),
     the hook yields so Antigravity's reactive wakeup works cleanly.
   - `USER_CANCELED`, `ERROR`, token/invocation caps, and the continuation safety ceiling
     (`--max-continuations`, default `25`) always allow stopping.

   Lifecycle commands:
   - Check state: `node <unattended-run-dir>/scripts/agy-goal.mjs status`
   - Pause for a genuine human-only gate:
     `node <unattended-run-dir>/scripts/agy-goal.mjs pause --reason "<exact action needed from user>"`
   - Resume after user unblocks or on a scheduled check:
     `node <unattended-run-dir>/scripts/agy-goal.mjs resume`
   - Complete once every completion check is verified:
     `node <unattended-run-dir>/scripts/agy-goal.mjs complete --note "<verification summary>"`
   - Remove state on cancellation/rotation:
     `node <unattended-run-dir>/scripts/agy-goal.mjs clear`

   Never put `/allow-all`, `--dangerously-skip-permissions`, slash commands, or unfilled
   `<SLOT>` placeholders in the objective.

2. **User-triggered `/goal` slash command**:
   Slash commands are user-only in `agy`. If the user wants Antigravity's built-in
   goal mode as well (or instead), mention they can run `/goal <objective>` directly.

## 2. Schedules (`schedule` + `manage_task`)

Use `agy`'s built-in `schedule` tool — never shell `sleep`, and never Copilot's
`manage_schedule`. Leave `ExactTiming` unset (`false`) so triggers are jittered, and
leave `IsDaemon` unset (`false`) so schedules stay scoped to this run.

### Implementation run pair (two separate schedules)

1. **Four-hour charter check**:
   - `CronExpression`: `"0 */4 * * *"`
   - `Prompt`:
     > Unattended run four-hour charter check. Read `<charter-path>` and `<plan-path>`,
     > reconcile both schedule task IDs with `manage_task` (`Action: "list"`), verify
     > `agy-goal.mjs status`, reconcile every active owner/subagent, and run
     > `development-loop`'s critical-path audit across all independent ready scopes.
     > Keep user requests visible: lead any reply with `**Action needed from you:**`
     > for unresolved user actions. Stop both schedules and mark the goal complete if
     > the plan is done or paused.

2. **Hourly progress nudge**:
   - `CronExpression`: `"0 * * * *"`
   - `Prompt`:
     > Unattended run hourly progress nudge. Keep going on the work already underway
     > against `<plan-path>` without interrupting a coherent task for a plan audit.
     > Use safe parallelism when independent work is ready. If genuinely stuck on a
     > new blocker, run one bounded `rubber-duck` pass. Keep user requests visible:
     > lead any reply with `**Action needed from you:**` for unresolved user actions.

### Design-incubation mode (single schedule)

During `design-doc` incubation (before an approved implementation work order exists),
arm only one backstop schedule and do **not** arm the 1h/4h pair:
- `CronExpression`: `"*/30 * * * *"`
- `Prompt`: Re-read `<design-path>`, check pending subagent/reviewer outputs, advance
  the next ready design step, repeat any pending `waiting_user` question at the top of
  the reply, and follow `references/design-incubation.md`.

### One-shot waits and subagent timers

When waiting on a subagent or background process, use a one-shot timer with early
cancellation:
- `schedule(DurationSeconds=..., TimerCondition="<sender-id>" | "any", Prompt="...")`
- End your turn with no further tool calls to wait reactively.

### Registry & cleanup

- Record every returned task ID in the plan's `schedule_registry` (alongside the
  `agy-goal.mjs` state path).
- Inspect active schedules with `manage_task(Action="list")`.
- On completion, cancellation, or session rotation, cancel every run schedule with
  `manage_task(Action="kill", TaskId="<id>")` and run `agy-goal.mjs complete` or `clear`.

## 3. Standing Cross-Restart Schedules (Optional)

In-session `schedule` tasks live with the current conversation. If the user specifically
asks for a persistent cron automation that survives CLI restarts, point them to
Antigravity's built-in `/automation` workflow (sidecar `sidecar.json` with
`"builtin": "schedule"`), noting that new automations start disabled until enabled.
