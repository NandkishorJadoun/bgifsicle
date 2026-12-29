export type WasmSource = BufferSource | Response | WebAssembly.Module | URL | string;

export type OptimizationLevel = 0 | 1 | 2 | 3;

export type ColorMethod = "median-cut" | "diversity" | "blend-diversity";

export type ResizeMethod =
  | "sample"
  | "mix"
  | "box"
  | "catrom"
  | "mitchell"
  | "lanczos2"
  | "lanczos3";

export type DisposalMethod = "none" | "asis" | "background" | "bg" | "previous" | "prev" | number;

export interface InfoOptions {
  colorInfo?: boolean;
  extensionInfo?: boolean;
  sizeInfo?: boolean;
  frameSpecs?: string[];
}

export interface OptimizeOptions {
  /** Optimization level (`0`–`3`). Defaults to `3` in `optimize()` unless `unoptimize` is set. */
  level?: OptimizationLevel;
  /** Expand frames to full logical screen (`-U`). */
  unoptimize?: boolean;
  /** Keep or drop empty frames (`-Okeep-empty` / `-Ono-keep-empty`). */
  keepEmpty?: boolean;
  /** Lossy compression strength (`true` uses default `20`; `0` disables). */
  lossy?: boolean | number;
  /** Reduce color table to `2..=256` colors (`--colors`). */
  colors?: number;
  /** Color quantization algorithm (`--color-method`). */
  colorMethod?: ColorMethod;
  /** Enable or disable Floyd-Steinberg dithering (`--dither` / `--no-dither`). */
  dither?: boolean;
  /** Gamma correction for color reduction (`--gamma`). */
  gamma?: number;
  /** Built-in colormap (`web`, `gray`, `bw`). */
  useColormap?: "web" | "gray" | "bw" | (string & {});
  /** Built-in exact colormap without quantization. */
  useExactColormap?: "web" | "gray" | "bw" | (string & {});
  /** Convert to grayscale (`--gray`). */
  gray?: boolean;
  /** Crop rectangle (`X,Y+WxH` or `X,Y-X2,Y2`). */
  crop?: string;
  /** Crop transparent borders across all frames. */
  cropTransparency?: boolean;
  /** Flip horizontally. */
  flipHorizontal?: boolean;
  /** Flip vertically. */
  flipVertical?: boolean;
  /** Rotate clockwise by 90, 180, or 270 degrees. */
  rotate?: 90 | 180 | 270;
  /** Resize to `WxH` (`_` keeps aspect ratio). */
  resize?: string;
  /** Resize width proportionally (`--resize-width`). */
  resizeWidth?: number;
  /** Resize height proportionally (`--resize-height`). */
  resizeHeight?: number;
  /** Resize to fit inside `WxH` (`--resize-fit`). */
  resizeFit?: string;
  /** Resize to touch `WxH` (`--resize-touch`). */
  resizeTouch?: string;
  /** Resize with ImageMagick-style geometry (`--resize-geometry`). */
  resizeGeometry?: string;
  /** Resampling kernel (`--resize-method`). */
  resizeMethod?: ResizeMethod;
  /** Color limit during resize (`--resize-colors`). */
  resizeColors?: number;
  /** Scale factor (`X` or `XxY`). */
  scale?: number | string;
  /** Frame delay in centiseconds (`--delay`). */
  delay?: number;
  /** Disposal method (`--disposal`). */
  disposal?: DisposalMethod;
  /** Loop count (`false` disables, `true`/`"forever"` loops infinitely). */
  loopCount?: boolean | number | "forever";
  /** Toggle interlacing (`--interlace` / `--no-interlace`). */
  interlace?: boolean;
  /** Emit explicit GCE on every frame in animations (`--careful`). */
  careful?: boolean;
  /** Remove all comments (`--no-comments`). */
  noComments?: boolean;
  /** Add a comment (`--comment`). */
  comment?: string;
  /** Remove non-comment, non-name extension blocks (`--no-extensions`). */
  noExtensions?: boolean;
  /** Remove frame name extensions (`--no-names`). */
  noNames?: boolean;
  /** Additional raw CLI flags passed verbatim to `bgifsicle`. */
  extraArgs?: string[];
}

export declare const version: string;

export declare function isInitialized(): boolean;

export declare function init(source?: WasmSource): Promise<void>;

export declare function toArgs(options?: OptimizeOptions): string[];

export declare function gifsicle(args: string[], input?: Uint8Array): Uint8Array;

export declare function gifsicleAsync(args: string[], input?: Uint8Array): Promise<Uint8Array>;

export declare function gifsicleMulti(args: string[], inputs: Uint8Array[]): Uint8Array;

export declare function gifsicleMultiAsync(args: string[], inputs: Uint8Array[]): Promise<Uint8Array>;

export declare function info(input: Uint8Array, options?: InfoOptions): string;

export declare function infoAsync(input: Uint8Array, options?: InfoOptions): Promise<string>;

export declare function optimize(input: Uint8Array, options?: OptimizeOptions): Uint8Array;

export declare function optimizeAsync(input: Uint8Array, options?: OptimizeOptions): Promise<Uint8Array>;

export declare function merge(inputs: Uint8Array[], options?: OptimizeOptions): Uint8Array;

export declare function mergeAsync(inputs: Uint8Array[], options?: OptimizeOptions): Promise<Uint8Array>;
