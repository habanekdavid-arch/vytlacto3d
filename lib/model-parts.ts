import * as THREE from "three";

/**
 * Rozdelenie modelu na samostatné časti (spojité telesá) — pre viacfarebnú
 * tlač. Trojuholníky so spoločným vrcholom patria k tej istej časti; vrcholy
 * sa zlučujú podľa polohy (STL nemá indexy, každý trojuholník má vlastné).
 *
 * Poradie častí je pevné (od najväčšej podľa objemu), aby zákazník aj výroba
 * v administrácii videli pod rovnakým číslom tú istú časť.
 */
export type ModelPart = {
  geometry: THREE.BufferGeometry;
  /** Objem časti v cm³ (model v mm). */
  volumeCm3: number;
  triangles: number;
};

/** Nad týmto počtom trojuholníkov by delenie zbytočne zdržalo náhľad. */
export const MAX_SPLIT_TRIANGLES = 400_000;
/** Viac samostatných kúskov = rozpadnutá sieť, nie objekty na podložke. */
const MAX_RAW_COMPONENTS = 5_000;

export function splitIntoParts(source: THREE.BufferGeometry, maxParts: number): ModelPart[] | null {
  const geometry = source.index ? source.toNonIndexed() : source;
  const pos = geometry.getAttribute("position");
  const triCount = Math.floor(pos.count / 3);
  if (triCount === 0 || triCount > MAX_SPLIT_TRIANGLES) return null;

  // Zlúčenie vrcholov podľa polohy (mriežka 1 µm).
  const ids = new Map<string, number>();
  const vertexId = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    vertexId[i] = id;
  }

  // Union-find nad vrcholmi.
  const parent = new Int32Array(ids.size);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < triCount; t++) {
    unite(vertexId[t * 3], vertexId[t * 3 + 1]);
    unite(vertexId[t * 3], vertexId[t * 3 + 2]);
  }

  // Trojuholníky podľa časti.
  const groups = new Map<number, number[]>();
  for (let t = 0; t < triCount; t++) {
    const root = find(vertexId[t * 3]);
    const list = groups.get(root);
    if (list) list.push(t);
    else groups.set(root, [t]);
  }
  if (groups.size > MAX_RAW_COMPONENTS) return null;

  // Priveľa kúskov (napr. drobné detaily, úlomky): najväčšie ostanú samostatné,
  // každý menší sa pripojí k najbližšej z nich — aby sa model dal farbiť aj tak.
  let triGroups = [...groups.values()];
  if (triGroups.length > maxParts) triGroups = mergeSmallGroups(triGroups, pos, maxParts);

  const parts: (ModelPart & { cx: number; cy: number; cz: number })[] = [];
  for (const tris of triGroups) {
    const arr = new Float32Array(tris.length * 9);
    let volume = 0, cx = 0, cy = 0, cz = 0;
    tris.forEach((t, k) => {
      for (let v = 0; v < 3; v++) {
        const i = t * 3 + v;
        arr[k * 9 + v * 3] = pos.getX(i);
        arr[k * 9 + v * 3 + 1] = pos.getY(i);
        arr[k * 9 + v * 3 + 2] = pos.getZ(i);
      }
      const [ax, ay, az, bx, by, bz, qx, qy, qz] = arr.subarray(k * 9, k * 9 + 9);
      volume += (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
      cx += ax + bx + qx;
      cy += ay + by + qy;
      cz += az + bz + qz;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const n = tris.length * 3;
    parts.push({ geometry: g, volumeCm3: Math.abs(volume) / 1000, triangles: tris.length, cx: cx / n, cy: cy / n, cz: cz / n });
  }

  // Od najväčšej; pri zhode rozhodne poloha, aby poradie bolo vždy rovnaké.
  parts.sort((a, b) =>
    Math.abs(b.volumeCm3 - a.volumeCm3) > 1e-6
      ? b.volumeCm3 - a.volumeCm3
      : a.cx - b.cx || a.cy - b.cy || a.cz - b.cz
  );
  if (geometry !== source) geometry.dispose();
  return parts.map(({ geometry, volumeCm3, triangles }) => ({ geometry, volumeCm3, triangles }));
}

type Box = { min: [number, number, number]; max: [number, number, number] };

/** Spojí najmenšie skupiny trojuholníkov s najbližšou z `keep` najväčších. */
function mergeSmallGroups(groups: number[][], pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, keep: number): number[][] {
  const info = groups.map((tris) => {
    const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    let volume = 0;
    for (const t of tris) {
      const p = [0, 1, 2].map((v) => [pos.getX(t * 3 + v), pos.getY(t * 3 + v), pos.getZ(t * 3 + v)]);
      for (const q of p) {
        for (let k = 0; k < 3; k++) {
          if (q[k] < box.min[k]) box.min[k] = q[k];
          if (q[k] > box.max[k]) box.max[k] = q[k];
        }
      }
      const [[ax, ay, az], [bx, by, bz], [qx, qy, qz]] = p;
      volume += (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
    }
    const c = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2);
    return { tris, box, volume: Math.abs(volume), c };
  });
  // Poradie musí byť pevné (rovnaké v náhľade aj v administrácii).
  info.sort((a, b) =>
    Math.abs(b.volume - a.volume) > 1e-9 ? b.volume - a.volume : b.tris.length - a.tris.length || a.c[0] - b.c[0] || a.c[1] - b.c[1] || a.c[2] - b.c[2]
  );
  const anchors = info.slice(0, keep).map((a) => ({ ...a, tris: [...a.tris] }));
  // Vzdialenosť stredu kúska od obalového kvádra časti (0 = vnútri).
  const dist = (c: number[], b: Box) =>
    Math.hypot(...[0, 1, 2].map((k) => Math.max(b.min[k] - c[k], 0, c[k] - b.max[k])));
  for (const small of info.slice(keep)) {
    let best = 0, bestD = Infinity;
    anchors.forEach((a, i) => {
      const d = dist(small.c, a.box);
      if (d < bestD) { bestD = d; best = i; }
    });
    for (const t of small.tris) anchors[best].tris.push(t);
  }
  return anchors.map((a) => a.tris);
}
