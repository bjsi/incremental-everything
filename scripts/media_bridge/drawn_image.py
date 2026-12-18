#!/usr/bin/env python3
"""An image of a Rem with what was drawn on it in RemNote, as one picture.

RemNote keeps a drawing over an image apart from the file: the image element carries
`drawingData {itemRemIds, bounds {width, height, crop?}}`, and each item Rem holds the strokes,
shapes, arrows and texts in its `drawing` field. Plugins never see that field (the host hands
them only `key`/`value`), so the picture with its drawing is put together here, from the
desktop app's database (read only).

The drawing's coordinates are the image's, laid out at `bounds.width x bounds.height`
(the file's own size scaled; the two always have the same proportions); `crop` is the part
shown, in the same coordinates. Measured from the app's code and the user's KB (Dec 2026):

- squiggle: `d` = [[x0, y0, pressure], [dx, dy, pressure?]...]: the first point in the item's
  coordinates, every next one a step in tenths of a unit; or `p` = [[x, y, pressure]...] in the
  item's coordinates (what the eraser writes). `thickness` in units, `opacity` for the whole
  stroke (a highlighter is 0.4). Occlusion tape is left out: it is a card, not a drawing.
- line_segments: `points` [{x, y}] in the item's coordinates.
- shape: `shape` rect | ellipses, `color` the outline, `backgroundColor` the fill.
- arrow: a line along the middle of its box, turned by `rotation` about the box's centre;
  `arrowType` line | single (a head at the end) | double.
- text: rich text, `fontSize`, coloured by its first `tc`.
- `color`: an index into the palette below, or a CSS colour. Items with `deletedAt` are gone.

  drawn_image.py render <remId> [--kb KB] [--out FILE]
      The Rem's first drawn-on image, with its drawing, written to FILE (default: the
      scratch folder); prints a JSON report.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import sqlite3
import sys
from pathlib import Path

REMNOTE_DATA = Path(os.environ.get("REMNOTE_DATA_DIR", Path.home() / "remnote"))

# RemNote's drawing palette (STROKE_BLACK = 1 … TEXT_HIGHLIGHT_PURPLE = 22), light mode.
PALETTE = {1: "#000000", 2: "#e6193f", 3: "#00b16f", 4: "#4b73ff", 5: "#ff8d1f", 6: "#c2c2c0", 7: "#ffc002",
           8: "#9b52ff", 9: "#000000", 10: "#c2c2c0", 11: "#e6193f", 12: "#00b16f", 13: "#4b73ff", 14: "#ffc002",
           15: "#9b52ff", 16: "#c2c2c0", 17: "#e6193f", 18: "#ffc002", 19: "#ff8d1f", 20: "#00b16f", 21: "#4b73ff",
           22: "#9b52ff"}
# Rich-text colours (RemColor: Red = 1 … Pink = 9) of a text item's words.
TEXT_COLORS = {1: "#e6193f", 2: "#ff8d1f", 3: "#ffc002", 4: "#00b16f", 5: "#9b52ff", 6: "#4b73ff", 7: "#8a8a88",
               8: "#8b5a2b", 9: "#e85d9e"}
SUPERSAMPLE = 3
FONTS = ["/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf",
         "/Library/Fonts/Arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]


def has_drawing(drawing: dict | None) -> bool:
    return bool(drawing and (drawing.get("itemRemIds") or drawing.get("items")))


def _db(kb_id: str | None) -> Path | None:
    if kb_id:
        p = REMNOTE_DATA / f"remnote-{kb_id}" / "remnote.db"
        if p.is_file():
            return p
    return None


def _connect(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)


def read_items(drawing: dict, kb_id: str | None) -> list[dict]:
    """The drawing's items (inline ones and those of its item Rems), deleted ones left out, in z order.
    Raises when the item Rems cannot be read (no database for this KB: the web app, another computer)."""
    items = [it.get("i", it) if isinstance(it, dict) else None for it in (drawing.get("items") or [])]
    ids = [i for i in drawing.get("itemRemIds") or [] if isinstance(i, str)]
    if ids:
        path = _db(kb_id)
        if not path:
            raise FileNotFoundError("the drawing is in RemNote's database, which is not on this computer")
        con = _connect(path)
        try:
            for rid in ids:
                row = con.execute("SELECT json_extract(doc, '$.drawing') FROM quanta WHERE _id = ?", (rid,)).fetchone()
                for wrapped in json.loads(row[0] or "{}").values() if row else []:
                    items.append(wrapped.get("i") if isinstance(wrapped, dict) else None)
        finally:
            con.close()
    items = [i for i in items if isinstance(i, dict) and not i.get("deletedAt")]
    return sorted(items, key=lambda i: i.get("zIndex") or 0)


def _rgb(color, default="#000000") -> tuple[int, int, int]:
    from PIL import ImageColor
    c = PALETTE.get(color, default) if isinstance(color, (int, float)) else (color or default)
    try:
        return ImageColor.getrgb(str(c))[:3]
    except ValueError:
        return ImageColor.getrgb(default)[:3]


def _turn(points, item: dict):
    """The item's points (its own coordinates) → the drawing's, turned about the item's centre."""
    x0, y0 = float(item.get("x") or 0), float(item.get("y") or 0)
    rot = float(item.get("rotation") or 0)
    cx, cy = float(item.get("width") or 0) / 2, float(item.get("height") or 0) / 2
    c, s = math.cos(rot), math.sin(rot)
    out = []
    for px, py in points:
        dx, dy = px - cx, py - cy
        out.append((x0 + cx + dx * c - dy * s, y0 + cy + dx * s + dy * c))
    return out


def _squiggle_points(item: dict) -> list[tuple[float, float]]:
    if item.get("p"):
        return [(float(p[0]), float(p[1])) for p in item["p"] if len(p) >= 2]
    pts, x, y = [], 0.0, 0.0
    for n, p in enumerate(item.get("d") or []):
        if len(p) < 2:
            continue
        if n == 0:
            x, y = float(p[0]), float(p[1])
        else:
            x, y = x + p[0] / 10, y + p[1] / 10
        pts.append((x, y))
    return pts


def _font(size: float):
    from PIL import ImageFont
    for f in FONTS:
        try:
            return ImageFont.truetype(f, max(1, int(round(size))))
        except OSError:
            continue
    return ImageFont.load_default()


def _text_of(rich, con: sqlite3.Connection | None) -> tuple[str, int | None]:
    """A text item's words (a reference by its Rem's words, when the database is at hand) and its first colour."""
    words, color = [], None
    for el in rich or []:
        if isinstance(el, str):
            words.append(el)
        elif isinstance(el, dict):
            if color is None and el.get("tc"):
                color = el["tc"]
            if el.get("i") == "q" and con is not None:
                row = con.execute("SELECT json_extract(doc, '$.key') FROM quanta WHERE _id = ?", (el.get("_id"),)).fetchone()
                if row and row[0]:
                    words.append(_text_of(json.loads(row[0]), None)[0])
            elif isinstance(el.get("text"), str):
                words.append(el["text"])
    return "".join(words).strip(), color


def _draw_item(item: dict, size: tuple[int, int], k: float, con: sqlite3.Connection | None):
    """One item on a layer of its own (transparent, `size`), `k` = pixels per drawing unit. The item's opacity is
    applied to the whole layer, as RemNote does (a highlighter's overlaps do not darken)."""
    from PIL import Image, ImageDraw
    kind = item.get("type")
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    color = _rgb(item.get("color"))
    width = max(1, int(round(float(item.get("thickness") or 1.5) * k)))

    def line(points, w=width, fill=color):
        pts = [(x * k, y * k) for x, y in points]
        if len(pts) == 1:
            pts = pts * 2
        draw.line(pts, fill=fill, width=w, joint="curve")
        r = w / 2
        for x, y in (pts[0], pts[-1]):
            draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)

    if kind == "squiggle":
        if item.get("strokeType") == "occlusion_tape" or item.get("occlusionCard"):
            return None
        pts = _squiggle_points(item)
        if not pts:
            return None
        line(_turn(pts, item))
    elif kind == "line_segments":
        pts = [(float(p.get("x", 0)), float(p.get("y", 0))) for p in item.get("points") or [] if isinstance(p, dict)]
        if not pts:
            return None
        line(_turn(pts, item))
    elif kind == "shape":
        if item.get("occlusionCard"):
            return None
        w, h = float(item.get("width") or 0), float(item.get("height") or 0)
        corners = _turn([(0, 0), (w, 0), (w, h), (0, h)], item)
        fill = _rgb(item["backgroundColor"]) if item.get("backgroundColor") else None
        if item.get("shape") in ("ellipses", "ellipse", "circle"):
            if abs(float(item.get("rotation") or 0)) < 1e-3:
                box = (corners[0][0] * k, corners[0][1] * k, corners[2][0] * k, corners[2][1] * k)
                draw.ellipse(box, fill=fill, outline=color, width=width)
            else:
                ring = _turn([(w / 2 + w / 2 * math.cos(t / 36 * math.pi), h / 2 + h / 2 * math.sin(t / 36 * math.pi))
                              for t in range(72)], item)
                if fill:
                    draw.polygon([(x * k, y * k) for x, y in ring], fill=fill)
                line(ring + ring[:1])
        else:
            if fill:
                draw.polygon([(x * k, y * k) for x, y in corners], fill=fill)
            line(corners + corners[:1])
    elif kind == "arrow":
        w, h = float(item.get("width") or 0), float(item.get("height") or 0)
        (ax, ay), (bx, by) = _turn([(0, h / 2), (w, h / 2)], item)
        line([(ax, ay), (bx, by)])
        head = max(6.0, float(item.get("thickness") or 2) * 4)
        ends = {"single": [((ax, ay), (bx, by))], "double": [((ax, ay), (bx, by)), ((bx, by), (ax, ay))]}
        for (fx, fy), (tx, ty) in ends.get(item.get("arrowType") or "single", []):
            ang = math.atan2(ty - fy, tx - fx)
            wing = [(tx - head * math.cos(ang + a), ty - head * math.sin(ang + a)) for a in (0.45, -0.45)]
            draw.polygon([(tx * k, ty * k)] + [(x * k, y * k) for x, y in wing], fill=color)
    elif kind == "text":
        words, tc = _text_of(item.get("text"), con)
        if not words:
            return None
        fill = _rgb(TEXT_COLORS.get(tc)) if tc in TEXT_COLORS else _rgb(item.get("color"))
        draw.multiline_text((float(item.get("x") or 0) * k, float(item.get("y") or 0) * k), words,
                            font=_font(float(item.get("fontSize") or 14) * k * 1.2), fill=fill)
    else:
        return None                                   # images, PDF areas, occlusion areas, mind maps: not drawn here
    opacity = float(item.get("opacity") if item.get("opacity") is not None else 1)
    if opacity < 1:
        alpha = layer.getchannel("A").point(lambda v: int(v * opacity))
        layer.putalpha(alpha)
    return layer


def render(blob: bytes, drawing: dict, kb_id: str | None) -> tuple[bytes, str, dict]:
    """(bytes, mime, report) of the image with its drawing, cropped as RemNote shows it. The format is the
    file's own (JPEG stays JPEG, the rest PNG). Raises when the drawing cannot be read."""
    from PIL import Image
    pic = Image.open(io.BytesIO(blob))
    pic.load()
    fmt = "JPEG" if (pic.format or "").upper() in ("JPEG", "JPG") else "PNG"
    bounds = drawing.get("bounds") or {}
    bw = float(bounds.get("width") or pic.size[0])
    scale = pic.size[0] / bw if bw else 1.0             # pixels of the file per drawing unit
    path = _db(kb_id)
    con = _connect(path) if path else None
    try:
        items = read_items(drawing, kb_id)
        base = pic.convert("RGBA")
        big = (base.size[0] * SUPERSAMPLE, base.size[1] * SUPERSAMPLE)
        drawn, skipped = 0, {}
        for item in items:
            layer = _draw_item(item, big, scale * SUPERSAMPLE, con)
            if layer is None:
                skipped[item.get("type") or "?"] = skipped.get(item.get("type") or "?", 0) + 1
                continue
            base.alpha_composite(layer.resize(base.size, Image.LANCZOS))
            drawn += 1
    finally:
        if con is not None:
            con.close()
    crop = bounds.get("crop") or None
    if crop:
        box = (max(0, round(crop["x"] * scale)), max(0, round(crop["y"] * scale)),
               min(base.size[0], round((crop["x"] + crop["width"]) * scale)),
               min(base.size[1], round((crop["y"] + crop["height"]) * scale)))
        if box[2] > box[0] and box[3] > box[1]:
            base = base.crop(box)
    out = io.BytesIO()
    if fmt == "JPEG":
        flat = Image.new("RGB", base.size, "white")
        flat.paste(base, mask=base.getchannel("A"))
        flat.save(out, "JPEG", quality=92)
    else:
        if base.getchannel("A").getextrema() == (255, 255):
            base = base.convert("RGB")                  # no transparency: a smaller file
        base.save(out, "PNG", optimize=True)
    report = {"items": drawn, "skipped": skipped, "cropped": bool(crop), "size": list(base.size)}
    return out.getvalue(), "image/jpeg" if fmt == "JPEG" else "image/png", report


# ---------------------------------------------------------------------------- CLI ---

def _image_of_rem(rem_id: str, kb_id: str) -> dict | None:
    path = _db(kb_id)
    if not path:
        return None
    con = _connect(path)
    try:
        row = con.execute("SELECT doc FROM quanta WHERE _id = ?", (rem_id,)).fetchone()
    finally:
        con.close()
    if not row:
        return None
    doc = json.loads(row[0])
    for el in (doc.get("key") or []) + (doc.get("value") or []):
        if isinstance(el, dict) and el.get("i") == "i" and has_drawing(el.get("drawingData")):
            return el
    return None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("render")
    r.add_argument("rem")
    r.add_argument("--kb", default=os.environ.get("REMNOTE_KB_ID"))
    r.add_argument("--out")
    a = ap.parse_args()
    if not a.kb:
        sys.exit("--kb is needed (the knowledge base's id)")
    el = _image_of_rem(a.rem, a.kb)
    if not el:
        sys.exit("no drawn-on image in that Rem")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import media_bridge
    blob = media_bridge._fetch_stored(el["url"], a.kb)
    data, mime, report = render(blob, el["drawingData"], a.kb)
    out = Path(a.out or Path(os.environ.get("TMPDIR", "/tmp")) / f"drawn-{a.rem}.{'jpg' if mime == 'image/jpeg' else 'png'}")
    out.write_bytes(data)
    print(json.dumps({"out": str(out), **report}))


if __name__ == "__main__":
    main()
