# Changelog

All notable changes to `bgifsicle` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-29

### Added
- Standalone WebAssembly package (`wasm/`) targeting `wasm32-unknown-unknown --emit cdylib` with zero imports (`imports: []`, ~281 KB raw / ~128 KB gzipped via `--release --opt z` + `wasm-opt -Oz`).
- Zero-dependency npm package [`bgifsicle`](https://www.npmjs.com/package/bgifsicle) (`npm/`) with ESM + TypeScript declarations for Node.js, Bun, Deno, browsers, and Web Workers, plus a `bgifsicle` CLI bin.
- Exports `bgifsicle_run` and `bgifsicle_run_multi` supporting inspection (`--info`/`--cinfo`/`--xinfo`/`--sinfo`), `-O1`..`-O3`, `-U`, `--lossy`, `--resize*`, `--crop*`, `--rotate*`, `--flip*`, `--colors`, `--dither`, `--use-colormap`, metadata edits, `#spec`/`#name` frame selection, and multi-GIF merging (`--append`, `--insert-before`, `--replace`).
- Reproducible benchmark showcase (`benchmarks/run.mjs`) comparing native `bgifsicle` vs `gifsicle 1.96` and `bgifsicle` WASM vs `gifsicle-wasm-browser`.
- Interactive browser demo and benchmark page (`docs/index.html`) ready for GitHub Pages.
- Tag-triggered release workflow (`.github/workflows/release.yml`) for GitHub Releases and npm publishing with provenance.
- Blood workspace (`workspace.blood`) grouping the root CLI/library package and `wasm/`.
- CI checks building `npm/bgifsicle.wasm` and running the Node test suite on every push and PR.

### Changed
- Bumped version from `0.1.0` to `1.0.0` across `package.blood`, `main.blood`, `cli/args.blood`, `wasm/package.blood`, and `npm/package.json`.
- Updated `README.md` to match CI settings, test counts, npm/WASM usage, and reproducible benchmarks.
