# Benchmarks

Reproducible benchmark suite comparing:

1. **Native:** `bgifsicle` (`BLOOD_CPU=native blood build --release --opt 3`) vs `/usr/bin/gifsicle 1.96`
2. **WASM (in-process):** `bgifsicle` WASM (`npm/bgifsicle.wasm`) vs `gifsicle-wasm-browser` (`1.5.19`, optional)

All fixtures are generated deterministically by `tests/perf_bench.py` (no external network fetches or large committed GIFs).

## Run

```sh
# 1. Build native release binary and WASM module
BLOOD_CPU=native blood build --release --opt 3 -o bgifsicle
bash ./npm/scripts/build-wasm.sh

# 2. Run showcase benchmark (writes benchmarks/results.json)
node benchmarks/run.mjs

# Optional: include head-to-head WASM comparison against gifsicle-wasm-browser
BENCH_GS_WASM=/path/to/gifsicle-wasm-browser/dist/gifsicle.min.js node benchmarks/run.mjs
```

Environment variables:
- `BENCH_BG_BIN` — path to `bgifsicle` binary (default `./bgifsicle`)
- `BENCH_GS_BIN` — path to `gifsicle` binary (default `gifsicle`)
- `BENCH_GS_WASM` — path to `gifsicle-wasm-browser/dist/gifsicle.min.js`
- `BENCH_RUNS` — timed paired runs per workload after warmup (default `5`)
