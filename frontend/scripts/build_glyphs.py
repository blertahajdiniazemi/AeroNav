#!/usr/bin/env python3
"""Generate MapLibre-compatible SDF glyph PBF ranges from local font files.

AeroNav self-hosts its map label glyphs so that the map works offline and inside
sandboxed embeds (no requests to third-party glyph servers). The output follows the
`glyphs.proto` format used by MapLibre/Mapbox GL (24 px SDF glyphs, 3 px buffer).

Usage: python3 scripts/build_glyphs.py [--out assets/glyphs]   (scripts/sync-vendor.mjs copies them to public/fonts/glyphs)
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SIZE = 24
BUFFER = 3
RADIUS = 8.0
CUTOFF = 0.25
INF = 1e20

FONT_CANDIDATES = {
    "Inter-Regular": ["/usr/share/fonts/opentype/inter/Inter-Regular.otf", "/usr/share/fonts/truetype/inter/Inter-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"],
    "Inter-SemiBold": ["/usr/share/fonts/opentype/inter/Inter-SemiBold.otf", "/usr/share/fonts/truetype/inter/Inter-SemiBold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"],
}
# Unicode ranges needed for Albanian, English, German and the airport names in the registry.
RANGES = [0, 256, 512, 768, 1024, 7680, 8192, 8448, 8704]  # Basic Latin … Latin Ext, Greek, Cyrillic, Latin Ext Additional, punctuation, arrows, misc technical


def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def zigzag(n: int) -> int:
    return (n << 1) ^ (n >> 63) if n < 0 else n << 1


def field_varint(num: int, value: int) -> bytes:
    return varint((num << 3) | 0) + varint(value)


def field_bytes(num: int, value: bytes) -> bytes:
    return varint((num << 3) | 2) + varint(len(value)) + value


def edt_1d(f: np.ndarray) -> np.ndarray:
    """Felzenszwalb & Huttenlocher 1-D squared distance transform."""
    n = f.size
    d = np.empty(n)
    v = np.zeros(n, dtype=int)
    z = np.empty(n + 1)
    k = 0
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    for q in range(1, n):
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        while s <= z[k]:
            k -= 1
            s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        k += 1
        v[k] = q
        z[k] = s
        z[k + 1] = INF
    k = 0
    for q in range(n):
        while z[k + 1] < q:
            k += 1
        d[q] = (q - v[k]) ** 2 + f[v[k]]
    return d


def edt(grid: np.ndarray) -> np.ndarray:
    g = grid.astype(float).copy()
    for x in range(g.shape[1]):
        g[:, x] = edt_1d(g[:, x])
    for y in range(g.shape[0]):
        g[y, :] = edt_1d(g[y, :])
    return g


def sdf_from_alpha(alpha: np.ndarray) -> bytes:
    a = alpha.astype(float) / 255.0
    outer = np.where(a >= 1, 0.0, np.where(a <= 0, INF, np.maximum(0, 0.5 - a) ** 2))
    inner = np.where(a >= 1, INF, np.where(a <= 0, 0.0, np.maximum(0, a - 0.5) ** 2))
    d = np.sqrt(edt(outer)) - np.sqrt(edt(inner))
    vals = np.round(255 - 255 * (d / RADIUS + CUTOFF))
    return np.clip(vals, 0, 255).astype(np.uint8).tobytes()


def render_glyph(font: ImageFont.FreeTypeFont, cp: int, ascender: int):
    ch = chr(cp)
    try:
        advance = font.getlength(ch)
    except Exception:  # pragma: no cover
        return None
    bbox = font.getbbox(ch, anchor="ls")
    if bbox is None:
        return None
    x0, y0, x1, y1 = bbox
    x0, y0 = math.floor(x0), math.floor(y0)
    x1, y1 = math.ceil(x1), math.ceil(y1)
    w, h = x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        # whitespace: advance only
        return {"id": cp, "bitmap": None, "width": 0, "height": 0, "left": 0, "top": -ascender, "advance": int(round(advance))}
    img = Image.new("L", (w + 2 * BUFFER, h + 2 * BUFFER), 0)
    draw = ImageDraw.Draw(img)
    draw.text((BUFFER - x0, BUFFER - y0), ch, font=font, fill=255, anchor="ls")
    alpha = np.asarray(img)
    if alpha.max() == 0:
        return {"id": cp, "bitmap": None, "width": 0, "height": 0, "left": 0, "top": -ascender, "advance": int(round(advance))}
    return {
        "id": cp,
        "bitmap": sdf_from_alpha(alpha),
        "width": w,
        "height": h,
        "left": x0,
        "top": -y0 - ascender,  # bearingY minus ascender (MapLibre convention)
        "advance": int(round(advance)),
    }


def has_glyph(font_path: str, cp: int, cmap: set[int]) -> bool:
    return cp in cmap


def load_cmap(font_path: str) -> set[int]:
    try:
        from fontTools.ttLib import TTFont

        tt = TTFont(font_path)
        return set(tt.getBestCmap().keys())
    except Exception:  # pragma: no cover
        return set(range(32, 0x2FFF))


def build_range(stack: str, font_path: str, start: int, out_dir: Path) -> int:
    font = ImageFont.truetype(font_path, SIZE)
    ascent, _descent = font.getmetrics()
    cmap = load_cmap(font_path)
    glyph_msgs = []
    for cp in range(start, start + 256):
        if cp < 32 or cp not in cmap:
            continue
        g = render_glyph(font, cp, ascent)
        if g is None:
            continue
        msg = field_varint(1, g["id"])
        if g["bitmap"] is not None:
            msg += field_bytes(2, g["bitmap"])
        msg += field_varint(3, g["width"]) + field_varint(4, g["height"])
        msg += varint((5 << 3) | 0) + varint(zigzag(g["left"])) + varint((6 << 3) | 0) + varint(zigzag(g["top"]))
        msg += field_varint(7, g["advance"])
        glyph_msgs.append(field_bytes(3, msg))
    if not glyph_msgs:
        return 0
    rng = f"{start}-{start + 255}"
    fontstack = field_bytes(1, stack.encode()) + field_bytes(2, rng.encode()) + b"".join(glyph_msgs)
    pbf = field_bytes(1, fontstack)
    target = out_dir / stack
    target.mkdir(parents=True, exist_ok=True)
    (target / f"{rng}.pbf").write_bytes(pbf)
    return len(glyph_msgs)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "assets" / "glyphs"))
    args = ap.parse_args()
    out_dir = Path(args.out)
    for stack, candidates in FONT_CANDIDATES.items():
        path = next((p for p in candidates if Path(p).exists()), None)
        if not path:
            print(f"no font found for {stack}", file=sys.stderr)
            return 1
        total = 0
        for start in RANGES:
            total += build_range(stack, path, start, out_dir)
        print(f"{stack}: {total} glyphs from {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
