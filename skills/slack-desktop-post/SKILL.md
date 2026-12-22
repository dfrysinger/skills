---
name: slack-desktop-post
description: Drafts or posts a Slack message through the macOS desktop app in the background, verified by read-back and screenshot. Use when the user wants a Slack message drafted for them to send, a reviewed and approved message posted, or a chatops command sent to a bot; or when a Slack MCP is read-only and a post is needed.
---

# slack-desktop-post

`scripts/slack_post.py` drives Slack's composer through macOS Accessibility. It keeps the user's frontmost app in front and never moves the pointer, so their typing stays where it was going. Messages to people end as a **handoff**: `--leave` puts the verified draft in the channel's message box and the user edits and sends it there, which is faster than revising wording in chat. `--send` to people needs step 1's review approval. Commands to bots are a **two-phase send**: a dry run stages and verifies the text and then restores the composer; the same command with `--send` posts it. Slack is the source of truth: a post or draft counts only after a screenshot shows it rendered.

## Setup

- macOS with the Slack desktop app signed in, and Accessibility permission for the process that runs the agent (see [`macos-background-app-control`](../macos-background-app-control/SKILL.md) for which process needs the grant).
- The pyobjc venv from `macos-background-app-control` at `/tmp/bgctl/.venv`, plus `pyobjc-framework-ApplicationServices`.
- A Slack MCP or other read access, for step 6's read-back.
- A personal **channel book** at `~/.config/slack-desktop-post/CHANNELS.md`: workspace, channel and user IDs, people's handles, the team's message style, and chatops commands. Copy [`references/CHANNELS.example.md`](references/CHANNELS.example.md) to start one. If it is missing, ask the user for the destination IDs instead of guessing.

**Keep personal details in the channel book, not in this skill.** This skill folder may be shared or published. When you learn something specific to the user's workspace (a new channel ID, a handle, a style example, a newly granted command), add it to `~/.config/slack-desktop-post/CHANNELS.md`. Never write real IDs, names or message text into `SKILL.md`, `references/` or `scripts/`.

## Steps

1. **Confirm the grant.** There are two kinds of message:
   - **To bots:** only the chatops commands the user has granted, plus tests to the self-DM. Environment unlocks have a standing grant: use them promptly when no live operation needs the lock or work is waiting on human intervention. Verify that another owner's operation is idle, abandoned or handed off before unlocking it. Record grants in the channel book. Production deploys and actions that interrupt another owner's active lock need the user each time.
   - **To people:** send only what has **review approval**: the user's own reply, after seeing the exact final text and the current version of every human-facing artifact the message links or attaches (ADRs, design docs, PR descriptions, reports, images), telling you to send it. A request to post, such as "let's send a message…", "post an update with the ADR" or "tell the team…", asks for a draft: hand it off with `--leave` (step 5) and show the text and artifacts for review. The user reviews either in chat, then you send the approved text, or in the Slack message box, where they send it themselves. Approval covers only the versions shown; any edit to the text or an artifact needs a new review. This holds for every message meant for people, including routine, scheduled and unattended ones: no task brief or standing grant replaces it.

   Done when you can quote the bot grant or the user's review approval of this exact text and these artifact versions. Without one, a message to people is a handoff.
2. **Pick the destination** from the channel book by ID, never by typing a name in Slack's switcher. For a DM you also need `--dm-id`, the DM's own conversation ID (`D…`): display names are not unique, so the script checks this ID, not the name. If the channel book lacks it, read the DM once by user ID (for example `slack_read_channel` with the user ID shows `Channel: DM (D…)`) and save it to the channel book. If the channel book marks a channel the user approved but hasn't joined, add `--join`: when the channel has no sidebar row, the script sends `/join #<name>` from whatever conversation is open, so Slack switches to it without coming forward. Joining is visible to the channel's members ("<user> joined"), so use `--join` only for channels the user approved posting to. `/join` finds the channel by name in the workspace Slack is showing, so `--name` must be the channel's current exact name: confirm it against the ID with `slack_search_channels` first. The script runs `/join` only when Slack's window shows `--workspace` and its page URL shows the `--team` ID, and otherwise uses the deep link. Done when you have `--team`, `--workspace`, `--channel-id` or `--user-id` with `--dm-id`, and the composer `--name` (channel name without `#`, or the DM person's display name). For a reply in a thread, also pass `--thread-ts`, the parent message's timestamp: from its link (`…/p1712345678123456` is `1712345678.123456`) or from `slack_read_channel`.
3. **Write it in the team's style.** Follow the matching example in the channel book. Mention people as plain `@handle`; the script refuses raw `<@U…>` tokens (exit 64) because they post as literal text. For bold, italics, lists, code blocks or links, check the channel book's **markup mode** line. If Slack's *Format messages with markup* preference is on, write the formatting as Slack markup in `--text` (`*bold*`, `_italic_`, `~strike~`, `` `code` ``, ```` ``` ```` blocks, `•` bullets, bare URLs); Slack renders it on send, and the script never brings Slack forward. Markup mode has no link text: `<url|text>` posts literally, so write the bare URL, or use `--html` when the link text matters. Otherwise write an HTML file and pass `--html FILE`, with `--text` set to exactly the plain text Slack will show (link text, not the URL); that paste needs Slack in front, so it waits for the user to stop typing. Recommend the markup preference to a user who minds Slack flickering in front, and record their answer in the channel book. Done when the text says what the user asked for.
4. **Dry run** with neither `--send` nor `--leave`. If the script reports that Slack's web content is missing from macOS Accessibility, or Slack looks stale, follow [Restarting Slack](#restarting-slack). Done at exit 0 with `staged:` showing the right window and text.
5. **Hand off or send.**
   - **Handoff (default for people):** the same arguments plus `--leave`. Done at exit 0 (`left:`). Then take a screenshot (step 7) to confirm the draft is in the right channel, tell the user it is ready there and show the text in chat too, with every linked or attached artifact for review. Skip step 6; the user's send is the post.
   - **Revised or declined handoff:** when the user declines the message or asks for new wording, run the same destination arguments with `--clear` and no `--text`, then for new wording repeat steps 4 and 5 with the new text. `--clear` removes only the draft the script left, while the box still holds exactly that text and the user is not typing in Slack; a draft the user wrote or edited stays (exit 4). Done at exit 0 with `cleared:`, plus `left:` for new wording, which step 7 confirms.
   - **Send (bots, or people under step 1's review approval):** the same arguments plus `--send`. Done at exit 0 (`composer cleared`).
   - **Short-lived authentication links:** when the grant covers opening the bot's link, add all four `--auth-*` arguments below to both the dry run and send. Use the private channel book's verified recipient, bot, command fragment and service origin. Have only one request outstanding for that user and command fragment. The script locates the message list before Send, then watches it in the same process for up to 15 seconds from Send, opening at most one matching fresh HTTPS link in the existing browser. It requires the posted command, a later reply with the expected bot name and APP badge, exact recipient mention and command fragment, and exact HTTPS origin. A dry run opens nothing.
   - Handle this link **before** channel read-back, screenshots or another model turn: those can outlast a short-lived challenge. The 15-second watch is a local deadline, not a claim about the service's expiry time. An ambiguous reply, changed destination, timeout or browser-launch failure stops following without resending the command (exit 9).
   - Inspect the resulting browser page and bot response before claiming authentication succeeded. Reuse the signed-in browser; opening may complete authentication without user input. If password, MFA, account selection or other protected input is actually required, show the ready prompt and hand only that input to the user. Never extract cookies/tokens or enter protected input. Keep challenge URLs out of the task record, and out of every log and capture while they are usable; retain a redacted success or pending result instead. For this send, read back or capture Slack (step 6, step 7, or exit 6's screenshot) only after the challenge can no longer be used: the bot or browser shows it was consumed, or the expiry recorded for that service in the channel book has passed. Until then, the script's redacted status is the only record; the bot's result replaces step 7's screenshot.
6. **Prove it landed once, in the right place.** Read the channel back (for example `slack_read_channel` with `oldest` set just before the send; index lag can be 30+ seconds) and confirm the message appears exactly once. If it is missing, wait and read again; resend only after a screenshot also shows it absent. A stale Slack can show neither, so [restart it](#restarting-slack) before that check. For a thread reply, read the thread with `slack_read_thread`. Bots usually reply in a thread; read it the same way.
7. **Prove it rendered.** Run `../macos-background-app-control/scripts/capture_app.sh "Slack" /tmp/bgctl/post.png`, crop with PIL, and view it. Mentions must be highlighted names, links blue, emoji images. A read-back is not enough: it can show `<@U…|handle>` even when Slack rendered literal text. Done when the screenshot shows the message or draft as intended.
8. **Log it** where the task keeps its record, with the time, channel and message timestamp.
9. **Monitor replies after a send.** Reuse an existing watcher for the same conversation and task, or create one with the host's recurring scheduler (Copilot CLI: `manage_schedule`). Start with a read immediately, then poll every 10 minutes for up to 24 hours unless the task sets another cadence or deadline. A draft alone does not start a watcher; after a user-sent handoff is confirmed, use its actual message timestamp.
   - Watch the sent message's thread even when its parent is old, plus task-related channel replies. Follow a move to a verified DM or another thread when the conversation establishes it, and record those destinations.
   - Persist the schedule ID, conversation and parent timestamps, per-conversation progress, pending artifacts and stop condition beside the task record. Read all reply pages; deduplicate by conversation/message timestamp and attachment ID. Advance progress only after recording what was processed; retain unread or inaccessible artifacts as pending.
   - Read new replies and linked artifacts, report meaningful changes, and continue work covered by the existing task grant. A watcher grants no human replies, reminders, setup execution or infrastructure changes.
   - Stop the watcher when the requested response and artifacts are processed with no response still outstanding, the user cancels, or the deadline passes. Record unresolved items on expiry. An acknowledgment alone does not resolve a pending artifact request.

   Done when the scheduler confirms a persisted watcher and its ID is logged, or the immediate read satisfies the stop condition. If scheduling or read access is unavailable, state that monitoring is not active and record the missing capability instead of promising to watch.

## Usage

```sh
/tmp/bgctl/.venv/bin/python scripts/slack_post.py \
  --team T0123456789 --workspace Acme --channel-id C0123456789 --name team-chat \
  --text "Plain text as Slack shows it" [--html draft.html] [--join] [--leave | --send]
```

To remove the draft the script left, use the same destination arguments with `--clear` in place of `--text` and the mode.

To reply in a thread, add `--thread-ts 1712345678.123456` (the parent's timestamp) to the channel or DM arguments, including `--clear`.

For a DM, replace `--channel-id …` with `--user-id U0123456789 --dm-id D0123456789`.

For an authorized single-line bot command, add:

```sh
--auth-user example-user --auth-sender ExampleBot \
  --auth-command ".access me" --auth-origin https://auth.example.com
```

These are illustrative values. `--auth-command` is the exact prefix the bot echoes
after `authentication required for`, not necessarily the complete posted command.
This watcher supports that reply format in the main message list, not threads or
arbitrary login messages. Bot names are UI labels, not verified account IDs; use
the known bot and service in a trusted conversation. `--html` and `--leave` are
not supported with authentication following.

## Restarting Slack

Slack needs a restart in two cases:

- **Slack Accessibility: web content missing.** If macOS can read Slack's window but not its web
  content, the script asks Electron to expose the page. It gives Slack up to
  five seconds before navigating, or until the conversation-loading wait ends
  if a window appears during navigation. If the page is still missing, it
  stops without staging anything.
- **Stale app.** Slack sometimes stops updating while still taking input. Signs:
  staged text reads back empty and appears seconds later (exit 5 or 7, then
  exit 4 on the next run); the message list and screenshots stop changing,
  often with "N new items" in the window title; or Send clears the composer but
  read-back never shows the post. Further runs repeat the failure, so stop
  retrying and restart.

A restart closes the user's Slack window, so tell the user what you saw and
get their go-ahead first. Then either ask them to do it, or quit Slack normally
yourself (`osascript -e 'tell application "Slack" to quit'`), wait for it to
exit and for a 15 s pause in typing, and relaunch it:

```sh
open -g -a Slack --args --force-renderer-accessibility=complete
```

Slack can come forward even with `-g`. The launch flag applies to this Slack
process only. Give Slack about 30 seconds to load. Recovery is complete when a
dry run stages the text, restores the composer, and exits 0. After a send
whose post never appeared, read the channel back and take a screenshot again
before resending (step 6).

## Exit codes

| Code | Meaning | Action |
| --- | --- | --- |
| 0 | Verified (dry run), left in the composer (`--leave`), sent, or the script's own draft removed (`--clear`) | Next step |
| 2 | Screen locked or lock state unknown | Wait; retry later |
| 3 | The open conversation's ID is not `--channel-id` or `--dm-id`; the window title is not `<name> (…` in workspace `--workspace`; the composer, its own Send button or the Paste menu is missing or ambiguous; the composer could not be read; or the script couldn't tell which app was in front, so it didn't bring Slack forward; or `--join`'s `/join` did not run, ran without opening the channel, or opened a different conversation; or, with `--thread-ts`, the thread is not open and could not be opened from its replies button, or its "Also send to" box is ticked or unconfirmed | Check Slack is running, the IDs, `--name` and any open thread; retry once. If the thread could not be opened, ask the user to open it in Slack. If "Also send to" is ticked, ask the user to untick it. If `/join` ran without opening the channel, it may be private or archived: ask the user to join it. If it opened a different conversation, `--name` may not match the ID and the user may have joined the wrong channel: tell them |
| 4 | The composer already holds a draft, or gained one while `--html` waited for a typing pause, or the user may have typed in Slack while `--join`'s command was in the composer. With `--clear`: the draft is not exactly the one the script left, or Slack is in front and no 15 s pause in typing came within 5 minutes | If the message says it is the unedited draft the script left, run `--clear` (step 5). Otherwise leave it, show the draft in chat and ask the user to clear the box |
| 5 | Staged text differs from `--text` (composer restored) | Fix `--text` or the HTML so they match; dry-run again. If the staged text was empty, Slack may be stale: see [Restarting Slack](#restarting-slack) |
| 6 | Send state unknown: Send pressed but the composer did not clear or could not be read, or keys were pressed while staging and the text didn't match (Enter in Slack may have sent it; the composer is left as is, since the user may have typed in it) | Take a screenshot before anything else. Never resend until it proves the post is missing; a stale Slack's screenshot proves nothing, so [restart it](#restarting-slack) first. If staged text is still in the box, show the user; never send or clear it yourself |
| 7 | A check failed and the composer could not be restored, so staged text (or `--join`'s command) may remain; or `--clear` could not confirm the old draft was removed | Take a screenshot. If the text is there, show the user and ask them to clear it; never send it. If the text showed up only after the run ended, Slack is stale: see [Restarting Slack](#restarting-slack) |
| 8 | No 15 s pause in typing within 5 minutes, or the typing listener couldn't start, so Slack was not brought forward (`--html` paste or deep-link fallback) | If the deep link was needed, the conversation isn't in the user's sidebar: ask the user to join it or add it to the sidebar (Slack usually shows a Join button instead of a message box until they do), not to open it each time. For a channel the user approved, `--join` joins it without bringing Slack forward. Otherwise retry later or use markup mode. If the listener failed, allow input monitoring for the terminal |
| 9 | Composer cleared after Send, but the authentication link was not opened or browser launch could not be confirmed | Read the existing request and browser result. Do not resend automatically or assume login failed |
| 64 | Usage error, or a raw `<@…>`/`<#…>`/`<!here>` token | Fix the arguments; use `@handle` |

## Behaviour notes

- When Slack is in front, `--clear` first waits up to 5 minutes for a 15 s pause in typing, so give the shell call at least 320 s.
- `--leave` records the composer's exact text per workspace and conversation in `$XDG_STATE_HOME/slack-desktop-post/left-drafts.json` (default `~/.local/state`). Any change to that text, even one character, means the user touched it, so `--clear` leaves it. A draft staged while any key or click happened, or while input could not be watched, is not recorded, so `--clear` leaves it too. An empty composer clears the record, so a draft the user sent is never mistaken for the script's.
- Plain text is set directly; Slack turns `:emoji:` into images and straight quotes into curly ones. The comparison ignores those, plus pasted list bullets and whitespace.
- `--html` saves the clipboard, puts HTML and plain text on it, pastes through Slack's Edit > Paste menu, and restores the clipboard. Slack has no tables; put tabular data in a `<pre>` block. An `--html` run, or a deep-link fallback, can block for up to 5 minutes in total while it waits for a 15 s pause in typing, so give the shell call at least 320 s before treating it as stuck.
- Focus: the script switches conversations by pressing the sidebar row through Accessibility, which leaves Slack in the background, and skips the switch when the conversation is already open. With `--join`, a channel with no sidebar row is opened by sending `/join #<name>` from the composer of the conversation already open, also in the background; it needs that composer to be empty, and is skipped when Slack is already in front. Slack runs any message starting with `/` as a command and answers an unknown one with a private note, so the command never posts as text; if the command stays in the box, the script clears it. It uses the `slack://` deep link only when the conversation has no sidebar row and `--join` was not used or could not run; Slack then jumps forward, and the script returns focus to the app that was in front just before, within about 0.2 s. Edit > Paste works only while Slack is active, so `--html` waits up to 5 minutes for a 15 s pause in typing in any app, then brings Slack forward for under half a second. The deep-link fallback waits for the same pause. Returning to the user's app does not restore keyboard focus inside it: in a terminal with split panes, the pane they were typing in loses focus, which is why markup mode is preferred. The clipboard is replaced only after that pause, and a draft that appears during the wait is left alone (exit 4), as is a switch to another conversation (exit 3). If keys go down while staging and the text doesn't match, the script exits 6, because Enter may have sent it. Focus is handed back only after the script's own activations, including late ones up to 5 s after. A switch to a third app, or a click after the script's own activation, cancels a pending hand-back, and a user already in Slack stays there. Cmd-Tab into Slack within those 5 s after a deep link can't be told apart from Slack's own late jump, so it may be undone once. If the script can't tell which app is in front, it won't bring Slack forward (exit 3). A `focus:` line reports any hand-back. Typing is detected with a listen-only event tap as well as the system idle timer, because keyboard sharers such as Deskflow re-post keys the idle timer never sees; the pause counts only from when the tap starts or last resumed, and if the tap can't start or stops, the script refuses to bring Slack forward (exit 8).
- The Send button is "Send message" when the composer is empty and "Send now" once it has text. The script presses only the button in the composer's own container, so an open thread's Send is never used.
- To fix a posted message, edit it in place rather than posting a second copy: open the message's context menu, choose **Edit message**, replace the full text with the approved correction and save. Confirm the message timestamp is unchanged and the text matches, and confirm by screenshot that Slack shows `(edited)`. If editing isn't possible, stop and tell the user rather than posting a duplicate.
- If something reaches the wrong channel, stop, tell the user, and delete only that exact message once they agree.
- Threads: with `--thread-ts`, the script stages in the open thread's reply box, never the channel composer. If that thread isn't open, it presses the parent's replies button once through Accessibility, in the background. A parent with no replies yet, or scrolled out of the loaded message list, has no button, so the script stops (exit 3). In a channel it confirms the thread's "Also send to <channel>" box is unticked before staging and again before sending, so the reply never also posts to the channel. A DM thread has no such box.
