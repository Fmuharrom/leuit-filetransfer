#!/usr/bin/env python3
"""
Generate high-resolution assets/icon.png (512x512) and multi-size Windows
assets/icon.ico (16-256px) matching assets/icon.svg pixel-for-pixel:
matte dark slate/navy squircle with unified Cyan -> Royal Blue horizontal
gradient across left/right wireless wave arcs and bidirectional arrows
(upper <-, lower ->).
"""

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

SIZE = 1024  # 2x supersampling for crisp anti-aliasing


def lerp_color(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(len(c1)))


def sample_stops(stops, t):
    t = max(0.0, min(1.0, t))
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        if p0 <= t <= p1:
            local_t = (t - p0) / (p1 - p0) if p1 > p0 else 0.0
            return lerp_color(c0, c1, local_t)
    return stops[-1][1]


def make_diagonal_gradient(w, h, stops):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    denom = float((w - 1) + (h - 1))
    for y in range(h):
        for x in range(w):
            px[x, y] = sample_stops(stops, (x + y) / denom)
    return img


def make_horizontal_gradient(w, h, x_start, x_end, stops):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    span = float(x_end - x_start)
    row_colors = [sample_stops(stops, (x - x_start) / span) for x in range(w)]
    for y in range(h):
        for x in range(w):
            px[x, y] = row_colors[x]
    return img


def apply_gradient_to_mask(mask, gradient_img):
    out = Image.new("RGBA", mask.size, (0, 0, 0, 0))
    out.paste(gradient_img, (0, 0), mask)
    return out


def draw_round_line(draw, p1, p2, width, fill=255):
    draw.line([p1, p2], fill=fill, width=width)
    r = width / 2.0
    for px, py in (p1, p2):
        draw.ellipse([px - r, py - r, px + r, py + r], fill=fill)


def draw_arc_from_endpoints(draw, p1, p2, radius, sweep_cw, width, fill=255):
    """Draw a smooth circular arc connecting p1 and p2 with true round caps."""
    x1, y1 = p1
    x2, y2 = p2
    dx = x2 - x1
    dy = y2 - y1
    d = math.hypot(dx, dy)
    if d == 0 or d > 2 * radius:
        return
    mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
    h = math.sqrt(max(0.0, radius * radius - (d / 2.0) ** 2))
    # Perpendicular unit vector
    ux, uy = -dy / d, dx / d
    # Choose center side to match SVG A-command sweep flag
    if sweep_cw:
        cx, cy = mx + ux * h, my + uy * h
    else:
        cx, cy = mx - ux * h, my - uy * h

    a1 = math.degrees(math.atan2(y1 - cy, x1 - cx))
    a2 = math.degrees(math.atan2(y2 - cy, x2 - cx))

    # Build polyline of points along the shorter/matching arc direction
    if sweep_cw:
        diff = (a2 - a1) % 360.0
        angles = [a1 + diff * (i / 160.0) for i in range(161)]
    else:
        diff = (a1 - a2) % 360.0
        angles = [a1 - diff * (i / 160.0) for i in range(161)]

    pts = [(cx + radius * math.cos(math.radians(a)), cy + radius * math.sin(math.radians(a))) for a in angles]
    draw.line(pts, fill=fill, width=width, joint="curve")
    r = width / 2.0
    for px, py in (pts[0], pts[-1]):
        draw.ellipse([px - r, py - r, px + r, py + r], fill=fill)


def build_icon():
    s = SIZE / 512.0

    # 1. Matte dark slate/navy squircle background
    bg_mask = Image.new("L", (SIZE, SIZE), 0)
    bg_draw = ImageDraw.Draw(bg_mask)
    bg_draw.rounded_rectangle([20 * s, 20 * s, 492 * s, 492 * s], radius=116 * s, fill=255)

    bg_grad = make_diagonal_gradient(
        SIZE,
        SIZE,
        [
            (0.0, (0x22, 0x2B, 0x3B, 255)),
            (0.52, (0x19, 0x21, 0x30, 255)),
            (1.0, (0x12, 0x18, 0x24, 255)),
        ],
    )
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(bg_grad, (0, 0), bg_mask)

    # Subtle soft rim border
    border_mask = Image.new("L", (SIZE, SIZE), 0)
    bdraw = ImageDraw.Draw(border_mask)
    bdraw.rounded_rectangle([20 * s, 20 * s, 492 * s, 492 * s], radius=116 * s, outline=255, width=max(1, int(3 * s)))
    border_grad = make_diagonal_gradient(
        SIZE,
        SIZE,
        [
            (0.0, (0x33, 0x41, 0x55, 115)),
            (1.0, (0x0B, 0x11, 0x1D, 150)),
        ],
    )
    canvas = Image.alpha_composite(canvas, apply_gradient_to_mask(border_mask, border_grad))

    # 2. Unified left-to-right Neon Gradient (Cyan -> Sky Blue -> Royal Blue)
    neon_grad = make_horizontal_gradient(
        SIZE,
        SIZE,
        115 * s,
        397 * s,
        [
            (0.0, (0x00, 0xE5, 0xFF, 255)),
            (0.48, (0x1A, 0xA3, 0xFF, 255)),
            (1.0, (0x29, 0x62, 0xFF, 255)),
        ],
    )

    # 3. Draw wireless wave arcs & bidirectional arrows into single mask (matches SVG)
    sym_mask = Image.new("L", (SIZE, SIZE), 0)
    d = ImageDraw.Draw(sym_mask)

    # Left outer & inner arcs (curving outward left)
    draw_arc_from_endpoints(d, (164 * s, 148 * s), (164 * s, 364 * s), 140 * s, sweep_cw=False, width=int(18 * s))
    draw_arc_from_endpoints(d, (192 * s, 178 * s), (192 * s, 334 * s), 104 * s, sweep_cw=False, width=int(17 * s))

    # Right inner & outer arcs (curving outward right)
    draw_arc_from_endpoints(d, (320 * s, 178 * s), (320 * s, 334 * s), 104 * s, sweep_cw=True, width=int(17 * s))
    draw_arc_from_endpoints(d, (348 * s, 148 * s), (348 * s, 364 * s), 140 * s, sweep_cw=True, width=int(18 * s))

    # Upper arrow (pointing LEFT <-)
    aw = int(20 * s)
    draw_round_line(d, (294 * s, 218 * s), (218 * s, 218 * s), aw)
    draw_round_line(d, (244 * s, 190 * s), (214 * s, 218 * s), aw)
    draw_round_line(d, (214 * s, 218 * s), (244 * s, 246 * s), aw)

    # Lower arrow (pointing RIGHT ->)
    draw_round_line(d, (218 * s, 294 * s), (294 * s, 294 * s), aw)
    draw_round_line(d, (268 * s, 266 * s), (298 * s, 294 * s), aw)
    draw_round_line(d, (298 * s, 294 * s), (268 * s, 322 * s), aw)

    sym_layer = apply_gradient_to_mask(sym_mask, neon_grad)
    sym_glow = sym_layer.filter(ImageFilter.GaussianBlur(radius=9 * s))
    canvas = Image.alpha_composite(canvas, sym_glow)
    canvas = Image.alpha_composite(canvas, sym_layer)

    # Export 512x512 PNG
    png_512 = canvas.resize((512, 512), Image.Resampling.LANCZOS)
    png_path = ASSETS / "icon.png"
    png_512.save(png_path, format="PNG")
    print(f"Generated {png_path}")

    # Export multi-size Windows ICO
    ico_path = ASSETS / "icon.ico"
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    canvas.save(ico_path, format="ICO", sizes=ico_sizes)
    print(f"Generated {ico_path}")


if __name__ == "__main__":
    build_icon()
