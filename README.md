# bgifsicle

A from-scratch rewrite of [gifsicle](https://www.lcdf.org/gifsicle/) in [Blood](https://blood-lang.org), the systems programming language.

> **Status: v1 implemented.** `bgifsicle` now includes a pure-Blood GIF87a/GIF89a codec, LZW encoder/decoder, `gifsicle`-compatible CLI for inspection and lossless metadata/frame editing, unit tests, and a differential test harness against `gifsicle 1.96`.

## Why

`gifsicle` is the dependable Swiss-army knife for GIFs: inspect, optimize, resize, crop, and re-time animations from the command line. `bgifsicle` aims to be a compatible replacement written in pure Blood (no external GIF/LZW C libraries; links only `libc`).

## Implemented in v1

- **GIF87a / GIF89a codec** in pure Blood: block parser and writer, global and local color tables, interlacing helper (`deinterlace`), Graphic Control Extension (delay, disposal, transparency), loop count (reads `NETSCAPE2.0`/`ANIMEXTS1.0`, writes `NETSCAPE2.0`), Comment Extensions (`0x21 0xFE`), `gifsicle` frame name extensions (`0x21 0xCE`), and verbatim preservation of unknown extension blocks.
- **LZW codec**: pure-Blood LSB-first LZW decoder and encoder (unit-tested for `KwKwK` and dictionary resets at 4096 entries via `lzw_encode`/`lzw_decode`; production code uses `lzw_decode_raw_into` and `lzw_encode_sub_blocks_reuse`). Write operations pass through raw LZW sub-blocks untouched when pixels are unchanged so metadata edits and frame-change actions stay lossless and fast.
- **Inspection**: `-I` / `--info` matching `gifsicle 1.96` output format (honors frame selection including `#name`, displays `#name` inline, matches `\a\b\v\f\n\r\t\\` and octal comment escaping, `end comment`, `extensions N` excluding `0xCE` name extensions, and `-I -I` to print info to stderr while still writing output), plus `--color-info`/`--cinfo`, `--extension-info`/`--xinfo`, `--size-info`/`--sinfo`, and `-V`/`--verbose` (`--no-verbose`).
- **Metadata & frame editing**:
  - `-d` / `--delay <cs>` — set frame delay in centiseconds
  - `-D` / `--disposal <method>` — set disposal (`none`, `asis`, `background`/`bg`, `previous`/`prev`, or `0..7`)
  - `-p` / `--position <X,Y>` — set frame position
  - `-S` / `--logical-screen <WxH>` — override logical screen dimensions (`0` keeps auto-fit axis)
  - `-B` / `--background <idx|#RGB|#RRGGBB>` and `--no-background` — set or clear global background color (exact-first then nearest RGB for `#hex`)
  - `-t` / `--transparent <idx|#RGB|#RRGGBB>` and `--no-transparent` — set or clear frame transparency (exact-first then nearest RGB for `#hex`)
  - `-l` / `--loopcount[=<n>|forever]` and `--no-loopcount` — set or clear loop count
  - `-c` / `--comment <text>` and `--no-comments` — add comments or clear existing comments
  - `-n` / `--name <text>` and `--no-names` — name the next input's first frame or next `#spec` frame (`0xCE`), or strip existing frame names
  - `--no-extensions` — strip non-comment, non-name extension blocks (preserving GCE, loop, comments, and names)
  - `--app-extension <NAME> <DATA>` and `--extension <NUM> <DATA>` — add application or custom extension blocks before the next frame
  - `-i` / `--interlace` and `--no-interlace` — toggle interlacing for subsequent frames
  - `-d`, `-D`, `-p`, `-t`, `--no-transparent`, `-c`, `-n`, `--no-comments`, `--no-extensions`, and `--no-names` apply positionally to subsequent inputs and `#spec` frames (sticky for `-d`/`-D`/`-p`/`-t`/`--no-*`, one-shot for `-c`/`-n`)
  - Frame selection: `#N`, `#-N`, `#A-B`, `#A-`, `#-B`, and `#name` (multiple specs per input file and inline `file.gif#spec`)
  - Frame-change actions: `--delete FRAMES`, `--append GIFS`, `--insert-before FRAME GIFS` (uses the first matched target frame), `--replace FRAMES GIFS` (preserves first replaced frame's name unless overridden with `-n`), and `--done`
  - Merging multiple input GIFs (expands logical screen to max dimensions and promotes differing input global color tables to frame-level local color tables without quantization)
- **Geometry transforms** (`crop -> crop-transparency -> flip -> rotate -> resize/scale`, premultiplied-alpha area-average downscale / bilinear upscale):
  - `--crop <X,Y+WxH|X,Y-X2,Y2>` (exclusive end coordinates) and `--crop-transparency` (union opaque bbox across all frames)
  - `--flip-horizontal`, `--flip-vertical`, `--rotate-90`, `--rotate-180`, `--rotate-270`, and `--no-rotate`
  - `--resize <WxH>` (`_` keeps proportional axis), `--resize-width <W>`, `--resize-height <H>`, `--resize-fit <WxH>`, `--resize-touch <WxH>`, `--resize-geometry <GEOM>` (`>`, `<`, `!`, `%`), `--resize-method <sample|mix|box|catrom|mitchell|lanczos2|lanczos3>`, `--resize-colors <N>`, and `--scale <X[xY]>`
- **Color reduction & lossy encoding**:
  - `-k` / `--colors <N>` (`2..=256`), `--color-method <median-cut|diversity|blend-diversity>`, `-f` / `--dither`, `--no-dither` (integer Floyd-Steinberg error diffusion), `--gamma <G>` (default `2.2`)
  - `--use-colormap <web|gray|bw|file.gif>`, `--use-exact-colormap <CMAP>`, `--gray`, `--change-color <C1> <C2>`, and `--transform-colormap <CMD>` (pipes each colormap as `R G B` lines through `/bin/sh -c`)
  - `--lossy[=<N>]` (default `20`; `0` disables) — LZW-friendly horizontal run matching with damped error diffusion, keeping original sub-blocks when lossy output is not smaller
- **Optimization & unoptimization**:
  - `-U` / `--unoptimize` — expand frames to full logical screen `(0, 0, W, H)`, deinterlaced, with explicit pixels and self-contained disposal (`none` when opaque, `background` when transparent); falls back to returning the input unchanged if a composited frame exceeds 256 colors (255 with transparency)
  - `-O` / `-O1` / `--optimize=1` — store only changed bounding sub-rectangles (falling back to transparency masking or original frame/GIF to stay lossless when a changed rect exceeds 256 colors), and merge identical consecutive frames' delays
  - `-O2` / `--optimize=2` — `-O1` plus transparency masking inside changed sub-rectangles, shared LCT→GCT promotion, and trailing palette shrinking (reusing the GCT when equal to it)
  - `-O3` / `--optimize=3` — evaluates preserve / trailing-trim / full-compact × raw / transparency-masked candidates per frame, picks smallest encoded size, promotes shared LCTs to GCT, and compacts the GCT
  - `-Okeep-empty` / `-Ono-keep-empty`, `-O0` / `--no-optimize`, and `--conserve-memory` (accepted for compatibility; currently a no-op)
- **Modes**:
  - `-m` / `--merge` — combine inputs and write output (default)
  - `-b` / `--batch` — modify input files in place atomically (rejects `-o` and `-`; validates all inputs before writing)
  - `-e` / `--explode` — write one file per frame (`input.000`, `input.001`, …) preserving logical screen and loop count (rejects `-o` and `-`)
  - `-E` / `--explode-by-name` — same as `-e`, naming files `input.<name>` when named (falling back to `input.000`)
- **Output & CLI**: `-o` / `--output <file>`, stdin/stdout (`-`), combined short flags (e.g. `-Ih`, `-Id10`, `-p10,20`, `-B#f0a`), `-h` / `--help`, `--version`, `--careful` (explicit GCE on every frame in multi-frame animations), `--nextfile`/`--multifile` (concatenated GIF streams), `-w`/`--no-warnings`, `--no-ignore-errors`, `-j`/`--threads[=N]` (compatibility option; single-threaded), `--no-*`/`--same-*` reset flags, and `bgifsicle:` errors to stderr with exit code `1`.
- **Differential test harness**: `tests/diff_test.sh` compares `bgifsicle` against `/usr/bin/gifsicle` on the committed `.gif` fixtures in `tests/fixtures/` (exact `--info` parity, structural + pixel/timing roundtrips, positional `-n`/`-d`/`-c`, crop/flip/rotate/resize/scale, `--colors --dither`, `--lossy`, `--cinfo`/`--xinfo`/`--sinfo`, `-i`, `--change-color`, `--use-exact-colormap`, `--transform-colormap`, `--multifile --careful`, `-E`, `--app-extension`/`--extension`, and exact rendered pixels + timing for `-U` and `-O1`..`-O3`).

## Known limitations vs `gifsicle 1.96`

- `--conserve-memory` and `-j`/`--threads` are accepted for CLI compatibility (no-op / single-threaded).
- `--insert-before` targets the first matching frame.
- `--crop`, `--flip-*`, and `--rotate-*` apply globally to the whole GIF rather than per-frame.
- `--lossy` uses horizontal run matching with damped error diffusion rather than full LZW-dictionary phrase matching.

## Usage

```sh
bgifsicle --info anim.gif
bgifsicle --info anim.gif '#hero'
bgifsicle --delay 10 --disposal previous --loopcount=forever anim.gif -o out.gif
bgifsicle -n hero a.gif '#0' --append -n outro b.gif --done -o out.gif
bgifsicle --replace '#hero' intro.gif --done anim.gif -o out.gif
bgifsicle -b -d 15 a.gif b.gif
bgifsicle -e anim.gif
bgifsicle --no-comments -c "created with bgifsicle" anim.gif '#0-4' -o clip.gif
bgifsicle a.gif b.gif -o merged.gif
```

## Development

Requires [Blood](https://github.com/anomalyco/blood) `0.0.23` or newer and Clang 16+.

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood check           # typecheck and verify
blood test            # run the unit test suite (25 tests)
blood lint --dead --entry bgifsicle.main # lint and dead-code check
blood build           # build the bgifsicle binary
blood build --release # build an optimized release binary
```

Run differential checks against `gifsicle 1.96` on the fixtures in [`tests/fixtures/`](tests/fixtures/README.md):

```sh
./tests/diff_test.sh
```

## Performance vs `gifsicle 1.96`

> **Note:** The benchmark tables below are historical snapshots recorded on earlier commits (prior to the lossless `-U`/`-O` fallback guards and positional `-n` fix). The real-world GIFs are not committed to this repository, so they cannot be reproduced from the repo alone.

Paired (interleaved) benchmarks comparing `bgifsicle` (`--release`) against `/usr/bin/gifsicle 1.96` on generated 8-bit LZW fixtures (9 runs each after warmup), median (min):

- `small`: 2.9 KiB (64×64, 1 frame)
- `med`: 696.4 KiB (320×240, 25 frames, named + comments)
- `large`: 3.37 MiB (640×480, 30 frames, named + comments)
- `ins`: 142.9 KiB (320×240, 5 frames, per-frame LCT)

| Workload | `bgifsicle` (`--release`) | `gifsicle 1.96` | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: |
| `small --info` | 0.48 (0.43) ms | 0.54 (0.45) ms | **1.1×** |
| `med --info` (25f named+comments) | 0.85 (0.72) ms | 1.07 (0.73) ms | **1.3×** |
| `med --info #f12` | 1.13 (0.76) ms | 1.04 (0.82) ms | **0.9×** |
| `large --info` (30f named+comments) | 2.08 (1.59) ms | 2.08 (1.91) ms | **1.0×** |
| `med` passthrough | 1.90 (1.71) ms | 8.14 (7.90) ms | **4.3×** |
| `med` metadata (`-d -D -p -S -B -t`) | 2.10 (1.68) ms | 8.53 (7.72) ms | **4.1×** |
| `med --no-comments/extensions/names` | 1.95 (1.60) ms | 8.10 (7.73) ms | **4.1×** |
| `med --delete #f5` | 1.87 (1.69) ms | 7.90 (7.57) ms | **4.2×** |
| `med --append ins` (5f LCT) | 2.35 (1.74) ms | 10.55 (9.82) ms | **4.5×** |
| `med --insert-before #f10 ins` | 2.56 (2.01) ms | 10.67 (9.76) ms | **4.2×** |
| `med --replace #f10 ins` | 2.19 (1.79) ms | 10.84 (9.28) ms | **5.0×** |
| `med -m` merge (`med + ins`) | 1.93 (1.59) ms | 10.40 (9.77) ms | **5.4×** |
| `med -e` explode (25f) | 2.34 (1.84) ms | 15.71 (12.99) ms | **6.7×** |
| `med -b` batch (`-d 15 -D asis`) | 1.91 (1.69) ms | 9.72 (7.92) ms | **5.1×** |
| `large` passthrough | 5.57 (4.69) ms | 39.59 (34.98) ms | **7.1×** |
| `large --delete #f15` | 6.19 (5.54) ms | 36.04 (34.05) ms | **5.8×** |

On `--info`, `bgifsicle` skips compressed image payloads via `decode_gif_info` without allocating sub-block buffers. On write operations, `bgifsicle` stores raw wire sub-blocks contiguously and passes LZW data through untouched while `gifsicle` decodes and re-encodes LZW.

### Optimization & unoptimization vs `gifsicle 1.96`

Paired (interleaved) benchmarks (`BLOOD_CPU=native blood build --release --opt 3`), 9 runs each after warmup, median. All outputs verified pixel-exact and timing-exact against input and validated in `gifsicle --info`.

**`med256`** — 320×240, 28 frames, 256 colors (152,083 B, gradient band + moving box + 3 duplicate frames):

| Workload | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `passthrough` | **1.22 ms** | 152,083 B | 11.77 ms | 152,083 B | **9.63×** |
| `-U` | **1.27 ms** | 152,083 B | 12.18 ms | 152,083 B | **9.60×** |
| `-O1` | **7.80 ms** | 10,910 B | 10.23 ms | 9,995 B | **1.31×** |
| `-O2` | **8.18 ms** | 10,910 B | 11.04 ms | 9,926 B | **1.35×** |
| `-O3` | **8.87 ms** | **9,906 B** | 11.03 ms | 9,926 B | **1.24×** |

**`screencast`** — 400×300, 30 frames (61,549 B, static toolbar/sidebar + cursor + progress bar + moving toast):

| Workload | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `passthrough` | **1.22 ms** | 61,549 B | 22.55 ms | 57,454 B | **18.51×** |
| `-U` | **1.50 ms** | 61,549 B | 22.94 ms | 57,454 B | **15.31×** |
| `-O1` | **15.64 ms** | 15,659 B | 16.04 ms | 12,879 B | **1.03×** |
| `-O2` | 22.33 ms | 11,711 B | 19.26 ms | 11,452 B | 0.86× |
| `-O3` | 22.31 ms | 11,031 B | 20.77 ms | 10,943 B | 0.93× |

**`spinner_disp2`** — 128×128, 16 frames (10,769 B, disposal=`background` + transparency):

| Workload | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `passthrough` | **0.53 ms** | 10,769 B | 2.04 ms | 8,689 B | **3.87×** |
| `-U` | 2.83 ms | 10,769 B | 2.57 ms | 8,689 B | 0.91× |
| `-O1` | **2.40 ms** | 9,249 B | 2.73 ms | 7,351 B | **1.14×** |
| `-O2` | **2.92 ms** | 9,249 B | 3.00 ms | 7,351 B | **1.03×** |
| `-O3` | 3.56 ms | 8,369 B | 3.30 ms | 7,351 B | 0.93× |

### Real-world GIFs vs `gifsicle 1.96`

Paired (interleaved) benchmarks (`BLOOD_CPU=native blood build --release --opt 3`), 5 runs each after warmup, median, verified pixel-exact + timing-exact and validated in `gifsicle --info`:

| GIF | Flag | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) | Pixels |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `rotating_earth.gif` (1.0 MB, 400×400, 44f) | `passthrough` | **2.36 ms** | 1,001,718 B | 53.08 ms | 1,001,733 B | **22.53×** | — |
| `rotating_earth.gif` | `-U` | **65.29 ms** | 1,429,302 B | 82.49 ms | 1,425,019 B | **1.26×** | `EXACT` |
| `rotating_earth.gif` | `-O1` | **50.89 ms** | **1,001,712 B** | 63.60 ms | 1,051,754 B | **1.25×** | `EXACT` |
| `rotating_earth.gif` | `-O2` | **75.03 ms** | **1,001,712 B** | 98.99 ms | 1,001,733 B | **1.32×** | `EXACT` |
| `rotating_earth.gif` | `-O3` | **89.15 ms** | **1,001,712 B** | 211.63 ms | 1,001,718 B | **2.37×** | `EXACT` |
| `newton_cradle.gif` (308 KB, 480×360, 36f) | `-U` | **60.61 ms** | 2,670,028 B | 87.85 ms | 2,669,804 B | **1.45×** | `EXACT` |
| `newton_cradle.gif` | `-O1` | **24.77 ms** | **308,129 B** | 36.68 ms | 780,559 B | **1.48×** | `EXACT` |
| `newton_cradle.gif` | `-O2` | **33.55 ms** | **308,097 B** | 49.90 ms | 309,863 B | **1.49×** | `EXACT` |
| `newton_cradle.gif` | `-O3` | **39.54 ms** | **308,097 B** | 91.42 ms | 308,142 B | **2.31×** | `EXACT` |
| `iss634.gif` (278 KB, 42 LCTs `[256]`) | `-O1` | **19.43 ms** | **237,207 B** | 29.23 ms | 457,518 B | **1.50×** | `EXACT` |
| `iss634.gif` | `-O2` | **35.00 ms** | 233,683 B | 43.53 ms | 220,837 B | **1.24×** | `EXACT` |
| `iss634.gif` | `-O3` | **39.06 ms** | 229,624 B | 63.46 ms | 210,436 B | **1.62×** | `EXACT` |
| `chi.gif` (86 KB, 320×240, 31f) | `-U` | **16.17 ms** | 85,539 B | 16.49 ms | 85,539 B | **1.02×** | `EXACT` |
| `chi.gif` | `-O1` | **8.32 ms** | **9,603 B** | 9.45 ms | 9,732 B | **1.14×** | `EXACT` |
| `chi.gif` | `-O2` | **10.09 ms** | **8,410 B** | 10.94 ms | 8,609 B | **1.08×** | `EXACT` |
| `chi.gif` | `-O3` | **9.71 ms** | 8,410 B | 11.31 ms | 8,401 B | **1.16×** | `EXACT` |

### Binary size

| Binary | Size |
| --- | ---: |
| `/usr/bin/gifsicle` 1.96 | 215,648 B |
| `bgifsicle` (`blood build --release --opt z`) | 645,448 B (2.99×) |
| `bgifsicle` (`blood build --release --opt s`) | 391,496 B (1.82×) |
| `bgifsicle` (`BLOOD_CPU=native blood build --release --opt 3`) | 514,376 B (2.39×) |
| `bgifsicle` (`blood build --release` / `--opt 3`) | 592,200 B (2.75×) |

Measured on Linux x86_64 (`--opt z` measured on current HEAD after adding `--transform-colormap` / `std.sys.Process`; `.blood_blame` accounts for 118,932 B / ~118.9 KB; the other 3 rows are from earlier before the high-value batch). CI reports the `--opt z` release binary size without enforcing a hard cap while features are being added.

## Repository layout

| Path | Purpose |
| --- | --- |
| `package.blood` | Blood package manifest and entry point |
| `main.blood` | CLI entrypoint wiring stdin/stdout/file I/O and modes (`-m`, `-b`, `-e`) |
| `gif/types.blood` | Core GIF structs, enums, errors, name/comment extension and sub-block helpers |
| `gif/lzw.blood` | Pure-Blood LSB-first LZW decoder and encoder |
| `gif/decode.blood` | GIF87a/GIF89a block parser (`decode_gif`, `decode_gif_info`) and `deinterlace` helper |
| `gif/encode.blood` | GIF87a/GIF89a writer with raw LZW passthrough |
| `gif/optimize.blood` | RGBA & indexed-fast-path compositor, unoptimizer (`-U`), and lossless optimizer (`-O1`..`-O3`) |
| `gif/quantize.blood` | Color quantization (`median-cut`, `diversity`, `blend-diversity`), Floyd-Steinberg dithering, and lossy encoding |
| `gif/transform.blood` | Geometry transforms (`crop`, `crop-transparency`, `flip`, `rotate`, `resize`, `scale`) |
| `cli/args.blood` | `gifsicle`-compatible flag, combined short flag, `#spec`/`#name`, and frame-action parser |
| `cli/ops.blood` | Frame selection (`#name`), merging (GCT→LCT promotion), metadata edits, and frame-change actions |
| `cli/info.blood` | `--info` formatter matching `gifsicle 1.96` |
| `tests/diff_test.sh` | Differential test script against `/usr/bin/gifsicle` |
| `tests/fixtures/` | Committed deterministic `.gif` fixtures for differential tests |

## License

[MIT](LICENSE)
