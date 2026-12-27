# Real GIF Fixtures

This directory holds small deterministic `.gif` fixtures used by `tests/diff_test.sh` against `gifsicle 1.96`:

```sh
./tests/diff_test.sh
```

Included coverage:
- `basic_meta.gif` — GIF89a with GCT, background color, NETSCAPE2.0 loop count, escaped comments, end comment, `#name` (`0xCE`), unknown extension, LCT, transparency, disposal, and delay
- `interlaced.gif` — GIF87a single-frame 4-pass interlaced image
- `disposal_prev.gif` — GIF89a exercising `disposal=1`, `disposal=2` (`background`), `disposal=3` (`previous`), transparency, and consecutive duplicate frames
- `multi_lct_349.gif` — multi-LCT GIF with `disposal=2` followed by a changed bounding box containing 349 opaque colors (regression fixture for lossless `-O1`)
- `multi_lct_over256_changed.gif` — multi-LCT GIF where even masked changed pixels exceed 255 opaque colors after `disposal=2` (exercises full lossless fallback across `-O1`..`-O3`)
