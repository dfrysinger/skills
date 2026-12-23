"""Small SVG drawing primitives for decision records. Python standard library only."""

from dataclasses import dataclass
from math import dist
from pathlib import Path
import xml.etree.ElementTree as ET


def element(parent, tag, **attrs):
    return ET.SubElement(parent, tag, {k.replace("_", "-"): str(v) for k, v in attrs.items()})


INK, QUIET, PURPLE = "#302942", "#5d556d", "#6d38b1"
# Border, wash and tag text. Meaning is also written on the diagram.
COLORS = {
    "today": ("#564768", "#e8f2eb", "#28583a"),
    "proposed": (PURPLE, "#f1eafb", "#5e289c"),
    "removed": ("#8a7266", "#f4eeea", "#714f40"),
    "observe": ("#986322", "#fff2d9", "#754708"),
}


def route_path(points, radius=14):
    """Keep endpoints fixed; trim both sides of each bend to fit its shorter leg."""
    pts = [p for i, p in enumerate(points) if not i or p != points[i-1]]
    if len(pts) < 2:
        raise ValueError("a route needs two distinct points")

    def toward(p, other, amount):
        t = amount / dist(p, other)
        return tuple(a + (b-a)*t for a, b in zip(p, other))

    def xy(p):
        return f"{p[0]:g},{p[1]:g}"

    commands = ["M" + xy(pts[0])]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        bend = min(radius, dist(a,b)/2, dist(b,c)/2)
        if (b[0]-a[0])*(c[1]-b[1]) == (b[1]-a[1])*(c[0]-b[0]):
            commands.append("L" + xy(b))
        else:
            commands.extend(("L" + xy(toward(b, a, bend)), "Q" + xy(b) + " " + xy(toward(b, c, bend))))
    return " ".join([*commands, "L" + xy(pts[-1])])


@dataclass(frozen=True)
class Box:
    x: float
    y: float
    w: float
    h: float

    def port(self, side, fraction=.5):
        return {"top": (self.x + fraction*self.w, self.y),
                "bottom": (self.x + fraction*self.w, self.y+self.h),
                "left": (self.x, self.y + fraction*self.h),
                "right": (self.x+self.w, self.y + fraction*self.h)}[side]


class Drawing:
    """Place cards on a grid; specify routes rather than inferring connectivity."""

    def __init__(self, title, description, height, width=780):
        self.width, self.height = width, height
        self.root = ET.Element("svg", xmlns="http://www.w3.org/2000/svg", width=str(width),
                               height=str(height), viewBox=f"0 0 {width} {height}",
                               role="img", attrib={"aria-labelledby": "title desc",
                               "font-family": "Helvetica, Arial, sans-serif"})
        element(self.root, "title", id="title").text = title
        element(self.root, "desc", id="desc").text = description
        defs = element(self.root, "defs")
        m = element(defs, "marker", id="tip", markerWidth=8, markerHeight=8,
                    refX=7, refY=4, orient="auto-start-reverse", markerUnits="userSpaceOnUse")
        element(m, "path", d="M0 0 L8 4 L0 8 Z", fill=INK)
        element(self.root, "rect", width=width, height=height, fill="white")
        self.back, self.edges, self.cards, self.labels = [element(self.root, "g") for _ in range(4)]
        self.text(24, 35, title, 23, bold=True)

    def text(self, x, y, value, size=15, *, bold=False, color=INK, anchor="start", halo=False):
        attrs = dict(stroke="white", stroke_width=5, stroke_linejoin="round",
                     paint_order="stroke") if halo else {}
        element(self.labels, "text", x=x, y=y, font_size=size, fill=color,
                text_anchor=anchor, font_weight="bold" if bold else "normal", **attrs).text = value

    def column(self, index, count, gap=48, margin=24):
        width = (self.width - 2*margin - gap*(count-1))/count
        return margin + index*(width+gap), width

    def band(self, x, y, width, label, state):
        border, fill, ink = COLORS[state]
        element(self.back, "rect", x=x, y=y, width=width, height=32, rx=8, fill=fill)
        element(self.back, "rect", x=x, y=y+6, width=3, height=20, rx=1.5, fill=border)
        self.text(x+12, y+21, label, 14, bold=True, color=ink)

    def zone(self, box, label):
        element(self.back, "rect", x=box.x, y=box.y, width=box.w, height=box.h,
                rx=10, fill="#f8f7fa", stroke="#c6bfd0", stroke_dasharray="5 4")
        self.text(box.x+12, box.y+22, label, 14, bold=True, color=QUIET)

    def card(self, box, title, detail="", *, number=None, tag="", state="today"):
        border, fill, ink = COLORS[state]
        element(self.cards, "rect", x=box.x, y=box.y, width=box.w, height=box.h,
                rx=10, fill="white", stroke=border, stroke_width=1.6)
        center = box.y + box.h/2
        if tag:
            # Reserve space for wide capitals as well as padding at both ends.
            tw = 24 + sum(12 if c in "MW@%" else 4 if c in " Iil" else 9 for c in tag)
            if tw + 18 > box.w:
                raise ValueError(f"shorten the tag {tag!r} or widen its card")
            x = box.x + box.w - tw - 9
            element(self.cards, "rect", x=x, y=box.y-9, width=tw, height=18,
                    rx=9, fill=fill, stroke=border)
            self.text(x+tw/2, box.y+4, tag, 12, bold=True, color=ink, anchor="middle")
        tx = box.x+14
        if number is not None:
            element(self.cards, "circle", cx=tx+9, cy=center, r=12, fill=PURPLE)
            self.text(tx+9, center+5, str(number), 14, bold=True, color="white", anchor="middle")
            tx += 30
        self.text(tx, center-2 if detail else center+6, title, 17, bold=True)
        if detail:
            self.text(tx, center+18, detail, 14, color=QUIET)
        return box

    def link(self, start, end, *, via=(), match=False, both=False):
        if match and both:
            raise ValueError("a correspondence is not a two-way route")
        style = dict(stroke_dasharray="2 5") if match else {"marker-end": "url(#tip)"}
        if both:
            style["marker-start"] = "url(#tip)"
        element(self.edges, "path", d=route_path((start, *via, end)), fill="none", stroke=QUIET if match else INK,
                stroke_width=2, stroke_linejoin="round", stroke_linecap="round", **style)

    def fork(self, start, split, straight_end, *branches):
        """Branches start along the same stem, then peel away at split toward each end."""
        dx, dy = straight_end[0]-start[0], straight_end[1]-start[1]
        sx, sy = split[0]-start[0], split[1]-start[1]
        if dx*sy != dy*sx or not 0 < dx*sx + dy*sy < dx*dx + dy*dy:
            raise ValueError("put the split inside the straight route")
        self.link(start, straight_end)
        for branch in branches:
            if not branch or dx*(branch[0][1]-split[1]) == dy*(branch[0][0]-split[0]):
                raise ValueError("the branch needs a first point off the shared stem")
            self.link(start, branch[-1], via=(split, *branch[:-1]))

    def footer(self, text):
        element(self.back, "path", d=f"M24 {self.height-42}h{self.width-48}", stroke="#dfdbe4")
        self.text(24, self.height-17, text, 14, color=QUIET)

    def write(self, path):
        ET.indent(self.root)
        Path(path).write_text(ET.tostring(self.root, encoding="unicode") + "\n", encoding="utf-8")
