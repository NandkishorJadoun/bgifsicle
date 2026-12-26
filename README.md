# bgifsicle

A from-scratch rewrite of [gifsicle](https://www.lcdf.org/gifsicle/) in [Blood](https://blood-lang.org), the systems programming language.

> **Status: bootstrapping.** This repository currently contains the `blood new` scaffold and the plan below. No gifsicle functionality has been ported yet.

## Why

`gifsicle` is the dependable Swiss-army knife for GIFs: inspect, optimize, resize, crop, and re-time animations from the command line. `bgifsicle` aims to be a compatible, dependency-free replacement written in Blood, with a pure-Blood GIF parser, LZW codec, optimizer, and CLI.

## Planned scope

- **GIF87a / GIF89a codec** in Blood: block parser, LZW decode/encode, interlacing, global and local color tables, and a writer that emits valid GIFs.
- **Inspection**: `--info` with dimensions, palettes, frame timing, disposal, transparency, comments, and loop count.
- **Optimization**: `-O1`/`-O2`/`-O3` (delta rectangles, transparency reuse, palette compaction) and `--unoptimize`.
- **Editing**: frame delay, loop count, comments, resize/scale, crop, flip, rotate, and frame selection (`file.gif#0`).
- **Output handling**: `-o/--output`, `--batch`, and stdin/stdout.
- **Conformance**: cross-check decoded frames and metadata against the reference `gifsicle` implementation.

## Development

Requires [Blood](https://github.com/anomalyco/blood) `0.0.23` or newer and Clang 16+.

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood test   # run the test suite
blood run    # run the scaffold program
blood build  # build the bgifsicle binary
```

## Repository layout

| Path | Purpose |
| --- | --- |
| `package.blood` | Blood package manifest and entry point |
| `main.blood` | Entry point (scaffold for now) |

## License

[MIT](LICENSE)
