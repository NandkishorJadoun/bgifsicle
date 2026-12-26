# bgifsicle

A from-scratch rewrite of [gifsicle](https://www.lcdf.org/gifsicle/) in [Blood](https://blood-lang.org), the systems programming language.

> **Status: v1 implemented.** `bgifsicle` now includes a pure-Blood GIF87a/GIF89a codec, LZW encoder/decoder, `gifsicle`-compatible CLI for inspection and lossless metadata/frame editing, unit tests, and a differential test harness against `gifsicle 1.96`.

## Why

`gifsicle` is the dependable Swiss-army knife for GIFs: inspect, optimize, resize, crop, and re-time animations from the command line. `bgifsicle` aims to be a compatible, dependency-free replacement written in Blood, with a pure-Blood GIF parser, LZW codec, and CLI.

## Implemented in v1

- **GIF87a / GIF89a codec** in pure Blood: block parser and writer, global and local color tables, interlacing helper (`deinterlace`), Graphic Control Extension (delay, disposal, transparency), NETSCAPE2.0/ANIMEXTS1.0 loop count, Comment Extensions (`0x21 0xFE`), and verbatim preservation of unknown extension blocks.
- **LZW codec**: pure-Blood LSB-first LZW decoder and encoder (unit-tested for round-trips, `KwKwK`, and dictionary resets at 4096 entries). Write operations pass through raw LZW sub-blocks untouched when pixels are unchanged so metadata edits stay lossless and fast.
- **Inspection**: `-I` / `--info` matching `gifsicle 1.96` output format (and `-I -I` to print info to stderr while still writing output).
- **Metadata & frame editing**:
  - `-d` / `--delay <cs>` — set frame delay in centiseconds
  - `-l` / `--loopcount[=<n>|forever]` and `--no-loopcount` — set or clear loop count
  - `-c` / `--comment <text>` and `--no-comments` — add comments or clear existing comments before adding new ones
  - Frame selection: `#N`, `#-N`, `#A-B`, `#A-`, `#-B` (multiple specs per input file and inline `file.gif#spec`)
  - Merging multiple input GIFs (expands logical screen to max dimensions and promotes differing input global color tables to frame-level local color tables without quantization)
- **Output & CLI**: `-o` / `--output <file>`, stdin/stdout (`-`), `-h` / `--help`, `--version`, and `bgifsicle:` errors to stderr with exit code `1`.
- **Differential test harness**: `tests/diff_test.sh` compares `bgifsicle` against `/usr/bin/gifsicle` on any real `.gif` files placed in `tests/fixtures/`.

## Deferred to v2

- Optimization (`-O1` / `-O2` / `-O3`, `--unoptimize`)
- Geometry transforms (`--resize`, `--scale`, `--crop`, `--flip-*`, `--rotate-*`)
- `--batch` in-place editing
- Named frames and frame replacement/deletion commands

## Usage

```sh
bgifsicle --info anim.gif
bgifsicle --delay 10 --loopcount=forever anim.gif -o out.gif
bgifsicle --no-comments -c "created with bgifsicle" anim.gif '#0-4' -o clip.gif
bgifsicle a.gif b.gif -o merged.gif
```

## Development

Requires [Blood](https://github.com/anomalyco/blood) `0.0.23` or newer and Clang 16+.

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood check           # typecheck and verify
blood test            # run the unit test suite (13 tests)
blood build           # build the bgifsicle binary
blood build --release # build an optimized release binary
```

To run differential checks against `gifsicle 1.96`, drop one or more real `.gif` files into [`tests/fixtures/`](tests/fixtures/README.md) and run:

```sh
./tests/diff_test.sh
```

## Performance vs `gifsicle 1.96`

Measured on a real animated GIF (`Rotating_earth_(large).gif`, 979 KiB, 44 frames, 400×400), 5 warmups and 30 timed runs, median (min):

| Workload | `bgifsicle` (`--release`) | `gifsicle 1.96` | Ratio (`bg / gs`) |
| --- | ---: | ---: | ---: |
| `--info` | 1.38 ms (1.06 ms) | 1.28 ms (0.80 ms) | **1.07×** |
| `passthrough` | 2.90 ms (2.01 ms) | 56.89 ms (51.77 ms) | **0.05×** (~20× faster) |
| `--delay 12` | 2.57 ms (2.02 ms) | 72.16 ms (51.36 ms) | **0.04×** (~28× faster) |
| `select #0-20` | 1.92 ms (1.28 ms) | 27.12 ms (24.45 ms) | **0.07×** (~14× faster) |
| `merge 2x` | 4.30 ms (3.48 ms) | 102.62 ms (100.62 ms) | **0.04×** (~24× faster) |

On `--info` (header/block scan), both are tied at ~1.3 ms. On write operations, `bgifsicle` is faster because it passes raw LZW sub-blocks through untouched, whereas `gifsicle` decodes and re-encodes LZW.

## Repository layout

| Path | Purpose |
| --- | --- |
| `package.blood` | Blood package manifest and entry point |
| `main.blood` | CLI entrypoint wiring stdin/stdout/file I/O |
| `gif/types.blood` | Core GIF structs, enums, errors, and sub-block helpers |
| `gif/lzw.blood` | Pure-Blood LSB-first LZW decoder and encoder |
| `gif/decode.blood` | GIF87a/GIF89a block parser and `deinterlace` helper |
| `gif/encode.blood` | GIF87a/GIF89a writer with raw LZW passthrough |
| `cli/args.blood` | `gifsicle`-compatible flag and `#spec` parser |
| `cli/ops.blood` | Frame selection, merging (GCT→LCT promotion), delay, loop, and comments |
| `cli/info.blood` | `--info` formatter matching `gifsicle 1.96` |
| `tests/diff_test.sh` | Differential test script against `/usr/bin/gifsicle` |
| `tests/fixtures/` | Directory for real `.gif` fixtures |

## License

[MIT](LICENSE)
