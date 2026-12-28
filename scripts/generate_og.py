#!/usr/bin/env python3
"""Render static/og.png for lurk.jp Open Graph cards."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static" / "og.png"
LEGACY_OUT = ROOT / "static" / "og-image.png"
WIDTH, HEIGHT = 1200, 630
BG = (0x28, 0x2A, 0x36)
LINE = (0x44, 0x47, 0x5A)
ACC = (0xF0, 0xD2, 0x64)
MUTE = (0x9C, 0x9D, 0xB5)
FONT = "/usr/share/fonts/opentype/urw-base35/P052-Roman.otf"


def main() -> None:
    image = Image.new("RGB", (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(image)

    title_font = ImageFont.truetype(FONT, 140)
    tag_font = ImageFont.truetype(FONT, 38)
    title = "lurk.jp"
    tagline = "internet corner"

    title_box = draw.textbbox((0, 0), title, font=title_font)
    tag_box = draw.textbbox((0, 0), tagline, font=tag_font)
    title_w = title_box[2] - title_box[0]
    title_h = title_box[3] - title_box[1]
    tag_w = tag_box[2] - tag_box[0]
    tag_h = tag_box[3] - tag_box[1]

    gap = 30
    rule_h = 2
    block_h = title_h + gap + rule_h + gap + tag_h
    top = (HEIGHT - block_h) // 2 - 6

    title_x = (WIDTH - title_w) // 2 - title_box[0]
    title_y = top - title_box[1]
    draw.text((title_x, title_y), title, font=title_font, fill=ACC)

    rule_w = 180
    rule_y = top + title_h + gap
    rule_x = (WIDTH - rule_w) // 2
    draw.rectangle((rule_x, rule_y, rule_x + rule_w - 1, rule_y + rule_h - 1), fill=LINE)

    tag_x = (WIDTH - tag_w) // 2 - tag_box[0]
    tag_y = rule_y + rule_h + gap - tag_box[1]
    draw.text((tag_x, tag_y), tagline, font=tag_font, fill=MUTE)

    quantized = image.quantize(colors=24, method=Image.Quantize.MEDIANCUT)
    quantized.save(OUT, format="PNG", optimize=True)
    LEGACY_OUT.write_bytes(OUT.read_bytes())
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
