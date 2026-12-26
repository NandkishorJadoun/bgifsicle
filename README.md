# bgifsicle

A from-scratch rewrite of [gifsicle](https://www.lcdf.org/gifsicle/) in [Blood](https://blood-lang.org), the systems programming language.

> **Status: v1 implemented.** `bgifsicle` now includes a pure-Blood GIF87a/GIF89a codec, LZW encoder/decoder, `gifsicle`-compatible CLI for inspection and lossless metadata/frame editing, unit tests, and a differential test harness against `gifsicle 1.96`.

## Why

`gifsicle` is the dependable Swiss-army knife for GIFs: inspect, optimize, resize, crop, and re-time animations from the command line. `bgifsicle` aims to be a compatible, dependency-free replacement written in Blood, with a pure-Blood GIF parser, LZW codec, and CLI.

## Implemented in v1

- **GIF87a / GIF89a codec** in pure Blood: block parser and writer, global and local color tables, interlacing helper (`deinterlace`), Graphic Control Extension (delay, disposal, transparency), NETSCAPE2.0/ANIMEXTS1.0 loop count, Comment Extensions (`0x21 0xFE`), `gifsicle` frame name extensions (`0x21 0xCE`), and verbatim preservation of unknown extension blocks.
- **LZW codec**: pure-Blood LSB-first LZW decoder and encoder (unit-tested for round-trips, `KwKwK`, and dictionary resets at 4096 entries). Write operations pass through raw LZW sub-blocks untouched when pixels are unchanged so metadata edits and frame-change actions stay lossless and fast.
- **Inspection**: `-I` / `--info` matching `gifsicle 1.96` output format (honors frame selection including `#name`, displays `#name` inline, matches `\a\b\v\f\n\r\t\\` and octal comment escaping, `end comment`, `extensions N` excluding `0xCE` name extensions, and `-I -I` to print info to stderr while still writing output).
- **Metadata & frame editing**:
  - `-d` / `--delay <cs>` — set frame delay in centiseconds
  - `-D` / `--disposal <method>` — set disposal (`none`, `asis`, `background`/`bg`, `previous`/`prev`, or `0..7`)
  - `-p` / `--position <X,Y>` — set frame position
  - `-S` / `--logical-screen <WxH>` — override logical screen dimensions (`0` keeps auto-fit axis)
  - `-B` / `--background <idx|#RGB|#RRGGBB>` and `--no-background` — set or clear global background color (exact-first then nearest RGB for `#hex`)
  - `-t` / `--transparent <idx|#RGB|#RRGGBB>` and `--no-transparent` — set or clear frame transparency (exact-first then nearest RGB for `#hex`)
  - `-l` / `--loopcount[=<n>|forever]` and `--no-loopcount` — set or clear loop count
  - `-c` / `--comment <text>` and `--no-comments` — add comments or clear existing comments
  - `-n` / `--name <text>` and `--no-names` — name the next frame (`0xCE`) or strip existing frame names
  - `--no-extensions` — strip non-comment, non-name extension blocks (preserving GCE, loop, comments, and names)
  - Frame selection: `#N`, `#-N`, `#A-B`, `#A-`, `#-B`, and `#name` (multiple specs per input file and inline `file.gif#spec`)
  - Frame-change actions: `--delete FRAMES`, `--append GIFS`, `--insert-before FRAME GIFS`, `--replace FRAMES GIFS` (preserves first replaced frame's name unless overridden with `-n`), and `--done`
  - Merging multiple input GIFs (expands logical screen to max dimensions and promotes differing input global color tables to frame-level local color tables without quantization)
- **Optimization & unoptimization**:
  - `-U` / `--unoptimize` — expand frames to full logical screen `(0, 0, W, H)`, deinterlaced, with explicit pixels and self-contained disposal (`none` when opaque, `background` when transparent)
  - `-O` / `-O1` / `--optimize=1` — store only changed bounding sub-rectangles, preserve existing color tables, and merge identical consecutive frames' delays
  - `-O2` / `--optimize=2` — `-O1` plus transparency masking inside changed sub-rectangles and trailing palette shrinking (reusing GCT when smaller than emitting an LCT)
  - `-O3` / `--optimize=3` — evaluates preserve / trailing-trim / full-compact × raw / transparency-masked candidates per frame, picks smallest encoded size, and promotes shared LCTs to GCT
  - `-Okeep-empty` / `-Ono-keep-empty`, `-O0` / `--no-optimize`, and `--conserve-memory` (rolling 3-canvas compositor window used by default)
- **Modes**:
  - `-m` / `--merge` — combine inputs and write output (default)
  - `-b` / `--batch` — modify input files in place atomically (rejects `-o` and `-`; validates all inputs before writing)
  - `-e` / `--explode` — write one file per frame (`input.000`, `input.001`, …) preserving logical screen and loop count (rejects `-o` and `-`)
- **Output & CLI**: `-o` / `--output <file>`, stdin/stdout (`-`), combined short flags (e.g. `-Ih`, `-Id10`, `-p10,20`, `-B#f0a`), `-h` / `--help`, `--version`, and `bgifsicle:` errors to stderr with exit code `1`.
- **Differential test harness**: `tests/diff_test.sh` compares `bgifsicle` against `/usr/bin/gifsicle` on any real `.gif` files placed in `tests/fixtures/`.

## Deferred to v2

- Lossy compression (`--lossy[=N]`)
- Geometry transforms (`--resize`, `--scale`, `--crop`, `--flip-*`, `--rotate-*`)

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
blood test            # run the unit test suite (27 tests)
blood lint --dead --entry bgifsicle.main # lint and dead-code check
blood build           # build the bgifsicle binary
blood build --release # build an optimized release binary
```

To run differential checks against `gifsicle 1.96`, drop one or more real `.gif` files into [`tests/fixtures/`](tests/fixtures/README.md) and run:

```sh
./tests/diff_test.sh
```

## Performance vs `gifsicle 1.96`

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

On `--info`, `bgifsicle` skips compressed image payloads via `decode_gif_info` without allocating sub-block buffers. On write operations, `bgifsicle` stores raw wire sub-blocks contiguously and pre-sizes the output writer, passing LZW data through untouched while `gifsicle` decodes and re-encodes LZW.

### Optimization & unoptimization vs `gifsicle 1.96`

Paired (interleaved) benchmarks (`BLOOD_CPU=native blood build --release --opt 3`), 9 runs each after warmup, median:

**`med256`** — 320×240, 28 frames, 256 colors (152,083 B, gradient band + moving box + 3 duplicate frames):

| Workload | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `passthrough` | **1.38 ms** | 152,083 B | 12.14 ms | 152,083 B | **8.79×** |
| `-U` | 15.91 ms | 152,083 B | 11.33 ms | 152,083 B | 0.71× |
| `-O1` | **9.67 ms** | 10,910 B | 10.73 ms | 9,995 B | **1.11×** |
| `-O2` | **10.37 ms** | 10,910 B | 11.62 ms | 9,926 B | **1.12×** |
| `-O3` | **10.95 ms** | **9,906 B** | 10.96 ms | 9,926 B | **1.00×** |

**`screencast`** — 400×300, 30 frames (61,549 B, static toolbar/sidebar + cursor + progress bar + moving toast):

| Workload | `bgifsicle` | Output | `gifsicle 1.96` | Output | Speedup (`gs / bg`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `passthrough` | **1.23 ms** | 61,549 B | 23.43 ms | 57,454 B | **18.98×** |
| `-U` | 24.78 ms | 61,549 B | 23.41 ms | 57,454 B | 0.94× |
| `-O1` | 19.53 ms | 15,659 B | 16.31 ms | 12,879 B | 0.83× |
| `-O2` | 22.51 ms | 13,519 B | 20.84 ms | 11,452 B | 0.93× |
| `-O3` | 26.36 ms | 12,062 B | 22.89 ms | 10,943 B | 0.87× |

### Binary size

| Binary | Size |
| --- | ---: |
| `/usr/bin/gifsicle` 1.96 | 215,648 B |
| `bgifsicle` (`BLOOD_CPU=native --release --opt 3`) | 457,032 B (2.12×) |

## Repository layout

| Path | Purpose |
| --- | --- |
| `package.blood` | Blood package manifest and entry point |
| `main.blood` | CLI entrypoint wiring stdin/stdout/file I/O and modes (`-m`, `-b`, `-e`) |
| `gif/types.blood` | Core GIF structs, enums, errors, name/comment extension and sub-block helpers |
| `gif/lzw.blood` | Pure-Blood LSB-first LZW decoder and encoder |
| `gif/decode.blood` | GIF87a/GIF89a block parser (`decode_gif`, `decode_gif_info`) and `deinterlace` helper |
| `gif/encode.blood` | GIF87a/GIF89a writer with raw LZW passthrough |
| `gif/optimize.blood` | Rolling-canvas RGBA compositor, unoptimizer (`-U`), and optimizer (`-O1`..`-O3`) |
| `cli/args.blood` | `gifsicle`-compatible flag, combined short flag, `#spec`/`#name`, and frame-action parser |
| `cli/ops.blood` | Frame selection (`#name`), merging (GCT→LCT promotion), metadata edits, and frame-change actions |
| `cli/info.blood` | `--info` formatter matching `gifsicle 1.96` |
| `tests/diff_test.sh` | Differential test script against `/usr/bin/gifsicle` |
| `tests/fixtures/` | Directory for real `.gif` fixtures |

## License

[MIT](LICENSE)
