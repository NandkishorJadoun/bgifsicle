import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import {
  init,
  isInitialized,
  info,
  optimize,
  gifsicle,
  gifsicleMulti,
  merge,
  toArgs,
  version,
} from "../dist/node.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "../../tests/fixtures");
const fixtures = readdirSync(fixturesDir).filter((f) => f.endsWith(".gif")).sort();

let hasGifsicle = false;
try {
  execFileSync("gifsicle", ["--version"], { stdio: "ignore" });
  hasGifsicle = true;
} catch {
  hasGifsicle = false;
}

await init();

test("initializes standalone WASM module", () => {
  assert.equal(isInitialized(), true);
  assert.equal(version, "1.0.0");
  const ver = new TextDecoder().decode(gifsicle(["--version"]));
  assert.equal(ver, "bgifsicle 1.0.0\n");
  const help = new TextDecoder().decode(gifsicle(["--help"]));
  assert.match(help, /bgifsicle 1\.0\.0/);
});

test("info matches gifsicle 1.96 across all fixtures", { skip: !hasGifsicle }, () => {
  for (const name of fixtures) {
    const path = join(fixturesDir, name);
    const bytes = new Uint8Array(readFileSync(path));
    const wasmInfo = info(bytes).replace(/^\* <input>/, "* <file>");
    const refInfo = execFileSync("gifsicle", ["--info", path], { encoding: "utf8" }).replace(/^\* \S+/, "* <file>");
    assert.equal(wasmInfo, refInfo, `info mismatch for ${name}`);
  }
});

test("optimize (-O1..-O3) and unoptimize (-U) produce valid GIFs for all fixtures", () => {
  const td = mkdtempSync(join(tmpdir(), "bgw-test-"));
  try {
    for (const name of fixtures) {
      const bytes = new Uint8Array(readFileSync(join(fixturesDir, name)));
      for (const opts of [{ unoptimize: true }, { level: 1 }, { level: 2 }, { level: 3 }]) {
        const out = optimize(bytes, opts);
        assert.ok(out.length > 13, `output too short for ${name}`);
        const header = new TextDecoder().decode(out.slice(0, 6));
        assert.ok(header === "GIF87a" || header === "GIF89a", `bad GIF header for ${name}`);
        if (hasGifsicle) {
          const outPath = join(td, `${name}.gif`);
          writeFileSync(outPath, out);
          execFileSync("gifsicle", ["--info", outPath], { stdio: "pipe" });
        }
      }
    }
  } finally {
    rmSync(td, { recursive: true, force: true });
  }
});

test("info supports cinfo, xinfo, sinfo, and frame specs", () => {
  const bytes = new Uint8Array(readFileSync(join(fixturesDir, "basic_meta.gif")));
  assert.match(info(bytes, { colorInfo: true }), /color table/);
  assert.match(info(bytes, { extensionInfo: true }), /extension/);
  assert.match(info(bytes, { sizeInfo: true }), /compressed/);
  const f0 = info(bytes, { frameSpecs: ["#0"] });
  assert.match(f0, /\+ image #0 #hero/);
  assert.doesNotMatch(f0, /\+ image #1/);
});

test("transforms, color reduction, and lossy flags work", () => {
  const bytes = new Uint8Array(readFileSync(join(fixturesDir, "interlaced.gif")));
  const rotated = optimize(bytes, { rotate: 90 });
  assert.match(info(rotated), /logical screen 9x8/);

  const resized = optimize(bytes, { resizeWidth: 16, colors: 8, dither: true });
  assert.match(info(resized), /logical screen 16x/);

  const lossy = optimize(bytes, { lossy: 30, level: 2 });
  assert.ok(lossy.length > 13);

  assert.deepEqual(
    toArgs({ level: 3, lossy: 25, resizeWidth: 200, dither: false, loopCount: "forever" }),
    ["-O3", "--lossy=25", "--no-dither", "--resize-width=200", "--loopcount=forever"],
  );
});

test("merge and gifsicleMulti combine multiple GIFs", () => {
  const a = new Uint8Array(readFileSync(join(fixturesDir, "basic_meta.gif")));
  const b = new Uint8Array(readFileSync(join(fixturesDir, "interlaced.gif")));
  const merged = merge([a, b], { level: 1 });
  const text = info(merged);
  assert.match(text, /3 images/);

  const appended = gifsicleMulti(["@0", "#0", "--append", "@1", "--done"], [a, b]);
  assert.match(info(appended), /2 images/);
});

test("rejects unsupported WASM-only flags and malformed inputs with clear errors", () => {
  const bytes = new Uint8Array(readFileSync(join(fixturesDir, "interlaced.gif")));
  assert.throws(() => gifsicle(["--batch"], bytes), /--batch is not supported in WASM mode/);
  assert.throws(() => gifsicle(["--explode"], bytes), /--explode is not supported in WASM mode/);
  assert.throws(() => gifsicle(["--transform-colormap", "cat"], bytes), /--transform-colormap is not supported in WASM mode/);
  assert.throws(() => optimize(new Uint8Array([1, 2, 3, 4])), /bgifsicle:/);
  assert.throws(() => gifsicle(["--bogus-flag"], bytes), /bgifsicle:/);
});
