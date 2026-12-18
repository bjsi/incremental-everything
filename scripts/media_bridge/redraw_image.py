#!/usr/bin/env python3
"""Redraw a line figure (a diagram, a graph, vectors, flow lines) as a clean SVG with Claude, and check it
against the original.

Claude reads images but does not make them, so this is not an upscale: the figure is drawn again as code. It runs
`claude -p` (the Claude plan's login, never the API key) with no tools at all: the images go in with the question,
the SVG comes back as text. The rounds share one conversation:

  1. Claude gets the figure, the figure under a coordinate grid, and its colours, and answers with an SVG in the
     original's pixel coordinates.
  2. This script finishes the SVG: what is not plain drawing is dropped (no scripts, links or embedded images); every
     line or curve marked `data-snap` is moved onto the ink of the original; every `data-arrow` gets its head. A line
     drawn in pieces (heads along it) is joined into one path first; a snapped curve is smoothed (a spline whose knots
     follow its bends), so that the ink's wobbles and the pieces' joints leave no bumps or corners.
  3. The SVG is rendered (Chrome headless) and compared with the original by upscale_image.py's check. Claude sees the
     render, the difference overlay and the changed regions, and answers OK or with a corrected SVG.

  redraw_image.py redraw <image> [--out DIR] [--extra "…"] [--context "caption, what it shows"] [--rounds 3]
      --extra: what the user wants otherwise ("draw the streamline AB in red"); the rest stays as printed.
      Prints a JSON report: svg, render (PNG), drawing (Claude's own code), check, rounds, seconds, usd_api (what the API would have cost).
  redraw_image.py finish <image> <raw.svg> [--out DIR]
      Steps 2-3 alone, on an SVG that is already there (no AI).
  redraw_image.py archive <image> <redraw.svg> [--drawing <Claude's code>] [--side …] [--subject …] [--rem …] [--source …]
      A redraw that was kept, with the code that builds it (drawing.svg + draw.py), into the folder "Claude Diagrams"
      of iCloud Drive (CLAUDE_DIAGRAMS_DIR), when there is one.

Needs the Claude Code CLI, signed in, plus Pillow, numpy and scipy; Google Chrome (or another Chromium) for the
render. Nothing is written to RemNote or to any index here: the caller keeps the result after a person accepts it.
"""
import argparse
import base64
import io
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))        # the helper runs this file under python -I
from upscale_image import compare  # noqa: E402

MODEL = os.environ.get("REDRAW_MODEL", "opus")
EFFORT = os.environ.get("REDRAW_EFFORT", "medium")
ROUNDS = 3                      # the drawing and up to two corrections
TURN_TIMEOUT, TOTAL_TIMEOUT = 600, 1200
VIEW_SIDE = 1600                # the longest side of the pictures Claude gets
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)

SYSTEM = """You redraw figures of technical books as SVG code. You are exact: the redraw shows the same content as the \
original, nothing more and nothing less, at the same places. You answer with the SVG itself in one ```svg block, or with \
the one line you are asked for, and no commentary."""

ASK = """Redraw this figure as an SVG: a faithful, clean copy of a scanned figure of a book.

Image 1 is the figure (it may be enlarged). Image 2 is the same figure under a grid whose numbers are the coordinates to \
use: the original's pixels, x to the right, y down. The SVG has viewBox="0 0 {w} {h}" and the background is a full-size \
rect of the background colour.

Colours measured in the figure, most common first: {palette}.
{context}
Faithful means:
- Every line, curve, arrow, shape, hatch, label, number and symbol of the original, at its place, with its colour, its \
thickness, its dash pattern and its direction. Count them: the same number of lines, arrows, ticks and labels.
- Labels as they are printed, in the same language and spelling, errors included. Never translate, complete or correct.
- Nothing added: no title, no legend, no explanation, no improvement. Leave out only the scan's dirt, blur and JPEG noise, \
and anything cut off that belongs to the page around the figure.
- What lies on top of what stays so (the order of the elements).

How to write it:
- Plain elements only: g, path, line, polyline, polygon, rect, circle, ellipse, text, tspan, and defs with linearGradient, \
radialGradient, clipPath or pattern when the figure needs them. No markers, no image, no style sheet, no script, no use. \
Colours and widths as attributes (stroke, fill, stroke-width).
- Coordinates are absolute; no transform on a line or a curve (a rotated text may have one).
- data-snap="1" on a line, or on a path that is ONE smooth open curve drawn with a stroke: give 6 to 15 points of it \
(M x,y L x,y L x,y …) within about 5 pixels of the printed line, in order, from one end to the other, and the program moves it onto \
the printed ink and smooths it. Use it for every curve and every long or slanted line. The ends must be right: they are kept. \
Where lines run close together give data-snap="4" (how far it may look, in pixels; "1" means the default). Do not use it on a curve with a corner: split that at the corner.
- data-arrow="end" (or "start", or "both") on a line or a path: the program draws the arrow head, its tip at that end of the \
line. data-head="length,width" is its size in pixels, measured in the figure; data-head-style="open" for a head of two \
strokes, "triangle" for a plain triangle, else it is barbed. Never draw a head yourself where this serves. A line with \
heads along it (a streamline): draw it as pieces one after the other, each ending at a head's tip with data-arrow="end", the \
next starting at that point; the program joins them into one smooth line and puts the heads back on it.
- Text: font-family="Helvetica Neue, Arial, sans-serif", or "Times New Roman, Times, serif" where the figure's letters have \
serifs; italic and bold as printed; font-size so that the letters have the printed height (a capital is about 0.72 of the \
font-size). x and y are the start of the baseline; text-anchor="middle" for a centred label. A subscript or superscript is a \
<tspan> with its own font-size and dy; bring dy back after it. Real characters (ψ, θ, ∞, ∇, ′), never LaTeX.
{extra}
If the figure is a photograph, a shaded drawing, a map or anything else that lines, shapes and text cannot give back \
faithfully, do not draw it: answer only NOT_REDRAWABLE: and the reason in a few words.

Otherwise answer with the complete SVG in one ```svg block."""

CHECK = """This is your SVG finished and rendered, compared with the original.

Image 1: original on the left, your redraw on the right. Image 2: the difference, under the same coordinate grid: grey = \
drawn in both, red = only in the original, blue = only in yours.{crops}

The check measured: {missing}% of the original's ink missing, {added}% added.{notes}
{extra}
Look at both images label by label and line by line: a wrong or missing letter, sign, subscript, arrow, dash or tick matters \
more than a pixel of position. Thin red or blue fringes along a letter or a line are only the font or the blur: leave them. A \
label you could not read in the original must not be guessed: copy its visible shape as the nearest character.

If nothing of that kind is wrong, answer only OK. Otherwise answer with your complete SVG, corrected, in one ```svg block: \
your own source, with its data-snap and data-arrow attributes, not the finished file."""


# What the user wants otherwise ("draw the streamline AB in red"): told with the figure, and again at every round of
# corrections, or the comparison with the original would talk Claude out of it.
WISH = """
The user asks for this, in this redraw:
<request>
{wish}
</request>
Where it differs from the rules above, the request wins; everything it does not speak of stays as faithful as they say. A line \
you draw in another colour than the printed one keeps its place: give it data-ink="#rrggbb", the colour the line has in the \
original, beside its data-snap, so that the program still finds the printed ink under it.
"""
WISH_AGAIN = """
The user asked for this, so a difference it accounts for is meant: do not undo it, and see that it is done, and done only where \
it was asked.
<request>
{wish}
</request>
"""


class RedrawError(Exception):
    """What went wrong, in words for the person who asked."""


# ---------------------------------------------------------------- claude
def claude_bin() -> str:
    path = os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin",
                            str(Path.home() / ".local/bin"), str(Path.home() / ".claude/local")])
    exe = shutil.which("claude", path=path)          # launchd gives the helper a short PATH
    if not exe:
        raise RedrawError("the Claude Code CLI was not found (install it and sign in: claude)")
    return exe


class Talk:
    """One `claude -p` conversation: the plan's login, no tools, no settings of the user or the project, not saved."""

    def __init__(self, folder: Path, model: str, effort: str):
        exe = claude_bin()
        env = {k: v for k, v in os.environ.items() if k not in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")}
        env["PATH"] = os.pathsep.join([str(Path(exe).parent), env.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin"])
        self.err = open(folder / "claude.err", "w+")
        self.p = subprocess.Popen(
            [exe, "-p", "--model", model, "--effort", effort, "--input-format", "stream-json", "--output-format", "stream-json",
             "--verbose", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
             "--setting-sources", "", "--system-prompt", SYSTEM],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.err, text=True, env=env, cwd=str(folder))
        self.lines: queue.Queue = queue.Queue()
        self.usd = 0.0
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.p.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def ask(self, pictures: list[Image.Image], text: str, timeout: float) -> str:
        content = []
        for im in pictures:
            buf = io.BytesIO()
            im.convert("RGB").save(buf, "PNG")
            content.append({"type": "image", "source": {"type": "base64", "media_type": "image/png",
                                                         "data": base64.b64encode(buf.getvalue()).decode()}})
        content.append({"type": "text", "text": text})
        try:
            self.p.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": content}}) + "\n")
            self.p.stdin.flush()
        except (BrokenPipeError, ValueError):
            raise RedrawError("claude -p ended: " + self._stderr())
        until = time.time() + timeout
        while True:
            try:
                line = self.lines.get(timeout=max(0.1, until - time.time()))
            except queue.Empty:
                raise RedrawError(f"Claude took more than {round(timeout / 60)} minutes")
            if line is None:
                raise RedrawError("claude -p ended: " + self._stderr())
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get("type") == "result":
                self.usd = max(self.usd, e.get("total_cost_usd") or 0)          # the conversation's total so far
                if e.get("is_error"):
                    raise RedrawError("Claude refused: " + str(e.get("result") or e.get("subtype") or "no reason given")[-300:])
                return e.get("result") or ""

    def _stderr(self) -> str:
        self.err.flush()
        self.err.seek(0)
        return self.err.read()[-400:].strip() or "no message"

    def close(self):
        try:
            self.p.stdin.close()
            self.p.wait(10)
        except Exception:  # noqa: BLE001
            self.p.kill()
        self.err.close()


# ---------------------------------------------------------------- pictures for Claude
def flat(path: Path) -> Image.Image:
    im = Image.open(path)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, "white")
        im = Image.alpha_composite(bg, im)
    return im.convert("RGB")


def fit(im: Image.Image, side: int = VIEW_SIDE, most: float = 4.0) -> Image.Image:
    k = min(side / max(im.size), most)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS) if abs(k - 1) > 0.01 else im


def gridded(im: Image.Image, w: int, h: int) -> Image.Image:
    """The picture under a grid labelled in the original's pixels (w × h), with a margin for the numbers."""
    k = im.width / w
    step = next(s for s in (10, 20, 25, 50, 100, 200, 250, 500, 1000) if s * k >= 55 or s == 1000)
    m = 46
    out = Image.new("RGB", (im.width + m, im.height + m), "white")
    out.paste(im, (m, m))
    lay = Image.new("RGBA", out.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    font = ImageFont.load_default(15)
    for v in range(0, w + 1, step):
        x = m + v * k
        d.line([(x, m - 6), (x, out.height)], fill=(255, 0, 160, 95), width=1)
        d.text((x, m - 9), str(v), fill=(190, 0, 120, 255), font=font, anchor="mb")
    for v in range(0, h + 1, step):
        y = m + v * k
        d.line([(m - 6, y), (out.width, y)], fill=(255, 0, 160, 95), width=1)
        d.text((m - 9, y), str(v), fill=(190, 0, 120, 255), font=font, anchor="rm")
    return Image.alpha_composite(out.convert("RGBA"), lay).convert("RGB")


def palette(im: Image.Image, n: int = 8) -> str:
    small = im.copy()
    small.thumbnail((700, 700))
    q = small.quantize(24, method=Image.Quantize.MEDIANCUT)
    pal, total = q.getpalette(), small.width * small.height
    out: list[tuple[int, tuple]] = []
    for count, i in sorted(q.getcolors(), reverse=True):
        c = tuple(pal[i * 3:i * 3 + 3])
        if count < total * 0.0006 or any(sum((a - b) ** 2 for a, b in zip(c, o)) < 1200 for _, o in out):
            continue
        out.append((count, c))
    return ", ".join(f"#{c[0]:02x}{c[1]:02x}{c[2]:02x} ({100 * k / total:.1f}%)" for k, c in out[:n])


# ---------------------------------------------------------------- the SVG: only plain drawing
TAGS = {"svg", "g", "defs", "path", "line", "polyline", "polygon", "rect", "circle", "ellipse", "text", "tspan", "title", "desc",
        "linearGradient", "radialGradient", "stop", "clipPath", "pattern"}


def local(tag) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def take_svg(answer: str) -> str | None:
    m = re.search(r"<svg\b.*</svg>", answer, re.S)
    return m.group(0) if m else None


def clean(text: str, w: int, h: int) -> ET.Element:
    """The SVG as a tree with nothing in it but drawing: the AI's answer is never trusted as a file."""
    if re.search(r"<!(?:DOCTYPE|ENTITY)", text, re.I):
        raise RedrawError("the SVG declares entities")
    try:
        root = ET.fromstring(text if "xmlns=" in text[:600] else text.replace("<svg", f'<svg xmlns="{SVG}"', 1))
    except ET.ParseError as e:
        raise RedrawError(f"the SVG does not parse: {e}")
    if local(root.tag) != "svg":
        raise RedrawError("the answer is not an SVG")

    def walk(node):
        node.tag = f"{{{SVG}}}{local(node.tag)}"
        for k in list(node.attrib):
            name, v = local(k), node.attrib[k]
            outside = re.search(r"url\(\s*['\"]?(?!#)|@import|javascript:|expression\(|https?:|data:", v, re.I)
            if "}" in k or name.lower().startswith("on") or name.lower().endswith("href") or outside:
                del node.attrib[k]
        for child in list(node):
            if local(child.tag) not in TAGS:
                tail = child.tail
                i = list(node).index(child)
                node.remove(child)
                if tail and tail.strip():               # words after a dropped tag stay
                    if i:
                        node[i - 1].tail = (node[i - 1].tail or "") + tail
                    else:
                        node.text = (node.text or "") + tail
            else:
                walk(child)
    walk(root)
    for k in ("x", "y", "style", "class"):
        root.attrib.pop(k, None)
    root.set("viewBox", f"0 0 {w} {h}")
    root.set("width", str(w))
    root.set("height", str(h))
    return root


def prop(node, name: str, above: dict) -> str | None:
    m = re.search(rf"(?:^|;)\s*{name}\s*:\s*([^;]+)", node.get("style") or "")
    return (m.group(1).strip() if m else node.get(name)) or above.get(name)


def rgb(colour: str | None):
    try:
        return np.array(ImageColor.getrgb(colour)[:3], float) if colour and colour != "none" else None
    except ValueError:
        return None


def num(v, default: float = 0.0) -> float:
    m = re.match(r"\s*([-+]?[\d.]+(?:e[-+]?\d+)?)", str(v or ""), re.I)
    return float(m.group(1)) if m else default


# ---------------------------------------------------------------- geometry
def path_points(d: str) -> np.ndarray | None:
    """One open subpath as points, curves sampled. None: more than one subpath, closed, or with arcs."""
    toks = re.findall(r"[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", d or "")
    pts: list[np.ndarray] = []
    i, cmd, cur, ctrl = 0, "", np.zeros(2), None
    size = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2}

    def bez(*p):
        t = np.linspace(0, 1, 17)[1:, None]
        if len(p) == 4:
            return (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t ** 2 * p[2] + t ** 3 * p[3]
        return (1 - t) ** 2 * p[0] + 2 * (1 - t) * t * p[1] + t ** 2 * p[2]
    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]
            i += 1
        up = cmd.upper()
        if up not in size or (up == "M" and pts):
            return None
        n = size[up]
        if i + n > len(toks) or any(t.isalpha() for t in toks[i:i + n]):
            return None
        a = np.array([float(t) for t in toks[i:i + n]])
        i += n
        rel = cmd.islower()
        if up == "H":
            p = np.array([a[0] + (cur[0] if rel else 0), cur[1]])
            pts.append(p); cur, ctrl = p, None
            continue
        if up == "V":
            p = np.array([cur[0], a[0] + (cur[1] if rel else 0)])
            pts.append(p); cur, ctrl = p, None
            continue
        q = a.reshape(-1, 2) + (cur if rel else 0)
        if up in "ML":
            pts.append(q[0]); ctrl = None
            if up == "M":
                cmd = "l" if rel else "L"
        elif up in "CS":
            c1, c2, e = (q if up == "C" else (cur if ctrl is None else 2 * cur - ctrl, *q))
            pts.extend(bez(cur, c1, c2, e)); ctrl = c2
        else:
            c, e = (q if up == "Q" else (cur if ctrl is None else 2 * cur - ctrl, q[0]))
            pts.extend(bez(cur, c, e)); ctrl = c
        cur = pts[-1]
    if len(pts) < 2:
        return None
    out = [pts[0]]
    for p in pts[1:]:
        if np.hypot(*(p - out[-1])) > 1e-6:
            out.append(p)
    return np.array(out) if len(out) > 1 else None


def along(p: np.ndarray, step: float) -> np.ndarray:
    """The points again, evenly spaced."""
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2, int(round(s[-1] / step)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]


def normals(p: np.ndarray) -> np.ndarray:
    t = np.gradient(p, axis=0)
    t /= np.maximum(np.hypot(*t.T), 1e-9)[:, None]
    return np.c_[-t[:, 1], t[:, 0]]


def tight(p: np.ndarray, width: float) -> np.ndarray:
    """Where the curve bends within a few of its own widths (a narrow crest): its two sides run into one blot there, and
    across the line means nothing, so the point as it was read is better than any measure."""
    turn = np.hypot(*np.gradient(normals(p), axis=0).T) / np.maximum(np.hypot(*np.gradient(p, axis=0).T), 1e-9)
    return turn * 2 * max(width, 2.0) > 1


def ink_offsets(img: np.ndarray, p: np.ndarray, colour: np.ndarray, width: float, reach: float, near: np.ndarray) -> np.ndarray:
    """For each point, how far along its normal the centre of a line of this colour lies (nan: none found there).
    Of several lines in reach, the one nearest to `near`."""
    from scipy.ndimage import map_coordinates
    n = normals(p)
    o = np.arange(-reach, reach + 0.01, 0.5)
    # the SVG counts from a pixel's edge, the array from its centre: half a pixel apart
    xs, ys = p[:, :1] + n[:, :1] * o - 0.5, p[:, 1:] + n[:, 1:] * o - 0.5
    px = np.stack([map_coordinates(img[..., c], [ys, xs], order=1, mode="nearest") for c in range(3)], -1)
    bg = np.median(px, axis=1, keepdims=True)
    axis = colour - bg
    length = np.maximum(np.sqrt((axis ** 2).sum(-1)), 1e-6)
    diff = px - bg
    proj = (diff * axis).sum(-1) / length ** 2
    off = np.sqrt(np.maximum((diff ** 2).sum(-1) - (proj * length) ** 2, 0)) / length
    ink = np.clip(proj, 0, 1) * np.clip(1 - off / 0.7, 0, 1) * (proj < 1.6)
    found = np.full(len(p), np.nan)
    for i in range(len(p)):
        if length[i] < 35:                      # the line's colour is the background's here
            continue
        on = ink[i] > 0.35
        if not on.any():
            continue
        edges = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
        best = None
        for a, b in edges.reshape(-1, 2):
            if a == 0 or b == len(o) or (b - a) * 0.5 > 2 * width + 4:      # cut by the window, or not a line across
                continue
            c = (ink[i, a:b] * o[a:b]).sum() / ink[i, a:b].sum()
            if best is None or abs(c - near[i]) < abs(best - near[i]):
                best = c
        if best is not None:
            found[i] = best
    return found


def settle(d: np.ndarray, keep: float = 1.5) -> np.ndarray:
    """The offsets without the jumps (a crossing line, a letter): nan where one leaves its neighbours' median."""
    from scipy.ndimage import median_filter
    ok = ~np.isnan(d)
    if ok.sum() < 5:
        return d
    i = np.arange(len(d))
    full = np.interp(i, i[ok], d[ok])
    out = d.copy()
    out[np.abs(full - median_filter(full, 15, mode="nearest")) > keep] = np.nan
    return out


NOISE = 0.5                      # px: how much a scan's line wobbles about the line it prints


def snap(img: np.ndarray, p: np.ndarray, colour, width: float, reach: float, straight: bool):
    """The rough points moved onto the printed line. Returns (points or spline, share of it found)."""
    from scipy.interpolate import splev, splprep
    if not straight and len(p) > 3:             # through the points as a curve: across a zigzag, the way to look jumps at a crest
        step = np.r_[0, np.cumsum(np.sqrt(np.hypot(*np.diff(p, axis=0).T)))]
        smooth = np.array(splev(np.linspace(0, step[-1], 40 * len(p)), splprep(p.T, u=step, s=0, k=3)[0])).T
        q = along(smooth, 3.0)
    else:
        q = along(p, 3.0)
    if len(q) < 6:
        return None, 0.0
    i = np.arange(len(q))
    d = settle(ink_offsets(img, q, colour, width, reach, np.zeros(len(q))), 3.0)
    ok = ~np.isnan(d)
    if ok.mean() < 0.35:
        return None, float(ok.mean())
    if straight:
        for _ in range(3):
            a, b = np.polyfit(i[ok], d[ok], 1)
            close = ~np.isnan(d) & (np.abs(d - (a * i + b)) < 1.2)
            if close.sum() < 5:
                return None, float(close.mean())
            ok = close
        n = normals(q)
        return np.array([q[0] + n[0] * b, q[-1] + n[-1] * (a * i[-1] + b)]), float(ok.mean())
    tck = None
    for look in range(2):                       # the second look starts from where the first one led
        if look:
            q = along(np.array(splev(np.linspace(0, 1, 4 * len(q)), tck)).T, 3.0)
            i = np.arange(len(q))
            d = settle(ink_offsets(img, q, colour, width, min(reach, 2 * width + 4), np.zeros(len(q))), 1.5)
            ok = ~np.isnan(d)
            if ok.mean() < 0.35:
                return None, float(ok.mean())
        held = tight(q, width)
        d[held] = 0.0
        known = ok | held
        weight = np.where(held, 2.0, np.where(ok, 1.0, 0.1))
        weight[[0, -1]] = 3.0
        q = q + normals(q) * np.interp(i, i[known], d[known])[:, None]
        try:
            tck, _ = splprep(q.T, w=weight / NOISE, s=len(q), k=3)
        except Exception:  # noqa: BLE001
            return None, float(ok.mean())
    return tck, float(ok.mean())


def beziers(tck, t0: float, t1: float, total: float) -> str:
    """The spline from t0 to t1 as a smooth path of cubic Béziers."""
    from scipy.interpolate import splev
    n = int(np.clip(round(total / 14), 4, 600))             # close enough together to keep a narrow crest
    t = np.linspace(t0, t1, n + 1)
    p, v = np.array(splev(t, tck)).T, np.array(splev(t, tck, der=1)).T
    k = (t1 - t0) / n / 3
    out = [f"M{p[0][0]:.1f},{p[0][1]:.1f}"]
    for a in range(n):
        c1, c2, e = p[a] + v[a] * k, p[a + 1] - v[a + 1] * k, p[a + 1]
        out.append(f"C{c1[0]:.1f},{c1[1]:.1f} {c2[0]:.1f},{c2[1]:.1f} {e[0]:.1f},{e[1]:.1f}")
    return " ".join(out)


def head(tip: np.ndarray, way: np.ndarray, size: tuple[float, float], style: str, colour: str, width: float) -> ET.Element:
    length, wide = size
    side = np.array([-way[1], way[0]]) * wide / 2
    back = tip - way * length
    pt = lambda *ps: " ".join(f"{x:.1f},{y:.1f}" for x, y in ps)        # noqa: E731
    if style == "open":
        return ET.Element(f"{{{SVG}}}polyline", {"points": pt(back + side, tip, back - side), "fill": "none", "stroke": colour,
                                                 "stroke-width": f"{width:g}", "stroke-linejoin": "miter"})
    ps = (tip, back + side, back - side) if style == "triangle" else (tip, back + side, tip - way * length * 0.75, back - side)
    return ET.Element(f"{{{SVG}}}polygon", {"points": pt(*ps), "fill": colour, "stroke": "none"})


JOIN_GAP = 3.0                   # px: a piece that starts this close to where the one before it ends goes on the same line
JOIN_TURN = 40.0                 # degrees: more than this at the meeting point is a corner meant, kept
KNOT = 0.05                      # of the figure's longer side: how far apart the smoothing spline's knots are at most
KNOT_MIN = 20.0                  # px: the most knots apart may be no less than this, in a small figure
KNOT_LEAST = 8.0                 # px: the least, at the tightest bend
BEND = 0.6                       # of the radius of a bend: how far apart the knots are there
STYLE_KEYS = ("stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "opacity", "stroke-opacity", "data-ink")


def piece_points(node) -> np.ndarray | None:
    tag = local(node.tag)
    if tag == "line":
        return np.array([[num(node.get("x1")), num(node.get("y1"))], [num(node.get("x2")), num(node.get("y2"))]])
    if tag == "path":
        return path_points(node.get("d") or "")
    return None


def join_pieces(root: ET.Element) -> int:
    """A line drawn in pieces (to put arrow heads along it: each piece ends at a head's tip) becomes one path again, before
    it is snapped: snapped piece by piece it had a corner at every head, and each piece's spline its own bumps. The heads
    along it are kept in data-arrows-along ("x,y,length,width,style;…"), drawn on the smooth line by finish(). Pieces
    that meet at a corner (a turn of more than JOIN_TURN degrees) stay apart: that corner is meant. Returns how many
    pieces were joined into another."""
    joined = 0

    def way(p, end):
        q = p[::-1] if end else p
        for k in range(1, len(q)):
            d = q[0] - q[k] if end else q[k] - q[0]
            if np.hypot(*d) > 2:
                return d / np.hypot(*d)
        return None

    def open_piece(n):
        return (local(n.tag) in ("line", "path") and (n.get("data-snap") or n.get("data-arrow")) and not n.get("transform")
                and len(n) == 0)

    for parent in list(root.iter()):
        kids = list(parent)
        i = 0
        while i < len(kids):
            node = kids[i]
            p = piece_points(node) if open_piece(node) else None
            if p is None:
                i += 1
                continue
            chain, pts = [node], [p]
            j = i + 1
            while j < len(kids):
                nx = kids[j]
                q = piece_points(nx) if open_piece(nx) else None
                last = chain[-1]
                if (q is None or np.hypot(*(q[0] - pts[-1][-1])) > JOIN_GAP or nx.get("data-arrow") in ("start", "both")
                        or last.get("data-arrow") in ("start", "both") and len(chain) > 1
                        or any(nx.get(k) != node.get(k) for k in STYLE_KEYS)):
                    break
                a, b = way(pts[-1], True), way(q, False)
                if a is None or b is None or np.degrees(np.arccos(np.clip(a @ b, -1, 1))) > JOIN_TURN:
                    break
                chain.append(nx)
                pts.append(q)
                j += 1
            if len(chain) == 1:
                i += 1
                continue
            along = []
            for nd, q in zip(chain[:-1], pts[:-1]):
                if nd.get("data-arrow") in ("end", "both"):
                    along.append(f"{q[-1][0]:.2f},{q[-1][1]:.2f},{nd.get('data-head', '')},{nd.get('data-head-style', 'barbed')}")
            p = np.vstack([pts[0]] + [q[1:] for q in pts[1:]])
            ns = node.tag[:node.tag.index("}") + 1] if node.tag.startswith("{") else ""
            new = ET.Element(ns + "path", {k: v for k, v in node.attrib.items()
                                        if k not in ("x1", "y1", "x2", "y2", "d", "data-arrow", "data-head", "data-head-style", "data-snap")})
            new.set("d", "M" + " L".join(f"{x:.2f},{y:.2f}" for x, y in p))
            new.set("fill", "none")
            snaps = [num(nd.get("data-snap")) for nd in chain if nd.get("data-snap")]
            if snaps:
                new.set("data-snap", f"{max(snaps):g}")
            ends = {"start" for _ in [0] if chain[0].get("data-arrow") in ("start", "both")} | \
                   {"end" for _ in [0] if chain[-1].get("data-arrow") in ("end", "both")}
            if ends:
                new.set("data-arrow", "both" if len(ends) == 2 else ends.pop())
                for k in ("data-head", "data-head-style"):
                    src = chain[-1] if chain[-1].get("data-arrow") else chain[0]
                    if src.get(k):
                        new.set(k, src.get(k))
            if along:
                new.set("data-arrows-along", ";".join(along))
            new.tail = chain[-1].tail
            spot = kids.index(node)
            for nd in chain:
                parent.remove(nd)
            parent.insert(spot, new)
            joined += len(chain) - 1
            kids = list(parent)
            i = spot + 1
    return joined


def smoothed(tck, knot: float, width: float):
    """The snapped spline again, as a least-squares spline whose knots follow the line's bends: `knot` pixels apart where
    it runs nearly straight, closer where it bends tightly (a fraction of the radius there). The snap follows the ink's
    every wobble (a crossing line, a letter, the scan): with few knots on the gentle stretches the bumps go, with more at
    a narrow crest the crest stays. The ends stay where they were."""
    from scipy.interpolate import make_lsq_spline, splev
    q = np.array(splev(np.linspace(0, 1, 4000), tck)).T
    q = along(q, 1.0)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    if len(q) < 12 or s[-1] < 3 * knot:
        return tck
    u = s / s[-1]
    w = np.ones(len(u))
    w[:3] = w[-3:] = 50.0

    def fit(inner):
        t = np.r_[[0.0] * 4, inner, [1.0] * 4]
        return make_lsq_spline(u, q, t, k=3, w=w)

    try:
        spl = fit(np.linspace(0, 1, max(2, int(s[-1] / knot) + 1))[1:-1])
        for _ in range(3):                  # each pass sees the bends a little sharper
            d1, d2 = spl(u, 1), spl(u, 2)
            bend = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / np.maximum(np.hypot(*d1.T), 1e-9) ** 3      # 1/radius, px
            gap = np.clip(BEND / np.maximum(bend, 1e-9), KNOT_LEAST, knot)
            reach = np.r_[0, np.cumsum(np.diff(s) / ((gap[1:] + gap[:-1]) / 2))]      # how many knots up to here
            n = int(reach[-1])
            if n < 1:
                break
            inner = np.interp(np.arange(1, n + 1) * reach[-1] / (n + 1), reach, u)
            spl = fit(inner)
    except Exception:  # noqa: BLE001
        return tck
    return [spl.t, [spl.c[:, 0], spl.c[:, 1]], 3]


def finish(root: ET.Element, img: np.ndarray) -> list[str]:
    """data-snap and data-arrow carried out, in place. Returns what could not be done, for the next round."""
    from scipy.interpolate import splev
    notes: list[str] = []
    join_pieces(root)
    knot = max(KNOT_MIN, KNOT * max(img.shape[:2]))

    def where(p) -> str:
        return f"({p[0][0]:.0f},{p[0][1]:.0f})–({p[-1][0]:.0f},{p[-1][1]:.0f})"

    def one(node, parent, above, moved):
        tag = local(node.tag)
        want, arrow = node.attrib.pop("data-snap", None), node.attrib.pop("data-arrow", None)
        size = node.attrib.pop("data-head", None)
        style = node.attrib.pop("data-head-style", "barbed")
        printed = rgb(node.attrib.pop("data-ink", None))          # drawn in another colour than the printed line's, as the user asked
        along_at = node.attrib.pop("data-arrows-along", None)     # heads along a line join_pieces made of pieces
        if not (want or arrow or along_at) or tag not in ("line", "path", "polyline"):
            return
        if tag == "line":
            p = np.array([[num(node.get("x1")), num(node.get("y1"))], [num(node.get("x2")), num(node.get("y2"))]])
        elif tag == "polyline":
            v = [float(x) for x in re.findall(r"[-+]?[\d.]+", node.get("points") or "")]
            p = np.array(v[:len(v) // 2 * 2]).reshape(-1, 2)
        else:
            p = path_points(node.get("d") or "")
        if p is None or len(p) < 2 or np.hypot(*np.diff(p, axis=0).T).sum() < 1:
            notes.append(f"a {tag} marked data-snap or data-arrow is not one open line: left as you wrote it")
            return
        ink, width = prop(node, "stroke", above), num(prop(node, "stroke-width", above), 1.0)
        colour = rgb(ink)
        curve = None
        if want and not moved and colour is not None:
            reach = num(want, 1)
            reach = reach if reach > 1.5 else max(7.0, 0.011 * min(img.shape[:2]))
            got, share = snap(img, p, colour if printed is None else printed, width, reach + width / 2, len(p) == 2)
            if got is None and len(p) > 2 and reach < 2 * max(7.0, 0.011 * min(img.shape[:2])):     # drawn a little farther off
                got, share = snap(img, p, colour if printed is None else printed, width, 2 * reach + width / 2, False)
            if got is None:
                notes.append(f"the line {where(p)} in {ink} found no printed line of that colour under it (only {share:.0%} of it): "
                             "its points or its colour are off")
            elif len(p) == 2:
                p = got
            else:
                curve = smoothed(got, knot, width)
                p = np.array(splev(np.linspace(0, 1, 200), curve)).T
        if along_at:
            line = np.array(splev(np.linspace(0, 1, 2000), curve)).T if curve is not None else along(p, 1.0)
            s = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
            spot = list(parent).index(node)
            for spec in along_at.split(";"):
                part = spec.split(",")
                if len(part) < 3:
                    continue
                v = [float(x) for x in part[2:-1] if x.strip()]
                length, wide = (v + v)[:2] if v else (6 * width + 6, 4 * width + 4)
                k = int(np.argmin(np.hypot(*(line - np.array([float(part[0]), float(part[1])])).T)))
                back = line[int(np.searchsorted(s, max(0.0, s[k] - length)))]
                way = line[k] - back
                if np.hypot(*way) < 1e-6:
                    continue
                parent.insert(spot + 1, head(line[k], way / np.hypot(*way), (length, wide), part[-1].strip() or "barbed", ink or "#000", width))
        ends = {"end": ("end",), "start": ("start",), "both": ("start", "end")}.get(arrow or "", ())
        if ends:
            v = [float(x) for x in re.findall(r"[\d.]+", size or "")]
            length, wide = (v + v)[:2] if v else (6 * width + 6, 4 * width + 4)
            s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
            at = lambda x: np.array([np.interp(x, s, p[:, 0]), np.interp(x, s, p[:, 1])])      # noqa: E731
            length = min(length, s[-1])
            lo, hi, heads = 0.0, s[-1], []
            for e in ends:
                tip = p[-1] if e == "end" else p[0]
                way = tip - at(s[-1] - length if e == "end" else length)
                way = way / max(np.hypot(*way), 1e-9)
                heads.append(head(tip, way, (length, wide), style, ink or "#000", width))
                cut = 0 if style == "open" else length * 0.7        # the line stops inside the head, its tip stays sharp
                if e == "end":
                    hi -= cut
                else:
                    lo += cut
            if hi - lo > 0.5:
                if curve is not None:
                    t = np.linspace(0, 1, 200)
                    node.set("d", beziers(curve, np.interp(lo, s, t), np.interp(hi, s, t), hi - lo))
                    curve = None
                    p = None
                else:
                    inside = (s > lo) & (s < hi)
                    p = np.vstack([at(lo), p[inside], at(hi)])
            spot = list(parent).index(node)
            tail, node.tail = node.tail, None
            for k, e in enumerate(heads):
                parent.insert(spot + 1 + k, e)
            heads[-1].tail = tail
            if hi - lo <= 0.5:
                parent.remove(node)
                return
        if curve is not None:
            node.set("d", beziers(curve, 0, 1, float(np.hypot(*np.diff(p, axis=0).T).sum())))
        elif p is not None and (ends or (want and len(p) == 2)):
            if tag == "line":
                for k, v in zip(("x1", "y1", "x2", "y2"), p.ravel()):
                    node.set(k, f"{v:.1f}")
            elif tag == "polyline":
                node.set("points", " ".join(f"{x:.1f},{y:.1f}" for x, y in p))
            else:
                node.set("d", "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in p))

    def walk(node, above, moved):
        here = {k: v for k in ("stroke", "stroke-width") if (v := prop(node, k, above))}
        moved = moved or bool(node.get("transform"))
        for child in list(node):
            if len(child) and local(child.tag) != "text":
                walk(child, here, moved)
            else:
                one(child, node, here, moved or bool(child.get("transform")))
    walk(root, {}, False)
    return notes


# ---------------------------------------------------------------- render
BROWSERS = ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "google-chrome", "chromium", "chromium-browser")


def render(svg: Path, png: Path, w: int, h: int) -> None:
    """The SVG as the browsers show it: a headless window of its own, with a profile of its own, gone afterwards."""
    exe = next((b for b in BROWSERS if os.access(b, os.X_OK) or shutil.which(b)), None)
    if not exe:
        raise RedrawError("no Chrome or other Chromium browser to render the SVG with")
    with tempfile.TemporaryDirectory(prefix="redraw-", ignore_cleanup_errors=True) as tmp:
        page = Path(tmp) / "p.html"
        shutil.copyfile(svg, Path(tmp) / "f.svg")
        page.write_text(f'<body style="margin:0;background:#fff"><img src="f.svg" style="display:block;width:{w}px;height:{h}px">')
        shot = Path(tmp) / "s.png"
        p = subprocess.Popen([exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                              "--disable-extensions", "--disable-background-networking", "--hide-scrollbars",
                              "--force-device-scale-factor=1", f"--user-data-dir={tmp}/profile",
                              f"--window-size={w},{h}", f"--screenshot={shot}", page.as_uri()],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            p.wait(60)
        except subprocess.TimeoutExpired:           # it has been seen to write the picture and not leave
            p.kill()
            p.wait()
        if not shot.exists():
            raise RedrawError("the browser did not render the SVG")
        Image.open(shot).convert("RGB").crop((0, 0, w, h)).save(png)


# ---------------------------------------------------------------- the rounds
def try_svg(answer: str, orig: Path, img: np.ndarray, out: Path, n: int) -> dict:
    raw = take_svg(answer)
    if not raw:
        raise RedrawError("no SVG in the answer: " + answer.strip()[:200])
    h, w = img.shape[:2]
    root = clean(raw, w, h)
    notes = finish(root, img)
    (out / f"round{n}-raw.svg").write_text(raw, encoding="utf-8")
    svg = out / f"{orig.stem}-redrawn-{n}.svg"
    svg.write_text(ET.tostring(root, encoding="unicode"), encoding="utf-8")
    k = min(4.0, max(1.0, min(2.0 if max(w, h) > 800 else 1600 / max(w, h), 3000 / max(w, h))))
    png = svg.with_suffix(".png")
    render(svg, png, round(w * k), round(h * k))
    check = compare(orig, png, out)
    blob = max([b["px"] for b in check["missing_blobs"] + check["added_blobs"]] or [0])
    return {"svg": str(svg), "render": str(png), "raw": str(out / f"round{n}-raw.svg"), "check": check, "notes": notes, "round": n,
            "score": round(check["missing_pct"] + check["added_pct"] + blob / 200, 2)}


def redraw(src: Path, out: Path, extra: str = "", context: str = "", rounds: int = ROUNDS, model: str = MODEL,
           effort: str = EFFORT) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    res: dict = {"model": model, "effort": effort, "rounds": 0}
    if src.suffix.lower() == ".svg":
        return {**res, "error": "this image is an SVG already"}
    im = flat(src)
    w, h = im.size
    orig = out / f"{src.stem}.flat.png"
    im.save(orig)
    img = np.asarray(im).astype(float)
    view = fit(im)
    talk, best = None, None
    left = lambda: max(30.0, min(TURN_TIMEOUT, TOTAL_TIMEOUT - (time.time() - t0)))        # noqa: E731
    try:
        talk = Talk(out, model, effort)
        answer = talk.ask([view, gridded(view, w, h)], ASK.format(
            w=w, h=h, palette=palette(im),
            context=f"\nWhat the book says of the figure, only to help you read its labels (draw what the image shows, not this):\n<context>\n{context.strip()}\n</context>\n" if context.strip() else "",
            extra=WISH.format(wish=extra.strip()) if extra.strip() else ""), left())
        for n in range(1, rounds + 1):
            no = re.search(r"NOT_REDRAWABLE:?\s*(.*)", answer)
            if no and not take_svg(answer):
                if best is None:
                    res["not_redrawable"] = True
                    raise RedrawError("Claude says this figure cannot be redrawn faithfully: " + (no.group(1).strip()[:240] or "no reason given"))
                break
            if n > 1 and not take_svg(answer):
                res["said_ok"] = bool(re.match(r"\W*OK\b", answer.strip()))
                break
            res["rounds"] = n
            try:
                got = try_svg(answer, orig, img, out, n)
            except RedrawError as e:
                if n == rounds:
                    if best is None:
                        raise
                    break
                answer = talk.ask([], f"That did not work: {e}. Answer with the complete SVG in one ```svg block.", left())
                continue
            # a later round mended what the numbers do not see (a letter, a sign): it wins unless it is clearly worse
            if best is None or got["score"] <= best["score"] + 0.4:
                best = got
            if n == rounds or time.time() - t0 > TOTAL_TIMEOUT - 120:
                break
            c = got["check"]
            crops = [x for x in sorted(c["change_crops"], key=lambda x: -x["px"])[:6] if x["px"] >= 20]
            pics = [fit(Image.open(c["side_by_side"]), 2400, 1), gridded(fit(Image.open(c["diff_overlay"])), w, h)]
            pics += [fit(Image.open(x["crop"]), 700, 3) for x in crops]
            said = "" if not crops else " Then the regions that changed most, original left, yours right: " + "; ".join(
                f"image {k}: {x['kind']} ink at x {x['bbox_xywh'][0]}–{x['bbox_xywh'][0] + x['bbox_xywh'][2]}, "
                f"y {x['bbox_xywh'][1]}–{x['bbox_xywh'][1] + x['bbox_xywh'][3]}" for k, x in enumerate(crops, 3)) + "."
            notes = "".join("\n- " + t for t in got["notes"] + [f for f in c["flags"] if "hue" in f or "colour" in f])
            answer = talk.ask(pics, CHECK.format(crops=said, missing=c["missing_pct"], added=c["added_pct"], notes=notes,
                                                extra=WISH_AGAIN.format(wish=extra.strip()) if extra.strip() else ""), left())
    except RedrawError as e:
        if best is None:
            res["error"] = str(e)
        else:
            res["note"] = f"stopped after round {best['round']}: {e}"       # what is there is still worth a look
    finally:
        if talk is not None:
            talk.close()
            res["usd_api"] = round(talk.usd, 4)
    res["seconds"] = round(time.time() - t0)
    if best:
        svg, png, raw = out / f"{src.stem}-redrawn.svg", out / f"{src.stem}-redrawn.png", out / f"{src.stem}-drawing.svg"
        shutil.copyfile(best["svg"], svg)
        shutil.copyfile(best["render"], png)
        shutil.copyfile(best["raw"], raw)           # Claude's own code, before finish(): with the original it builds the SVG again
        res.update(svg=str(svg), render=str(png), drawing=str(raw), kept_round=best["round"], check=best["check"], notes=best["notes"])
    return res


# ------------------------------------------------------------ the archive ---
# A redraw the user kept goes, with the code that builds it, to the folder where their other diagrams are. Only to a
# folder that exists: nobody else gets one made for them.

ARCHIVE = Path(os.environ.get("CLAUDE_DIAGRAMS_DIR", Path.home() / "Library/Mobile Documents/com~apple~CloudDocs/Claude Diagrams"))
ARCHIVE_IMAGES = Path(os.environ.get("CLAUDE_DIAGRAMS_IMAGES_DIR", Path.home() / "Pictures/Claude Diagrams"))   # the pictures alone

DRAW = '''"""Builds {name}.svg and {name}.png again, from drawing.svg (the code Claude wrote) and the original image.

Change drawing.svg and run `python3 draw.py` in this folder. The steps are redraw_image.py's `finish` (Incremental
RemNote, scripts/media_bridge): pieces of one line are joined, data-snap moves a curve onto the original's ink and smooths it,
data-arrow draws its head. For a small
change (a label, a colour) edit {name}.svg itself: its text is real text.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOL = Path({tool!r})

with tempfile.TemporaryDirectory() as tmp:
    p = subprocess.run([sys.executable, str(TOOL), "finish", str(HERE / {original!r}), str(HERE / "drawing.svg"), "--out", tmp],
                       capture_output=True, text=True)
    res = json.loads(p.stdout) if p.stdout.strip() else {{"error": p.stderr[-400:]}}
    if not res.get("svg"):
        sys.exit(res.get("error"))
    shutil.copyfile(res["svg"], HERE / "{name}.svg")
    shutil.copyfile(res["render"], HERE / "{name}.png")
    print("missing", res["check"]["missing_pct"], "%, added", res["check"]["added_pct"], "% of the ink")
'''


def slug(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:60].strip("-") or "figure"


def archive(original: Path, svg: Path, drawing: Path | None = None, side: Path | None = None, name: str = "", subject: str = "",
            rem: str = "", source: str = "") -> dict:
    """One folder, YYYY-MM-DD_redraw_<name>/: the SVG, its PNG, the original, the code and a README, and a row in the
    archive's index. The same SVG is not kept twice."""
    if not ARCHIVE.is_dir():
        return {"ok": False, "message": f"no archive folder ({ARCHIVE})"}
    name, data = slug(name or subject or svg.stem), svg.read_bytes()
    base = f"{time.strftime('%Y-%m-%d')}_redraw_{name}"
    for old in ARCHIVE.glob(f"*_redraw_{name}*/{name}.svg"):
        if old.read_bytes() == data:
            return {"ok": True, "folder": str(old.parent), "already": True}
    folder, n = ARCHIVE / base, 1
    while folder.exists():
        n += 1
        folder = ARCHIVE / f"{base}-{n}"
    folder.mkdir()
    first = f"original{original.suffix.lower()}"
    shutil.copyfile(original, folder / first)
    shutil.copyfile(svg, folder / f"{name}.svg")
    w, h = flat(original).size
    k = max(1.0, min(2.0 if max(w, h) > 800 else 1600 / max(w, h), 3000 / max(w, h)))
    try:
        render(svg, folder / f"{name}.png", round(w * k), round(h * k))
    except RedrawError as e:
        print(f"no PNG: {e}", file=sys.stderr)
    if side and side.is_file():
        shutil.copyfile(side, folder / "side-by-side.png")
    code = bool(drawing and drawing.is_file())
    if code:
        shutil.copyfile(drawing, folder / "drawing.svg")
        (folder / "draw.py").write_text(DRAW.format(name=name, tool=str(Path(__file__).resolve()), original=first), encoding="utf-8")
    (folder / "README.md").write_text(
        f"# Redrawn figure: {subject or name}\n\n"
        + (f"- Rem `{rem}`; the image now in RemNote is `{name}.svg`.\n" if rem else "")
        + (f"- Source: {source}\n" if source else "")
        + f"- `{name}.svg`: the redraw (its text is real text, so it can be edited). `{name}.png`: the same as pixels. "
          f"`{first}`: the figure before.\n"
        + ("- Regenerate: `python3 draw.py` in this folder, from `drawing.svg`, the code Claude wrote.\n" if code else "")
        + "- Made by **Redraw** (Claude Code draws the figure as an SVG; `redraw_image.py` of Incremental RemNote).\n", encoding="utf-8")
    if ARCHIVE_IMAGES.is_dir():           # local: first, so that a slow iCloud cannot keep it from being made
        shutil.copytree(folder, ARCHIVE_IMAGES / folder.name, dirs_exist_ok=True,
                        ignore=lambda d, names: [x for x in names if x in ("drawing.svg", "draw.py", "README.md")])
    listed = index_row(folder.name, subject or name, source, rem)
    return {"ok": True, "folder": str(folder), "code": code, **({} if listed else {"index": "not listed: iCloud refused the index"})}


def index_row(folder: str, subject: str, source: str = "", rem: str = "", day: str = "") -> bool:
    """The archive's index (README.md) gets the folder's row. iCloud may refuse a file it is syncing ("Resource deadlock
    avoided", 2026-12-17: 19 rows lost so): tried again a few times; False when it still refuses, the folder itself is kept."""
    cell = lambda t: re.sub(r"\s+", " ", t).replace("|", "/").strip()        # noqa: E731
    index = ARCHIVE / "README.md"
    if not index.is_file():
        return False
    row = (f"| {day or time.strftime('%Y-%m-%d')} | `{folder}` | {cell(subject)}{'; ' + cell(source) if source else ''} | "
           f"{f'`{rem}`' if rem else '—'} |\n")
    for attempt in range(6):
        try:
            text = index.read_bytes()
            if f"`{folder}`".encode() in text:
                return True
            with index.open("a", encoding="utf-8") as f:
                f.write(("" if text.endswith(b"\n") or not text else "\n") + row)
            return True
        except OSError as e:
            print(f"the archive's index refused ({e}); again in {attempt + 1} s", file=sys.stderr)
            time.sleep(attempt + 1)
    return False


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    r = sp.add_parser("redraw")
    r.add_argument("image")
    r.add_argument("--out")
    r.add_argument("--extra", default="")
    r.add_argument("--context", default="")
    r.add_argument("--rounds", type=int, default=ROUNDS)
    r.add_argument("--model", default=MODEL)
    r.add_argument("--effort", default=EFFORT)
    f = sp.add_parser("finish")
    f.add_argument("image")
    f.add_argument("svg")
    f.add_argument("--out")
    k = sp.add_parser("archive")
    k.add_argument("image")
    k.add_argument("svg")
    for x in ("drawing", "side", "name", "subject", "rem", "source"):
        k.add_argument(f"--{x}", default="")
    a = ap.parse_args()
    src = Path(a.image)
    if a.cmd == "archive":
        res = archive(src, Path(a.svg), Path(a.drawing) if a.drawing else None, Path(a.side) if a.side else None, a.name, a.subject,
                      a.rem, a.source)
        print(json.dumps(res, ensure_ascii=False))
        sys.exit(0 if res["ok"] else 1)
    out = Path(a.out or src.parent)
    if a.cmd == "redraw":
        res = redraw(src, out, a.extra, a.context, a.rounds, a.model, a.effort)
    else:
        out.mkdir(parents=True, exist_ok=True)
        im = flat(src)
        orig = out / f"{src.stem}.flat.png"
        im.save(orig)
        try:
            res = try_svg(Path(a.svg).read_text(encoding="utf-8"), orig, np.asarray(im).astype(float), out, 1)
        except RedrawError as e:
            res = {"error": str(e)}
    print(json.dumps(res, ensure_ascii=False, indent=2))
    sys.exit(0 if res.get("svg") else 1)


if __name__ == "__main__":
    main()
