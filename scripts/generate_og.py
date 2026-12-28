#!/usr/bin/env python3
"""Render the lurk.jp Open Graph card.

Borderless C3 card: dot grid, the favicon kanji 反 as a watermark,
and the wordmark lurk.jp. Writes static/og.png and a byte-identical
static/og-image.png for older links.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static" / "og.png"
LEGACY_OUT = ROOT / "static" / "og-image.png"
FAVICON = ROOT / "static" / "favicon.svg"

WIDTH, HEIGHT = 1200, 630
BG = "#282a36"
DOT = "#343746"
INK = "#d4d0c8"
ACCENT = "#f0d264"

# Path of 反 from static/favicon.svg.
KANJI_PATH = (
    "M155 798V518C155 359 146 134 36 -17C65 -31 116 -66 138 -88C236 50 266 256 273 422H311"
    "C354 309 409 213 480 135C405 83 318 45 222 21C247 -6 278 -57 293 -90C398 -57 493 -12 575 48"
    "C657 -14 756 -60 876 -90C894 -56 929 -4 957 22C846 46 753 84 675 135C764 229 831 352 870 509"
    "L785 543L763 538H275V679H916V798ZM710 422C678 342 633 273 576 215C518 274 472 343 439 422Z"
)
KANJI_TRANSFORM = "translate(4.140 24.456) scale(0.02389 -0.02389)"


def build_svg() -> str:
    favicon = FAVICON.read_text(encoding="utf-8")
    if KANJI_PATH not in favicon or KANJI_TRANSFORM not in favicon:
        raise SystemExit("static/favicon.svg no longer contains the expected 反 path")

    dots: list[str] = []
    first = True
    for x in range(40, 1161, 40):
        for y in range(35, 596, 40):
            prefix = "  " if first else ""
            dots.append(f'{prefix}<circle cx="{x}" cy="{y}" r="1.2" fill="{DOT}"/>')
            first = False

    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">',
        f'  <rect width="{WIDTH}" height="{HEIGHT}" fill="{BG}"/>',
        *dots,
        '  <svg x="380" y="95" width="440" height="440" viewBox="0 0 32 32" opacity="0.085">',
        f'    <path transform="{KANJI_TRANSFORM}" d="{KANJI_PATH}" fill="{ACCENT}"/>',
        "  </svg>",
        '  <text x="600" y="352" text-anchor="middle" font-family="DejaVu Serif, Georgia, serif" font-size="144" font-weight="700" letter-spacing="-1">',
        f'    <tspan fill="{INK}">lurk</tspan><tspan fill="{ACCENT}">.jp</tspan>',
        "  </text>",
        "</svg>",
        "",
    ]
    return "\n".join(lines)


def chrome_binary() -> str:
    for name in ("google-chrome", "chromium", "chromium-browser", "google-chrome-stable"):
        found = shutil.which(name)
        if found:
            return found
    raise SystemExit("Chrome or Chromium is required to render the Open Graph card")


def render_png(svg: str, dest: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        svg_path = Path(tmp) / "og.svg"
        shot = Path(tmp) / "og.png"
        svg_path.write_text(svg, encoding="utf-8")
        subprocess.run(
            [
                chrome_binary(),
                "--headless",
                "--disable-gpu",
                "--hide-scrollbars",
                f"--window-size={WIDTH},{HEIGHT}",
                f"--screenshot={shot}",
                svg_path.resolve().as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        dest.write_bytes(shot.read_bytes())


def main() -> None:
    svg = build_svg()
    render_png(svg, OUT)
    LEGACY_OUT.write_bytes(OUT.read_bytes())
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
    print(f"wrote {LEGACY_OUT} ({LEGACY_OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
