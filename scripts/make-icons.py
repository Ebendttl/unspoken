#!/usr/bin/env python3
"""Draws Unspoken's mark, app icon and tray icons from one set of geometry.

    python3 scripts/make-icons.py

The mark is a single, even-weight line with round ends that rises into one soft,
symmetric hump and settles, followed by a dot. The hump is built from two mirrored
cubic curves with long handles at the top, so it reads as a breath rather than a
caret. No glow, no taper: flat colour on the ground tone.

Writes assets/mark.svg, assets/icon.png and assets/tray-{steady,strain,call,away,idle}.png.
Needs Pillow only.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / 'assets'

GROUND = '#1e1915'
INK = '#f0e7d9'
DOTS = {
    'steady': '#a9c2a0',  # sage
    'call': '#e9a86b',  # lamp
    'strain': '#e2714e',  # ember
    'away': '#a99dda',  # dusk
    'idle': '#a69a8b',  # ink-soft: off, paused, or no clear reading
}

# Geometry in mark units (the SVG's user space).
BASE, TOP = 150, 110
START, RISE, PEAK, FALL, END = 36, 64, 114, 164, 188
HANDLE = 26  # horizontal handle length; long handles keep the shoulders and the top round
STROKE = 12
DOT = (214, BASE, 10)
VIEW = (24, 92, 202, 70)  # x, y, width, height: the mark plus its stroke and dot

SEGMENTS = [
    ('L', (START, BASE), (RISE, BASE)),
    ('C', (RISE, BASE), (RISE + HANDLE, BASE), (PEAK - HANDLE, TOP), (PEAK, TOP)),
    ('C', (PEAK, TOP), (PEAK + HANDLE, TOP), (FALL - HANDLE, BASE), (FALL, BASE)),
    ('L', (FALL, BASE), (END, BASE)),
]


def svg():
    d = (
        f'M{START} {BASE} H{RISE} '
        f'C{RISE + HANDLE} {BASE} {PEAK - HANDLE} {TOP} {PEAK} {TOP} '
        f'C{PEAK + HANDLE} {TOP} {FALL - HANDLE} {BASE} {FALL} {BASE} H{END}'
    )
    x, y, w, h = VIEW
    cx, cy, r = DOT
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" fill="none" role="img" aria-label="Unspoken">\n'
        f'  <path d="{d}" stroke="{INK}" stroke-width="{STROKE}" stroke-linecap="round" stroke-linejoin="round"/>\n'
        f'  <circle cx="{cx}" cy="{cy}" r="{r}" fill="{DOTS["call"]}"/>\n'
        '</svg>\n'
    )


def points(steps=200):
    out = []
    for seg in SEGMENTS:
        if seg[0] == 'L':
            out += [seg[1], seg[2]]
            continue
        p0, p1, p2, p3 = seg[1:]
        for i in range(steps + 1):
            t = i / steps
            u = 1 - t
            out.append(tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3)))
    return out


def render(size, dot, stroke, mark_width, radius, scale=8):
    """A rounded tile with the mark centred on it, drawn large and scaled down for clean edges."""
    big = size * scale
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=radius * scale, fill=GROUND)

    x, y, w, h = VIEW
    k = mark_width * big / w
    ox = (big - w * k) / 2 - x * k
    oy = (big - h * k) / 2 - y * k
    to = lambda p: (ox + p[0] * k, oy + p[1] * k)  # noqa: E731

    # Stamp a round brush densely along the path: an even stroke with round ends and joins.
    # (Pillow's wide lines leave gaps on tight curves.)
    half = stroke * k / 2
    line = [to(p) for p in points()]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        steps = max(1, int(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / (half / 4)))
        for i in range(steps + 1):
            px, py = x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps
            draw.ellipse((px - half, py - half, px + half, py + half), fill=INK)
    cx, cy = to(DOT[:2])
    r = DOT[2] * k * stroke / STROKE  # the dot grows with the stroke so they stay in proportion
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=dot)
    return img.resize((size, size), Image.LANCZOS)


def main():
    (ASSETS / 'mark.svg').write_text(svg())
    render(512, DOTS['call'], STROKE, 0.7, 112).save(ASSETS / 'icon.png')
    # Tray icons are shown at 16-32 px, so the line is drawn heavier to stay legible there.
    for name, colour in DOTS.items():
        render(64, colour, 18, 0.84, 14).save(ASSETS / f'tray-{name}.png')


if __name__ == '__main__':
    main()
