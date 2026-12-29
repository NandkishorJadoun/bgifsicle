#!/usr/bin/env node
/**
 * Reproducible benchmark showcase:
 *   1. Native: `bgifsicle` (--release --opt 3) vs system `gifsicle` (1.96)
 *   2. WASM:   `bgifsicle` WASM (standalone Blood) vs `gifsicle-wasm-browser` (Emscripten, optional)
 *
 * Uses the same 4 deterministic synthetic GIF fixtures as `tests/perf_bench.py`.
 * Zero external network fetches required.
 *
 * Usage:
 *   node benchmarks/run.mjs
 *   BENCH_GS_WASM=/path/to/gifsicle-wasm-browser/dist/gifsicle.min.js node benchmarks/run.mjs
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir, cpus, platform, arch } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { init as initBgWasm, gifsicle as bgWasmRun } from "../npm/dist/node.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const bgBin = resolve(process.env.BENCH_BG_BIN || join(repoRoot, "bgifsicle"));
const gsBin = process.env.BENCH_GS_BIN || "gifsicle";
const bgWasmPath = resolve(join(repoRoot, "npm/bgifsicle.wasm"));
const runs = Number(process.env.BENCH_RUNS || 5);

const OPS = [
  ["passthrough", []],
  ["-O1", ["-O1"]],
  ["-O2", ["-O2"]],
  ["-O3", ["-O3"]],
  ["--resize-width 200", ["--resize-width", "200"]],
  ["--colors 64", ["--colors", "64"]],
  ["--lossy=40", ["--lossy=40"]],
];

function geomean(values) {
  const valid = values.filter((v) => v > 0 && Number.isFinite(v));
  if (valid.length === 0) return 0;
  return Math.exp(valid.reduce((a, b) => a + Math.log(b), 0) / valid.length);
}

function generateFixtures(td) {
  const out = execFileSync(
    "python3",
    [
      "-c",
      `import json, sys
sys.path.insert(0, ${JSON.stringify(join(repoRoot, "tests"))})
import perf_bench
print(json.dumps(perf_bench.generate_fixtures(${JSON.stringify(td)})))`,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(out);
}

async function loadGifsicleWasmBrowser() {
  const candidates = [
    process.env.BENCH_GS_WASM,
    "/tmp/bg-bench-deps/node_modules/gifsicle-wasm-browser/dist/gifsicle.min.js",
    join(repoRoot, "node_modules/gifsicle-wasm-browser/dist/gifsicle.min.js"),
  ].filter(Boolean);

  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const mod = await import(pathToFileURL(p).href);
    const gwb = mod.default ?? mod;
    const code = gwb.tool.workerLocalUrl.replace(/onmessage=function\(r\)\{.*$/, "");
    const fn = new Function(
      "process",
      "document",
      "window",
      "importScripts",
      "self",
      `${code}; return gifsicle;`,
    )(undefined, undefined, undefined, () => {}, { location: { href: "" } });
    const rawSize = statSync(p).size;
    const gzSize = gzipSync(readFileSync(p), { level: 9 }).length;
    return { fn, path: p, rawSize, gzSize };
  }
  return null;
}

function timeSync(fn) {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

async function timeAsync(fn) {
  const t0 = performance.now();
  await fn();
  return performance.now() - t0;
}

function toArrayBuffer(u8) {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

const td = mkdtempSync(join(tmpdir(), "bg-showcase-"));
try {
  const fixtures = generateFixtures(td);
  const fixtureNames = Object.keys(fixtures);

  await initBgWasm();
  const gwb = await loadGifsicleWasmBrowser();
  const bgWasmBytes = readFileSync(bgWasmPath);
  const bgWasmRaw = bgWasmBytes.length;
  const bgWasmGz = gzipSync(bgWasmBytes, { level: 9 }).length;

  let gsVersion = "gifsicle";
  try {
    gsVersion = execFileSync(gsBin, ["--version"], { encoding: "utf8" }).split("\n")[0].trim();
  } catch {
    // ignore
  }

  const nativeRows = [];
  const wasmRows = [];

  for (const name of fixtureNames) {
    const path = fixtures[name];
    const bytes = new Uint8Array(readFileSync(path));
    const ab = toArrayBuffer(bytes);

    for (const [opName, opArgs] of OPS) {
      // --- Native vs Native (interleaved paired runs) ---
      const bgOut = join(td, "bg.gif");
      const gsOut = join(td, "gs.gif");
      const bgCmd = [...opArgs, path, "-o", bgOut];
      const gsCmd = [...opArgs, path, "-o", gsOut];

      execFileSync(bgBin, bgCmd, { stdio: "ignore" });
      execFileSync(gsBin, gsCmd, { stdio: "ignore" });
      const bgSize = statSync(bgOut).size;
      const gsSize = statSync(gsOut).size;

      const bgTimes = [];
      const gsTimes = [];
      for (let i = 0; i < runs; i++) {
        if (i % 2 === 0) {
          bgTimes.push(timeSync(() => execFileSync(bgBin, bgCmd, { stdio: "ignore" })));
          gsTimes.push(timeSync(() => execFileSync(gsBin, gsCmd, { stdio: "ignore" })));
        } else {
          gsTimes.push(timeSync(() => execFileSync(gsBin, gsCmd, { stdio: "ignore" })));
          bgTimes.push(timeSync(() => execFileSync(bgBin, bgCmd, { stdio: "ignore" })));
        }
      }
      const bgMs = Math.min(...bgTimes);
      const gsMs = Math.min(...gsTimes);
      nativeRows.push({
        fixture: name,
        inputBytes: bytes.length,
        op: opName,
        bgMs: Number(bgMs.toFixed(2)),
        gsMs: Number(gsMs.toFixed(2)),
        speedup: Number((gsMs / bgMs).toFixed(2)),
        bgOutBytes: bgSize,
        gsOutBytes: gsSize,
      });

      // --- WASM vs WASM (in-process) ---
      const bgWasmOut = bgWasmRun(opArgs, bytes);
      let gwbMs = null;
      let gwbOutBytes = null;
      if (gwb) {
        const gwbCmd = [...opArgs, "in.gif", "-o", "/out/out.gif"].join(" ");
        const warm = await gwb.fn({ data: [{ file: ab.slice(0), name: "in.gif" }], command: [gwbCmd] });
        gwbOutBytes = warm[0]?.file?.length ?? 0;

        const bwTimes = [];
        const gwTimes = [];
        for (let i = 0; i < runs; i++) {
          if (i % 2 === 0) {
            bwTimes.push(timeSync(() => bgWasmRun(opArgs, bytes)));
            gwTimes.push(await timeAsync(() => gwb.fn({ data: [{ file: ab.slice(0), name: "in.gif" }], command: [gwbCmd] })));
          } else {
            gwTimes.push(await timeAsync(() => gwb.fn({ data: [{ file: ab.slice(0), name: "in.gif" }], command: [gwbCmd] })));
            bwTimes.push(timeSync(() => bgWasmRun(opArgs, bytes)));
          }
        }
        const bwMin = Math.min(...bwTimes);
        const gwMin = Math.min(...gwTimes);
        gwbMs = Number(gwMin.toFixed(2));
        wasmRows.push({
          fixture: name,
          inputBytes: bytes.length,
          op: opName,
          bgMs: Number(bwMin.toFixed(2)),
          gsWasmMs: gwbMs,
          speedup: Number((gwMin / bwMin).toFixed(2)),
          bgOutBytes: bgWasmOut.length,
          gsWasmOutBytes: gwbOutBytes,
        });
      }
    }
  }

  const nativeByOp = OPS.map(([op]) => {
    const rows = nativeRows.filter((r) => r.op === op);
    return {
      op,
      cases: rows.length,
      wins: rows.filter((r) => r.speedup >= 1).length,
      geomeanSpeedup: Number(geomean(rows.map((r) => r.speedup)).toFixed(2)),
    };
  });

  const wasmByOp = gwb
    ? OPS.map(([op]) => {
        const rows = wasmRows.filter((r) => r.op === op);
        return {
          op,
          cases: rows.length,
          wins: rows.filter((r) => r.speedup >= 1).length,
          geomeanSpeedup: Number(geomean(rows.map((r) => r.speedup)).toFixed(2)),
        };
      })
    : [];

  const summary = {
    generatedAt: new Date().toISOString(),
    environment: {
      os: `${platform()} ${arch()}`,
      cpu: cpus()[0]?.model ?? "unknown",
      node: process.version,
      gifsicleVersion: gsVersion,
      runs,
    },
    sizes: {
      bgifsicleWasmRawBytes: bgWasmRaw,
      bgifsicleWasmGzipBytes: bgWasmGz,
      gifsicleWasmBrowserRawBytes: gwb?.rawSize ?? null,
      gifsicleWasmBrowserGzipBytes: gwb?.gzSize ?? null,
      nativeBgifsicleBytes: existsSync(bgBin) ? statSync(bgBin).size : null,
    },
    nativeSummary: {
      total: nativeRows.length,
      wins: nativeRows.filter((r) => r.speedup >= 1).length,
      geomeanSpeedup: Number(geomean(nativeRows.map((r) => r.speedup)).toFixed(2)),
      byOp: nativeByOp,
    },
    wasmSummary: gwb
      ? {
          total: wasmRows.length,
          wins: wasmRows.filter((r) => r.speedup >= 1).length,
          geomeanSpeedup: Number(geomean(wasmRows.map((r) => r.speedup)).toFixed(2)),
          byOp: wasmByOp,
        }
      : null,
    nativeRows,
    wasmRows,
  };

  const outJson = join(__dirname, "results.json");
  writeFileSync(outJson, JSON.stringify(summary, null, 2) + "\n");

  console.log(`=== Environment: ${summary.environment.os} | Node ${summary.environment.node} | ${gsVersion} | min of ${runs} ===`);
  console.log(`bgifsicle.wasm: ${bgWasmRaw} B raw, ${bgWasmGz} B gzip`);
  if (gwb) {
    console.log(`gifsicle-wasm-browser: ${gwb.rawSize} B raw, ${gwb.gzSize} B gzip`);
  }

  console.log("\n### Native: `bgifsicle` vs `" + gsVersion + "`");
  console.log("| Op | Faster | Geomean (`gs / bg`) |");
  console.log("| --- | ---: | ---: |");
  for (const r of nativeByOp) {
    console.log(`| \`${r.op}\` | ${r.wins} / ${r.cases} | **${r.geomeanSpeedup.toFixed(2)}×** |`);
  }
  console.log(`**Overall native:** ${summary.nativeSummary.wins} / ${summary.nativeSummary.total} faster (**${summary.nativeSummary.geomeanSpeedup.toFixed(2)}×** geomean)`);

  if (gwb) {
    console.log("\n### WASM (in-process): `bgifsicle` vs `gifsicle-wasm-browser` (1.5.19)");
    console.log("| Op | Faster | Geomean (`gs-wasm / bg-wasm`) |");
    console.log("| --- | ---: | ---: |");
    for (const r of wasmByOp) {
      console.log(`| \`${r.op}\` | ${r.wins} / ${r.cases} | **${r.geomeanSpeedup.toFixed(2)}×** |`);
    }
    console.log(`**Overall WASM:** ${summary.wasmSummary.wins} / ${summary.wasmSummary.total} faster (**${summary.wasmSummary.geomeanSpeedup.toFixed(2)}×** geomean)`);
  }
  console.log(`\nWrote ${outJson}`);
} finally {
  rmSync(td, { recursive: true, force: true });
}
