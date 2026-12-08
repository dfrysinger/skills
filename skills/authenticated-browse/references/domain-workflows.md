# Domain and task workflows

Before opening or reusing a browser, consult
`~/.cache/copilot-skills/authenticated-browse/notes/<hostname>.md`.
Use the starting URL's normalized hostname, not its path, query or fragment.
Create a missing note after a useful observation, not merely because a site was
visited. Keep these private notes outside the skill repository and plugin.

Group observations by task: reading a page, navigating a console and submitting
a form can have different requirements on the same domain.

| Workflow | When to use it |
|---|---|
| Persistent handoff | A fresh reopened profile has actually returned authenticated content for this task. |
| Same window | Required authentication or navigation state must remain in the original browser until the task result is captured. |
| Unknown or unsupported | Evidence does not settle the workflow, or available tooling cannot carry it. Record that limit rather than repeating login attempts. |

For same-window work, let the user finish protected input, use browser tooling
that supports reading the existing authenticated window, capture the required
result, then close the agent-owned browser automatically. The current
`pw-session` helper cannot read its open auth context: its fetch command opens a
separate headless context. Do not bypass that live lock, export credentials or
claim an unavailable same-window API.

Each task note records:

- **Observed:** date, actual outcome and a non-secret evidence reference.
- **Established / unknown:** what the observation proves and competing explanations.
- **Workflow:** the next supported sequence, including when the agent closes the browser.
- **Revisit:** the changed input or smallest distinguishing observation needed.

Store procedural observations only. Never copy passwords, cookies, tokens,
storage contents, signed links, account identities, personal data or page dumps
into notes. Separate user reports from agent observations. Notes are not access
grants, task authorization or proof that a session is still valid; confirm those
through the normal current task boundary.
