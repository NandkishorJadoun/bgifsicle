#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { init, gifsicleMulti } from "./node.js";

const argv = process.argv.slice(2);
const flags = [];
const inputPaths = [];
let outputPath = null;
let infoMode = false;

const VALUE_FLAGS = new Set([
  "-d", "--delay",
  "-D", "--disposal",
  "-p", "--position",
  "-S", "--logical-screen",
  "-B", "--background",
  "-t", "--transparent",
  "-c", "--comment",
  "-n", "--name",
  "--crop",
  "--resize",
  "--resize-width",
  "--resize-height",
  "--resize-fit",
  "--resize-touch",
  "--resize-geometry",
  "--resize-method",
  "--resize-colors",
  "--scale",
  "-k", "--colors",
  "--color-method",
  "--gamma",
  "--use-colormap",
  "--use-exact-colormap",
  "--change-color",
]);

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "-o" || a === "--output") {
    outputPath = argv[++i];
  } else if (a.startsWith("--output=")) {
    outputPath = a.slice("--output=".length);
  } else if (a === "-I" || a === "--info" || a === "--cinfo" || a === "--color-info" || a === "--xinfo" || a === "--extension-info" || a === "--sinfo" || a === "--size-info" || a === "-h" || a === "--help" || a === "--version") {
    infoMode = true;
    flags.push(a);
  } else if (a === "--change-color") {
    flags.push(a, argv[++i], argv[++i]);
  } else if (VALUE_FLAGS.has(a)) {
    flags.push(a, argv[++i]);
  } else if (a.startsWith("-") && a !== "-") {
    flags.push(a);
  } else if (a.startsWith("#")) {
    flags.push(a);
  } else {
    inputPaths.push(a);
  }
}

await init();

try {
  if (inputPaths.length === 0 && (flags.includes("--help") || flags.includes("-h") || flags.includes("--version"))) {
    const out = gifsicleMulti(flags, [new Uint8Array(0)]);
    process.stdout.write(out);
  } else if (inputPaths.length === 0) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const input = Buffer.concat(chunks);
    const out = gifsicleMulti(flags, [new Uint8Array(input)]);
    if (outputPath && outputPath !== "-") await writeFile(outputPath, out);
    else process.stdout.write(out);
  } else {
    const inputs = await Promise.all(
      inputPaths.map(async (p) => new Uint8Array(await readFile(p))),
    );
    const out = gifsicleMulti(flags, inputs);
    if (!infoMode && outputPath && outputPath !== "-") await writeFile(outputPath, out);
    else process.stdout.write(out);
  }
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
