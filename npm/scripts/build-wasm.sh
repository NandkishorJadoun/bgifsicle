#!/usr/bin/env bash
set -euo pipefail

NPM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_DIR="$(cd "$NPM_DIR/.." && pwd)"
OUT="${1:-$NPM_DIR/bgifsicle.wasm}"
OPT_LEVEL="${BGIFSICLE_WASM_OPT:-z}"

if ! command -v blood >/dev/null 2>&1; then
    if [[ -x "$HOME/.blood/bin/blood" ]]; then
        export PATH="$HOME/.blood/bin:$PATH"
    else
        echo "error: 'blood' not found in PATH" >&2
        exit 1
    fi
fi

if [[ -z "${BLOOD_WASM_LD:-}" ]]; then
    for cand in \
        wasm-ld-23 /usr/lib/llvm-23/bin/wasm-ld \
        wasm-ld-22 /usr/lib/llvm-22/bin/wasm-ld \
        wasm-ld-21 /usr/lib/llvm-21/bin/wasm-ld \
        wasm-ld wasm-ld-19 /usr/lib/llvm-19/bin/wasm-ld; do
        if command -v "$cand" >/dev/null 2>&1; then
            export BLOOD_WASM_LD="$(command -v "$cand")"
            break
        elif [[ -x "$cand" ]]; then
            export BLOOD_WASM_LD="$cand"
            break
        fi
    done
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

(
    cd "$REPO_DIR"
    blood build bgifsicle_wasm \
        --release \
        --opt "$OPT_LEVEL" \
        --target wasm32-unknown-unknown \
        --emit cdylib \
        -o "$tmp/raw.wasm"
)

if command -v wasm-opt >/dev/null 2>&1; then
    if [[ "$OPT_LEVEL" == "z" || "$OPT_LEVEL" == "s" ]]; then
        wopt="-O${OPT_LEVEL}"
    else
        wopt="-O3"
    fi
    wasm-opt "$wopt" \
        --enable-simd \
        --enable-bulk-memory \
        --enable-sign-ext \
        --enable-mutable-globals \
        --enable-nontrapping-float-to-int \
        "$tmp/raw.wasm" \
        -o "$OUT"
else
    cp "$tmp/raw.wasm" "$OUT"
fi

raw_bytes="$(stat -c%s "$OUT")"
gz_bytes="$(gzip -9 -c "$OUT" | wc -c)"
echo "Built $OUT (opt=${OPT_LEVEL}): ${raw_bytes} B raw, ${gz_bytes} B gzip"
