#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BGIFSICLE="${BGIFSICLE:-$ROOT/bgifsicle}"
GIFSICLE="${GIFSICLE:-$(command -v gifsicle || true)}"
FIXTURES_DIR="$ROOT/tests/fixtures"

if [[ ! -x "$BGIFSICLE" ]]; then
    echo "error: bgifsicle binary not found at $BGIFSICLE (run 'blood build' first)" >&2
    exit 1
fi

if [[ -z "$GIFSICLE" ]]; then
    echo "error: reference 'gifsicle' binary not found in PATH" >&2
    exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
    echo "error: 'python3' not found in PATH" >&2
    exit 1
fi

shopt -s nullglob
gifs=("$FIXTURES_DIR"/*.gif "$FIXTURES_DIR"/*.GIF)

if [[ ${#gifs[@]} -eq 0 ]]; then
    echo "No real GIF fixtures found in $FIXTURES_DIR."
    echo "Drop one or more real .gif files into tests/fixtures/ and re-run."
    exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

pass=0
fail=0

normalize_info() {
    # Normalize filename header and palette/layout differences because gifsicle
    # re-packs color tables, drops unused LCTs, resets background to 0, and
    # renumbers unused transparent indices even on passthrough, while bgifsicle
    # preserves wire LZW bytes and original color tables verbatim.
    python3 -c '
import re, sys
out = []
for idx, line in enumerate(sys.stdin):
    if idx == 0:
        line = re.sub(r"^\* \S+", "* <out>", line)
    if re.match(r"^  (global color table \[\d+\]|background \d+)$", line.rstrip("\n")):
        continue
    if re.match(r"^    local color table \[\d+\]$", line.rstrip("\n")):
        continue
    line = re.sub(r" transparent \d+$", " transparent <idx>", line)
    out.append(line)
sys.stdout.write("".join(out))
' < "$1" > "$2"
}

verify_pixels_and_timing() {
    local ref_gif="$1"
    local out_gif="$2"
    local exact_frames="$3"
    python3 - "$ref_gif" "$out_gif" "$exact_frames" <<'PY'
import struct, sys

def read_ct(data, pos, bits):
    n = 1 << (bits + 1)
    return [tuple(data[pos + i * 3 : pos + i * 3 + 3]) for i in range(n)], pos + n * 3

def deinterlace(w, h, src):
    out = bytearray(w * h)
    src_row = 0
    for start, step in ((0, 8), (4, 8), (2, 4), (1, 2)):
        row = start
        while row < h:
            s_off = src_row * w
            if s_off >= len(src):
                return bytes(out)
            d_off = row * w
            n = min(w, len(src) - s_off)
            out[d_off : d_off + n] = src[s_off : s_off + n]
            src_row += 1
            row += step
    return bytes(out)

def decode_lzw(min_cs, raw):
    pos = 0
    buf = bytearray()
    while pos < len(raw):
        ln = raw[pos]
        pos += 1
        if ln == 0:
            break
        buf.extend(raw[pos : pos + ln])
        pos += ln
    clear = 1 << min_cs
    eoi = clear + 1
    cs = min_cs + 1
    nxt = eoi + 1
    tbl = {i: bytes([i]) for i in range(clear)}
    bb = nb = bp = 0
    prev = None
    out = bytearray()
    while True:
        while nb < cs and bp < len(buf):
            bb |= buf[bp] << nb
            nb += 8
            bp += 1
        if nb < cs:
            break
        code = bb & ((1 << cs) - 1)
        bb >>= cs
        nb -= cs
        if code == clear:
            cs = min_cs + 1
            nxt = eoi + 1
            tbl = {i: bytes([i]) for i in range(clear)}
            prev = None
            continue
        if code == eoi:
            break
        if code in tbl:
            entry = tbl[code]
        elif code == nxt and prev is not None:
            entry = prev + prev[:1]
        else:
            raise ValueError(f"corrupt LZW code {code} (next={nxt})")
        out.extend(entry)
        if prev is not None and nxt < 4096:
            tbl[nxt] = prev + entry[:1]
            nxt += 1
            if nxt == (1 << cs) and cs < 12:
                cs += 1
        prev = entry
    return bytes(out)

def render_gif(path):
    d = open(path, "rb").read()
    if d[:6] not in (b"GIF87a", b"GIF89a"):
        raise ValueError(f"{path}: bad header")
    w, h, packed, _bg, _par = struct.unpack_from("<HHBBB", d, 6)
    pos = 13
    gct = None
    if packed & 0x80:
        gct, pos = read_ct(d, pos, packed & 7)
    canvas = [(0, 0, 0, 0)] * (w * h)
    saved = None
    gce = (0, 0, None)
    frames = []
    while pos < len(d):
        tok = d[pos]
        pos += 1
        if tok == 0x3B:
            break
        if tok == 0x21:
            lbl = d[pos]
            pos += 1
            if lbl == 0xF9:
                ln = d[pos]
                pos += 1
                gp, delay, ti = struct.unpack_from("<BHB", d, pos)
                pos += ln
                gce = ((gp >> 2) & 7, delay, ti if (gp & 1) else None)
                while d[pos] != 0:
                    pos += 1 + d[pos]
                pos += 1
            else:
                while d[pos] != 0:
                    pos += 1 + d[pos]
                pos += 1
        elif tok == 0x2C:
            left, top, fw, fh, ip = struct.unpack_from("<HHHHB", d, pos)
            pos += 9
            ct = gct
            if ip & 0x80:
                ct, pos = read_ct(d, pos, ip & 7)
            min_cs = d[pos]
            pos += 1
            st = pos
            while d[pos] != 0:
                pos += 1 + d[pos]
            pos += 1
            px = decode_lzw(min_cs, d[st:pos])
            if ip & 0x40:
                px = deinterlace(fw, fh, px)
            disp, delay, ti = gce
            if disp == 3:
                saved = canvas[:]
            for dy in range(fh):
                y = top + dy
                if y >= h:
                    break
                for dx in range(fw):
                    x = left + dx
                    if x >= w:
                        break
                    idx = px[dy * fw + dx]
                    if ti is not None and idx == ti:
                        continue
                    r, g, b = ct[idx]
                    canvas[y * w + x] = (r, g, b, 255)
            frames.append((tuple(canvas), delay))
            if disp == 2:
                for dy in range(fh):
                    y = top + dy
                    if y >= h:
                        break
                    for dx in range(fw):
                        x = left + dx
                        if x >= w:
                            break
                        canvas[y * w + x] = (0, 0, 0, 0)
            elif disp == 3 and saved is not None:
                canvas = saved
            gce = (0, 0, None)
        else:
            raise ValueError(f"{path}: unexpected block 0x{tok:02x}")
    return (w, h), frames

def coalesce(frames):
    out = []
    for px, delay in frames:
        if out and out[-1][0] == px:
            out[-1] = (px, out[-1][1] + delay)
        else:
            out.append((px, delay))
    return out

ref_sz, ref_f = render_gif(sys.argv[1])
out_sz, out_f = render_gif(sys.argv[2])
exact_frames = sys.argv[3] == "1"

if ref_sz != out_sz:
    print(f"canvas size mismatch: ref={ref_sz} out={out_sz}")
    sys.exit(1)

if exact_frames:
    if len(ref_f) != len(out_f):
        print(f"frame count mismatch: ref={len(ref_f)} out={len(out_f)}")
        sys.exit(1)
    for i, ((rp, rd), (op, od)) in enumerate(zip(ref_f, out_f)):
        if rd != od:
            print(f"frame {i} delay mismatch: ref={rd} out={od}")
            sys.exit(1)
        if rp != op:
            diffs = sum(a != b for a, b in zip(rp, op))
            print(f"frame {i} pixel mismatch: {diffs} pixels differ")
            sys.exit(1)
else:
    rc = coalesce(ref_f)
    oc = coalesce(out_f)
    if len(rc) != len(oc):
        print(f"coalesced timeline mismatch: ref={len(rc)} frames ({[d for _, d in rc]}) out={len(oc)} frames ({[d for _, d in oc]})")
        sys.exit(1)
    for i, ((rp, rd), (op, od)) in enumerate(zip(rc, oc)):
        if rd != od:
            print(f"timeline step {i} delay mismatch: ref={rd} out={od}")
            sys.exit(1)
        if rp != op:
            diffs = sum(a != b for a, b in zip(rp, op))
            print(f"timeline step {i} pixel mismatch: {diffs} pixels differ")
            sys.exit(1)
PY
}

compare_info() {
    local label="$1"
    local file="$2"
    "$GIFSICLE" --info "$file" > "$tmp/ref.info"
    "$BGIFSICLE" --info "$file" > "$tmp/out.info"
    if diff -u "$tmp/ref.info" "$tmp/out.info" > "$tmp/diff.txt"; then
        echo "PASS  [$label] --info matches gifsicle"
        pass=$((pass + 1))
    else
        echo "FAIL  [$label] --info differs from gifsicle:"
        cat "$tmp/diff.txt"
        fail=$((fail + 1))
    fi
}

check_roundtrip() {
    local label="$1"
    shift
    "$BGIFSICLE" "$@" -o "$tmp/b.gif"
    "$GIFSICLE" "$@" -o "$tmp/g.gif"
    "$GIFSICLE" --info "$tmp/b.gif" > "$tmp/b.raw.info"
    "$GIFSICLE" --info "$tmp/g.gif" > "$tmp/g.raw.info"
    normalize_info "$tmp/b.raw.info" "$tmp/b.info"
    normalize_info "$tmp/g.raw.info" "$tmp/g.info"
    if diff -u "$tmp/g.info" "$tmp/b.info" > "$tmp/diff.txt"; then
        if err="$(verify_pixels_and_timing "$tmp/g.gif" "$tmp/b.gif" 1)"; then
            echo "PASS  [$label] matches gifsicle structure, pixels, and timing"
            pass=$((pass + 1))
        else
            echo "FAIL  [$label] pixel/timing differs from gifsicle: $err"
            fail=$((fail + 1))
        fi
    else
        echo "FAIL  [$label] structure differs in gifsicle --info:"
        cat "$tmp/diff.txt"
        fail=$((fail + 1))
    fi
}

check_opt_exact() {
    local label="$1"
    local gif="$2"
    local flag="$3"
    local exact_frames="$4"
    "$BGIFSICLE" "$flag" "$gif" -o "$tmp/b.opt.gif"
    "$GIFSICLE" --info "$tmp/b.opt.gif" > "$tmp/b.opt.info"
    if err="$(verify_pixels_and_timing "$gif" "$tmp/b.opt.gif" "$exact_frames")"; then
        echo "PASS  [$label $flag] pixel-exact & timing-exact ($(wc -c < "$tmp/b.opt.gif") bytes)"
        pass=$((pass + 1))
    else
        echo "FAIL  [$label $flag] $err"
        fail=$((fail + 1))
    fi
}

for gif in "${gifs[@]}"; do
    name="$(basename "$gif")"
    compare_info "$name" "$gif"
    check_roundtrip "$name passthrough" "$gif"
    check_roundtrip "$name --delay 12" --delay 12 "$gif"
    check_roundtrip "$name --loopcount=3" --loopcount=3 "$gif"
    check_roundtrip "$name --no-comments -c hello" --no-comments -c "hello" "$gif"
    check_roundtrip "$name #0" "$gif" '#0'
    check_roundtrip "$name #-1" "$gif" '#-1'
    check_opt_exact "$name" "$gif" -U 1
    check_opt_exact "$name" "$gif" -O1 0
    check_opt_exact "$name" "$gif" -O2 0
    check_opt_exact "$name" "$gif" -O3 0
done

if [[ -f "$FIXTURES_DIR/basic_meta.gif" ]]; then
    "$BGIFSICLE" "$FIXTURES_DIR/basic_meta.gif" -n renamed '#1' -o "$tmp/b.rn1.gif"
    if "$GIFSICLE" --info "$tmp/b.rn1.gif" | grep -q '  + image #0 #renamed '; then
        echo "PASS  [basic_meta.gif -n renamed #1] preserves positional frame name"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif -n renamed #1] missing #renamed on frame #0"
        "$GIFSICLE" --info "$tmp/b.rn1.gif"
        fail=$((fail + 1))
    fi

    "$BGIFSICLE" "$FIXTURES_DIR/basic_meta.gif" --no-comments -d 10 -c hi '#0' -d 20 -c bye '#1' -o "$tmp/b.pos.gif"
    "$GIFSICLE" "$FIXTURES_DIR/basic_meta.gif" --no-comments -d 10 -c hi '#0' -d 20 -c bye '#1' -o "$tmp/g.pos.gif"
    "$GIFSICLE" --info "$tmp/b.pos.gif" > "$tmp/b.pos.raw"
    "$GIFSICLE" --info "$tmp/g.pos.gif" > "$tmp/g.pos.raw"
    normalize_info "$tmp/b.pos.raw" "$tmp/b.pos.info"
    normalize_info "$tmp/g.pos.raw" "$tmp/g.pos.info"
    if diff -u "$tmp/g.pos.info" "$tmp/b.pos.info" > "$tmp/diff.txt" && verify_pixels_and_timing "$tmp/g.pos.gif" "$tmp/b.pos.gif" 1; then
        echo "PASS  [basic_meta.gif positional -d/-c] matches gifsicle structure, pixels, and timing"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif positional -d/-c] differs from gifsicle"
        cat "$tmp/diff.txt"
        fail=$((fail + 1))
    fi

    for crop_arg in "1,1+4x4" "1,1-5,5"; do
        "$BGIFSICLE" --crop "$crop_arg" "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.crop.gif"
        "$GIFSICLE" --crop "$crop_arg" "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/g.crop.gif"
        if verify_pixels_and_timing "$tmp/g.crop.gif" "$tmp/b.crop.gif" 1; then
            echo "PASS  [basic_meta.gif --crop $crop_arg] matches gifsicle pixels and timing"
            pass=$((pass + 1))
        else
            echo "FAIL  [basic_meta.gif --crop $crop_arg] differs from gifsicle"
            fail=$((fail + 1))
        fi
    done

    for iflag in --cinfo --xinfo --sinfo; do
        "$GIFSICLE" "$iflag" "$FIXTURES_DIR/basic_meta.gif" > "$tmp/g.if"
        "$BGIFSICLE" "$iflag" "$FIXTURES_DIR/basic_meta.gif" > "$tmp/b.if"
        if diff -u "$tmp/g.if" "$tmp/b.if" > "$tmp/diff.txt"; then
            echo "PASS  [basic_meta.gif $iflag] matches gifsicle exactly"
            pass=$((pass + 1))
        else
            echo "FAIL  [basic_meta.gif $iflag] differs from gifsicle:"
            cat "$tmp/diff.txt"
            fail=$((fail + 1))
        fi
    done

    "$BGIFSICLE" -i "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.int.gif"
    "$GIFSICLE" -i "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/g.int.gif"
    if "$GIFSICLE" --info "$tmp/b.int.gif" | grep -q 'interlaced' && verify_pixels_and_timing "$tmp/g.int.gif" "$tmp/b.int.gif" 1; then
        echo "PASS  [basic_meta.gif -i] interlaced pixels and timing match gifsicle"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif -i] mismatch"
        fail=$((fail + 1))
    fi

    "$BGIFSICLE" --change-color '#FF0000' '#00FFFF' "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.cc.gif"
    if "$GIFSICLE" --cinfo "$tmp/b.cc.gif" | grep -q '#00FFFF'; then
        echo "PASS  [basic_meta.gif --change-color] updated palette entry"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif --change-color] missing #00FFFF"
        fail=$((fail + 1))
    fi

    "$BGIFSICLE" --use-exact-colormap bw "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.bw.gif"
    if "$GIFSICLE" --cinfo "$tmp/b.bw.gif" | grep -q '#FFFFFF'; then
        echo "PASS  [basic_meta.gif --use-exact-colormap bw] validates"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif --use-exact-colormap bw] invalid palette"
        fail=$((fail + 1))
    fi

    mkdir -p "$tmp/ebn"
    cp "$FIXTURES_DIR/basic_meta.gif" "$tmp/ebn/anim.gif"
    "$BGIFSICLE" -E "$tmp/ebn/anim.gif"
    if [[ -f "$tmp/ebn/anim.gif.hero" && -f "$tmp/ebn/anim.gif.001" ]]; then
        echo "PASS  [basic_meta.gif -E] wrote anim.gif.hero and anim.gif.001"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif -E] expected named explode files"
        fail=$((fail + 1))
    fi

    "$BGIFSICLE" --app-extension MYAPP2.0 hello --extension 250 world "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.ext.gif"
    if "$GIFSICLE" --xinfo "$tmp/b.ext.gif" | grep -q "app 'MYAPP2.0'" && "$GIFSICLE" --xinfo "$tmp/b.ext.gif" | grep -q "0xFA"; then
        echo "PASS  [basic_meta.gif --app-extension/--extension] validates in gifsicle --xinfo"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif --app-extension/--extension] missing extensions"
        fail=$((fail + 1))
    fi
fi

if [[ -f "$FIXTURES_DIR/interlaced.gif" ]]; then
    for xform in --rotate-90 --rotate-180 --rotate-270 --flip-horizontal --flip-vertical; do
        "$BGIFSICLE" "$xform" "$FIXTURES_DIR/interlaced.gif" -o "$tmp/b.xf.gif"
        "$GIFSICLE" "$xform" "$FIXTURES_DIR/interlaced.gif" -o "$tmp/g.xf.gif"
        if verify_pixels_and_timing "$tmp/g.xf.gif" "$tmp/b.xf.gif" 1; then
            echo "PASS  [interlaced.gif $xform] matches gifsicle pixels and timing"
            pass=$((pass + 1))
        else
            echo "FAIL  [interlaced.gif $xform] differs from gifsicle"
            fail=$((fail + 1))
        fi
    done

    for spec in "--resize:12x_:12x14" "--resize-fit:5x5:4x5" "--resize-touch:16x16:14x16" "--scale:0.5x2:4x18"; do
        IFS=: read -r rflag rval expect <<< "$spec"
        "$BGIFSICLE" "$rflag" "$rval" "$FIXTURES_DIR/interlaced.gif" -o "$tmp/b.rs.gif"
        if "$GIFSICLE" --info "$tmp/b.rs.gif" | grep -q "logical screen $expect"; then
            echo "PASS  [interlaced.gif $rflag $rval] screen $expect"
            pass=$((pass + 1))
        else
            echo "FAIL  [interlaced.gif $rflag $rval] expected $expect"
            "$GIFSICLE" --info "$tmp/b.rs.gif"
            fail=$((fail + 1))
        fi
    done
fi

if [[ -f "$FIXTURES_DIR/multi_lct_349.gif" ]]; then
    "$BGIFSICLE" --colors 16 --dither "$FIXTURES_DIR/multi_lct_349.gif" -o "$tmp/b.k16.gif"
    if "$GIFSICLE" --info "$tmp/b.k16.gif" | grep -q 'global color table \[16\]'; then
        echo "PASS  [multi_lct_349.gif --colors 16 --dither] validates with GCT [16]"
        pass=$((pass + 1))
    else
        echo "FAIL  [multi_lct_349.gif --colors 16 --dither] unexpected color table"
        "$GIFSICLE" --info "$tmp/b.k16.gif"
        fail=$((fail + 1))
    fi
fi

# End-to-end --lossy test on a deterministic noisy gradient
python3 - "$tmp/noisy.gif" <<'PY'
import struct, sys
w, h = 96, 64
gct = [(i, i, i) for i in range(256)]
seed = 1234567
px = bytearray(w * h)
for y in range(h):
    for x in range(w):
        seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
        noise = (seed >> 16) % 28
        base = (x * 180) // w + (y * 45) // h
        px[y * w + x] = min(255, base + noise)
cl, eoi, cs, maxc = 256, 257, 9, 512
bits = nbits = 0; buf = bytearray()
def emit(c):
    global bits, nbits
    bits |= c << nbits; nbits += cs
    while nbits >= 8: buf.append(bits & 0xFF); bits >>= 8; nbits -= 8
emit(cl); cnt = 0
for b in px:
    emit(b); cnt += 1
    if cnt >= maxc - eoi - 2: emit(cl); cnt = 0
emit(eoi)
if nbits > 0: buf.append(bits & 0xFF)
sb = bytearray()
for i in range(0, len(buf), 255):
    ch = buf[i:i+255]; sb.append(len(ch)); sb += ch
sb.append(0)
out = bytearray(b"GIF89a") + struct.pack("<HHBBB", w, h, 0xF7, 0, 0)
out += b"".join(bytes(c) for c in gct)
out += bytes([0x2C]) + struct.pack("<HHHHB", 0, 0, w, h, 0) + bytes([8]) + sb + b";"
open(sys.argv[1], "wb").write(out)
PY
"$GIFSICLE" "$tmp/noisy.gif" -o "$tmp/noisy.base.gif"
"$BGIFSICLE" --lossy=20 "$tmp/noisy.base.gif" -o "$tmp/noisy.l20.gif"
"$BGIFSICLE" --lossy=80 "$tmp/noisy.base.gif" -o "$tmp/noisy.l80.gif"
"$GIFSICLE" --info "$tmp/noisy.l20.gif" >/dev/null
"$GIFSICLE" --info "$tmp/noisy.l80.gif" >/dev/null
sz_base="$(wc -c < "$tmp/noisy.base.gif")"
sz_l20="$(wc -c < "$tmp/noisy.l20.gif")"
sz_l80="$(wc -c < "$tmp/noisy.l80.gif")"
if [[ "$sz_l20" -lt "$sz_base" && "$sz_l80" -lt "$sz_l20" ]]; then
    echo "PASS  [noisy --lossy] base=$sz_base > l20=$sz_l20 > l80=$sz_l80 bytes"
    pass=$((pass + 1))
else
    echo "FAIL  [noisy --lossy] expected base > l20 > l80, got base=$sz_base l20=$sz_l20 l80=$sz_l80"
    fail=$((fail + 1))
fi

if [[ -f "$FIXTURES_DIR/basic_meta.gif" ]]; then
    "$BGIFSICLE" --transform-colormap "awk '{print 255-\$1, 255-\$2, 255-\$3}'" "$FIXTURES_DIR/basic_meta.gif" -o "$tmp/b.tcm.gif"
    if "$GIFSICLE" --cinfo "$tmp/b.tcm.gif" | grep -q '#FFFFFF'; then
        echo "PASS  [basic_meta.gif --transform-colormap] inverted palette entries"
        pass=$((pass + 1))
    else
        echo "FAIL  [basic_meta.gif --transform-colormap] expected #FFFFFF in inverted GCT"
        "$GIFSICLE" --cinfo "$tmp/b.tcm.gif"
        fail=$((fail + 1))
    fi
fi

if [[ -f "$FIXTURES_DIR/interlaced.gif" ]]; then
    cat "$FIXTURES_DIR/interlaced.gif" "$FIXTURES_DIR/interlaced.gif" > "$tmp/multi.gif"
    "$BGIFSICLE" --multifile --careful "$tmp/multi.gif" -o "$tmp/b.multi.gif"
    if "$GIFSICLE" --info "$tmp/b.multi.gif" | grep -q '2 images'; then
        echo "PASS  [--multifile --careful] merged concatenated GIF streams"
        pass=$((pass + 1))
    else
        echo "FAIL  [--multifile --careful] expected 2 images"
        "$GIFSICLE" --info "$tmp/b.multi.gif"
        fail=$((fail + 1))
    fi

    "$BGIFSICLE" -w --no-ignore-errors -j2 --same-delay --no-crop "$FIXTURES_DIR/interlaced.gif" -o "$tmp/b.compat.gif"
    if "$GIFSICLE" --info "$tmp/b.compat.gif" | grep -q '1 image'; then
        echo "PASS  [-w --no-ignore-errors -j2 --same-*/--no-*] flags accepted cleanly"
        pass=$((pass + 1))
    else
        echo "FAIL  [-w --no-ignore-errors -j2 --same-*/--no-*] unexpected output"
        fail=$((fail + 1))
    fi
fi

if [[ ${#gifs[@]} -ge 2 ]]; then
    check_roundtrip "merge first two" "${gifs[0]}" "${gifs[1]}"
fi

echo ""
echo "Summary: $pass passed, $fail failed"
if [[ $fail -gt 0 ]]; then
    exit 1
fi
