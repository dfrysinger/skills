#!/usr/bin/env python3
"""Stage, verify, and optionally send one message through the Slack desktop app.

Drives the composer through macOS Accessibility (AX), keeps the user's frontmost
app in front (Slack comes forward only for an HTML paste or a deep-link fallback, after
a 15 s pause in the user's typing), and never moves the pointer. Exit codes:
  0  staged and verified (dry run: composer restored; --leave: draft left in the
     composer for the user to edit and send), sent (composer cleared), or --clear
     removed the unedited draft this script left
  2  screen locked or lock state unknown
  3  Slack not running; the open conversation ID is not --channel-id/--dm-id; window
     title not '<name> (…' in the workspace; composer, its own Send button, or the
     Paste menu not found or ambiguous; composer unreadable; the frontmost app is
     unknown, so Slack is not brought forward; --join's /join did not run (composer
     restored), ran without opening the channel, or opened a different conversation;
     with --thread-ts, the thread is not open and its replies button did not open it,
     or its 'Also send to <channel>' box is ticked or unconfirmed
  4  composer already holds a draft that --clear may not remove (not the unedited
     draft this script left, or the user may be typing in Slack), or gained one while --html
     waited, or the user may have typed in Slack while --join's command was in the
     composer (left untouched)
  5  staged text does not match the requested text (composer restored)
  6  send state unknown, do not resend: Send pressed but the composer did not clear
     or could not be read, or keys were pressed while staging and the staged text
     did not match (composer left as is, since the user may have typed in it)
  7  the composer could not be restored after a failed check; staged text (or the
     --join command) may remain
  8  no 15 s pause in typing within 5 minutes, or the typing listener could not start,
     so Slack was not brought forward (--html paste or deep-link fallback); nothing staged
  9  message sent, but authentication-link following did not complete; do not resend
 64  usage error, including raw <@ID>/<#ID>/<!here> tokens (they post as literal text)
"""
import argparse
import contextlib
import fcntl
import json
import os
import re
import subprocess
import sys
import time
from urllib.parse import urlsplit

CURLY = str.maketrans({"\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"'})
EMOJI = re.compile(r":[a-z0-9_+\-]+(?:::skin-tone-\d)?:")
BULLETS = re.compile("[\ue000-\uf8ff\u2022]")
RAW_TOKEN = re.compile(r"<[@#!][A-Za-z0-9^|_-]+>")
CLIENT_URL = re.compile(r"^https://app\.slack\.com/client/([^/]+)/([A-Z0-9]+)(?:[/?#]|$)")


def composer_text(text: str) -> str:
    """Slack's composer turns each newline set through AX into a blank line plus a
    new line; the Unicode line separator gives a single line break."""
    return text.replace("\r\n", "\n").replace("\n", "\u2028")


def normalize(text: str) -> str:
    """Make requested and staged text comparable.

    Slack's composer turns :emoji: codes into inline images (read back as
    newlines or nothing), straight quotes into curly ones, and pasted list
    bullets into private-use glyphs.
    """
    text = BULLETS.sub(" ", EMOJI.sub(" ", text.translate(CURLY)))
    return " ".join(text.split())


def drafts_path() -> str:
    base = os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state")
    return os.path.join(base, "slack-desktop-post", "left-drafts.json")


@contextlib.contextmanager
def left_drafts():
    """Yield the drafts this script left, keyed by team/conversation, saving any change.

    Each value is the composer's exact text right after --leave. A composer that
    still reads exactly that text holds no words from the user.
    """
    path = drafts_path()
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    with open(path + ".lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            with open(path, encoding="utf-8") as f:
                drafts = json.load(f)
        except (FileNotFoundError, ValueError):
            drafts = {}
        if not isinstance(drafts, dict):
            drafts = {}
        before = dict(drafts)
        yield drafts
        if drafts != before:
            tmp = path + ".tmp"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
                json.dump(drafts, f)
            os.replace(tmp, path)


def lock_state() -> str:
    """The session dictionary carries CGSSessionScreenIsLocked only while locked."""
    import Quartz

    d = Quartz.CGSessionCopyCurrentDictionary() or {}
    if d.get("CGSSessionScreenIsLocked"):
        return "LOCKED"
    if d.get("kCGSSessionOnConsoleKey") and d.get("kCGSessionLoginDoneKey"):
        return "UNLOCKED"
    return "UNKNOWN"


def slack_pid() -> int | None:
    out = subprocess.run(["pgrep", "-x", "Slack"], capture_output=True, text=True).stdout.split()
    return int(out[0]) if out else None


def paste_rich(pid, box, html, plain, attr, set_attr, perform, focus, still_there) -> str:
    """Paste HTML through Slack's Edit > Paste, then restore the user's clipboard.

    Paste only lands while Slack is the active app, so after a pause in the
    user's typing Slack comes forward for the press alone (under half a second) and
    the user's app goes straight back. Returns "pasted", "typed" (keys went down
    while Slack was in front, so Enter may have sent it), "busy" (the user never
    paused typing), "unwatched" (the typing listener isn't running), "draft"
    (the composer gained text while waiting), "moved" (the conversation changed
    while waiting), "no-front" (the app to hand focus back to is unknown),
    "unreadable" (the composer could not be re-read), "no-focus" (Slack or its
    composer did not take focus, so nothing was pasted) or "no-menu".
    """
    import AppKit
    from ApplicationServices import AXUIElementCreateApplication

    paste = None
    for menu in attr(attr(AXUIElementCreateApplication(pid), "AXMenuBar"), "AXChildren") or []:
        if attr(menu, "AXTitle") == "Edit":
            for group in attr(menu, "AXChildren") or []:
                for item in attr(group, "AXChildren") or []:
                    if attr(item, "AXTitle") == "Paste":
                        paste = item
    if paste is None:
        return "no-menu"
    while True:
        if not InputWatch.running:
            return "unwatched"
        if not wait_for_typing_pause():
            return "unwatched" if not InputWatch.running else "busy"
        now = attr(box, "AXValue")
        if not isinstance(now, str):
            return "unreadable"
        if now.strip():
            return "draft"
        if not still_there():
            return "moved"
        # Typing may have resumed during the checks; wait again (same deadline) if so.
        if InputWatch.running and seconds_since_keypress() >= TYPING_PAUSE:
            break
    start = time.time()
    if not focus.activating():
        return "no-front"

    pb = AppKit.NSPasteboard.generalPasteboard()
    saved = [[(t, item.dataForType_(t)) for t in item.types()] for item in pb.pasteboardItems() or []]
    ours = None
    try:
        pb.clearContents()
        pb.setString_forType_(html, AppKit.NSPasteboardTypeHTML)
        pb.setString_forType_(plain, AppKit.NSPasteboardTypeString)
        ours = pb.changeCount()
        # Reading the clipboard can block on another app; recheck right before Slack comes forward.
        # The destination check takes ~0.15 s, so it runs before the typing check, not after it.
        if not still_there():
            return "moved"
        if not InputWatch.running:
            return "unwatched"
        if seconds_since_keypress() < TYPING_PAUSE:
            return "busy"
        if frontmost_pid() != pid:
            set_attr(AXUIElementCreateApplication(pid), "AXFrontmost", True)
            deadline = time.time() + 1
            while frontmost_pid() != pid and time.time() < deadline:
                time.sleep(0.02)
            focus.slack_forced()
        if frontmost_pid() != pid or set_attr(box, "AXFocused", True) != 0 or attr(box, "AXFocused") is not True:
            return "no-focus"
        perform(paste, "AXPress")
        time.sleep(0.1)
        note = focus.hand_back(wait=0.5)
        if note:
            print("focus:", note)
        time.sleep(1.4)
        return "typed" if seconds_since_keypress() < time.time() - start else "pasted"
    finally:
        if ours is None or pb.changeCount() == ours:
            pb.clearContents()
            items = []
            for values in saved:
                item = AppKit.NSPasteboardItem.alloc().init()
                for kind, data in values:
                    if data is not None:
                        item.setData_forType_(data, kind)
                items.append(item)
            if items:
                pb.writeObjects_(items)


def frontmost_pid() -> int | None:
    import AppKit

    # NSWorkspace updates frontmostApplication from run-loop notifications; a
    # script without a running loop reads a stale value unless it spins one.
    AppKit.NSRunLoop.currentRunLoop().runUntilDate_(AppKit.NSDate.dateWithTimeIntervalSinceNow_(0.01))
    app = AppKit.NSWorkspace.sharedWorkspace().frontmostApplication()
    return int(app.processIdentifier()) if app else None


class InputWatch:
    """Listen-only event tap that records when keys and clicks last happened.

    The system idle timers miss input that keyboard sharers such as Deskflow
    re-post from a private event source, so they report the user as idle
    while they type. A session tap sees that input too.
    """

    last: dict[int, float] = {}
    running = False
    started: float | None = None

    @classmethod
    def start(cls) -> bool:
        if cls.running:
            return True
        import threading

        import Quartz as Q

        ready = threading.Event()

        def run():
            tap = None

            def seen(proxy, kind, event, ref):
                now = time.monotonic()
                if kind in (Q.kCGEventTapDisabledByTimeout, Q.kCGEventTapDisabledByUserInput):
                    # Input while the tap was off went unseen, so the pause starts over.
                    cls.last[Q.kCGEventKeyDown] = cls.last[Q.kCGEventLeftMouseDown] = now
                    Q.CGEventTapEnable(tap, True)
                else:
                    cls.last[kind] = now
                return event

            mask = Q.CGEventMaskBit(Q.kCGEventKeyDown) | Q.CGEventMaskBit(Q.kCGEventLeftMouseDown)
            tap = Q.CGEventTapCreate(Q.kCGSessionEventTap, Q.kCGHeadInsertEventTap, Q.kCGEventTapOptionListenOnly,
                                     mask, seen, None)
            if tap:
                source = Q.CFMachPortCreateRunLoopSource(None, tap, 0)
                Q.CFRunLoopAddSource(Q.CFRunLoopGetCurrent(), source, Q.kCFRunLoopCommonModes)
                Q.CGEventTapEnable(tap, True)
                cls.started = time.monotonic()
                cls.running = True
            ready.set()
            if tap:
                Q.CFRunLoopRun()
                cls.running = False

        threading.Thread(target=run, daemon=True).start()
        ready.wait(2)
        return cls.running

    @classmethod
    def since(cls, kind: int) -> float:
        # Input before the tap started is unknown, so it counts as just now.
        at = cls.last.get(kind, cls.started)
        return float("inf") if at is None else time.monotonic() - at


def seconds_since_keypress() -> float:
    import Quartz

    return min(InputWatch.since(Quartz.kCGEventKeyDown),
               Quartz.CGEventSourceSecondsSinceLastEventType(Quartz.kCGEventSourceStateCombinedSessionState,
                                                             Quartz.kCGEventKeyDown))


def seconds_since_click() -> float:
    import Quartz

    return min(InputWatch.since(Quartz.kCGEventLeftMouseDown),
               Quartz.CGEventSourceSecondsSinceLastEventType(Quartz.kCGEventSourceStateCombinedSessionState,
                                                             Quartz.kCGEventLeftMouseDown))


TYPING_PAUSE = 15.0
TYPING_WAIT = 300.0
PAUSE_UNSEEN = ("the typing listener could not start, so a pause in typing can't be confirmed; not bringing "
                "Slack forward. Allow input monitoring for this terminal, or use markup mode")
_pause_deadline: float | None = None


def wait_for_typing_pause(pause=TYPING_PAUSE, timeout=TYPING_WAIT) -> bool:
    """Waits for a typing pause; every wait in one run shares a single deadline."""
    global _pause_deadline
    if _pause_deadline is None:
        _pause_deadline = time.time() + timeout
    deadline = _pause_deadline
    while seconds_since_keypress() < pause:
        if time.time() >= deadline or not InputWatch.running:
            return False
        time.sleep(0.1)
    return InputWatch.running


class Focus:
    """Hands focus back after the script's own Slack activations, never after the user's.

    The app to return to is whichever non-Slack app is in front at each
    activation, so an app switch the user made mid-run is respected, and a user
    already in Slack stays there. A pending hand-back is cancelled when the user
    switches to a third app, or clicks after both the last time their app was
    seen in front and the script's own activation of Slack.
    """

    LATE = 5.0  # Slack can activate itself this long after a deep link

    def __init__(self, slack):
        self.slack = slack
        self.owed = None
        self.seen = self.forced = self.until = 0.0

    def activating(self) -> bool:
        """Note the app to return to; False when it is unknown, so don't activate."""
        front = frontmost_pid()
        if front is None:
            return False
        now = time.time()
        if now >= self.until:
            self.owed = None
        if front != self.slack:
            self.owed, self.seen = front, now
        self.forced = 0.0
        self.until = now + self.LATE
        return True

    def slack_forced(self):
        """The script itself just brought Slack forward; earlier clicks are not the user's choice."""
        self.forced = time.time()

    def hand_back(self, wait=0.0) -> str | None:
        """Return focus if Slack took it; a debt stays open until paid, cancelled or LATE expires."""
        deadline = time.time() + wait
        while self.owed is not None:
            now = time.time()
            if now >= self.until:
                self.owed = None
                return None
            front = frontmost_pid()
            if front == self.owed:
                self.seen = now
            elif front != self.slack or seconds_since_click() < now - max(self.seen, self.forced):
                self.owed = None  # the user switched or clicked; their choice stands
                return None
            else:
                note = refocus(self.owed, self.slack)
                if note == "restored previous app":
                    self.owed = None
                return note
            if now >= deadline:
                return None
            time.sleep(0.1)
        return None


def should_refocus(front, prev, slack) -> bool:
    """Hand focus back only when Slack took it from another app."""
    return prev is not None and prev != slack and front == slack


def refocus(prev, slack, wait=0.0) -> str | None:
    """Put the user's previous app back in front if Slack took focus.

    Watches for up to `wait` seconds, since Slack activates itself a moment
    after a deep link. Uses direct AX, which needs no Automation grant, and
    falls back to NSRunningApplication. Returns a note when it acted.
    """
    import AppKit
    from ApplicationServices import AXUIElementCreateApplication, AXUIElementSetAttributeValue

    deadline = time.time() + wait
    while True:
        if should_refocus(frontmost_pid(), prev, slack):
            AXUIElementSetAttributeValue(AXUIElementCreateApplication(prev), "AXFrontmost", True)
            time.sleep(0.2)
            if frontmost_pid() == slack:
                app = AppKit.NSRunningApplication.runningApplicationWithProcessIdentifier_(prev)
                if app is not None:
                    app.activateWithOptions_(0)
                    time.sleep(0.2)
            return "restored previous app" if frontmost_pid() == prev else "could not restore previous app"
        if time.time() >= deadline:
            return None
        time.sleep(0.1)


def sidebar_target(win, cid, attr):
    """The pressable element of the sidebar row for conversation `cid`, or None.

    Slack tags each sidebar row with the conversation ID as its DOM id. AXPress
    on the row's first child navigates without activating Slack; pressing the
    row itself does nothing.
    """
    rows = []

    def walk(e, d=0):
        if d > 30:
            return
        if attr(e, "AXRole") == "AXRow" and attr(e, "AXDOMIdentifier") == cid:
            rows.append(e)
            return
        for c in attr(e, "AXChildren") or []:
            walk(c, d + 1)

    walk(win)
    if len(rows) != 1:
        return None
    kids = attr(rows[0], "AXChildren") or []
    return kids[0] if kids else None


THREAD_TS = re.compile(r"^\d{9,11}\.\d{6}$")


def find_all(root, attr, match, depth=60):
    hits = []

    def walk(e, d=0):
        if d > depth:
            return
        if match(e):
            hits.append(e)
            return
        for c in attr(e, "AXChildren") or []:
            walk(c, d + 1)

    if root is not None:
        walk(root)
    return hits


def thread_input(win, cid, ts, attr):
    """The open thread pane's reply area when it shows parent `ts` in conversation `cid`, or None.

    Slack reuses the pane when another thread opens, so the pane's container ids
    can keep an earlier thread's timestamp. The thread on show is identified by
    its parent message row or its 'Also send' checkbox, which both carry the
    current parent timestamp.
    """
    panes = find_all(win, attr, lambda e: "p-threads_flexpane" in (attr(e, "AXDOMClassList") or []))
    if len(panes) != 1:
        return None
    areas = find_all(panes[0], attr, lambda e: str(attr(e, "AXDOMIdentifier") or "").endswith(
        "-thread-list-Thread_input"))
    if len(areas) != 1:
        return None
    parent = find_all(panes[0], attr, lambda e: str(attr(e, "AXDOMIdentifier") or "").endswith(
        f"-thread-list-Thread_{ts}"))
    if parent or thread_broadcast(areas[0], cid, ts, attr) is not None:
        return areas[0]
    return None


def thread_broadcast(win, cid, ts, attr):
    """The thread's 'Also send to <channel>' checkbox, or None (DM threads have none)."""
    want = f"p-thread_footer__broadcast_checkbox--{cid}-{ts}--Thread"
    hits = find_all(win, attr, lambda e: attr(e, "AXRole") == "AXCheckBox" and attr(e, "AXDOMIdentifier") == want)
    return hits[0] if len(hits) == 1 else None


def reply_count_button(win, ts, attr):
    """The 'N replies' button on parent message `ts` in the message list, or None.

    Pressing it opens the thread pane without bringing Slack forward. A parent
    that has no replies yet, or is scrolled out of the loaded list, has none.
    """
    rows = find_all(win, attr, lambda e: attr(e, "AXDOMIdentifier") == f"message-list_{ts}", depth=45)
    if len(rows) != 1:
        return None
    buttons = find_all(rows[0], attr, lambda e: attr(e, "AXRole") == "AXButton"
                       and "c-message__reply_count" in (attr(e, "AXDOMClassList") or []))
    return buttons[0] if len(buttons) == 1 else None


def is_destination_title(title, name, workspace):
    title = title.removeprefix("* ").removeprefix("! ")
    return title.startswith(f"{name} (") and f" - {workspace} - " in title


def conversation_from_url(url, part=2) -> str | None:
    """The conversation ID in a Slack client URL (channel C…/G…, or DM D…); part=1 gives the team ID."""
    m = CLIENT_URL.match(str(url or ""))
    return m.group(part) if m else None


def open_conversation(win, attr, part=2) -> str | None:
    """Conversation ID (or, with part=1, team ID) the window is showing; None if absent or ambiguous.

    Display names are not unique, so the window title alone cannot prove the
    destination; the Slack client page URL carries the team and conversation IDs.
    """
    found = set()

    def walk(e, d=0):
        if d > 30:
            return
        if attr(e, "AXRole") == "AXWebArea":
            cid = conversation_from_url(attr(e, "AXURL"), part)
            if cid:
                found.add(cid)
                return
        for c in attr(e, "AXChildren") or []:
            walk(c, d + 1)

    walk(win)
    return next(iter(found)) if len(found) == 1 else None


def has_web_area(node, attr, depth=0) -> bool:
    if node is None or depth > 30:
        return False
    return attr(node, "AXRole") == "AXWebArea" or any(
        has_web_area(child, attr, depth + 1) for child in attr(node, "AXChildren") or [])


def after_send(err, value) -> tuple[int, str]:
    """Classify the composer read taken after pressing Send."""
    if err != 0 or not isinstance(value, str):
        return 6, f"could not read composer after Send (AX error {err}); send state unknown, do not resend"
    if value.strip():
        return 6, f"composer did not clear after Send: {value!r}"
    return 0, "sent: composer cleared; read the channel back to confirm"


def https_origin(url):
    if not isinstance(url, str) or re.search(r"[\s\\\x00-\x1f\x7f]", url):
        return None
    try:
        p = urlsplit(url)
        if (p.scheme != "https" or p.username is not None or p.password is not None
                or not re.fullmatch(r"[a-zA-Z0-9.-]+", p.hostname or "")):
            return None
        return p.hostname.lower(), 443 if p.port is None else p.port
    except ValueError:
        return None


def message_key(node, attr):
    m = re.fullmatch(r"message-list_(\d+)\.(\d{6})", str(attr(node, "AXDOMIdentifier") or ""))
    return tuple(map(int, m.groups())) if m else None


def auth_message_list(win, attr):
    hits = []

    def walk(node, depth=0):
        if depth > 40:
            return
        kids = attr(node, "AXChildren") or []
        if attr(node, "AXRole") == "AXList" and any(message_key(c, attr) for c in kids):
            hits.append(node)
            return
        for child in kids:
            walk(child, depth + 1)

    walk(win)
    if len(hits) != 1:
        return None, None
    keys = [message_key(c, attr) for c in attr(hits[0], "AXChildren") or []]
    return hits[0], max(k for k in keys if k is not None)


def auth_record(row, attr):
    record = {"texts": [], "buttons": [], "mentions": [], "links": [], "leaves": []}
    todo = [row]
    visited = 0
    while todo:
        visited += 1
        if visited > 250:
            raise RuntimeError("authentication reply too large")
        node = todo.pop()
        role = attr(node, "AXRole")
        if role == "AXStaticText":
            record["texts"].append(str(attr(node, "AXValue") or "").strip())
            record["leaves"].append((role, record["texts"][-1]))
        elif role == "AXButton":
            record["buttons"].append(str(attr(node, "AXTitle") or ""))
            record["leaves"].append((role, record["buttons"][-1]))
        elif role == "AXLink":
            record["mentions"].append(str(attr(node, "AXTitle") or ""))
            record["links"].append(str(attr(node, "AXURL") or ""))
            record["leaves"].append((role, record["mentions"][-1]))
        todo.extend(reversed(attr(node, "AXChildren") or []))
    return record


def app_sender(record, sender):
    """True when the header's sender button is immediately followed by the APP badge.

    Body text follows the header's timestamp, so an APP word in a message body
    cannot sit directly after a person's sender button."""
    leaves = record["leaves"]
    i = next((n for n, leaf in enumerate(leaves) if leaf == ("AXButton", sender)), None)
    return i is not None and leaves[i + 1:i + 2] == [("AXStaticText", "APP")]


def matching_auth_link(records, text, user, sender, command, origin):
    requests = [key for key, r in records
                if "authentication required for" not in r["texts"]
                and normalize(text) in map(normalize, r["texts"])]
    if len(requests) > 1:
        raise RuntimeError("multiple matching requests")
    if not requests:
        return None
    replies = [r for key, r in records if key > requests[0]
               and app_sender(r, sender)
               and "@" + user in r["mentions"]
               and "authentication required for" in r["texts"] and command in r["texts"]]
    if len(replies) > 1:
        raise RuntimeError("multiple matching authentication replies")
    if not replies:
        return None
    links = set(u for u in replies[0]["links"] if https_origin(u) == https_origin(origin))
    if len(links) > 1:
        raise RuntimeError("multiple matching authentication links")
    return next(iter(links)) if links else None


def follow_auth(read_records, still_there, open_link, *, text, user, sender, command, origin,
                deadline, clock=time.monotonic, pause=time.sleep):
    """Return redacted status only; opening a link does not prove authentication."""
    try:
        while clock() < deadline:
            if not still_there():
                return "destination changed; link not opened"
            link = matching_auth_link(read_records(), text, user, sender, command, origin)
            if clock() >= deadline:
                break
            if link:
                if not still_there():
                    return "destination changed; link not opened"
                remaining = deadline - clock()
                if remaining <= 0:
                    break
                open_link(link, remaining)
                return "opened one matching link; verify browser and bot result"
            pause(min(0.1, max(0, deadline - clock())))
    except TimeoutError:
        return "deadline reached; link not opened; do not resend"
    except (RuntimeError, OSError, subprocess.SubprocessError):
        # Exceptions from browser launch can include the challenge URL.
        return "reply ambiguous, unreadable, or browser launch failed; do not resend"
    return "deadline reached; link not opened; do not resend"


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.print_usage(sys.stderr)
        self.exit(64, f"{self.prog}: error: {message}\n")


SEND_LABELS = ("send now", "send message")


def send_button_for(box, attr):
    """The Send button in the composer's own container, or None if absent or ambiguous."""
    def sends(e, d=0, out=None):
        out = [] if out is None else out
        if d > 40:
            return out
        if attr(e, "AXRole") == "AXButton" and str(attr(e, "AXDescription") or "").lower() in SEND_LABELS:
            out.append(e)
        for c in attr(e, "AXChildren") or []:
            sends(c, d + 1, out)
        return out

    e = box
    for _ in range(8):
        e = attr(e, "AXParent")
        if e is None:
            return None
        hits = sends(e)
        if hits:
            return hits[0] if len(hits) == 1 else None
    return None


JOIN_NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,79}$")


def join_via_command(win, name, team, attr, set_attr, perform, opened, user_active, pause=time.sleep) -> str:
    """Send '/join #name' from the conversation already open, so Slack can stay behind.

    Slack runs any message starting with '/' as a command and never posts an unknown
    one, so the command cannot land as text in the open conversation. The composer is
    put back only while the user can't have typed in it (user_active() is False).
    """
    boxes = []

    def walk(e, d=0):
        if d > 60:
            return
        if attr(e, "AXRole") == "AXTextArea" and str(attr(e, "AXDescription") or "").startswith("Message to "):
            boxes.append(e)
        for c in attr(e, "AXChildren") or []:
            walk(c, d + 1)

    walk(win)
    start = open_conversation(win, attr)
    if len(boxes) != 1 or start is None:
        return "no-composer"
    box = boxes[0]
    send = send_button_for(box, attr)
    if send is None:
        return "no-send"
    command = f"/join #{name}"

    def same_place():
        return open_conversation(win, attr, part=1) == team and open_conversation(win, attr) == start

    if not same_place():
        return "moved-early"
    if user_active():
        return "user-active"
    original = attr(box, "AXValue")
    if not isinstance(original, str):
        return "unreadable"
    if original.strip():
        return "draft"

    def put_back(failed):
        # Overwrite only our own command text, and only while the user can't be in Slack.
        now = attr(box, "AXValue")
        if user_active() or not isinstance(now, str) or now.strip() != command:
            return "changed"
        set_attr(box, "AXValue", original)
        pause(0.3)
        now = attr(box, "AXValue")
        return failed if isinstance(now, str) and not now.strip() else "unrestored"

    set_attr(box, "AXValue", command)
    pause(0.5)
    staged = attr(box, "AXValue")
    if not isinstance(staged, str):
        return "unknown"
    if staged.strip() != command:
        return "changed"
    if not same_place():
        return put_back("moved")
    now = attr(box, "AXValue")
    if user_active() or not isinstance(now, str) or now.strip() != command:
        return "changed"
    perform(send, "AXPress")
    left = staged
    for _ in range(20):
        pause(0.1)
        left = attr(box, "AXValue")
        if not isinstance(left, str) or left.strip() != command:
            break
    if not isinstance(left, str):
        return "unknown"
    if left.strip() == command:
        return put_back("rejected")
    if left.strip():
        return "changed"
    # Send cleared the composer, so Slack ran the command; now see where it went.
    if opened(5):
        return "joined"
    if open_conversation(win, attr) not in (start, None):
        return "joined-other"
    return "not-opened"


JOIN_FAILED = {
    "moved": (3, "Slack switched conversation or workspace while /join was staged; command removed, nothing sent"),
    "rejected": (3, "Slack did not run /join (the command stayed in the composer); composer restored. "
                    "Check the channel name"),
    "changed": (4, "the composer no longer held exactly the /join command (the user may have typed in Slack), "
                   "so it was left as is. Take a screenshot; if '/join' text remains, ask the user to clear it"),
    "unrestored": (7, "the /join command may still be in the open conversation's composer and could not be "
                      "cleared; take a screenshot and ask the user to clear it"),
    "unknown": (7, "could not read the composer around /join, so it may still hold the command; take a "
                   "screenshot and ask the user to clear it"),
    "not-opened": (3, "Slack ran /join but the channel did not open; it may be private or archived. "
                      "Ask the user to join it"),
    "joined-other": (3, "Slack ran /join but opened a different conversation, so --name may not match "
                        "--channel-id and the user may have joined the wrong channel. Tell the user"),
}


def main() -> int:
    p = Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--team", required=True, help="workspace or enterprise team ID from the slack:// link, e.g. T0123456789")
    p.add_argument("--workspace", required=True,
                   help="workspace name the Slack window title must show, e.g. Acme")
    dest = p.add_mutually_exclusive_group(required=True)
    dest.add_argument("--channel-id", help="channel ID, e.g. C0123456789")
    dest.add_argument("--user-id", help="user ID for a DM, e.g. U0123456789; needs --dm-id")
    p.add_argument("--dm-id", help="the DM's conversation ID, e.g. D0123456789; required with --user-id")
    p.add_argument("--name", required=True,
                   help="name in the composer label 'Message to <name>' (channel name without #, or DM handle)")
    p.add_argument("--text",
                   help="message text; with --html, the plain-text version used for the clipboard and verification")
    p.add_argument("--html", help="file holding an HTML version to paste as rich text (bold, italics, lists, links)")
    p.add_argument("--join", action="store_true",
                   help="if the channel is not in the sidebar, send '/join #<name>' from the open conversation "
                        "so Slack stays behind; joining is visible to the channel. Needs --channel-id")
    p.add_argument("--thread-ts",
                   help="reply in the thread under this parent message timestamp, e.g. 1712345678.123456; the "
                        "thread opens from the parent's 'N replies' button unless it is already open")
    p.add_argument("--auth-user", help="authorized authentication reply's exact @handle, without @")
    p.add_argument("--auth-sender", help="expected bot's displayed name (reply must also have APP badge)")
    p.add_argument("--auth-command", help="exact command fragment echoed by the authentication reply")
    p.add_argument("--auth-origin", help="authorized HTTPS authentication origin, without a path")
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--send", action="store_true", help="press Send after verification (default: dry run)")
    mode.add_argument("--leave", action="store_true",
                      help="leave the verified draft in the composer for the user to edit and send")
    mode.add_argument("--clear", action="store_true",
                      help="remove the draft this script left, only if the composer still holds exactly that text; "
                           "no --text")
    a = p.parse_args()
    if a.clear and (a.text is not None or a.html or a.join):
        p.error("--clear takes no --text, --html or --join")
    if not a.clear and a.text is None:
        p.error("--text is required")
    auth_args = (a.auth_user, a.auth_sender, a.auth_command, a.auth_origin)
    if any(v is not None for v in auth_args):
        if a.clear:
            p.error("--clear takes no --auth-* arguments")
        if not all(v and v.strip() == v for v in auth_args):
            p.error("authentication following needs --auth-user, --auth-sender, --auth-command and --auth-origin")
        if (a.leave or a.html or not re.fullmatch(r"[A-Za-z0-9._-]+", a.auth_user)
                or "\n" in a.text or "\r" in a.text
                or not (a.text == a.auth_command or a.text.startswith(a.auth_command + " "))):
            p.error("authentication following needs a plain single-line command, its prefix, and a handle; not --leave")
        if not https_origin(a.auth_origin):
            p.error("--auth-origin must be an HTTPS origin without credentials")
        parts = urlsplit(a.auth_origin)
        if parts.path not in ("", "/") or parts.query or parts.fragment:
            p.error("--auth-origin must not contain a path, query or fragment")
    if a.user_id and not a.dm_id:
        p.error("--user-id needs --dm-id, the DM conversation ID that proves the destination")
    if a.channel_id and a.dm_id:
        p.error("--dm-id only applies with --user-id")
    if a.join and not a.channel_id:
        p.error("--join only applies with --channel-id")
    if a.join and not JOIN_NAME.match(a.name):
        p.error("--join needs --name to be the exact channel name without # (lowercase letters, digits, . _ -)")
    if a.thread_ts is not None:
        if not THREAD_TS.match(a.thread_ts):
            p.error("--thread-ts must be a Slack message timestamp such as 1712345678.123456")
        if a.auth_origin is not None:
            p.error("authentication following does not support --thread-ts")
    target = a.channel_id or a.dm_id

    if not a.clear and not a.text.strip():
        print("empty --text", file=sys.stderr)
        return 64
    html = open(a.html, encoding="utf-8").read() if a.html else None
    raw = RAW_TOKEN.findall(a.text or "") + RAW_TOKEN.findall(html or "")
    if raw:
        print(f"raw Slack tokens {raw} post as literal text; write mentions as @handle", file=sys.stderr)
        return 64
    state = lock_state()
    if state != "UNLOCKED":
        print(f"screen {state}; AX input needs an unlocked session", file=sys.stderr)
        return 2
    pid = slack_pid()
    if pid is None:
        print("Slack is not running", file=sys.stderr)
        return 3
    focus = Focus(pid)
    if not InputWatch.start():
        print("input listener unavailable; Slack won't be brought forward (--html paste or deep-link fallback)",
              file=sys.stderr)
    try:
        return deliver(a, pid, focus, target, html)
    finally:
        note = focus.hand_back()
        if note:
            print("focus:", note)


def deliver(a, pid, focus, target, html) -> int:
    from ApplicationServices import (AXUIElementCopyAttributeValue, AXUIElementCreateApplication,
                                     AXUIElementPerformAction, AXUIElementSetAttributeValue)

    def attr(e, name):
        err, v = AXUIElementCopyAttributeValue(e, name, None)
        return v if err == 0 else None

    app = AXUIElementCreateApplication(pid)

    def main_window():
        windows = attr(app, "AXWindows") or []
        return windows[0] if windows else None

    def report_missing_renderer():
        print("Slack's window is visible, but its web content is missing from macOS Accessibility. "
              "Nothing staged. See Slack Accessibility in the skill.", file=sys.stderr)

    def renderer_ready(win):
        if win is None or has_web_area(win, attr):
            return True
        AXUIElementSetAttributeValue(app, "AXManualAccessibility", True)
        deadline = time.monotonic() + 5
        while not has_web_area(main_window(), attr):
            if time.monotonic() >= deadline:
                report_missing_renderer()
                return False
            time.sleep(0.2)
        return True

    if not renderer_ready(main_window()):
        return 3

    def showing():
        win = main_window()
        return open_conversation(win, attr) if win is not None else None

    def wait_for_target(seconds):
        deadline = time.time() + seconds
        while time.time() < deadline:
            if showing() == target:
                return True
            time.sleep(0.2)
        return False

    if showing() == target:
        print("navigate: already open")
    else:
        win = main_window()
        row = sidebar_target(win, target, attr) if win is not None else None
        arrived = False
        if row is not None and AXUIElementPerformAction(row, "AXPress") == 0 and wait_for_target(3):
            print("navigate: sidebar row")
            arrived = True
        elif a.join and win is not None and frontmost_pid() not in (pid, None):
            if f" - {a.workspace} - " not in str(attr(win, "AXTitle") or ""):
                result = "other-workspace"
            else:
                began = time.time()
                result = join_via_command(
                    win, a.name, a.team, attr, AXUIElementSetAttributeValue, AXUIElementPerformAction, wait_for_target,
                    lambda: frontmost_pid() in (pid, None) or seconds_since_click() < time.time() - began)
            if result == "joined":
                print("navigate: /join; Slack stayed behind")
                arrived = True
            elif result in JOIN_FAILED:
                code, message = JOIN_FAILED[result]
                if result == "joined-other":
                    message += f" (now showing {showing()})"
                print(message, file=sys.stderr)
                return code
            else:
                print(f"could not send /join ({result}); trying the deep link instead")
        if not arrived:
            link = (f"slack://channel?team={a.team}&id={a.channel_id}" if a.channel_id
                    else f"slack://user?team={a.team}&id={a.user_id}")
            if not InputWatch.running:
                print(PAUSE_UNSEEN, file=sys.stderr)
                return 8
            if not wait_for_typing_pause():
                if not InputWatch.running:
                    print(PAUSE_UNSEEN, file=sys.stderr)
                    return 8
                print("the user never paused typing for 15 s within 5 minutes; not opening the deep link. "
                      "The conversation isn't in the Slack sidebar; once the user joins it or adds it there, "
                      "the script can switch to it without bringing Slack forward. For a channel the user approved, "
                      "--join joins it in the background", file=sys.stderr)
                return 8
            # A window may have opened while we waited, or Slack may reopen with the deep link.
            if not renderer_ready(main_window()):
                return 3
            if showing() == target:
                print("navigate: already open")
            else:
                if not InputWatch.running or seconds_since_keypress() < TYPING_PAUSE:
                    print("the user resumed typing or input could no longer be watched; not opening the deep link",
                          file=sys.stderr)
                    return 8
                if not focus.activating():
                    print("cannot tell which app is in front, so focus could not be handed back; "
                          "not opening the deep link", file=sys.stderr)
                    return 3
                subprocess.run(["open", "-g", link], check=True)
                print("navigate: deep link; Slack may jump to the front, and focus is handed back")
                note = focus.hand_back(wait=2.0)
                if note:
                    print("focus:", note)

    thread = getattr(a, "thread_ts", None)
    label = f"Message to {a.name}"

    def is_destination(title):
        return is_destination_title(title, a.name, a.workspace)

    win = box = None
    title = ""
    conversation = None
    boxes = []
    renderer_requested = renderer_missing = False
    opened_thread = False
    deadline = time.time() + 10
    while time.time() < deadline:
        time.sleep(1)
        note = focus.hand_back()
        if note:
            print("focus:", note)
        win = main_window()
        title = str(attr(win, "AXTitle") or "") if win is not None else ""
        conversation = open_conversation(win, attr) if win is not None else None
        renderer_missing = conversation is None and win is not None and not has_web_area(win, attr)
        if renderer_missing and not renderer_requested:
            AXUIElementSetAttributeValue(app, "AXManualAccessibility", True)
            renderer_requested = True
        if conversation != target or not is_destination(title):
            continue
        if thread:
            area = thread_input(win, target, thread, attr)
            if area is None:
                if not opened_thread:
                    button = reply_count_button(win, thread, attr)
                    if button is not None:
                        opened_thread = "pressed" if AXUIElementPerformAction(button, "AXPress") == 0 else "failed"
                        if opened_thread == "pressed":
                            print("navigate: opened the thread from its replies button")
                continue
            boxes = find_all(area, attr, lambda e: attr(e, "AXRole") == "AXTextArea")
        else:
            boxes = find_all(win, attr, lambda e: attr(e, "AXRole") == "AXTextArea"
                             and str(attr(e, "AXDescription") or "") == label)
        if boxes:
            break
    print("window:", title)
    print("conversation:", conversation)
    if renderer_missing:
        report_missing_renderer()
        return 3
    if conversation != target:
        print(f"open conversation is {conversation}, expected {target}; refusing to stage", file=sys.stderr)
        return 3
    if not is_destination(title):
        print(f"window title does not show '{a.name} (…' in workspace '{a.workspace}'; refusing to stage",
              file=sys.stderr)
        return 3
    if thread and thread_input(win, target, thread, attr) is None:
        why = {"pressed": "Slack did not open it after pressing the replies button",
               "failed": "pressing the replies button failed"}.get(
            opened_thread, "the parent message is not loaded in the message list or has no replies yet")
        print(f"thread {thread} is not open ({why}); ask the user to open the thread in Slack, then retry",
              file=sys.stderr)
        return 3
    if len(boxes) != 1:
        print(f"expected one {'thread reply box' if thread else 'composer'} '{label}', found {len(boxes)}",
              file=sys.stderr)
        return 3
    box = boxes[0]
    if thread:
        label = str(attr(box, "AXDescription") or "")
        print("thread:", thread)
    if send_button_for(box, attr) is None:
        print(f"no single Send button belongs to composer '{label}'", file=sys.stderr)
        return 3

    def in_place():
        """The window still shows the target conversation, and the same thread when replying in one."""
        return (open_conversation(win, attr) == target and attr(box, "AXDescription") == label
                and (not thread or thread_input(win, target, thread, attr) is not None))

    def broadcast_off():
        """A channel thread reply must not also post to the channel; DM threads have no such box."""
        if not thread or not a.channel_id:
            return True
        check = thread_broadcast(win, target, thread, attr)
        return check is not None and attr(check, "AXValue") == 0

    if not broadcast_off():
        print(f"could not confirm 'Also send to {a.name}' is unticked in the thread; refusing to stage",
              file=sys.stderr)
        return 3

    err, original = AXUIElementCopyAttributeValue(box, "AXValue", None)
    if err != 0 or not isinstance(original, str):
        print(f"could not read composer (AX error {err}); refusing to touch a possible draft", file=sys.stderr)
        return 3
    key = f"{a.team}/{target}/{thread}" if thread else f"{a.team}/{target}"
    if not original.strip():
        with left_drafts() as drafts:
            drafts.pop(key, None)
        if a.clear:
            print("cleared: composer already empty")
            return 0
    else:
        with left_drafts() as drafts:
            ours = drafts.get(key) == original
        if not a.clear:
            hint = "; it is the unedited draft this script left: --clear removes it" if ours else ""
            print(f"composer already holds a draft; leaving it untouched{hint}: {original!r}", file=sys.stderr)
            return 4
        if not ours:
            print("composer holds a draft this script did not leave, or one changed since it was left, so the "
                  f"user may have written or edited it; leaving it untouched: {original!r}", file=sys.stderr)
            return 4
        if frontmost_pid() in (pid, None) and not (InputWatch.running and wait_for_typing_pause()):
            print(f"Slack is in front (or the front app is unknown) and no {TYPING_PAUSE:.0f} s pause in typing "
                  "was seen, so the user may be editing the draft; leaving it untouched", file=sys.stderr)
            return 4
        if not in_place():
            print("conversation changed while checking the draft; leaving it untouched", file=sys.stderr)
            return 3
        # Re-check typing and the text last, so nothing slow sits between them and the removal.
        if frontmost_pid() in (pid, None) and not (InputWatch.running and seconds_since_keypress() >= TYPING_PAUSE):
            print("keys were pressed in Slack while checking the draft; leaving it untouched", file=sys.stderr)
            return 4
        err, again = AXUIElementCopyAttributeValue(box, "AXValue", None)
        if err != 0 or again != original:
            print("the draft changed while checking it; leaving it untouched", file=sys.stderr)
            return 4
        AXUIElementSetAttributeValue(box, "AXValue", "")
        time.sleep(0.3)
        err, now = AXUIElementCopyAttributeValue(box, "AXValue", None)
        if err != 0 or not isinstance(now, str) or now.strip():
            print(f"could not confirm the old draft was removed; composer now reads {now!r}", file=sys.stderr)
            return 7
        with left_drafts() as drafts:
            drafts.pop(key, None)
        print("cleared: removed the unedited draft this script left")
        return 0
    auth_list = auth_baseline = None
    if a.auth_origin:
        auth_list, auth_baseline = auth_message_list(win, attr)
        if auth_list is None or open_conversation(win, attr, part=1) != a.team:
            print("cannot arm authentication watcher in this workspace/message list; nothing staged", file=sys.stderr)
            return 3

    def restore() -> bool:
        if thread and not in_place():
            # Slack reuses the thread pane, so the box may now be another thread's; never write to it.
            print(f"the thread changed, so the reply box was left untouched; the staged text may still be "
                  f"in thread {thread}", file=sys.stderr)
            return False
        AXUIElementSetAttributeValue(box, "AXValue", original)
        time.sleep(0.3)
        err, now = AXUIElementCopyAttributeValue(box, "AXValue", None)
        if err == 0 and isinstance(now, str) and now.strip() == original.strip():
            return True
        print("could not restore the composer; the staged text may still be in it", file=sys.stderr)
        return False

    note = focus.hand_back(wait=0.5)
    if note:
        print("focus:", note)
    pasted = None
    staging = time.time()
    if html is None:
        AXUIElementSetAttributeValue(box, "AXValue", composer_text(a.text))
    else:
        pasted = paste_rich(pid, box, html, a.text, attr, AXUIElementSetAttributeValue, AXUIElementPerformAction,
                            focus, lambda: in_place() and broadcast_off())
        if pasted == "no-menu":
            print("Edit > Paste menu item not found", file=sys.stderr)
            return 3
        if pasted == "unwatched":
            print(PAUSE_UNSEEN, file=sys.stderr)
            return 8
        if pasted == "busy":
            print("the user never paused typing for 15 s within 5 minutes, or resumed just before the paste; "
                  "nothing pasted, try again later", file=sys.stderr)
            return 8
        if pasted == "draft":
            print("composer gained a draft while waiting; leaving it untouched", file=sys.stderr)
            return 4
        if pasted == "no-focus":
            print("Slack's composer did not take focus; nothing pasted", file=sys.stderr)
            return 3
        if pasted == "moved":
            print("conversation or thread changed, or 'Also send to channel' was ticked, while waiting for a "
                  "pause in typing; nothing pasted", file=sys.stderr)
            return 3
        if pasted == "unreadable":
            print("could not re-read the composer after waiting; refusing to paste", file=sys.stderr)
            return 3
        if pasted == "no-front":
            print("cannot tell which app is in front, so focus could not be handed back; not pasting",
                  file=sys.stderr)
            return 3
    time.sleep(0.8)
    staged = attr(box, "AXValue") or ""
    print("staged:", repr(staged))
    if normalize(staged) != normalize(a.text):
        print(f"mismatch:\n  want {normalize(a.text)!r}\n  got  {normalize(staged)!r}", file=sys.stderr)
        if pasted == "typed" or seconds_since_keypress() < time.time() - staging:
            # The user may have typed into the composer; restoring would erase their words.
            print("keys were pressed while staging, so Enter in Slack may have sent it; composer left as "
                  "is for the user; read the channel before any retry", file=sys.stderr)
            return 6
        if not restore():
            return 7
        return 5
    if not in_place() or not broadcast_off():
        if not restore():
            return 7
        print("conversation or thread changed, or 'Also send to channel' was ticked, while staging; "
              "composer restored", file=sys.stderr)
        return 3

    if a.leave:
        # Any input while staging might have edited the draft, so only a watched staging with no
        # input proves the composer holds exactly the script's text.
        elapsed = time.time() - staging
        if not InputWatch.running or min(seconds_since_keypress(), seconds_since_click()) < elapsed:
            print("note: input happened while staging (or could not be watched), so the draft is not "
                  "recorded as the script's and --clear will not remove it")
        else:
            with left_drafts() as drafts:
                drafts[key] = staged
        print("left: draft verified and waiting in the composer for the user to send")
        return 0

    if not a.send:
        if not restore():
            return 7
        print("dry run: verified and restored composer")
        return 0

    send = send_button_for(box, attr)
    if send is None or not in_place() or not broadcast_off():
        if not restore():
            return 7
        print("Send button, conversation or thread changed after staging, or 'Also send to channel' was "
              "ticked; composer restored", file=sys.stderr)
        return 3
    auth_deadline = time.monotonic() + 15
    AXUIElementPerformAction(send, "AXPress")
    if a.auth_origin:
        clear_deadline = time.monotonic() + 2
        while time.monotonic() < clear_deadline:
            err, value = AXUIElementCopyAttributeValue(box, "AXValue", None)
            if err == 0 and isinstance(value, str) and not value.strip():
                break
            time.sleep(0.1)
    else:
        time.sleep(2)
    code, message = after_send(*AXUIElementCopyAttributeValue(box, "AXValue", None))
    print(message, file=sys.stderr if code else sys.stdout)
    if code == 0 and a.auth_origin:
        def timed_attr(node, name):
            if time.monotonic() >= auth_deadline:
                raise TimeoutError("authentication deadline reached")
            return attr(node, name)

        def records():
            result = []
            for row in timed_attr(auth_list, "AXChildren") or []:
                key = message_key(row, timed_attr)
                if key is not None and key > auth_baseline:
                    result.append((key, auth_record(row, timed_attr)))
            return result

        result = follow_auth(
            records,
            lambda: (open_conversation(win, timed_attr) == target
                     and open_conversation(win, timed_attr, part=1) == a.team),
            lambda url, remaining: subprocess.run(
                ["open", "-g", url], check=True, capture_output=True, timeout=min(2, remaining)),
            text=a.text, user=a.auth_user, sender=a.auth_sender, command=a.auth_command,
            origin=a.auth_origin, deadline=auth_deadline)
        print("auth:", result)
        return 0 if result.startswith("opened one matching link;") else 9
    return code


if __name__ == "__main__":
    sys.exit(main())
