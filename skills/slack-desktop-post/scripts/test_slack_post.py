"""Offline checks for slack_post.py. Run: python3 -m unittest discover scripts"""
import contextlib
import io
import os
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest import mock

from slack_post import (RAW_TOKEN, composer_text, after_send, conversation_from_url, join_via_command, main, normalize,
                        open_conversation, send_button_for, should_refocus, sidebar_target)
import slack_post

_state = tempfile.TemporaryDirectory()


def setUpModule():
    os.environ["XDG_STATE_HOME"] = _state.name


def tearDownModule():
    _state.cleanup()


class NormalizeTest(unittest.TestCase):
    def test_emoji_images_and_curly_quotes_match_request(self):
        requested = "@reviewer can I get a staging :stamp: on it? It's ready :pray::skin-tone-3:"
        staged = "@reviewer can I get a staging \n\n on it? It\u2019s ready \n"
        self.assertEqual(normalize(staged), normalize(requested))

    def test_changed_words_still_differ(self):
        self.assertNotEqual(normalize("stamp pull/101"), normalize("stamp pull/102"))

    def test_pasted_list_bullets_are_ignored(self):
        staged = "Title\n\ue506repo | merged: first\n\ue506second\n"
        self.assertEqual(normalize(staged), normalize("Title\n• repo | merged: first\n• second"))


class RawTokenTest(unittest.TestCase):
    def test_raw_mentions_are_detected(self):
        self.assertEqual(RAW_TOKEN.findall("hi <@U0123456789> in <#C0123456789> <!here>"),
                         ["<@U0123456789>", "<#C0123456789>", "<!here>"])

    def test_handles_and_links_pass(self):
        self.assertEqual(RAW_TOKEN.findall("@reviewer https://github.com/octo-org/x/pull/1"), [])


class Node:
    def __init__(self, role, desc="", children=(), url=None, dom=None, value=None, title="", cls=None):
        self.role, self.desc, self.children, self.parent, self.url = role, desc, list(children), None, url
        self.dom, self.value = dom, value
        self.title, self.cls = title, cls
        for c in self.children:
            c.parent = self


def fake_attr(e, name):
    return {"AXRole": e.role, "AXDescription": e.desc, "AXChildren": e.children, "AXParent": e.parent,
            "AXURL": e.url, "AXDOMIdentifier": e.dom, "AXValue": e.value, "AXTitle": e.title,
            "AXDOMClassList": e.cls}[name]


class AuthFollowTest(unittest.TestCase):
    text = ".access me for staging"
    origin = "https://auth.example.com"
    link = origin + "/challenge?value=synthetic"

    def reply(self, key="3.000001", user="tester", sender="Helper", link=None, app=True):
        return Node("AXGroup", dom="message-list_" + key, children=[
            Node("AXButton", title=sender),
            Node("AXStaticText", value="APP" if app else ""),
            Node("AXGroup", children=[
                Node("AXLink", title="@" + user, url="https://example.slack.com/team/U1"),
                Node("AXStaticText", value=" authentication required for "),
                Node("AXStaticText", value=".access me"),
                Node("AXLink", title="challenge", url=link or self.link)])])

    def records(self, reply=None):
        request = Node("AXGroup", children=[Node("AXStaticText", value=self.text)])
        return [((2, 1), slack_post.auth_record(request, fake_attr)),
                ((3, 1), slack_post.auth_record(reply or self.reply(), fake_attr))]

    def follow(self, records, still_there=lambda: True, opener=None):
        now = [0]
        self.opened = opener or mock.Mock()

        def pause(seconds):
            now[0] += seconds

        return slack_post.follow_auth(
            lambda: records, still_there, self.opened, text=self.text,
            user="tester", sender="Helper", command=".access me", origin=self.origin,
            deadline=1, clock=lambda: now[0], pause=pause)

    def test_split_reply_fields_open_one_link_without_waiting(self):
        self.assertTrue(self.follow(self.records()).startswith("opened one"))
        self.opened.assert_called_once_with(self.link, 1)

    def test_complete_command_equal_to_echo_is_not_a_duplicate_request(self):
        self.text = ".access me"
        self.assertTrue(self.follow(self.records()).startswith("opened one"))
        self.opened.assert_called_once()
        records = self.records()
        self.assertIn("ambiguous", self.follow(records + [records[0]]))
        self.opened.assert_not_called()

    def test_unrelated_recipient_sender_service_and_missing_badge_are_ignored(self):
        for reply in (self.reply(user="other"), self.reply(sender="Other"),
                      self.reply(link="https://other.example.com/challenge"), self.reply(app=False)):
            with self.subTest(reply=reply):
                self.assertIn("deadline reached", self.follow(self.records(reply)))
                self.opened.assert_not_called()

    def test_app_word_outside_the_sender_header_is_not_a_badge(self):
        spoof = Node("AXGroup", dom="message-list_3.000001", children=[
            Node("AXButton", title="Helper"),
            Node("AXLink", title="5:01 PM", url="https://example.slack.com/archives/C1/p1"),
            Node("AXGroup", children=[
                Node("AXStaticText", value="APP"),
                Node("AXLink", title="@tester", url="https://example.slack.com/team/U1"),
                Node("AXStaticText", value=" authentication required for "),
                Node("AXStaticText", value=".access me"),
                Node("AXLink", title="challenge", url=self.link)])])
        self.assertIn("deadline reached", self.follow(self.records(spoof)))
        self.opened.assert_not_called()

    def test_missing_request_wrong_command_and_pre_request_reply_do_not_open(self):
        cases = [self.records()[1:], list(reversed(self.records()))]
        cases[1][0] = ((1, 1), cases[1][0][1])
        wrong_command = self.records()
        wrong_command[1][1]["texts"].remove(".access me")
        cases.append(wrong_command)
        for records in cases:
            with self.subTest(records=records):
                self.assertIn("deadline reached", self.follow(records))
                self.opened.assert_not_called()

    def test_ambiguous_request_reply_or_links_refuse_without_opening(self):
        records = self.records()
        multiple_links = self.records()
        multiple_links[1][1]["links"].append(self.origin + "/another")
        for case in (records + [records[0]], records + [records[1]], multiple_links):
            self.assertIn("ambiguous", self.follow(case))
            self.opened.assert_not_called()

    def test_destination_change_before_or_after_read_refuses(self):
        for values in ([False], [True, False]):
            self.assertIn("destination changed", self.follow(self.records(), mock.Mock(side_effect=values)))
            self.opened.assert_not_called()

    def test_launcher_failure_is_redacted_and_not_retried(self):
        error = slack_post.subprocess.CalledProcessError(1, ["open", self.link])
        result = self.follow(self.records(), opener=mock.Mock(side_effect=error))
        self.assertNotIn(self.link, result)
        self.assertIn("launch failed", result)
        self.opened.assert_called_once()

    def test_read_exhausting_deadline_never_opens(self):
        opened = mock.Mock()
        result = slack_post.follow_auth(
            lambda: self.records(), lambda: True, opened, text=self.text,
            user="tester", sender="Helper", command=".access me", origin=self.origin,
            deadline=1, clock=mock.Mock(side_effect=[0, 2]))
        self.assertIn("deadline", result)
        opened.assert_not_called()

    def test_unsafe_urls_are_not_authentication_links(self):
        for url in ("http://auth.example.com/x", "https://auth.example.com.evil/x",
                    "https://auth.example.com@evil.example/x", "https://user@auth.example.com/x",
                    "https://auth.example.com:bad/x", "https://auth.example.com\\@evil.example/x",
                    " https://auth.example.com/x", "https://auth.example.com/\nx",
                    "javascript:alert(1)", "https://auth.example.com:444/x",
                    "https://auth.example.com:0/x"):
            with self.subTest(url=url):
                self.follow(self.records(self.reply(link=url)))
                self.opened.assert_not_called()

    def test_deliver_arms_before_send_and_preserves_normal_modes(self):
        for mode, auth in (("send", True), ("dry", True), ("send", False), ("dry", False), ("leave", False)):
            with self.subTest(mode=mode, auth=auth):
                old = Node("AXGroup", dom="message-list_1.000001",
                           children=[Node("AXStaticText", value=self.text)])
                messages = Node("AXList", children=[old])
                box = Node("AXTextArea", "Message to team-chat", value="")
                send = Node("AXButton", "Send now")
                web = Node("AXWebArea", url="https://app.slack.com/client/T01/C01", children=[
                    messages, Node("AXGroup", children=[box, send])])
                win = Node("AXWindow", title="team-chat (Channel) - Acme - Slack", children=[web])
                sent = []

                def copy(node, key, unused):
                    return 0, [win] if key == "AXWindows" else fake_attr(node, key)

                def perform(node, action):
                    self.assertIs(node, send)
                    sent.append(box.value)
                    box.value = ""
                    messages.children.extend([
                        Node("AXGroup", dom="message-list_2.000001",
                             children=[Node("AXStaticText", value=self.text)]), self.reply()])
                    return 0

                ax = SimpleNamespace(
                    AXUIElementCreateApplication=lambda pid: None, AXUIElementCopyAttributeValue=copy,
                    AXUIElementPerformAction=perform,
                    AXUIElementSetAttributeValue=lambda n, k, v: setattr(n, "value", v))
                args = SimpleNamespace(team="T01", workspace="Acme", name="team-chat", text=self.text,
                                       send=mode == "send", leave=mode == "leave", join=False, clear=False,
                                       auth_origin=self.origin if auth else None, auth_user="tester",
                                       auth_sender="Helper", auth_command=".access me")
                focus = SimpleNamespace(hand_back=lambda **kwargs: None)
                with mock.patch.dict(sys.modules, {"ApplicationServices": ax}), \
                        mock.patch.object(slack_post.time, "sleep"), \
                        mock.patch.object(slack_post.subprocess, "run") as opened, \
                        contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(slack_post.deliver(args, 1, focus, "C01", None), 0)
                self.assertEqual(sent, [self.text] if mode == "send" else [])
                self.assertEqual(opened.call_count, int(auth and mode == "send"))
                self.assertEqual(box.value, self.text if mode == "leave" else "")

    def test_message_list_baseline_ignores_spacer_and_rejects_multiple_lists(self):
        messages = Node("AXList", children=[self.reply("1.000001"),
                                           Node("AXGroup", dom="message-list_bottomSpacer")])
        self.assertEqual(slack_post.auth_message_list(messages, fake_attr), (messages, (1, 1)))
        self.assertEqual(slack_post.auth_message_list(
            Node("AXGroup", children=[messages, messages]), fake_attr), (None, None))


class LeftDraftTest(unittest.TestCase):
    old = "@reviewer quick review? first wording"
    new = "@reviewer quick review? second wording"

    def setUp(self):
        with contextlib.suppress(FileNotFoundError):
            os.remove(slack_post.drafts_path())

    def run_deliver(self, box, front=2, paused=True, idle=float("inf"), running=True, **mode):
        send = Node("AXButton", "Send now")
        web = Node("AXWebArea", url="https://app.slack.com/client/T01/C01", children=[
            Node("AXGroup", children=[box, send])])
        win = Node("AXWindow", title="team-chat (Channel) - Acme - Slack", children=[web])

        def copy(node, key, unused):
            return 0, [win] if key == "AXWindows" else fake_attr(node, key)

        ax = SimpleNamespace(
            AXUIElementCreateApplication=lambda pid: None, AXUIElementCopyAttributeValue=copy,
            AXUIElementPerformAction=lambda n, a: 0,
            AXUIElementSetAttributeValue=lambda n, k, v: setattr(n, "value", v))
        args = SimpleNamespace(team="T01", workspace="Acme", name="team-chat", text=mode.pop("text", None),
                               send=False, leave=False, clear=False, join=False, auth_origin=None)
        vars(args).update(mode)
        err = io.StringIO()
        with mock.patch.dict(sys.modules, {"ApplicationServices": ax}), \
                mock.patch.object(slack_post.time, "sleep"), \
                mock.patch.object(slack_post, "frontmost_pid", return_value=front), \
                mock.patch.object(slack_post, "wait_for_typing_pause", return_value=paused), \
                mock.patch.object(slack_post.InputWatch, "running", running), \
                mock.patch.object(slack_post, "seconds_since_keypress", return_value=idle), \
                mock.patch.object(slack_post, "seconds_since_click", return_value=float("inf")), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            code = slack_post.deliver(args, 1, SimpleNamespace(hand_back=lambda **kwargs: None), "C01", None)
        return code, err.getvalue()

    def leave_old(self):
        box = Node("AXTextArea", "Message to team-chat", value="")
        self.assertEqual(self.run_deliver(box, text=self.old, leave=True)[0], 0)
        return box

    def test_clear_removes_an_unedited_left_draft_so_new_wording_can_be_left(self):
        box = self.leave_old()
        code, err = self.run_deliver(box, text=self.new, leave=True)
        self.assertEqual((code, box.value), (4, self.old))
        self.assertIn("--clear", err)
        self.assertEqual(self.run_deliver(box, clear=True)[0], 0)
        self.assertEqual(box.value, "")
        self.assertEqual(self.run_deliver(box, text=self.new, leave=True)[0], 0)
        self.assertEqual(box.value, self.new)

    def test_edited_unknown_or_actively_typed_drafts_are_never_removed(self):
        box = self.leave_old()
        box.value = self.old + " plus the user's words"
        self.assertEqual(self.run_deliver(box, clear=True)[0], 4)
        self.assertEqual(box.value, self.old + " plus the user's words")
        box = self.leave_old()
        for typing in ({"paused": False}, {"idle": 3}, {"running": False}):
            with self.subTest(typing=typing):
                self.assertEqual(self.run_deliver(box, front=1, clear=True, **typing)[0], 4)
                self.assertEqual(box.value, self.old)
        self.assertEqual(self.run_deliver(box, front=1, clear=True)[0], 0)
        self.assertEqual(box.value, "")
        stranger = Node("AXTextArea", "Message to team-chat", value="the user's own draft")
        with contextlib.suppress(FileNotFoundError):
            os.remove(slack_post.drafts_path())
        self.assertEqual(self.run_deliver(stranger, clear=True)[0], 4)
        self.assertEqual(stranger.value, "the user's own draft")

    def test_a_draft_staged_during_input_or_unwatched_is_not_recorded(self):
        for staging in ({"idle": 0}, {"running": False}):
            with self.subTest(staging=staging):
                box = Node("AXTextArea", "Message to team-chat", value="")
                self.assertEqual(self.run_deliver(box, text=self.old, leave=True, **staging)[0], 0)
                self.assertEqual(self.run_deliver(box, clear=True)[0], 4)
                self.assertEqual(box.value, self.old)

    def test_a_sent_draft_is_forgotten_so_identical_retyped_text_is_kept(self):
        box = self.leave_old()
        box.value = ""
        self.assertEqual(self.run_deliver(box, text=self.new)[0], 0)
        box.value = self.old
        self.assertEqual(self.run_deliver(box, clear=True)[0], 4)
        self.assertEqual(box.value, self.old)


class ThreadReplyTest(unittest.TestCase):
    ts = "1712345678.123456"

    def setUp(self):
        with contextlib.suppress(FileNotFoundError):
            os.remove(slack_post.drafts_path())

    def thread_pane(self, ticked=0, shown=None, stale=None):
        """Slack's thread pane: container ids keep the first-opened thread's ts (`stale`)."""
        shown = shown or self.ts
        stale = stale or shown
        self.reply = Node("AXTextArea", "Reply to thread in team-chat", value="")
        return Node("AXGroup", cls=["p-threads_flexpane"], children=[
            Node("AXGroup", dom=f"C01-{stale}-thread-list-Thread_{shown}"),
            Node("AXGroup", dom=f"C01-{stale}-thread-list-Thread_input", children=[
                Node("AXGroup", children=[self.reply, Node("AXButton", "Send now")]),
                Node("AXCheckBox", dom=f"p-thread_footer__broadcast_checkbox--C01-{shown}--Thread",
                     value=ticked)])])

    def run_deliver(self, pane_open=True, has_button=True, ticked=0, other_thread=None, press_fails=False,
                    switch_while_staging=False, **mode):
        self.main = Node("AXTextArea", "Message to team-chat", value="")
        button = Node("AXButton", title="3 replies", cls=["c-link--button", "c-message__reply_count"])
        parent = Node("AXGroup", dom="message-list_" + self.ts, children=[button] if has_button else [])
        if other_thread:
            first = [self.thread_pane(ticked, shown=other_thread, stale=self.ts)]
        else:
            first = [self.thread_pane(ticked)] if pane_open else []
        right = Node("AXGroup", children=first)
        web = Node("AXWebArea", url="https://app.slack.com/client/T01/C01", children=[
            Node("AXList", children=[parent]), Node("AXGroup", children=[self.main, Node("AXButton", "Send now")]),
            right])
        win = Node("AXWindow", title="team-chat (Channel) - Acme - Slack", children=[web])
        pressed = []

        def perform(node, action):
            pressed.append(node)
            if press_fails:
                return -25204
            if node is button:
                right.children[:] = [self.thread_pane(ticked, stale=other_thread)]
                right.children[0].parent = right
            return 0

        def copy(node, key, unused):
            return 0, [win] if key == "AXWindows" else fake_attr(node, key)

        ax = SimpleNamespace(
            AXUIElementCreateApplication=lambda pid: None, AXUIElementCopyAttributeValue=copy,
            AXUIElementPerformAction=perform,
            AXUIElementSetAttributeValue=lambda n, k, v: setattr(n, "value", v))
        args = SimpleNamespace(team="T01", workspace="Acme", name="team-chat", channel_id="C01", text="thanks!",
                               send=False, leave=False, clear=False, join=False, auth_origin=None, thread_ts=self.ts)
        vars(args).update(mode)
        err = io.StringIO()
        clock = [0.0]

        def sleep(t):
            clock[0] += t
            if switch_while_staging and t == 0.8:
                # The user opens another thread; Slack reuses the pane and its reply box.
                pane = right.children[0]
                pane.children[0].dom = "C01-1712345678.123456-thread-list-Thread_1712345600.000001"
                pane.children[1].children[1].dom = "p-thread_footer__broadcast_checkbox--C01-1712345600.000001--Thread"
                self.reply.value = "someone else's words"

        with mock.patch.dict(sys.modules, {"ApplicationServices": ax}), \
                mock.patch.object(slack_post.time, "sleep", side_effect=sleep), \
                mock.patch.object(slack_post.time, "time", side_effect=lambda: clock[0]), \
                mock.patch.object(slack_post, "frontmost_pid", return_value=2), \
                mock.patch.object(slack_post.InputWatch, "running", True), \
                mock.patch.object(slack_post, "seconds_since_keypress", return_value=float("inf")), \
                mock.patch.object(slack_post, "seconds_since_click", return_value=float("inf")), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            code = slack_post.deliver(args, 1, SimpleNamespace(hand_back=lambda **kwargs: None), "C01", None)
        return code, err.getvalue(), pressed, button

    def test_leaves_the_reply_in_the_open_thread_not_the_channel_composer(self):
        code, _, pressed, _ = self.run_deliver(leave=True)
        self.assertEqual((code, self.reply.value, self.main.value), (0, "thanks!", ""))
        self.assertEqual(pressed, [])
        with slack_post.left_drafts() as drafts:
            self.assertEqual(drafts, {f"T01/C01/{self.ts}": "thanks!"})

    def test_opens_a_closed_thread_from_its_replies_button(self):
        code, _, pressed, button = self.run_deliver(pane_open=False, leave=True)
        self.assertEqual((code, pressed, self.reply.value, self.main.value), (0, [button], "thanks!", ""))

    def test_switches_a_reused_pane_whose_ids_keep_another_threads_timestamp(self):
        code, _, pressed, button = self.run_deliver(other_thread="1712345600.000001", leave=True)
        self.assertEqual((code, pressed, self.reply.value, self.main.value), (0, [button], "thanks!", ""))

    def test_presses_a_failing_replies_button_only_once(self):
        code, err, pressed, button = self.run_deliver(pane_open=False, press_fails=True, leave=True)
        self.assertEqual((code, pressed), (3, [button]))
        self.assertIn("pressing the replies button failed", err)

    def test_never_writes_to_the_reply_box_after_the_thread_changes(self):
        code, err, _, _ = self.run_deliver(switch_while_staging=True)
        self.assertEqual((code, self.reply.value, self.main.value), (7, "someone else's words", ""))
        self.assertIn("reply box was left untouched", err)

    def test_refuses_when_the_thread_cannot_be_opened(self):
        code, err, _, _ = self.run_deliver(pane_open=False, has_button=False, leave=True)
        self.assertEqual((code, self.main.value), (3, ""))
        self.assertIn("open the thread in Slack", err)

    def test_refuses_when_also_send_to_channel_is_ticked(self):
        code, err, _, _ = self.run_deliver(ticked=1, send=True)
        self.assertEqual((code, self.reply.value, self.main.value), (3, "", ""))
        self.assertIn("Also send to team-chat", err)


class SendButtonTest(unittest.TestCase):
    def test_picks_the_button_beside_its_composer_not_the_thread_one(self):
        box = Node("AXTextArea", "Message to team-chat")
        mine = Node("AXButton", "Send now")
        thread = Node("AXGroup", children=[Node("AXTextArea", "Reply"), Node("AXButton", "Send now")])
        Node("AXGroup", children=[Node("AXGroup", children=[Node("AXGroup", children=[box]), mine]), thread])
        self.assertIs(send_button_for(box, fake_attr), mine)

    def test_two_buttons_in_one_container_is_ambiguous(self):
        box = Node("AXTextArea", "Message to team-chat")
        Node("AXGroup", children=[box, Node("AXButton", "Send now"), Node("AXButton", "Send message")])
        self.assertIsNone(send_button_for(box, fake_attr))


class ConversationTest(unittest.TestCase):
    def test_title_accepts_only_the_optional_unread_prefix(self):
        for prefix in ("", "* "):
            with self.subTest(prefix=prefix):
                self.assertTrue(slack_post.is_destination_title(
                    prefix + "team-chat (Channel) - Acme - 3 new items - Slack", "team-chat", "Acme"))
        for title in ("** team-chat (Channel) - Acme - 3 new items - Slack",
                      "* other (Channel) - Acme - 3 new items - Slack",
                      "* team-chat (Channel) - Other - 3 new items - Slack"):
            with self.subTest(title=title):
                self.assertFalse(slack_post.is_destination_title(title, "team-chat", "Acme"))

    def test_reads_conversation_id_from_client_url(self):
        self.assertEqual(conversation_from_url("https://app.slack.com/client/T0123456789/D0123456789"), "D0123456789")
        self.assertEqual(conversation_from_url("https://app.slack.com/client/T01/C0123456789/thread/C0123456789-1.2"),
                         "C0123456789")
        self.assertIsNone(conversation_from_url("https://app.slack.com/client/T0123456789"))

    def test_window_shows_one_conversation(self):
        win = Node("AXWindow", children=[Node("AXGroup", children=[
            Node("AXWebArea", url="https://app.slack.com/client/T01/D0123456789")])])
        self.assertEqual(open_conversation(win, fake_attr), "D0123456789")
        self.assertEqual(open_conversation(win, fake_attr, part=1), "T01")

    def test_two_conversations_is_ambiguous(self):
        win = Node("AXWindow", children=[Node("AXWebArea", url="https://app.slack.com/client/T01/D01"),
                                         Node("AXWebArea", url="https://app.slack.com/client/T01/D02")])
        self.assertIsNone(open_conversation(win, fake_attr))


class AccessibilityTest(unittest.TestCase):
    def deliver_without_web_area(self, recovers_after=None, window_opens="before"):
        app = object()
        box = Node("AXTextArea", "Message to team-chat", value="")
        render = Node("AXWebArea", url="https://app.slack.com/client/T01/C01", children=[
            Node("AXGroup", children=[box, Node("AXButton", "Send now")])])
        group = Node("AXGroup")
        win = Node("AXWindow", title="team-chat (Channel) - Acme - Slack", children=[group])
        windows = [win] if window_opens == "before" else []
        now = 0
        requested_at = None

        def copy(node, key, unused):
            return 0, windows if node is app and key == "AXWindows" else fake_attr(node, key)

        def set_value(node, key, value):
            nonlocal requested_at
            if node is app:
                self.assertEqual((key, value), ("AXManualAccessibility", True))
                requested_at = now
                return 0
            self.assertIs(node, box)
            box.value = value
            return 0

        def sleep(seconds):
            nonlocal now
            now += seconds
            if recovers_after is not None and requested_at is not None and now - requested_at >= recovers_after:
                group.children[:] = [render]

        def typing_pause():
            if window_opens == "pause":
                windows.append(win)
            return True

        def open_link(*args, **kwargs):
            self.assertEqual(window_opens, "link")
            windows.append(win)

        ax = SimpleNamespace(AXUIElementCreateApplication=lambda pid: app,
                             AXUIElementCopyAttributeValue=copy,
                             AXUIElementPerformAction=mock.Mock(),
                             AXUIElementSetAttributeValue=mock.Mock(side_effect=set_value))
        args = SimpleNamespace(team="T01", workspace="Acme", name="team-chat", channel_id="C01",
                               text="dry run", send=False, leave=False, clear=False, join=False,
                               auth_origin=None)
        focus = SimpleNamespace(hand_back=lambda **kwargs: None, activating=lambda: True)
        err = io.StringIO()
        with mock.patch.dict(sys.modules, {"ApplicationServices": ax}), \
                mock.patch.object(slack_post.time, "sleep", side_effect=sleep), \
                mock.patch.object(slack_post.time, "monotonic", side_effect=lambda: now), \
                mock.patch.object(slack_post.time, "time", side_effect=lambda: now), \
                mock.patch.object(slack_post.InputWatch, "running", True), \
                mock.patch.object(slack_post, "wait_for_typing_pause", side_effect=typing_pause), \
                mock.patch.object(slack_post, "seconds_since_keypress", return_value=float("inf")), \
                mock.patch.object(slack_post.subprocess, "run", side_effect=open_link) as navigate, \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            result = slack_post.deliver(args, 1, focus, "C01", None)
        if window_opens == "link":
            navigate.assert_called_once()
        else:
            navigate.assert_not_called()
        ax.AXUIElementPerformAction.assert_not_called()
        self.assertEqual(box.value, "")
        return result, ax.AXUIElementSetAttributeValue.call_args_list, app, box, err.getvalue()

    def test_waits_for_renderer_then_stages_and_restores_draft(self):
        for window_opens, recovers_after in (("before", 2), ("link", 7)):
            with self.subTest(window_opens=window_opens):
                result, writes, app, box, _ = self.deliver_without_web_area(
                    recovers_after=recovers_after, window_opens=window_opens)
                self.assertEqual(result, 0)
                self.assertEqual(writes, [mock.call(app, "AXManualAccessibility", True),
                                          mock.call(box, "AXValue", "dry run"), mock.call(box, "AXValue", "")])

    def test_missing_renderer_does_not_navigate_if_window_exists_or_stage(self):
        for window_opens in ("before", "pause", "link"):
            with self.subTest(window_opens=window_opens):
                result, writes, app, _, err = self.deliver_without_web_area(window_opens=window_opens)
                self.assertEqual(result, 3)
                self.assertEqual(writes, [mock.call(app, "AXManualAccessibility", True)])
                self.assertIn("web content is missing from macOS Accessibility", err)


class SidebarTest(unittest.TestCase):
    def test_presses_the_inner_element_of_the_matching_row(self):
        inner = Node("AXGroup")
        sidebar = Node("AXOutline", children=[Node("AXRow", dom="C111", children=[Node("AXGroup")]),
                                              Node("AXRow", dom="D222", children=[inner])])
        self.assertIs(sidebar_target(Node("AXWindow", children=[sidebar]), "D222", fake_attr), inner)

    def test_missing_or_duplicate_row_falls_back(self):
        rows = [Node("AXRow", dom="C111", children=[Node("AXGroup")]) for _ in range(2)]
        win = Node("AXWindow", children=rows)
        self.assertIsNone(sidebar_target(win, "C111", fake_attr))
        self.assertIsNone(sidebar_target(win, "C999", fake_attr))


class RefocusTest(unittest.TestCase):
    def test_hands_back_only_when_slack_took_focus_from_another_app(self):
        self.assertTrue(should_refocus(front=10, prev=20, slack=10))
        self.assertFalse(should_refocus(front=20, prev=20, slack=10))
        self.assertFalse(should_refocus(front=10, prev=10, slack=10))
        self.assertFalse(should_refocus(front=10, prev=None, slack=10))


class FocusTest(unittest.TestCase):
    def setUp(self):
        self.front, self.calls = 20, []
        self._saved = slack_post.frontmost_pid, slack_post.refocus, slack_post.seconds_since_click
        self.click = 1e9
        slack_post.frontmost_pid = lambda: self.front
        slack_post.seconds_since_click = lambda: self.click
        self.note = "restored previous app"
        slack_post.refocus = lambda prev, slack, wait=0.0: self.calls.append(prev) or self.note

    def tearDown(self):
        slack_post.frontmost_pid, slack_post.refocus, slack_post.seconds_since_click = self._saved

    def test_hands_back_to_the_app_in_front_at_activation(self):
        focus = slack_post.Focus(slack=10)
        self.front = 30
        focus.activating()
        self.assertIsNone(focus.hand_back())
        self.front = 10
        focus.hand_back()
        self.assertEqual(self.calls, [30])

    def test_late_activation_stays_owed_until_paid(self):
        focus = slack_post.Focus(slack=10)
        focus.activating()
        self.front = 10
        self.note = "could not restore previous app"
        focus.hand_back()
        self.note = "restored previous app"
        focus.hand_back()
        focus.hand_back()
        self.assertEqual(self.calls, [20, 20])

    def test_second_activation_keeps_the_unpaid_debt(self):
        focus = slack_post.Focus(slack=10)
        focus.activating()
        self.front = 10
        focus.activating()
        focus.hand_back()
        self.assertEqual(self.calls, [20])

    def test_user_click_or_switch_cancels_the_debt(self):
        for click, front in ((0.0, 10), (1e9, 30)):
            focus = slack_post.Focus(slack=10)
            self.front = 20
            focus.activating()
            focus.seen -= 1.0
            self.click, self.front = click, front
            self.assertIsNone(focus.hand_back())
            self.assertIsNone(focus.owed)
        self.assertEqual(self.calls, [])

    def test_newer_app_replaces_a_stale_debt(self):
        focus = slack_post.Focus(slack=10)
        focus.activating()
        self.front = 30
        focus.activating()
        self.front = 10
        focus.hand_back()
        self.assertEqual(self.calls, [30])

    def test_click_before_scripted_activation_does_not_cancel(self):
        focus = slack_post.Focus(slack=10)
        focus.activating()
        focus.seen -= 1.0
        focus.slack_forced()
        self.click, self.front = 0.5, 10
        focus.hand_back()
        self.assertEqual(self.calls, [20])

    def test_expired_debt_is_dropped_not_revived(self):
        focus = slack_post.Focus(slack=10)
        focus.activating()
        focus.until = 0.0
        self.front = 10
        self.assertTrue(focus.activating())
        self.assertIsNone(focus.hand_back())
        self.assertEqual(self.calls, [])

    def test_unknown_front_app_refuses_activation(self):
        self.front = None
        self.assertFalse(slack_post.Focus(slack=10).activating())

    def test_user_switching_to_slack_is_left_alone(self):
        focus = slack_post.Focus(slack=10)
        self.front = 10
        self.assertIsNone(focus.hand_back())
        self.assertTrue(focus.activating())
        self.assertIsNone(focus.hand_back())
        self.assertEqual(self.calls, [])


class ComposerTextTest(unittest.TestCase):
    def test_newlines_become_single_line_separators(self):
        self.assertEqual(composer_text("a\nb\r\nc"), "a\u2028b\u2028c")


class InputWatchTest(unittest.TestCase):
    def test_tapped_keypress_counts_when_system_idle_timer_misses_it(self):
        import Quartz

        kind = Quartz.kCGEventKeyDown
        saved = slack_post.InputWatch.last.get(kind)
        slack_post.InputWatch.last[kind] = time.monotonic() - 0.2
        try:
            self.assertLess(slack_post.seconds_since_keypress(), 0.5)
        finally:
            if saved is None:
                slack_post.InputWatch.last.pop(kind, None)
            else:
                slack_post.InputWatch.last[kind] = saved

    def test_time_before_the_tap_started_is_not_a_pause(self):
        import Quartz

        kind = Quartz.kCGEventKeyDown
        with mock.patch.dict(slack_post.InputWatch.last, clear=True), \
                mock.patch.object(slack_post.InputWatch, "started", time.monotonic() - 1):
            self.assertLess(slack_post.InputWatch.since(kind), 2)


class TypingPauseTest(unittest.TestCase):
    def test_stopped_listener_never_counts_as_a_pause(self):
        with mock.patch.object(slack_post, "_pause_deadline", None), \
                mock.patch.object(slack_post.InputWatch, "running", False), \
                mock.patch.object(slack_post, "seconds_since_keypress", return_value=999):
            self.assertFalse(slack_post.wait_for_typing_pause())

    def test_conversation_change_during_the_wait_blocks_the_paste(self):
        paste = object()
        tree = {"AXMenuBar": "bar", ("bar", "AXChildren"): ["edit"], ("edit", "AXTitle"): "Edit",
                ("edit", "AXChildren"): ["group"], ("group", "AXChildren"): [paste], (paste, "AXTitle"): "Paste",
                ("box", "AXValue"): ""}

        def attr(e, name):
            return tree.get(name) if name == "AXMenuBar" else tree.get((e, name))

        focus, perform = mock.Mock(), mock.Mock()
        with mock.patch.object(slack_post.InputWatch, "running", True), \
                mock.patch.object(slack_post, "wait_for_typing_pause", return_value=True):
            got = slack_post.paste_rich(1, "box", "<b>x</b>", "x", attr, mock.Mock(), perform, focus,
                                        lambda: False)
        self.assertEqual(got, "moved")
        perform.assert_not_called()
        focus.activating.assert_not_called()

    def test_typing_during_the_checks_waits_again_before_slack_comes_forward(self):
        paste = object()
        tree = {"AXMenuBar": "bar", ("bar", "AXChildren"): ["edit"], ("edit", "AXTitle"): "Edit",
                ("edit", "AXChildren"): ["group"], ("group", "AXChildren"): [paste], (paste, "AXTitle"): "Paste",
                ("box", "AXValue"): ""}

        def attr(e, name):
            return tree.get(name) if name == "AXMenuBar" else tree.get((e, name))

        focus = mock.Mock()
        focus.activating.return_value = False
        with mock.patch.object(slack_post.InputWatch, "running", True), \
                mock.patch.object(slack_post, "wait_for_typing_pause", return_value=True) as wait, \
                mock.patch.object(slack_post, "seconds_since_keypress", side_effect=[0, 999]):
            slack_post.paste_rich(1, "box", "<b>x</b>", "x", attr, mock.Mock(), mock.Mock(), focus, lambda: True)
        self.assertEqual(wait.call_count, 2)

    def test_all_waits_in_a_run_share_one_deadline(self):
        with mock.patch.object(slack_post, "_pause_deadline", None), \
                mock.patch.object(slack_post.InputWatch, "running", True), \
                mock.patch.object(slack_post, "seconds_since_keypress", return_value=0), \
                mock.patch.object(slack_post.time, "sleep"):
            self.assertFalse(slack_post.wait_for_typing_pause(timeout=0.05))
            begun = time.time()
            self.assertFalse(slack_post.wait_for_typing_pause(timeout=60))
            self.assertLess(time.time() - begun, 1)


class AfterSendTest(unittest.TestCase):
    def test_unreadable_composer_is_unknown_not_sent(self):
        self.assertEqual(after_send(-25204, None)[0], 6)

    def test_cleared_composer_is_sent_and_leftover_text_is_not(self):
        self.assertEqual(after_send(0, "")[0], 0)
        self.assertEqual(after_send(0, "still here")[0], 6)


class JoinTest(unittest.TestCase):
    def slack(self, draft="\n", runs=True, opens=True, lands="C0123456789"):
        """A window open on one conversation; pressing Send runs or rejects the staged command."""
        box = Node("AXTextArea", "Message to someone", value=draft)
        send = Node("AXButton", "Send now")
        web = Node("AXWebArea", url="https://app.slack.com/client/T01/D0123456789",
                   children=[Node("AXGroup", children=[box, send])])
        win = Node("AXWindow", children=[web])
        sent = []

        def set_attr(e, name, value):
            e.value = value

        def perform(e, action):
            sent.append(box.value)
            if runs:
                box.value = "\n"
                web.url = f"https://app.slack.com/client/T01/{lands}"

        def opened(seconds):
            return bool(sent) and runs and opens

        return win, box, set_attr, perform, opened, sent

    def join(self, win, set_attr, perform, opened, active=False):
        return join_via_command(win, "team-chat", "T01", fake_attr, set_attr, perform, opened, lambda: active,
                                lambda s: None)

    def test_runs_join_from_the_open_conversation(self):
        win, box, set_attr, perform, opened, sent = self.slack()
        self.assertEqual(self.join(win, set_attr, perform, opened), "joined")
        self.assertEqual(sent, ["/join #team-chat"])

    def test_wrong_workspace_sends_nothing(self):
        win, box, set_attr, perform, opened, sent = self.slack()
        self.assertEqual(join_via_command(win, "team-chat", "T02", fake_attr, set_attr, perform, opened,
                                          lambda: False, lambda s: None), "moved-early")
        self.assertEqual((box.value, sent), ("\n", []))

    def test_existing_draft_is_left_alone_and_nothing_is_sent(self):
        win, box, set_attr, perform, opened, sent = self.slack(draft="half a thought")
        self.assertEqual(self.join(win, set_attr, perform, opened), "draft")
        self.assertEqual((box.value, sent), ("half a thought", []))

    def test_rejected_command_is_cleared_from_the_composer(self):
        win, box, set_attr, perform, opened, sent = self.slack(runs=False)
        self.assertEqual(self.join(win, set_attr, perform, opened), "rejected")
        self.assertEqual(box.value, "\n")

    def test_composer_is_not_overwritten_when_the_user_may_have_typed_in_slack(self):
        win, box, set_attr, perform, opened, sent = self.slack(runs=False)
        self.assertEqual(join_via_command(win, "team-chat", "T01", fake_attr, set_attr, perform, opened,
                                          lambda: bool(sent), lambda s: None), "changed")
        self.assertEqual(box.value, "/join #team-chat")

    def test_edit_during_the_final_check_is_not_sent(self):
        win, box, set_attr, perform, opened, sent = self.slack()
        web = win.children[0]
        reads = []

        def attr(e, name):
            if e is web and name == "AXURL":
                reads.append(1)
                if len(reads) == 4:
                    box.value = "/join #team-chat plus my edit"
            return fake_attr(e, name)

        self.assertEqual(join_via_command(win, "team-chat", "T01", attr, set_attr, perform, opened,
                                          lambda: False, lambda s: None), "changed")
        self.assertEqual(sent, [])

    def test_user_already_in_slack_sends_nothing(self):
        win, box, set_attr, perform, opened, sent = self.slack()
        self.assertEqual(self.join(win, set_attr, perform, opened, active=True), "user-active")
        self.assertEqual((box.value, sent), ("\n", []))

    def test_edit_made_from_inside_slack_is_never_overwritten(self):
        win, box, set_attr, perform, opened, sent = self.slack(runs=False)

        def edited(e, action):
            perform(e, action)
            box.value = "/join #team-chat and my own words"

        self.assertEqual(self.join(win, set_attr, edited, opened), "changed")
        self.assertEqual(box.value, "/join #team-chat and my own words")

    def test_command_that_ran_without_opening_the_channel_is_a_failure(self):
        win, box, set_attr, perform, opened, sent = self.slack(opens=False, lands="D0123456789")
        self.assertEqual(self.join(win, set_attr, perform, opened), "not-opened")

    def test_opening_a_different_channel_is_reported_as_a_wrong_join(self):
        win, box, set_attr, perform, opened, sent = self.slack(opens=False, lands="C0999999999")
        self.assertEqual(self.join(win, set_attr, perform, opened), "joined-other")

    def test_unreadable_composer_after_send_is_not_called_clean(self):
        win, box, set_attr, perform, opened, sent = self.slack(opens=False, lands="D0123456789")

        def lost(e, action):
            perform(e, action)
            box.value = None

        self.assertEqual(self.join(win, set_attr, lost, opened), "unknown")


class UsageTest(unittest.TestCase):
    def test_auth_options_are_validated_before_touching_slack(self):
        auth = ["--auth-user", "tester", "--auth-sender", "Helper",
                "--auth-command", ".access me", "--auth-origin", "https://auth.example.com"]
        for extra in (auth[:2], auth + ["--leave"], auth + ["--html", "missing.html"],
                      auth[:-1] + ["https://auth.example.com/path"],
                      auth[:-1] + ["https://user@auth.example.com"]):
            with self.subTest(extra=extra), mock.patch.object(slack_post, "lock_state") as lock:
                sys.argv = ["slack_post.py", "--team", "T01", "--workspace", "Acme", "--channel-id", "C01",
                            "--name", "team-chat", "--text", ".access me for staging", *extra]
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
                    main()
                self.assertEqual(cm.exception.code, 64)
                lock.assert_not_called()

    def test_bad_arguments_exit_64_not_the_locked_code(self):
        sys.argv = ["slack_post.py", "--team", "E1"]
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
            main()
        self.assertEqual(cm.exception.code, 64)

    def test_send_and_leave_together_is_a_usage_error(self):
        sys.argv = ["slack_post.py", "--team", "E1", "--workspace", "Acme", "--channel-id", "C1", "--name", "x",
                    "--text", "hi", "--send", "--leave"]
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
            main()
        self.assertEqual(cm.exception.code, 64)

    def test_dm_without_conversation_id_is_a_usage_error(self):
        sys.argv = ["slack_post.py", "--team", "E1", "--workspace", "Acme", "--user-id", "U1", "--name", "x",
                    "--text", "hi"]
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
            main()
        self.assertEqual(cm.exception.code, 64)


    def test_clear_takes_no_text_and_staging_needs_text(self):
        for extra in (["--clear", "--text", "hi"], ["--clear", "--join"], ["--leave"]):
            with self.subTest(extra=extra), mock.patch.object(slack_post, "lock_state") as lock:
                sys.argv = ["slack_post.py", "--team", "E1", "--workspace", "Acme", "--channel-id", "C1",
                            "--name", "x", *extra]
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
                    main()
                self.assertEqual(cm.exception.code, 64)
                lock.assert_not_called()

    def test_thread_ts_must_be_a_timestamp_and_excludes_auth_following(self):
        auth = ["--auth-user", "tester", "--auth-sender", "Helper",
                "--auth-command", "hi", "--auth-origin", "https://auth.example.com", "--send"]
        for extra in (["--thread-ts", "1712345678"], ["--thread-ts", "1712345678.123456", *auth]):
            with self.subTest(extra=extra), mock.patch.object(slack_post, "lock_state") as lock:
                sys.argv = ["slack_post.py", "--team", "E1", "--workspace", "Acme", "--channel-id", "C1",
                            "--name", "x", "--text", "hi", *extra]
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
                    main()
                self.assertEqual(cm.exception.code, 64)
                lock.assert_not_called()

    def test_join_needs_a_channel_and_a_plain_channel_name(self):
        for extra in (["--user-id", "U1", "--dm-id", "D1", "--name", "x"],
                      ["--channel-id", "C1", "--name", "team chat #x"]):
            sys.argv = ["slack_post.py", "--team", "E1", "--workspace", "Acme", "--text", "hi", "--join", *extra]
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
                main()
            self.assertEqual(cm.exception.code, 64)


if __name__ == "__main__":
    unittest.main()
