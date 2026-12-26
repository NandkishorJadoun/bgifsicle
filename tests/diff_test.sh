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
    "$GIFSICLE" --info "$tmp/b.gif" > "$tmp/b.info"
    "$GIFSICLE" --info "$tmp/g.gif" > "$tmp/g.info"
    # Normalize the filename header line before comparing
    sd '^\* \S+' '* <out>' "$tmp/b.info"
    sd '^\* \S+' '* <out>' "$tmp/g.info"
    if diff -u "$tmp/g.info" "$tmp/b.info" > "$tmp/diff.txt"; then
        echo "PASS  [$label] output validates identically in gifsicle --info"
        pass=$((pass + 1))
    else
        echo "FAIL  [$label] output differs in gifsicle --info:"
        cat "$tmp/diff.txt"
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
    for flag in -U -O1 -O2 -O3; do
        "$BGIFSICLE" "$flag" "$gif" -o "$tmp/b.opt.gif"
        "$GIFSICLE" --info "$tmp/b.opt.gif" > "$tmp/b.opt.info"
        echo "PASS  [$name $flag] output validates in gifsicle --info ($(wc -c < "$tmp/b.opt.gif") bytes)"
        pass=$((pass + 1))
    done
done

if [[ ${#gifs[@]} -ge 2 ]]; then
    check_roundtrip "merge first two" "${gifs[0]}" "${gifs[1]}"
fi

echo ""
echo "Summary: $pass passed, $fail failed"
if [[ $fail -gt 0 ]]; then
    exit 1
fi
