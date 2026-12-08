/**
 * STEP (.step / .stp) → binárne STL (v prehliadači). STEP je presný CAD
 * formát (SolidWorks, Fusion 360, Inventor, FreeCAD, Onshape…); na tlač ho
 * treba rozdeliť na trojuholníky. Robí to OpenCascade (occt-import-js,
 * LGPL-2.1) vo webovom workeri — stránka počas prevodu nezamrzne.
 *
 * Knižnica (~7,6 MB WASM) sa stiahne až pri prvom STEP súbore; súbory sú
 * v /public/occt (kopíruje ich scripts/copy-occt.cjs pri inštalácii).
 * Po prevode ide súbor rovnakou cestou ako STL; pôvodný STEP sa uloží
 * k objednávke ako podklad.
 *
 * Jednotky: výstup je vždy v mm (OpenCascade prepočíta palce, metre…).
 * Presnosť: odchýlka od skutočného tvaru najviac 0,02 mm, oblúky po ≈6°
 * (kruh ≈ 63 úsekov) — na FDM tlač s rezervou.
 */

export class StepError extends Error {}

const WORKER_URL = "/occt/occt-import-js-worker.js";
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_TRIANGLES = 6_000_000;
const TIMEOUT_MS = 3 * 60_000;

type OcctMesh = { attributes: { position: { array: number[] } }; index: { array: number[] } };
type OcctResult = { success: boolean; meshes?: OcctMesh[] };

export function isStepName(name: string): boolean {
  return /\.(step|stp)$/i.test(name);
}

function readInWorker(buffer: Uint8Array, params: Record<string, unknown>): Promise<OcctResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(WORKER_URL);
    } catch {
      reject(new StepError("Váš prehliadač nevie spracovať STEP. Skúste iný prehliadač alebo súbor exportujte ako STL."));
      return;
    }
    const timer = window.setTimeout(() => {
      worker.terminate();
      reject(new StepError("Spracovanie súboru STEP trvalo príliš dlho. Exportujte ho prosím ako STL alebo nám ho pošlite cez formulár „Napíšte nám“."));
    }, TIMEOUT_MS);
    worker.onmessage = (e: MessageEvent<OcctResult>) => {
      window.clearTimeout(timer);
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = () => {
      window.clearTimeout(timer);
      worker.terminate();
      reject(new StepError("Súbor STEP sa nepodarilo spracovať (načítanie zlyhalo). Skúste to znova alebo ho exportujte ako STL."));
    };
    worker.postMessage({ format: "step", buffer, params }, [buffer.buffer]);
  });
}

/** Prevedie .step/.stp na binárne STL (v mm). */
export async function convertStepToStl(file: File): Promise<File> {
  if (file.size > MAX_BYTES) throw new StepError("Súbor STEP je väčší ako 100 MB.");
  const buffer = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder().decode(buffer.subarray(0, 64));
  if (!/ISO-10303-21/i.test(head)) throw new StepError("Toto nie je platný súbor STEP (chýba hlavička ISO-10303-21).");

  const result = await readInWorker(buffer, {
    linearUnit: "millimeter",
    linearDeflectionType: "absolute_value",
    linearDeflection: 0.02,
    angularDeflection: 0.1,
  });
  if (!result?.success) throw new StepError("Súbor STEP sa nepodarilo otvoriť (je poškodený alebo to nie je STEP).");

  const meshes = result.meshes ?? [];
  let triCount = 0;
  for (const m of meshes) triCount += Math.floor((m.index?.array?.length ?? 0) / 3);
  if (!triCount) {
    throw new StepError(
      "V súbore STEP sa nenašiel žiadny tvar. Ak je to zostava, ktorá odkazuje na ďalšie súbory, exportujte ju z CAD programu ako jeden súbor (alebo ako STL)."
    );
  }
  if (triCount > MAX_TRIANGLES) throw new StepError("Model v súbore STEP je príliš zložitý (priveľa trojuholníkov). Exportujte ho prosím ako STL.");

  // Binárne STL; normály dopočíta analýza aj náhľad.
  const out = new ArrayBuffer(84 + triCount * 50);
  const dv = new DataView(out);
  const header = "vytlacto3d step";
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, triCount, true);
  let t = 0;
  for (const m of meshes) {
    const p = m.attributes.position.array;
    const idx = m.index.array;
    for (let i = 0; i + 2 < idx.length; i += 3, t++) {
      const off = 84 + t * 50;
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      dv.setFloat32(off, nx, true);
      dv.setFloat32(off + 4, ny, true);
      dv.setFloat32(off + 8, nz, true);
      for (const [k, v] of [a, b, c].entries()) {
        dv.setFloat32(off + 12 + k * 12, p[v], true);
        dv.setFloat32(off + 16 + k * 12, p[v + 1], true);
        dv.setFloat32(off + 20 + k * 12, p[v + 2], true);
      }
    }
  }
  const base = file.name.replace(/\.(step|stp)$/i, "") || "model";
  return new File([out], `${base}.stl`, { type: "model/stl" });
}
