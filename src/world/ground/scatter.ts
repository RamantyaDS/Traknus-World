// Where the boulders and stones lie (the same every run): heaped on the landslides, in the washed-out channels,
// along the river banks, on the rocky slopes of the hills and mountains, and here and there in the fields. Data only;
// Rocks.tsx draws them, physics.ts makes the big ones solid.
import { DAMAGE, MAP, RIVER, ZONE_LIST, distToZone } from '../map';
import { COLS, Mat, STEP, base, riverAt, roadEdge, waterAt } from './base';
import { heightAt } from './edits';
import { initGround } from './init';

/** The rock models (public/models/<name>.glb), each about a metre across once loaded. */
export const ROCK_MODELS = ['rock_07', 'rock_09', 'stone_01', 'namaqualand_boulder_05', 'rock_face_01', 'rock_face_02'] as const;

export interface Rock {
  model: number;
  x: number;
  y: number;
  z: number;
  /** size across, metres */
  s: number;
  yaw: number;
  tilt: number;
}

function rand(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

let list: Rock[] | null = null;

/** Every rock. Made after the flood damage is shaped, so the ones on the landslides sit on the heaps. */
export function rocks(): Rock[] {
  if (list) return list;
  initGround();
  const r = rand(7);
  const out: Rock[] = [];
  const clearOf = (x: number, z: number, road: number) => roadEdge(x, z) > road && ZONE_LIST.every((d) => distToZone(d, x, z) > 6);
  const put = (model: number, x: number, z: number, s: number, sink: number) =>
    out.push({ model, x, z, s, y: heightAt(x, z) - sink * s, yaw: r() * Math.PI * 2, tilt: (r() - 0.5) * 0.5 });
  const boulder = () => 2 + Math.floor(r() * 2); // stone_01 or the big boulder
  const small = () => Math.floor(r() * 2); // rock_07 or rock_09
  // the landslides: big boulders on and around the heap, smaller stones scattered down the tongue
  for (const d of DAMAGE.filter((d) => d.kind === 'landslide')) {
    for (let i = 0; i < 34; i++) {
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(r()) * d.r * 1.5;
      const x = d.x + Math.cos(a) * rr;
      const z = d.z + Math.sin(a) * rr;
      const big = i < 12;
      put(big ? boulder() : small(), x, z, big ? 2 + r() * 2.6 : 0.5 + r() * 0.9, big ? 0.2 : 0.15);
    }
  }
  // the washed-out channels: stones the water left
  for (const d of DAMAGE.filter((d) => d.kind === 'washout')) for (let i = 0; i < 7; i++) put(small(), d.x + (r() - 0.5) * d.r * 4, d.z + (r() - 0.5) * d.r * 2, 0.4 + r() * 0.8, 0.3);
  // along the river banks
  for (let s = 1; s < RIVER.length; s++) {
    const [ax, az] = RIVER[s - 1];
    const [bx, bz] = RIVER[s];
    const len = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t < len; t += 16) {
      if (r() > 0.55) continue;
      const x0 = ax + ((bx - ax) * t) / len;
      const z0 = az + ((bz - az) * t) / len;
      const half = riverAt(x0, z0).half;
      const side = r() < 0.5 ? -1 : 1;
      const off = half + 1 + r() * 7;
      const x = x0 + ((bz - az) / len) * off * side;
      const z = z0 - ((bx - ax) / len) * off * side;
      if (x < MAP.x0 + 5 || x > MAP.x1 - 5 || !clearOf(x, z, 3)) continue;
      put(r() < 0.3 ? boulder() : small(), x, z, 0.5 + r() * 1.4, 0.3);
    }
  }
  // rocky slopes: outcrops and boulders where the ground is rock
  const { mat } = base();
  for (let k = 0; k < mat.length; k++) {
    if (mat[k] !== Mat.Rock || r() > 0.08) continue;
    const x = MAP.x0 + (k % COLS) * STEP + (r() - 0.5) * STEP;
    const z = MAP.z0 + Math.floor(k / COLS) * STEP + (r() - 0.5) * STEP;
    if (!clearOf(x, z, 4)) continue;
    const face = r() < 0.5;
    put(face ? 4 + Math.floor(r() * 2) : boulder(), x, z, face ? 2.5 + r() * 4 : 1.2 + r() * 2.2, 0.3);
  }
  // here and there in the open
  for (let i = 0; i < 900; i++) {
    const x = MAP.x0 + 40 + r() * (MAP.x1 - MAP.x0 - 80);
    const z = MAP.z0 + 40 + r() * (MAP.z1 - MAP.z0 - 80);
    if (!clearOf(x, z, 5) || heightAt(x, z) < waterAt(x, z) + 0.3) continue;
    put(r() < 0.15 ? boulder() : small(), x, z, 0.3 + r() * 0.9, 0.25);
  }
  list = out;
  return out;
}

/** The ones big enough to stop a truck or someone walking: centre and radius. */
export const solidRocks = () => rocks().filter((k) => k.s > 0.9).map((k) => ({ x: k.x, z: k.z, r: k.s * 0.42 }));
