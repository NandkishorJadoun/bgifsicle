const encoder = new TextEncoder();
const decoder = new TextDecoder();

const STATUS_OK = 0;
const STATUS_ERR = 1;
const STATUS_NEED_SPACE = 2;

export const version = "1.0.0";

/** @type {WebAssembly.Exports | null} */
let exportsRef = null;
/** @type {Promise<void> | null} */
let initPromise = null;

function requireExports() {
  if (!exportsRef) {
    throw new Error("bgifsicle WASM is not initialized; call `await init()` first");
  }
  return exportsRef;
}

function asU8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError("expected Uint8Array or ArrayBuffer");
}

function memU8(ex) {
  return new Uint8Array(/** @type {WebAssembly.Memory} */ (ex.memory).buffer);
}

function alloc(ex, size) {
  const n = size > 0 ? size : 1;
  const ptr = /** @type {Function} */ (ex.blood_alloc)(n, 16) >>> 0;
  if (ptr === 0) {
    throw new Error(`bgifsicle: WASM allocation failed (${n} bytes)`);
  }
  return ptr;
}

function free(ex, ptr, size) {
  const n = size > 0 ? size : 1;
  if (ptr !== 0) {
    /** @type {Function} */ (ex.blood_free)(ptr, n);
  }
}

export function isInitialized() {
  return exportsRef !== null;
}

export async function initFromSource(source) {
  if (exportsRef) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let result;
    if (source instanceof WebAssembly.Module) {
      result = { module: source, instance: await WebAssembly.instantiate(source, {}) };
    } else if (typeof Response !== "undefined" && source instanceof Response) {
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          result = await WebAssembly.instantiateStreaming(source.clone(), {});
        } catch {
          const bytes = await source.arrayBuffer();
          result = await WebAssembly.instantiate(bytes, {});
        }
      } else {
        const bytes = await source.arrayBuffer();
        result = await WebAssembly.instantiate(bytes, {});
      }
    } else {
      const bytes = asU8(source);
      result = await WebAssembly.instantiate(bytes, {});
    }

    const ex = result.instance.exports;
    if (typeof ex.__wasm_call_ctors === "function") {
      ex.__wasm_call_ctors();
    }
    exportsRef = ex;
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

function callRaw(args, blobs, lengths, minOutCap) {
  const ex = requireExports();
  const argBytes = encoder.encode(args.join("\0"));
  const lenBytes = new Uint8Array(lengths.buffer, lengths.byteOffset, lengths.byteLength);

  const aPtr = alloc(ex, argBytes.length);
  const bPtr = alloc(ex, blobs.length);
  const lPtr = alloc(ex, lenBytes.length);
  const sPtr = alloc(ex, 1);
  let outCap = Math.max(minOutCap, 65536);
  let oPtr = alloc(ex, outCap);

  try {
    let mem = memU8(ex);
    if (argBytes.length > 0) mem.set(argBytes, aPtr);
    if (blobs.length > 0) mem.set(blobs, bPtr);
    if (lenBytes.length > 0) mem.set(lenBytes, lPtr);
    mem[sPtr] = 0;

    const invoke = () => {
      if (lengths.length === 1) {
        return /** @type {Function} */ (ex.bgifsicle_run)(
          aPtr,
          argBytes.length,
          bPtr,
          blobs.length,
          oPtr,
          outCap,
          sPtr,
          1,
        );
      }
      return /** @type {Function} */ (ex.bgifsicle_run_multi)(
        aPtr,
        argBytes.length,
        bPtr,
        blobs.length,
        lPtr,
        lengths.length,
        oPtr,
        outCap,
        sPtr,
        1,
      );
    };

    let rc = invoke();
    let status = memU8(ex)[sPtr];

    if (status === STATUS_NEED_SPACE && rc < 0) {
      free(ex, oPtr, outCap);
      outCap = -rc;
      oPtr = alloc(ex, outCap);
      memU8(ex)[sPtr] = 0;
      rc = invoke();
      status = memU8(ex)[sPtr];
    }

    const outSlice = memU8(ex).slice(oPtr, oPtr + Math.max(0, rc));
    if (status === STATUS_ERR) {
      const msg = decoder.decode(outSlice) || "bgifsicle error";
      throw new Error(`bgifsicle: ${msg}`);
    }
    if (status !== STATUS_OK || rc < 0) {
      throw new Error(`bgifsicle: unexpected WASM status ${status} (rc=${rc})`);
    }
    return outSlice;
  } finally {
    free(ex, aPtr, argBytes.length);
    free(ex, bPtr, blobs.length);
    free(ex, lPtr, lenBytes.length);
    free(ex, sPtr, 1);
    free(ex, oPtr, outCap);
  }
}

export function gifsicle(args, input = new Uint8Array(0)) {
  const bytes = asU8(input);
  const lengths = new Uint32Array([bytes.length]);
  return callRaw(args, bytes, lengths, Math.max(bytes.length * 2, 65536));
}

export function gifsicleMulti(args, inputs) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("bgifsicle: inputs must be a non-empty array");
  }
  const views = inputs.map(asU8);
  let total = 0;
  const lengths = new Uint32Array(views.length);
  for (let i = 0; i < views.length; i++) {
    lengths[i] = views[i].length;
    total += views[i].length;
  }
  const blobs = new Uint8Array(total);
  let offset = 0;
  for (const v of views) {
    blobs.set(v, offset);
    offset += v.length;
  }
  return callRaw(args, blobs, lengths, Math.max(total * 2, 65536));
}

export function toArgs(options = {}) {
  /** @type {string[]} */
  const args = [];
  if (options.unoptimize) args.push("-U");
  if (options.level !== undefined) args.push(`-O${options.level}`);
  if (options.keepEmpty === true) args.push("-Okeep-empty");
  if (options.keepEmpty === false) args.push("-Ono-keep-empty");
  if (options.lossy !== undefined) {
    args.push(options.lossy === true ? "--lossy" : `--lossy=${options.lossy}`);
  }
  if (options.colors !== undefined) args.push(`--colors=${options.colors}`);
  if (options.colorMethod !== undefined) args.push(`--color-method=${options.colorMethod}`);
  if (options.dither === true) args.push("--dither");
  if (options.dither === false) args.push("--no-dither");
  if (options.gamma !== undefined) args.push(`--gamma=${options.gamma}`);
  if (options.useColormap !== undefined) args.push(`--use-colormap=${options.useColormap}`);
  if (options.useExactColormap !== undefined) args.push(`--use-exact-colormap=${options.useExactColormap}`);
  if (options.gray) args.push("--gray");
  if (options.crop !== undefined) args.push(`--crop=${options.crop}`);
  if (options.cropTransparency) args.push("--crop-transparency");
  if (options.flipHorizontal) args.push("--flip-horizontal");
  if (options.flipVertical) args.push("--flip-vertical");
  if (options.rotate === 90) args.push("--rotate-90");
  else if (options.rotate === 180) args.push("--rotate-180");
  else if (options.rotate === 270) args.push("--rotate-270");
  if (options.resize !== undefined) args.push(`--resize=${options.resize}`);
  if (options.resizeWidth !== undefined) args.push(`--resize-width=${options.resizeWidth}`);
  if (options.resizeHeight !== undefined) args.push(`--resize-height=${options.resizeHeight}`);
  if (options.resizeFit !== undefined) args.push(`--resize-fit=${options.resizeFit}`);
  if (options.resizeTouch !== undefined) args.push(`--resize-touch=${options.resizeTouch}`);
  if (options.resizeGeometry !== undefined) args.push(`--resize-geometry=${options.resizeGeometry}`);
  if (options.resizeMethod !== undefined) args.push(`--resize-method=${options.resizeMethod}`);
  if (options.resizeColors !== undefined) args.push(`--resize-colors=${options.resizeColors}`);
  if (options.scale !== undefined) args.push(`--scale=${options.scale}`);
  if (options.delay !== undefined) args.push(`--delay=${options.delay}`);
  if (options.disposal !== undefined) args.push(`--disposal=${options.disposal}`);
  if (options.loopCount === false) args.push("--no-loopcount");
  else if (options.loopCount === true || options.loopCount === "forever") args.push("--loopcount=forever");
  else if (options.loopCount !== undefined) args.push(`--loopcount=${options.loopCount}`);
  if (options.interlace === true) args.push("--interlace");
  if (options.interlace === false) args.push("--no-interlace");
  if (options.careful) args.push("--careful");
  if (options.noComments) args.push("--no-comments");
  if (options.comment !== undefined) args.push("--comment", options.comment);
  if (options.noExtensions) args.push("--no-extensions");
  if (options.noNames) args.push("--no-names");
  if (options.extraArgs) args.push(...options.extraArgs);
  return args;
}

export function info(input, options = {}) {
  /** @type {string[]} */
  const args = ["--info"];
  if (options.colorInfo) args.push("--color-info");
  if (options.extensionInfo) args.push("--extension-info");
  if (options.sizeInfo) args.push("--size-info");
  if (options.frameSpecs && options.frameSpecs.length > 0) {
    args.push("@0", ...options.frameSpecs);
  }
  return decoder.decode(gifsicle(args, input));
}

export function optimize(input, options = {}) {
  const opts = options.level === undefined && !options.unoptimize ? { level: 3, ...options } : options;
  return gifsicle(toArgs(opts), input);
}

export function merge(inputs, options = {}) {
  return gifsicleMulti(toArgs(options), inputs);
}
