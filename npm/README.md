# bgifsicle

Standalone WebAssembly GIF optimizer, resizer, and inspector — a from-scratch rewrite of [gifsicle](https://www.lcdf.org/gifsicle/) in [Blood](https://blood-lang.org).

- **Zero runtime dependencies** & **zero WASM imports** (no WASI shim, no Emscripten glue)
- **~122 KB gzipped** (`bgifsicle.wasm`, ~269 KB raw)
- Works in **Node.js, Bun, Deno, browsers, and Web Workers**
- Supports inspection (`--info`/`--cinfo`/`--xinfo`/`--sinfo`), lossless optimization (`-O1`..`-O3`), unoptimization (`-U`), `--lossy`, `--resize*`, `--crop*`, `--rotate*`, `--flip*`, `--colors`, `--dither`, `--use-colormap`, metadata edits, frame selection (`#spec`/`#name`), and multi-GIF merging (`--append`, `--insert-before`, `--replace`)

## Install

```sh
npm install bgifsicle
```

## Usage (Node.js / Bun)

```js
import { readFileSync, writeFileSync } from "node:fs";
import { optimizeAsync, infoAsync, gifsicleAsync, mergeAsync } from "bgifsicle";

const input = new Uint8Array(readFileSync("anim.gif"));

// Inspect metadata
console.log(await infoAsync(input));

// Lossless optimization (-O3 by default)
const optimized = await optimizeAsync(input, { level: 3 });
writeFileSync("out.gif", optimized);

// Lossy + resize + color reduction
const small = await optimizeAsync(input, {
  level: 3,
  lossy: 40,
  resizeWidth: 320,
  colors: 64,
  dither: true,
});

// Raw gifsicle-compatible flags
const rotated = await gifsicleAsync(["--rotate-90", "--delay", "10"], input);

// Merge multiple GIFs
const merged = await mergeAsync([input, rotated], { level: 2 });
```

For hot paths after calling `await init()` once, use the synchronous `optimize()`, `info()`, `gifsicle()`, `gifsicleMulti()`, and `merge()`.

## Usage (Browser / Vite / Workers)

```js
import { init, optimize, info } from "bgifsicle";

await init(); // fetches bundled bgifsicle.wasm (or pass a URL, Response, ArrayBuffer, or WebAssembly.Module)

const output = optimize(gifBytes, { level: 3, lossy: 30, resizeWidth: 400 });
console.log(info(output));
```

## CLI

```sh
npx bgifsicle -O3 anim.gif -o out.gif
npx bgifsicle --info anim.gif
```

## WASM limitations vs native `bgifsicle`

`--batch`, `--explode`/`--explode-by-name`, and `--transform-colormap` require filesystem/shell access and return an explicit error in WASM mode. Use the [native `bgifsicle` binary](https://github.com/NandkishorJadoun/bgifsicle) if you need those.

## License

[MIT](LICENSE)
