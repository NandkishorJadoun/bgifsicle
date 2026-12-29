import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  gifsicle,
  gifsicleMulti,
  info,
  initFromSource,
  isInitialized,
  merge,
  optimize,
  toArgs,
  version,
} from "./core.js";

const DEFAULT_WASM_URL = new URL("../bgifsicle.wasm", import.meta.url);

/**
 * Initialize the bgifsicle WebAssembly module (auto-loads bundled `bgifsicle.wasm` on Node/Bun).
 */
export async function init(source) {
  if (isInitialized()) return;
  if (source !== undefined) {
    if (typeof source === "string" || source instanceof URL) {
      const target = source instanceof URL ? fileURLToPath(source) : source;
      if (target.startsWith("http://") || target.startsWith("https://")) {
        const res = await fetch(source);
        if (!res.ok) throw new Error(`bgifsicle: failed to fetch WASM (${res.status})`);
        return initFromSource(res);
      }
      const bytes = await readFile(target);
      return initFromSource(bytes);
    }
    return initFromSource(source);
  }
  const bytes = await readFile(fileURLToPath(DEFAULT_WASM_URL));
  return initFromSource(bytes);
}

export async function gifsicleAsync(args, input = new Uint8Array(0)) {
  await init();
  return gifsicle(args, input);
}

export async function gifsicleMultiAsync(args, inputs) {
  await init();
  return gifsicleMulti(args, inputs);
}

export async function infoAsync(input, options = {}) {
  await init();
  return info(input, options);
}

export async function optimizeAsync(input, options = {}) {
  await init();
  return optimize(input, options);
}

export async function mergeAsync(inputs, options = {}) {
  await init();
  return merge(inputs, options);
}

export { gifsicle, gifsicleMulti, info, isInitialized, merge, optimize, toArgs, version };
