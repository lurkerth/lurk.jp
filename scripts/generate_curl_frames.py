#!/usr/bin/env python3
"""Rebuild committed curl homepage frames from the canonical 反 mask."""

from __future__ import annotations

import json
from math import hypot
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "functions" / "_curl_frames.js"

MASK_ROWS = [
    "....#########################.",
    "....#########################.",
    "....#########################.",
    "....#########################.",
    "....####......................",
    "....####......................",
    "....####......................",
    "....####......................",
    "....####......................",
    "....#######################...",
    "....#######################...",
    "....#######################...",
    "....#######################...",
    "....####.#####........####....",
    "....####..####.......#####....",
    "....####..#####......####.....",
    "...####....####.....#####.....",
    "...####....#####...#####......",
    "...####.....#####..#####......",
    "...####.....###########.......",
    "...####......#########........",
    "...####.......########........",
    "..####........#######.........",
    "..####.......##########.......",
    "..####.....##############.....",
    ".#####..####################..",
    ".####.##########...###########",
    "#####..#######.......########.",
    ".###...#####...........#####..",
    "...#....##...............###..",
]

S1 = [(4.2, 2.0), (28.6, 2.0)]
S2 = [
    (5.8, 1.2),
    (5.8, 8.0),
    (5.7, 14.0),
    (5.4, 18.0),
    (4.6, 22.0),
    (3.6, 25.5),
    (2.6, 28.2),
    (3.0, 29.4),
]
S3 = [
    (6.2, 10.6),
    (14.0, 10.6),
    (25.8, 10.8),
    (24.2, 12.8),
    (23.2, 15.0),
    (21.6, 18.0),
    (19.6, 20.2),
    (17.6, 22.2),
    (15.2, 24.2),
    (13.0, 25.6),
    (10.8, 27.2),
    (9.2, 29.0),
]
S4 = [
    (11.1, 12.7),
    (12.1, 15.0),
    (13.8, 18.0),
    (15.6, 20.2),
    (17.8, 22.4),
    (20.4, 24.4),
    (22.6, 25.8),
    (24.6, 27.4),
    (26.4, 29.2),
]
POLYS = [S1, S2, S3, S4]

H = 30
W = 30
CANVAS = 36
STROKE_FRAMES = (10, 12, 16, 12)
HOLD_FRAMES = 2
TIP_WINDOW = 0.09
FRAME_DELAY_MS = 48

GOLD = "\x1b[38;2;240;210;100m"
TIP = "\x1b[38;2;255;245;192m"
LURK = "\x1b[38;2;212;208;200m"
TAG = "\x1b[38;2;156;157;181m"
RESET = "\x1b[0m"

TAGLINE = "not many people get here. good eye."


def load_mask() -> list[list[bool]]:
    if len(MASK_ROWS) != H or any(len(row) != W for row in MASK_ROWS):
        raise SystemExit("canonical mask must be 30x30")
    return [[cell == "#" for cell in row] for row in MASK_ROWS]


def proj(poly: list[tuple[float, float]], px: float, py: float) -> tuple[float, float]:
    seglen = [
        hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1])
        for i in range(len(poly) - 1)
    ]
    total = sum(seglen) or 1.0
    best_d = 1e9
    best_s = 0.0
    acc = 0.0
    for i, length in enumerate(seglen):
        ax, ay = poly[i]
        vx = poly[i + 1][0] - ax
        vy = poly[i + 1][1] - ay
        length2 = vx * vx + vy * vy
        t = 0.0 if length2 == 0 else ((px - ax) * vx + (py - ay) * vy) / length2
        t = min(1.0, max(0.0, t))
        qx, qy = ax + t * vx, ay + t * vy
        dist = hypot(px - qx, py - qy)
        if dist < best_d:
            best_d = dist
            best_s = (acc + t * length) / total
        acc += length
    return best_d, best_s


def segment(mask: list[list[bool]]):
    members = [[[False] * W for _ in range(H)] for _ in range(4)]
    prog = [[[0.0] * W for _ in range(H)] for _ in range(4)]
    for y in range(H):
        for x in range(W):
            if not mask[y][x]:
                continue
            px, py = x + 0.5, y + 0.5
            ds = [proj(poly, px, py) for poly in POLYS]
            cand: list[int] = []
            if py < 4.15:
                cand.append(0)
            if py >= 3.6 and px < 8.3 and not (py < 4.15 and px > 8.0):
                cand.append(1)
            if py >= 8.4 and px >= 6.6:
                cand.extend((2, 3))
            if not cand:
                cand = [min(range(4), key=lambda i: ds[i][0])]
            if 1 in cand and (2 in cand or 3 in cand):
                d2 = ds[1][0]
                dother = min(ds[2][0], ds[3][0])
                if d2 <= dother + 0.4:
                    cand = [c for c in cand if c not in (2, 3)]
                else:
                    cand = [c for c in cand if c != 1]
            if 2 in cand and 3 in cand:
                d3, d4 = ds[2][0], ds[3][0]
                if abs(d3 - d4) > 1.15:
                    cand = [c for c in cand if c != (3 if d3 < d4 else 2)]
            if py >= 12.6 and px < 15.5 and 3 in cand and ds[3][0] <= ds[2][0] + 0.35:
                cand = [c for c in cand if c != 2]
            for stroke in cand:
                members[stroke][y][x] = True
                prog[stroke][y][x] = ds[stroke][1]
    return members, prog


def half_block(top: bool, bottom: bool) -> str:
    if top and bottom:
        return "█"
    if top:
        return "▀"
    if bottom:
        return "▄"
    return " "


def paint_row(glyphs: list[str], tips: list[bool]) -> str:
    out: list[str] = []
    current = None
    for glyph, tip in zip(glyphs, tips):
        if glyph == " ":
            if current is not None:
                out.append(RESET)
                current = None
            out.append(" ")
            continue
        color = TIP if tip else GOLD
        if color != current:
            out.append(color)
            current = color
        out.append(glyph)
    if current is not None:
        out.append(RESET)
    return "".join(out)


def render_kanji(
    mask: list[list[bool]],
    members,
    prog,
    stroke_t: list[float],
    drawing: int | None,
) -> list[str]:
    visible = [[False] * W for _ in range(H)]
    tip_px = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if not mask[y][x]:
                continue
            shown = False
            for stroke in range(4):
                if (
                    members[stroke][y][x]
                    and stroke_t[stroke] > 0
                    and stroke_t[stroke] + 1e-9 >= prog[stroke][y][x]
                ):
                    shown = True
                    break
            visible[y][x] = shown
            if (
                shown
                and drawing is not None
                and members[drawing][y][x]
                and stroke_t[drawing] + 1e-9 >= prog[drawing][y][x]
                and prog[drawing][y][x] >= stroke_t[drawing] - TIP_WINDOW
            ):
                tip_px[y][x] = True

    pad = " " * ((CANVAS - W) // 2)
    rows = []
    for row in range(15):
        glyphs = []
        tips = []
        for x in range(W):
            top = visible[row * 2][x]
            bottom = visible[row * 2 + 1][x]
            glyphs.append(half_block(top, bottom))
            tips.append(tip_px[row * 2][x] or tip_px[row * 2 + 1][x])
        painted = pad + paint_row(glyphs, tips)
        rows.append(painted + (" " * (CANVAS - (len(pad) + W))))
    return rows


def text_lines() -> list[str]:
    word = f"{LURK}lurk{GOLD}.jp{RESET}"
    tag = f"{TAG}{TAGLINE}{RESET}"
    word_pad = " " * ((CANVAS - len("lurk.jp")) // 2)
    tag_pad = " " * ((CANVAS - len(TAGLINE)) // 2)
    return ["", word_pad + word, tag_pad + tag]


def card(kanji_rows: list[str], with_text: bool) -> str:
    lines = list(kanji_rows)
    if with_text:
        lines.extend(text_lines())
    return "\n".join(lines) + "\n"


def stroke_progress_frames() -> list[tuple[list[float], int | None, bool]]:
    frames: list[tuple[list[float], int | None, bool]] = []
    done = [0.0, 0.0, 0.0, 0.0]
    for stroke, count in enumerate(STROKE_FRAMES):
        for step in range(1, count + 1):
            t = step / count
            current = list(done)
            current[stroke] = t
            drawing = None if step == count else stroke
            frames.append((current, drawing, False))
        done[stroke] = 1.0
    for _ in range(HOLD_FRAMES):
        frames.append(([1.0, 1.0, 1.0, 1.0], None, False))
    frames.append(([1.0, 1.0, 1.0, 1.0], None, True))
    return frames


def settled_mask_rows(mask: list[list[bool]]) -> list[str]:
    rows = []
    for row in range(15):
        glyphs = [
            half_block(mask[row * 2][x], mask[row * 2 + 1][x]) for x in range(W)
        ]
        rows.append("".join(glyphs))
    return rows


def js_module(frames: list[str], static_card: str) -> str:
    encoded = ",\n".join(f"  {json.dumps(frame, ensure_ascii=False)}" for frame in frames)
    return (
        f"export const FRAME_DELAY_MS = {FRAME_DELAY_MS};\n"
        f"export const STATIC_CARD = {json.dumps(static_card, ensure_ascii=False)};\n"
        f"export const FRAMES = [\n{encoded}\n];\n"
    )


def main() -> None:
    mask = load_mask()
    members, prog = segment(mask)
    frames = []
    mid_stroke3 = None
    last_plain = None
    for index, (stroke_t, drawing, with_text) in enumerate(stroke_progress_frames()):
        kanji = render_kanji(mask, members, prog, stroke_t, drawing)
        frames.append(card(kanji, with_text))
        if drawing == 2 and stroke_t[2] >= 0.45 and mid_stroke3 is None:
            mid_stroke3 = kanji
        if with_text:
            last_plain = kanji

    settled = render_kanji(mask, members, prog, [1.0, 1.0, 1.0, 1.0], None)
    expected = settled_mask_rows(mask)
    pad = (CANVAS - W) // 2
    got = [strip_ansi(row)[pad : pad + W].rstrip() for row in settled]
    want = [row.rstrip() for row in expected]
    if got != want:
        raise SystemExit("settled glyph does not match the canonical mask")

    assigned = [
        [any(members[s][y][x] for s in range(4)) for x in range(W)] for y in range(H)
    ]
    missing = sum(
        1 for y in range(H) for x in range(W) if mask[y][x] and not assigned[y][x]
    )
    if missing:
        raise SystemExit(f"{missing} mask pixels have no stroke")

    static_card = frames[-1]
    OUT.write_text(js_module(frames, static_card), encoding="utf-8")

    duration_ms = (len(frames) - 1) * FRAME_DELAY_MS
    print(f"wrote {OUT.relative_to(ROOT)}")
    print(f"frames {len(frames)} delay {FRAME_DELAY_MS}ms span {duration_ms}ms")
    print("settled card")
    print(strip_ansi(static_card), end="")
    if mid_stroke3 is not None:
        print("mid-stroke-3")
        print("\n".join(strip_ansi(row) for row in mid_stroke3))
    if last_plain is None:
        raise SystemExit("missing final text frame")


def strip_ansi(text: str) -> str:
    out = []
    i = 0
    while i < len(text):
        if text[i] == "\x1b":
            i += 1
            if i < len(text) and text[i] == "[":
                i += 1
                while i < len(text) and not text[i].isalpha():
                    i += 1
                i += 1
            continue
        out.append(text[i])
        i += 1
    return "".join(out)


if __name__ == "__main__":
    main()
