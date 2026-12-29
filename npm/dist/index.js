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

/**
 * Initialize the bgifsicle WebAssembly module.
 * When called without arguments in browsers/workers, fetches the bundled `bgifsicle.wasm`.
 */
export async function init(source) {
  if (isInitialized()) return;
  if (source !== undefined) {
    if (typeof source === "string" || source instanceof URL) {
      const res = await fetch(source);
      if (!res.ok) throw new Error(`bgifsicle: failed to fetch WASM (${res.status})`);
      return initFromSource(res);
    }
    return initFromSource(source);
  }
  const url = new URL("../bgifsicle.wasm", import.meta.url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`bgifsicle: failed to fetch WASM (${res.status})`);
  return initFromSource(res);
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
