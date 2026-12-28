#!/usr/bin/env python3
"""
Generate high-resolution assets/icon.png and multi-size Windows assets/icon.ico
matching assets/icon.svg using Pillow (no external native SVG deps required).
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


def make_diagonal_gradient(w, h, stops):
    """stops: list of (pos, (r, g, b, a))"""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    denom = float((w - 1) + (h - 1))
    for y in range(h):
        for x in range(w):
            t = (x + y) / denom
            # Find surrounding stops
            col = stops[-1][1]
            for i in range(len(stops) - 1):
                p0, c0 = stops[i]
                p1, c1 = stops[i + 1]
                if p0 <= t <= p1:
                    local_t = (t - p0) / (p1 - p0) if p1 > p0 else 0.0
                    col = lerp_color(c0, c1, local_t)
                    break
            px[x, y] = col
    return img


def make_radial_glow(w, h, center_color, radius_ratio=0.48):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    cx, cy = w / 2.0, h / 2.0
    max_r = min(w, h) * radius_ratio
    px = img.load()
    for y in range(h):
        dy = y - cy
        for x in range(w):
            dx = x - cx
            dist = math.sqrt(dx * dx + dy * dy)
            if dist < max_r:
                t = 1.0 - (dist / max_r)
                alpha = int(center_color[3] * (t * t))
                px[x, y] = (center_color[0], center_color[1], center_color[2], alpha)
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


def build_icon():
    s = SIZE / 512.0  # Scale factor = 2.0

    # 1. Squircle background mask
    bg_mask = Image.new("L", (SIZE, SIZE), 0)
    bg_draw = ImageDraw.Draw(bg_mask)
    bg_draw.rounded_rectangle(
        [20 * s, 20 * s, 492 * s, 492 * s],
        radius=112 * s,
        fill=255,
    )

    bg_grad = make_diagonal_gradient(
        SIZE,
        SIZE,
        [
            (0.0, (0x1E, 0x29, 0x3B, 255)),
            (0.55, (0x14, 0x1C, 0x2B, 255)),
            (1.0, (0x0B, 0x11, 0x1D, 255)),
        ],
    )
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(bg_grad, (0, 0), bg_mask)

    # Ambient center glow clipped to squircle
    ambient = make_radial_glow(SIZE, SIZE, (0x00, 0xE5, 0xFF, 48), radius_ratio=0.45)
    ambient_clipped = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ambient_clipped.paste(ambient, (0, 0), bg_mask)
    canvas = Image.alpha_composite(canvas, ambient_clipped)

    # Subtle squircle rim border
    border_mask = Image.new("L", (SIZE, SIZE), 0)
    bdraw = ImageDraw.Draw(border_mask)
    bdraw.rounded_rectangle(
        [20 * s, 20 * s, 492 * s, 492 * s],
        radius=112 * s,
        outline=255,
        width=int(6 * s),
    )
    border_grad = make_diagonal_gradient(
        SIZE,
        SIZE,
        [
            (0.0, (0x33, 0x41, 0x55, 230)),
            (0.5, (0x1E, 0x29, 0x3B, 140)),
            (1.0, (0x00, 0xE5, 0xFF, 110)),
        ],
    )
    canvas = Image.alpha_composite(canvas, apply_gradient_to_mask(border_mask, border_grad))

    # Neon gradient layer
    neon_grad = make_diagonal_gradient(
        SIZE,
        SIZE,
        [
            (0.0, (0x00, 0xE5, 0xFF, 255)),
            (1.0, (0x29, 0x62, 0xFF, 255)),
        ],
    )

    # 2. QR Corner Brackets
    qr_mask = Image.new("L", (SIZE, SIZE), 0)
    qdraw = ImageDraw.Draw(qr_mask)
    bw = int(10 * s)
    r = 16 * s

    corners = [
        # (corner_x, corner_y, dx, dy)
        (118 * s, 118 * s, 1, 1),
        (394 * s, 118 * s, -1, 1),
        (118 * s, 394 * s, 1, -1),
        (394 * s, 394 * s, -1, -1),
    ]
    arm = 46 * s
    for cx, cy, dx, dy in corners:
        p_vert_end = (cx, cy + dy * arm)
        p_vert_corner = (cx, cy + dy * r)
        p_horiz_corner = (cx + dx * r, cy)
        p_horiz_end = (cx + dx * arm, cy)
        draw_round_line(qdraw, p_vert_end, p_vert_corner, bw)
        draw_round_line(qdraw, p_horiz_corner, p_horiz_end, bw)
        draw_round_line(qdraw, p_vert_corner, p_horiz_corner, bw)

    qr_layer = apply_gradient_to_mask(qr_mask, neon_grad)
    qr_alpha = qr_layer.split()[3].point(lambda a: int(a * 0.58))
    qr_layer.putalpha(qr_alpha)
    canvas = Image.alpha_composite(canvas, qr_layer)

    # 3. Concentric Wireless Signal Arcs
    arc_mask = Image.new("L", (SIZE, SIZE), 0)
    adraw = ImageDraw.Draw(arc_mask)
    cx = cy = 256 * s
    for radius, width, start_end_list in [
        (120 * s, int(8 * s), [(210, 290), (330, 50), (90, 170)]),
        (156 * s, int(6 * s), [(225, 275), (345, 35), (105, 155)]),
    ]:
        bbox = [cx - radius, cy - radius, cx + radius, cy + radius]
        for start_deg, end_deg in start_end_list:
            adraw.arc(bbox, start=start_deg, end=end_deg, fill=200 if radius < 130 * s else 120, width=width)

    arc_layer = apply_gradient_to_mask(arc_mask, neon_grad)
    arc_glow = arc_layer.filter(ImageFilter.GaussianBlur(radius=8 * s))
    canvas = Image.alpha_composite(canvas, arc_glow)
    canvas = Image.alpha_composite(canvas, arc_layer)

    # 4. Bidirectional Transfer Arrows
    arrow_mask = Image.new("L", (SIZE, SIZE), 0)
    aw = int(24 * s)
    ad = ImageDraw.Draw(arrow_mask)

    # Upper arrow (pointing right)
    draw_round_line(ad, (176 * s, 226 * s), (330 * s, 226 * s), aw)
    draw_round_line(ad, (284 * s, 180 * s), (336 * s, 226 * s), aw)
    draw_round_line(ad, (336 * s, 226 * s), (284 * s, 272 * s), aw)

    # Lower arrow (pointing left)
    draw_round_line(ad, (336 * s, 286 * s), (182 * s, 286 * s), aw)
    draw_round_line(ad, (228 * s, 240 * s), (176 * s, 286 * s), aw)
    draw_round_line(ad, (176 * s, 286 * s), (228 * s, 332 * s), aw)

    arrow_layer = apply_gradient_to_mask(arrow_mask, neon_grad)
    arrow_glow = arrow_layer.filter(ImageFilter.GaussianBlur(radius=14 * s))
    canvas = Image.alpha_composite(canvas, arrow_glow)
    canvas = Image.alpha_composite(canvas, arrow_layer)

    # Center micro-dot highlight
    dot_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ddraw = ImageDraw.Draw(dot_layer)
    dr = 10 * s
    ddraw.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=(0xF1, 0xF5, 0xF9, 242))
    canvas = Image.alpha_composite(canvas, dot_layer)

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
