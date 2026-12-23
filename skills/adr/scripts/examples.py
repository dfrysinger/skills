"""Generate the illustrative diagrams, or copy this file and adapt one function."""

import argparse
from pathlib import Path

from diagram import Box, Drawing


def columns(d, stages, rows, *, matches=(), manual_routes=()):
    """Align jobs across stages; return card boxes for any non-serial routes."""
    cards = {}
    for col, (label, state) in enumerate(stages):
        x, w = d.column(col, len(stages), gap=68 if len(stages) == 2 else 32)
        d.band(x, 60, w, label, state)
        previous = None
        for row, cells in enumerate(rows):
            if cells[col] is None:
                continue
            title, options = cells[col]
            box = d.card(Box(x, 120+row*96, w, 62), title, **options)
            cards[col, row] = box
            if previous and col not in manual_routes:
                d.link(previous.port("bottom"), box.port("top"))
            previous = box
    for a, b in matches:
        d.link(cards[a].port("right"), cards[b].port("left"), match=True)
    return cards


def mapped_flow():
    d = Drawing("Publish without a handoff queue",
                "Illustrative example. Today a queue passes a finished page to the publisher. "
                "The proposal sends the page directly. The publisher still publishes it.", 424)
    columns(d, [("TODAY", "today"), ("PROPOSED", "proposed")], [
        [("Finish page", {}), ("Finish page", dict(detail="Send directly to publisher", number=1,
                                                  tag="CHANGED", state="proposed"))],
        [("Queue page", dict(tag="TODAY ONLY", state="removed")), None],
        [("Publish page", {}), ("Publish page", {})],
    ], matches=[((0, 0), (1, 0)), ((0, 2), (1, 2))])
    d.footer("Arrows follow a page. Dotted lines match the same job across states.")
    return d


def staged_rollout():
    d = Drawing("Change which size check decides",
                "Illustrative example. The current check controls printing at launch. The new "
                "check first records a result only. Later it replaces the current check.", 424)
    cards = columns(d, [("TODAY", "today"), ("PROPOSED: AT LAUNCH", "observe"),
                        ("PROPOSED: LATER", "proposed")], [
        [("Read print job", {}), ("Read print job", {}), ("Read print job", {})],
        [None, ("New size check", dict(detail="Log result only", number=1, tag="OBSERVE", state="observe")),
         ("New size check", dict(detail="Allow or stop print", number=2, tag="DECIDES", state="proposed"))],
        [("Current size check", dict(detail="Allow or stop print")),
         ("Current size check", dict(detail="Allow or stop print")), None],
    ], manual_routes={1})
    read, log, decide = (cards[1, row] for row in range(3))
    d.link(read.port("bottom"), log.port("top"))
    start, end = read.port("right"), decide.port("right")
    gutter = start[0] + 16
    d.link(start, end, via=[(gutter, start[1]), (gutter, end[1])])
    d.footer("Read down within a stage. Only a deciding check can stop the print.")
    return d


def branching():
    d = Drawing("Find a booking time", "Illustrative example. A cache hit supplies the booking time. "
                "Only a miss asks the calendar. Both paths return the same kind of reply.", 404)
    d.band(24, 60, 732, "PROPOSED", "proposed")
    lookup = d.card(Box(24, 142, 210, 68), "Look up time", number=1)
    calendar = d.card(Box(285, 248, 210, 68), "Ask calendar", number=2)
    reply = d.card(Box(546, 142, 210, 68), "Return time", number=3)
    start = lookup.port("right")
    split = (start[0]+32, start[1])
    dest = calendar.port("left")
    d.fork(start, split, reply.port("left"), [(split[0], dest[1]), dest])
    d.text(411, 165, "Hit: use cached time", anchor="middle")
    d.text(split[0]+10, 232, "Miss")
    d.link(calendar.port("right"), reply.port("bottom"), via=[(651, 282)])
    d.text(524, 272, "Use calendar time", halo=True)
    d.footer("Follow one request: a hit skips the calendar; a miss rejoins at the reply.")
    return d


def ownership():
    d = Drawing("Let either queue send exports", "Illustrative example. Desktop and terminal run "
                "separate queues on one computer. In the proposal each uses the same sender code "
                "to reach the worker; they still do not share a running queue.", 620)
    for proposed, y in [(False, 57), (True, 315)]:
        state = "proposed" if proposed else "today"
        d.band(24, y, 732, "PROPOSED: Both queues can reach the worker" if proposed else
               "TODAY: Only the desktop queue can reach the worker", state)
        d.zone(Box(24, y+44, 354, 193), "MY COMPUTER")
        d.zone(Box(520, y+44, 236, 193), "WORKER MACHINE")
        queues = [d.card(Box(42, y+84+i*78, 312, 60), title,
                         "Uses sender library" if proposed else detail,
                         number=1 if proposed and i == 1 else None,
                         tag="SAME CODE" if proposed else "", state=state)
                  for i, (title, detail) in enumerate([
                      ("Desktop queue", "Sends exports to worker"),
                      ("Terminal queue", "Local exports only")])]
        center_y = queues[0].port("right")[1]
        worker = d.card(Box(540, center_y-34, 196, 68), "Export worker")
        for i, queue in enumerate(queues if proposed else queues[:1]):
            start = queue.port("right")
            end = worker.port("left") if i == 0 else worker.port("bottom")
            d.link(start, end, via=[] if i == 0 else [(end[0], start[1])])
            d.text(414 if i == 0 else 416, start[1]-9, "Send export", 13, anchor="middle", halo=True)
    d.footer("1  Both queues use one sender implementation, not one running service.")
    return d


def instance_stack():
    d = Drawing("Who holds pending jobs?", "Illustrative alternatives. Identical queue code "
                "can run once per editor, or both editors can use one running queue. "
                "Each editor gets a job number back over its own connection.", 575)
    for y, shared in [(57, False), (295, True)]:
        label = "PROPOSED: One queue" if shared else "TODAY: Separate queues"
        d.band(24, y, 732, label, "proposed" if shared else "today")
        d.zone(Box(24, y+42, 732, 179), "WORKSTATION")
        clients = [d.card(Box(48+i*354, y+78, 330, 42), title)
                   for i, title in enumerate(("Text editor", "Page editor"))]
        if shared:
            queue = d.card(Box(48, y+164, 684, 44), "One queue service", number=1,
                           state="proposed")
        for client in clients:
            start = client.port("bottom")
            if not shared:
                queue = d.card(Box(client.x, y+164, client.w, 44), "Private queue")
            d.link(start, (start[0], queue.y), both=True)
            d.text(start[0]+12, y+148, "Send job / return number", 13)
    d.footer("1  Both editors submit to one service. Pending jobs now live together.")
    return d


EXAMPLES = {"mapped-flow": mapped_flow, "staged-rollout": staged_rollout,
            "branching-flow": branching, "paired-architecture-maps": ownership,
            "instance-stack": instance_stack}

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pattern", choices=EXAMPLES)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    EXAMPLES[args.pattern]().write(args.output)
