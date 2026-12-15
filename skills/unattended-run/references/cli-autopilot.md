# How Copilot CLI autopilot works

The native `/autopilot` objective drives what the run must finish. The separate
`/every` re-brief restores the working rules after compaction; it does not
replace the objective's persistent goal and continuation state. Because
`/autopilot` and `/goal` are not agent tools, the skill establishes the
objective through the target session's SDK extension or prints it for the user
to paste when that handoff is unavailable.

## The objective and the continuation loop

- `/autopilot <objective>` (alias `/goal <objective>`) sets an objective;
  objective-form autopilot is on by default in current builds.
- While an objective is active, autopilot keeps re-continuing the agent toward
  it, re-stating it each turn. A bare `/autopilot` with no objective caps its
  continuations after a few turns, so a plain run stops early.
- The run stops continuing when the CLI determines the task is complete, so the
  objective's done-condition should point at an observable Definition of Done.
  Do not couple skill text to the internal `task_complete` tool.

## Launching the run

- The agent may hand off a persisted multi-line objective after the `/every`
  reminder is live. The bundled detached helper calls the session-control request
  CLI with the bounded `autopilot` request, the target session ID or tmux
  session name, and `--prompt-file`.
- The extension invokes the native `/autopilot` command through
  `commands.invoke()`, which persists the objective. When the session is idle,
  the command returns the same autopilot-mode agent prompt used by the
  interactive terminal; the extension submits that prompt with immediate
  `session.send()`. When autopilot is already working, the command returns a
  text result after updating the active objective in place, and the existing
  turn continues toward it. Neither path uses the local FIFO queue. Any other
  command result fails the request.
- The handoff succeeds when the native command is accepted. The extension
  writes a completed receipt in that case and a failed receipt otherwise. The
  request removes trailing CRLF/LF line endings from the objective; interior
  line breaks remain unchanged.
- The bundled helper prints the request and receipt paths from the request CLI
  and exits with its status. The extension receipt records the result without
  scraping TUI output.
- The 360-second delivery budget is a stop guard, not a retry trigger. A timeout
  leaves the extension request available for diagnosis; do not create a second
  objective handoff until the first receipt is resolved.
- On first use, the native command may show Copilot's autopilot permission
  dialog. The request does not succeed until the command is accepted.
- `/allow-all` remains user-controlled. Print it when needed; never
  include a permission escalation in the objective handoff.
- Autopilot mode is sticky by default for the next prompt. This is expected and
  requires no cleanup after the current objective finishes.
- The skill must not enqueue `/autopilot off`, change `stayInAutopilot`, or
  otherwise alter the user's selected mode.
- Escape / Ctrl+C cancels and stops autopilot from continuing.

The SDK handoff runs the native command and selects autopilot mode directly. It
does not type a slash command or wait behind the FIFO. Run it detached as the
final action so the current turn can end cleanly. If the handoff is
unavailable, print the objective and do not ask the user to restart the CLI.
