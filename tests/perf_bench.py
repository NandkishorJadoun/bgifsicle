#!/usr/bin/env python3
"""Deterministic paired e2e perf regression check: bgifsicle vs gifsicle.

Generates 4 compact synthetic GIF fixtures in a temporary directory (no network,
no committed large binaries), runs interleaved paired timings, prints a Markdown
summary (and appends it to $GITHUB_STEP_SUMMARY when set), and fails if any
non-trivial workload falls below --min-ratio (default 0.80x of gifsicle).
"""

import argparse
import os
import statistics
import struct
import subprocess
import sys
import tempfile
import time


def lzw_compress(indices: bytes, min_cs: int) -> bytes:
    """Minimal pure-Python GIF LSB-first LZW encoder."""
    clear = 1 << min_cs
    eoi = clear + 1
    code_size = min_cs + 1
    next_code = eoi + 1
    table = {}

    bit_buf = 0
    bit_count = 0
    out = bytearray()

    def emit(code: int):
        nonlocal bit_buf, bit_count
        bit_buf |= code << bit_count
        bit_count += code_size
        while bit_count >= 8:
            out.append(bit_buf & 0xFF)
            bit_buf >>= 8
            bit_count -= 8

    emit(clear)
    if not indices:
        emit(eoi)
    else:
        w = bytes([indices[0]])
        for b in indices[1:]:
            k = w + bytes([b])
            if k in table:
                w = k
            else:
                emit(w[0] if len(w) == 1 else table[w])
                if next_code < 4096:
                    table[k] = next_code
                    next_code += 1
                    if next_code > (1 << code_size) and code_size < 12:
                        code_size += 1
                else:
                    emit(clear)
                    table.clear()
                    code_size = min_cs + 1
                    next_code = eoi + 1
                w = bytes([b])
        emit(w[0] if len(w) == 1 else table[w])
        emit(eoi)

    if bit_count > 0:
        out.append(bit_buf & 0xFF)

    blocks = bytearray([min_cs])
    for i in range(0, len(out), 255):
        chunk = out[i : i + 255]
        blocks.append(len(chunk))
        blocks.extend(chunk)
    blocks.append(0)
    return bytes(blocks)


def make_palette(seed: int, size: int = 256) -> bytes:
    pal = bytearray()
    for i in range(size):
        r = (i * 5 + seed * 37) & 0xFF
        g = (i * 3 + seed * 19 + 40) & 0xFF
        b = (i * 7 + seed * 53 + 90) & 0xFF
        pal.extend((r, g, b))
    return bytes(pal)


def gce_block(delay_cs: int, disposal: int, trans_idx=None) -> bytes:
    packed = (disposal & 0x07) << 2
    if trans_idx is not None:
        packed |= 1
        ti = trans_idx
    else:
        ti = 0
    return struct.pack("<BBBBHBB", 0x21, 0xF9, 4, packed, delay_cs, ti, 0)


def netscape_loop() -> bytes:
    return b"\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00"


def image_block(left, top, w, h, indices: bytes, lct=None) -> bytes:
    hdr = bytearray(struct.pack("<BHHHHB", 0x2C, left, top, w, h, 0))
    if lct is not None:
        hdr[9] = 0x87  # LCT flag + 256 entries (size=7)
        hdr.extend(lct)
    hdr.extend(lzw_compress(indices, 8))
    return bytes(hdr)


def build_gif(w: int, h: int, gct, frames) -> bytes:
    buf = bytearray(b"GIF89a")
    packed = 0xF7 if gct is not None else 0x70
    buf.extend(struct.pack("<HHBBB", w, h, packed, 0, 0))
    if gct is not None:
        buf.extend(gct)
    buf.extend(netscape_loop())
    for left, top, fw, fh, delay, disp, ti, lct, px in frames:
        buf.extend(gce_block(delay, disp, ti))
        buf.extend(image_block(left, top, fw, fh, px, lct=lct))
    buf.append(0x3B)
    return bytes(buf)


def gradient_rect(fw: int, fh: int, shift: int, trans_idx=None) -> bytes:
    out = bytearray(fw * fh)
    for y in range(fh):
        row = y * fw
        v = (y * 2 + shift) & 0xFF
        for x in range(fw):
            c = (x + v) & 0xFF
            if trans_idx is not None and c == trans_idx and (x + y) % 3 == 0:
                out[row + x] = trans_idx
            else:
                out[row + x] = (c + 1) & 0xFF if c == trans_idx else c
    return bytes(out)


def generate_fixtures(td: str):
    fixtures = {}

    # 1. multi_lct: 320x240, 20 frames, per-frame LCT, small delta sub-rects
    frames = []
    for i in range(20):
        lct = make_palette(i + 1)
        if i == 0:
            frames.append((0, 0, 320, 240, 5, 1, None, lct, gradient_rect(320, 240, i * 3)))
        else:
            x = (i * 11) % 240
            y = (i * 7) % 170
            frames.append((x, y, 48, 40, 5, 1, None, lct, gradient_rect(48, 40, i * 5)))
    p = os.path.join(td, "multi_lct.gif")
    with open(p, "wb") as f:
        f.write(build_gif(320, 240, None, frames))
    fixtures["multi_lct.gif"] = p

    # 2. disp_prev: 240x200, 24 frames, single GCT, transparent, disposal=previous
    gct = make_palette(11)
    frames = []
    for i in range(24):
        ti = (i % 8) + 1
        x = (i * 5) % 60
        y = (i * 4) % 40
        frames.append((x, y, 160, 140, 4, 3, ti, None, gradient_rect(160, 140, i * 7, trans_idx=ti)))
    p = os.path.join(td, "disp_prev.gif")
    with open(p, "wb") as f:
        f.write(build_gif(240, 200, gct, frames))
    fixtures["disp_prev.gif"] = p

    # 3. screencast: 400x300, 24 frames, single GCT, static bg + moving bar
    gct = make_palette(23)
    base = bytearray(400 * 300)
    for y in range(300):
        c = (y // 4) & 0x3F
        row = y * 400
        for x in range(400):
            base[row + x] = c
    frames = [(0, 0, 400, 300, 5, 1, None, None, bytes(base))]
    for i in range(1, 24):
        bar = bytearray(base)
        y0 = (i * 9) % 240
        for y in range(y0, y0 + 24):
            row = y * 400
            for x in range(40, 360):
                bar[row + x] = (i * 13 + x // 8) & 0xFF
        frames.append((0, 0, 400, 300, 5, 1, None, None, bytes(bar)))
    p = os.path.join(td, "screencast.gif")
    with open(p, "wb") as f:
        f.write(build_gif(400, 300, gct, frames))
    fixtures["screencast.gif"] = p

    # 4. large_lct: 480x360, 16 frames, per-frame LCT, full-frame updates
    frames = []
    for i in range(16):
        lct = make_palette(i * 3 + 5)
        frames.append((0, 0, 480, 360, 6, 1, None, lct, gradient_rect(480, 360, i * 11)))
    p = os.path.join(td, "large_lct.gif")
    with open(p, "wb") as f:
        f.write(build_gif(480, 360, None, frames))
    fixtures["large_lct.gif"] = p

    return fixtures


def time_cmd(cmd):
    t0 = time.perf_counter()
    r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t1 = time.perf_counter()
    return (t1 - t0) * 1000.0, r.returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bg", default="./bgifsicle", help="path to bgifsicle binary")
    ap.add_argument("--gs", default="/usr/bin/gifsicle", help="path to gifsicle binary")
    ap.add_argument("--runs", type=int, default=5, help="timed runs per tool (odd recommended)")
    ap.add_argument("--min-ratio", type=float, default=0.80, help="fail if gs/bg < min-ratio on workloads with gs >= --min-ms")
    ap.add_argument("--min-ms", type=float, default=3.0, help="minimum gifsicle median ms to enforce --min-ratio")
    ap.add_argument("--stat", choices=("min", "median"), default="min", help="summary statistic across runs (default: min)")
    ap.add_argument("--advisory", action="store_true", help="report table without failing exit code")
    args = ap.parse_args()

    bg = os.path.abspath(args.bg)
    gs = args.gs

    ops = [
        ("passthrough", []),
        ("-O1", ["-O1"]),
        ("-O2", ["-O2"]),
        ("-O3", ["-O3"]),
        ("--resize-width 200", ["--resize-width", "200"]),
        ("--colors 64", ["--colors", "64"]),
    ]

    lines = [
        "| Fixture | Op | `bgifsicle` | `gifsicle` | Speedup (`gs / bg`) | Status |",
        "| --- | --- | ---: | ---: | ---: | --- |",
    ]
    regressions = []

    with tempfile.TemporaryDirectory() as td:
        fixtures = generate_fixtures(td)
        for name, path in fixtures.items():
            for op_name, op_args in ops:
                bg_out = os.path.join(td, "bg.gif")
                gs_out = os.path.join(td, "gs.gif")
                bg_cmd = [bg] + op_args + [path, "-o", bg_out]
                gs_cmd = [gs] + op_args + [path, "-o", gs_out]

                # Warmup
                _, brc = time_cmd(bg_cmd)
                _, grc = time_cmd(gs_cmd)
                if brc != 0 or grc != 0:
                    lines.append(f"| `{name}` | `{op_name}` | ERR ({brc}) | ERR ({grc}) | — | FAIL |")
                    regressions.append((name, op_name, 0.0))
                    continue

                bg_t, gs_t = [], []
                for i in range(args.runs):
                    if i % 2 == 0:
                        bg_t.append(time_cmd(bg_cmd)[0])
                        gs_t.append(time_cmd(gs_cmd)[0])
                    else:
                        gs_t.append(time_cmd(gs_cmd)[0])
                        bg_t.append(time_cmd(bg_cmd)[0])

                bm = min(bg_t) if args.stat == "min" else statistics.median(bg_t)
                gm = min(gs_t) if args.stat == "min" else statistics.median(gs_t)
                sp = gm / bm if bm > 0 else 0.0
                if gm >= args.min_ms and sp < args.min_ratio:
                    status = "REGRESSION"
                    regressions.append((name, op_name, sp))
                elif sp >= 1.0:
                    status = "PASS"
                else:
                    status = "WARN"
                lines.append(f"| `{name}` | `{op_name}` | {bm:.2f} ms | {gm:.2f} ms | **{sp:.2f}×** | {status} |")

    report = "\n".join(lines) + "\n"
    print(report)
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a") as sf:
            sf.write("### Perf regression check (`bgifsicle` vs `gifsicle`)\n\n")
            sf.write(report)

    if regressions and not args.advisory:
        print(f"FAIL: {len(regressions)} perf regression(s) below {args.min_ratio:.2f}x", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
