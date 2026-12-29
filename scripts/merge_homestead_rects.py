#!/usr/bin/env python3
"""Merge contiguous same-fill rectangles inside homestead SVG path data."""

from __future__ import annotations

import argparse
import re
from pathlib import Path

RECT_RE = re.compile(r"M(-?\d+) (-?\d+)h(-?\d+)v(-?\d+)h(-?\d+)z")
PATH_D_RE = re.compile(r'(<path\b[^>]*\bd=")([^"]*)(")', re.I)


def parse_rects(d: str) -> list[tuple[int, int, int, int]] | None:
    rects: list[tuple[int, int, int, int]] = []
    pos = 0
    for match in RECT_RE.finditer(d):
        if match.start() != pos:
            return None
        x, y, w, h, back = (int(match.group(i)) for i in range(1, 6))
        if w <= 0 or h <= 0 or back != -w:
            return None
        rects.append((x, y, w, h))
        pos = match.end()
    if pos != len(d) or not rects:
        return None
    return rects


def encode_rects(rects: list[tuple[int, int, int, int]]) -> str:
    return "".join(f"M{x} {y}h{w}v{h}h{-w}z" for x, y, w, h in rects)


def merge_vertical(rects: list[tuple[int, int, int, int]]) -> list[tuple[int, int, int, int]]:
    unused = list(rects)
    merged: list[tuple[int, int, int, int]] = []
    while unused:
        x, y, w, h = unused.pop(0)
        changed = True
        while changed:
            changed = False
            for i, (x2, y2, w2, h2) in enumerate(unused):
                if x2 == x and w2 == w and y2 == y + h:
                    h += h2
                    unused.pop(i)
                    changed = True
                    break
                if x2 == x and w2 == w and y2 + h2 == y:
                    y = y2
                    h += h2
                    unused.pop(i)
                    changed = True
                    break
        merged.append((x, y, w, h))
    return merged


def merge_horizontal(rects: list[tuple[int, int, int, int]]) -> list[tuple[int, int, int, int]]:
    unused = list(rects)
    merged: list[tuple[int, int, int, int]] = []
    while unused:
        x, y, w, h = unused.pop(0)
        changed = True
        while changed:
            changed = False
            for i, (x2, y2, w2, h2) in enumerate(unused):
                if y2 == y and h2 == h and x2 == x + w:
                    w += w2
                    unused.pop(i)
                    changed = True
                    break
                if y2 == y and h2 == h and x2 + w2 == x:
                    x = x2
                    w += w2
                    unused.pop(i)
                    changed = True
                    break
        merged.append((x, y, w, h))
    return merged


def merge_rects(rects: list[tuple[int, int, int, int]]) -> list[tuple[int, int, int, int]]:
    current = list(rects)
    while True:
        nxt = merge_horizontal(merge_vertical(current))
        if nxt == current:
            return nxt
        current = nxt


def merge_path_d(d: str) -> str:
    rects = parse_rects(d)
    if rects is None:
        return d
    return encode_rects(merge_rects(rects))


def merge_svg(svg: str) -> str:
    def replace(match: re.Match[str]) -> str:
        return f"{match.group(1)}{merge_path_d(match.group(2))}{match.group(3)}"

    return PATH_D_RE.sub(replace, svg)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "path",
        nargs="?",
        default="layouts/partials/homestead-scene.html",
        help="Homestead partial to rewrite in place",
    )
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    path = Path(args.path)
    original = path.read_text()
    updated = merge_svg(original)
    print(f"{path}: {len(original.encode())} -> {len(updated.encode())} bytes")
    if not args.dry_run and updated != original:
        path.write_text(updated)


if __name__ == "__main__":
    main()
