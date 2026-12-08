/**
 * Skopíruje OpenCascade (occt-import-js) do public/occt — prehliadač ho
 * načíta ako web worker až pri nahratí súboru STEP (lib/step.ts).
 * Spúšťa sa pri inštalácii aj pred buildom; public/occt nie je v gite.
 */
const fs = require("fs");
const path = require("path");

const src = path.join(__dirname, "..", "node_modules", "occt-import-js", "dist");
const dst = path.join(__dirname, "..", "public", "occt");
const files = ["occt-import-js.js", "occt-import-js.wasm", "occt-import-js-worker.js", "license.occt-import-js.txt", "license.occt.txt"];

if (!fs.existsSync(src)) {
  console.warn("copy-occt: occt-import-js nie je nainštalované — STEP nebude fungovať.");
  process.exit(0);
}
fs.mkdirSync(dst, { recursive: true });
for (const f of files) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log(`copy-occt: ${files.length} súborov → public/occt`);
