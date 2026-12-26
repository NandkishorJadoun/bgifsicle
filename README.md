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
blood test            # run the unit test suite (14 tests)
blood lint --dead --entry bgifsicle.main # lint and dead-code check
blood build           # build the bgifsicle binary
blood build --release # build an optimized release binary
```

To run differential checks against `gifsicle 1.96`, drop one or more real `.gif` files into [`tests/fixtures/`](tests/fixtures/README.md) and run:

```sh
./tests/diff_test.sh
```

## Performance vs `gifsicle 1.96`

Paired (interleaved) benchmarks comparing `bgifsicle` (`--release`) against `/usr/bin/gifsicle 1.96` on generated GIF fixtures, median (min):

| Workload | `bgifsicle` (`--release`) | `gifsicle 1.96` | Ratio (`bg / gs`) |
| --- | ---: | ---: | ---: |
| `small --info` (112 B, 1 frame) | 0.40 ms (0.33 ms) | 0.49 ms (0.42 ms) | **0.82×** (~1.2× faster) |
| `lct --info` (831 KiB, 30 frames) | 0.73 ms (0.66 ms) | 0.86 ms (0.78 ms) | **0.84×** (~1.2× faster) |
| `med --info` (5.5 MiB, 44 frames) | 2.40 ms (2.16 ms) | 2.77 ms (2.53 ms) | **0.87×** (~1.2× faster) |
| `large --info` (17.4 MiB, 60 frames) | 7.20 ms (6.57 ms) | 8.00 ms (7.46 ms) | **0.90×** (~1.1× faster) |
| `lct passthrough` | 2.41 ms (2.16 ms) | 32.50 ms (32.19 ms) | **0.07×** (~13.5× faster) |
| `lct --delay 12` | 2.84 ms (2.30 ms) | 32.94 ms (32.37 ms) | **0.09×** (~11.6× faster) |
| `med passthrough` | 9.73 ms (7.47 ms) | 164.24 ms (159.59 ms) | **0.06×** (~16.9× faster) |
| `med --delay 12` | 9.43 ms (8.33 ms) | 160.13 ms (158.20 ms) | **0.06×** (~17.0× faster) |
| `med select #0-20` | 6.64 ms (6.35 ms) | 79.68 ms (77.75 ms) | **0.08×** (~12.0× faster) |
| `med merge 2x` | 16.62 ms (15.43 ms) | 320.80 ms (316.07 ms) | **0.05×** (~19.3× faster) |
| `large passthrough` | 29.32 ms (23.76 ms) | 423.97 ms (422.18 ms) | **0.07×** (~14.5× faster) |
| `large --delay 12` | 26.75 ms (23.71 ms) | 424.71 ms (418.36 ms) | **0.06×** (~15.9× faster) |
| `large select #0-20` | 15.59 ms (14.71 ms) | 154.20 ms (152.61 ms) | **0.10×** (~9.9× faster) |

On `--info`, `bgifsicle` skips compressed image payloads via `decode_gif_info` without allocating sub-block buffers (33 allocations vs 23.3K before on the 5.5 MiB fixture). On write operations, `bgifsicle` stores raw wire sub-blocks contiguously and pre-sizes the output writer, passing LZW data through untouched while `gifsicle` decodes and re-encodes LZW. Output sizes match `gifsicle 1.96` within <0.09%.

### Binary size

| Binary | Size | `.text` |
| --- | ---: | ---: |
| `/usr/bin/gifsicle` 1.96 | 215,648 B | 202,061 B |
| `bgifsicle` (`--release`) | 391,496 B | 379,925 B |
| `bgifsicle` (`--release --opt z`) | 223,560 B | 209,184 B |

## Repository layout

| Path | Purpose |
| --- | --- |
| `package.blood` | Blood package manifest and entry point |
| `main.blood` | CLI entrypoint wiring stdin/stdout/file I/O |
| `gif/types.blood` | Core GIF structs, enums, errors, and sub-block helpers |
| `gif/lzw.blood` | Pure-Blood LSB-first LZW decoder and encoder |
| `gif/decode.blood` | GIF87a/GIF89a block parser (`decode_gif`, `decode_gif_info`) and `deinterlace` helper |
| `gif/encode.blood` | GIF87a/GIF89a writer with raw LZW passthrough |
| `cli/args.blood` | `gifsicle`-compatible flag and `#spec` parser |
| `cli/ops.blood` | Frame selection, merging (GCT→LCT promotion), delay, loop, and comments |
| `cli/info.blood` | `--info` formatter matching `gifsicle 1.96` |
| `tests/diff_test.sh` | Differential test script against `/usr/bin/gifsicle` |
| `tests/fixtures/` | Directory for real `.gif` fixtures |

## License

[MIT](LICENSE)
