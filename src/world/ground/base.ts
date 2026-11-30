// The valley's natural ground before anyone works on it, baked once into an 8 m grid: height and surface material.
// The shape: a coastal plain rising inland, the quarry hill in the west, mountains along the north edge, a low
// plateau under the estate, a flood plain on the west bank; the river cut into it with its banks and a shallow ford;
// roads levelled into it with an even grade, the zones on flat pads at y 0 (the dig site and the estate keep their
// own ground and the land meets it at their edge), a beach and the sea in the south.
// Every height query interpolates the grid on the same triangles the ground mesh is drawn with, so what you see is
// exactly what wheels stand on, and edited detail tiles meet the ground without cracks.
import { shape as excavatorShape } from '@excavator/sim/site';
import { height as estateHeight } from '@tractor/sim/estate';
import { FORD, MAP, RIVER, RIVER_HALF, RIVER_TOP, ROADS, ROAD_HALF_OF, VILLAGE, ZONES, ZONE_LIST, distToZone, type RoadKind, type ZoneDef } from '../map';

export const SEA_Y = -1.4; // the same as the port's sea
export const STEP = 8;
export const COLS = Math.round((MAP.x1 - MAP.x0) / STEP) + 1;
export const ROWS = Math.round((MAP.z1 - MAP.z0) / STEP) + 1;

/** Surface materials (the same numbers in the detail tiles). */
export const enum Mat {
  Grass = 0,
  Dirt = 1,
  Sand = 2,
  Mud = 3,
  Rock = 4,
  Gravel = 5,
  Asphalt = 6,
  Loose = 7, // dug or dumped soil
}

// ---------- noise ----------

function hash(i: number, j: number) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
export function noise(x: number, z: number) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = fade(x - i);
  const fz = fade(z - j);
  const a = hash(i, j);
  const b = hash(i + 1, j);
  const c = hash(i, j + 1);
  const d = hash(i + 1, j + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export const fbm = (x: number, z: number) => noise(x, z) * 0.55 + noise(x * 2.1 + 7, z * 2.1 - 3) * 0.3 + noise(x * 4.3 - 11, z * 4.3 + 5) * 0.15;
export const smooth = (a: number, b: number, v: number) => fade(Math.max(0, Math.min(1, (v - a) / (b - a))));
const bump = (u: number, v: number) => {
  const r = 1 - (u * u + v * v);
  return r > 0 ? r * r : 0;
};

// ---------- the coast ----------

/** The coastline: z of the shore at x (the port's quay runs along it). */
export const coastZ = (x: number) => {
  const q = ZONES.port.z - 30;
  return Math.abs(x) < 125 ? q : q - 22 * smooth(125, 260, Math.abs(x)) + 14 * (noise(x / 160, 3.3) - 0.5);
};

// ---------- lines: roads and the river ----------

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  kind: RoadKind;
  half: number;
}
const SEGS: Seg[] = ROADS.flatMap((r) => r.pts.slice(1).map((p, i) => ({ ax: r.pts[i][0], az: r.pts[i][1], bx: p[0], bz: p[1], kind: r.kind, half: ROAD_HALF_OF[r.kind] })));

function segDist(s: { ax: number; az: number; bx: number; bz: number }, x: number, z: number) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz)));
  return { d: Math.hypot(x - s.ax - dx * t, z - s.az - dz * t), t };
}

// segments by 128 m bucket, for exact queries anywhere
const BUCKET = 128;
const buckets = new Map<number, Seg[]>();
const bkey = (i: number, j: number) => i * 4096 + j;
for (const s of SEGS) {
  const pad = 60;
  for (let i = Math.floor((Math.min(s.ax, s.bx) - pad) / BUCKET); i <= Math.floor((Math.max(s.ax, s.bx) + pad) / BUCKET); i++)
    for (let j = Math.floor((Math.min(s.az, s.bz) - pad) / BUCKET); j <= Math.floor((Math.max(s.az, s.bz) + pad) / BUCKET); j++) {
      const k = bkey(i + 2048, j + 2048);
      const l = buckets.get(k) ?? [];
      l.push(s);
      buckets.set(k, l);
    }
}

/** The nearest road within 60 m: distance from its centre line, its kind and half width (d = Infinity if none). */
export function roadAt(x: number, z: number): { d: number; kind: RoadKind; half: number } {
  let best = { d: Infinity, kind: 'dirt' as RoadKind, half: 3 };
  for (const s of buckets.get(bkey(Math.floor(x / BUCKET) + 2048, Math.floor(z / BUCKET) + 2048)) ?? []) {
    const { d } = segDist(s, x, z);
    // the edge matters: a wide road beside a narrow one wins where its edge is nearer
    if (d - s.half < best.d - best.half) best = { d, kind: s.kind, half: s.half };
  }
  return best;
}
/** Distance from a road's edge (negative on the road). */
export const roadEdge = (x: number, z: number) => {
  const r = roadAt(x, z);
  return r.d - r.half;
};

// the river: total length for the water level along it
const RSEG = RIVER.slice(1).map((p, i) => ({ ax: RIVER[i][0], az: RIVER[i][1], bx: p[0], bz: p[1], s0: 0, len: Math.hypot(p[0] - RIVER[i][0], p[1] - RIVER[i][1]) }));
let acc = 0;
for (const s of RSEG) {
  s.s0 = acc;
  acc += s.len;
}
const RIVER_LEN = acc;

/** The river at a point: distance from its centre line, water level and half width there. */
export function riverAt(x: number, z: number) {
  let best: { d: number; level: number; half: number } = { d: Infinity, level: SEA_Y, half: RIVER_HALF[0] };
  for (const s of RSEG) {
    const { d, t } = segDist(s, x, z);
    if (d >= best.d) continue;
    const f = (s.s0 + t * s.len) / RIVER_LEN;
    // a steep upper course, a flat lower one
    best = { d, level: SEA_Y + (RIVER_TOP - SEA_Y) * Math.pow(1 - f, 1.6), half: RIVER_HALF[0] + (RIVER_HALF[1] - RIVER_HALF[0]) * f * f };
  }
  return best;
}

export const zoneDist = (x: number, z: number) => {
  let best = Infinity;
  for (const d of ZONE_LIST) best = Math.min(best, distToZone(d, x, z));
  return best;
};

/** Zones whose ground is not flat: the land meets their edge at their height. */
const EDGES: [ZoneDef, (x: number, z: number) => number][] = [
  [ZONES.excavator, (x, z) => excavatorShape(x, z).h],
  [ZONES.tractor, estateHeight],
];

// ---------- the land ----------

/** The untouched land (no roads, rivers, zones or coast yet). */
function land(x: number, z: number) {
  let h = 1.2 + 4.5 * smooth(-1650, 200, z) + (fbm(x / 300, z / 300) - 0.45) * 6;
  // the quarry hill west of the dig site, its slope running down to the quarry
  h += 55 * bump((x + 1500) / 430, (z - 420) / 560) + 18 * bump((x + 1250) / 260, (z - 700) / 300);
  // mountains along the north edge, and hills in the far west and east corners
  h += smooth(1250, 1850, z) * (50 + 95 * fbm(x / 230 + 9, z / 230));
  h += smooth(-1500, -1950, x) * (20 + 30 * fbm(x / 160, z / 160 + 4));
  h += smooth(1550, 1950, x) * smooth(-1300, -400, z) * (16 + 22 * fbm(x / 170 + 3, z / 170));
  // the estate's low plateau
  h += 5 * bump((x - 950) / 650, (z - 1350) / 520);
  // the flood plain on the west bank: flat and low
  const fp = bump((x + 320) / 470, (z + 860) / 380);
  if (fp > 0) h += (1.4 + 0.4 * noise(x / 40, z / 40) - h) * Math.min(1, fp * 2.2);
  // the village sits in a basin in it, still flooded; the basin's rim stands above the water
  const vd = Math.hypot(x - VILLAGE.x, z - VILLAGE.z) / VILLAGE.r;
  if (vd < 1.4) h = Math.min(h, VILLAGE.water - 0.9 + 1.4 * smooth(0.5, 1.15, vd));
  return h;
}

// ---------- the bake ----------

export interface Base {
  h: Float32Array;
  mat: Uint8Array;
}
let baked: Base | null = null;

/** Blur a grid in place with a box of radius r cells, twice (close to a gaussian). */
function blur(a: Float32Array, r: number) {
  const tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < ROWS; j++) {
      let s = 0;
      let n = 0;
      for (let i = -r; i <= r; i++) if (i >= 0 && i < COLS) (s += a[j * COLS + i]), n++;
      for (let i = 0; i < COLS; i++) {
        tmp[j * COLS + i] = s / n;
        const out = i - r;
        const inn = i + r + 1;
        if (out >= 0) (s -= a[j * COLS + out]), n--;
        if (inn < COLS) (s += a[j * COLS + inn]), n++;
      }
    }
    for (let i = 0; i < COLS; i++) {
      let s = 0;
      let n = 0;
      for (let j = -r; j <= r; j++) if (j >= 0 && j < ROWS) (s += tmp[j * COLS + i]), n++;
      for (let j = 0; j < ROWS; j++) {
        a[j * COLS + i] = s / n;
        const out = j - r;
        const inn = j + r + 1;
        if (out >= 0) (s -= tmp[out * COLS + i]), n--;
        if (inn < ROWS) (s += tmp[inn * COLS + i]), n++;
      }
    }
  }
}

export const gx = (i: number) => MAP.x0 + i * STEP;
export const gz = (j: number) => MAP.z0 + j * STEP;

/** The grid, made on first use (about a quarter of a second). */
export function base(): Base {
  if (baked) return baked;
  const n = COLS * ROWS;
  const h = new Float32Array(n);
  const mat = new Uint8Array(n);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) h[j * COLS + i] = land(gx(i), gz(j));
  // roads keep an even grade: the land around them, smoothed out over about a hundred metres
  const grade = h.slice();
  blur(grade, 10);
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      const x = gx(i);
      const z = gz(j);
      let v = h[k];
      const road = roadAt(x, z);
      const edge = road.d - road.half;
      // a level road bed, its shoulders easing into the land within 40 m
      if (edge < 40) v = grade[k] + (v - grade[k]) * smooth(2, 40, edge);
      // zones stand on flat pads at y 0
      v *= smooth(4, 70, zoneDist(x, z));
      for (const [E, f] of EDGES) {
        const de = distToZone(E, x, z);
        if (de >= 50) continue;
        const lx = Math.max(E.rect[0], Math.min(E.rect[2], x - E.x));
        const lz = Math.max(E.rect[1], Math.min(E.rect[3], z - E.z));
        const s = smooth(0, 45, de);
        v = f(lx, lz) * (1 - s) + v * s;
      }
      // the river: a bed below the water, banks rising gently from it
      const r = riverAt(x, z);
      let wet = false;
      if (r.d < r.half + 90) {
        const ford = Math.hypot(x - FORD.x, z - FORD.z) < 45;
        let bed: number;
        if (r.d < r.half) {
          const depth = ford ? FORD.depth + 0.25 * (r.d / r.half) : 3.2;
          bed = r.level - depth * (1 - Math.pow(r.d / r.half, ford ? 8 : 2)) - 0.05;
        } else bed = r.level + 0.25 + (r.d - r.half) * (ford ? 0.08 : 0.14);
        if (bed < v) v = bed;
        wet = r.d < r.half + 5;
      }
      // the beach and the sea floor
      const c = coastZ(x);
      const inland = 30 * smooth(130, 190, Math.abs(x - ZONES.port.x));
      if (z < c + inland) {
        const beach = smooth(c + inland, c - 18, z);
        v = v * (1 - beach) + (SEA_Y - 3) * beach;
      }
      h[k] = v;
      // what the surface is made of
      let m = Mat.Grass;
      const fp = bump((x + 320) / 470, (z + 860) / 380);
      if (fp > 0.25 && noise(x / 30, z / 30) < 0.4 + fp * 0.6) m = Mat.Mud;
      if (wet) m = r.d < r.half + 2 ? Mat.Mud : Mat.Sand;
      if (z < c + 14 + inland * 0.3) m = Mat.Sand;
      if (v > 38 && noise(x / 25, z / 25) > 0.45) m = Mat.Rock;
      if (edge < 1.5) m = Mat.Dirt;
      if (edge < 0) m = road.kind === 'asphalt' ? Mat.Asphalt : road.kind === 'gravel' ? Mat.Gravel : Mat.Dirt;
      mat[k] = m;
    }
  baked = { h, mat };
  return baked;
}

/**
 * The grid's height at a world point, on the same two triangles per cell as the ground mesh: the cell (i, j)…(i+1,
 * j+1) is split along the diagonal from (i+1, j) to (i, j+1).
 */
export function baseH(x: number, z: number) {
  const { h } = base();
  const u = Math.max(0, Math.min(COLS - 1.0001, (x - MAP.x0) / STEP));
  const w = Math.max(0, Math.min(ROWS - 1.0001, (z - MAP.z0) / STEP));
  const i = Math.floor(u);
  const j = Math.floor(w);
  const fx = u - i;
  const fz = w - j;
  const k = j * COLS + i;
  const h00 = h[k];
  const h10 = h[k + 1];
  const h01 = h[k + COLS];
  if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  const h11 = h[k + COLS + 1];
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

/** The grid's material at the nearest point. */
export function baseMat(x: number, z: number): Mat {
  const i = Math.round(Math.max(0, Math.min(COLS - 1, (x - MAP.x0) / STEP)));
  const j = Math.round(Math.max(0, Math.min(ROWS - 1, (z - MAP.z0) / STEP)));
  return base().mat[j * COLS + i] as Mat;
}

/** The material at a point, exact along the roads (for the 0.5 m detail tiles). */
export function baseMatFine(x: number, z: number): Mat {
  const r = roadAt(x, z);
  const e = r.d - r.half;
  if (e < 0) return r.kind === 'asphalt' ? Mat.Asphalt : r.kind === 'gravel' ? Mat.Gravel : Mat.Dirt;
  if (e < 1.2) return Mat.Dirt;
  const m = baseMat(x, z);
  return m === Mat.Asphalt || m === Mat.Gravel ? Mat.Dirt : m;
}

/** Water surface at a point: the sea, the river or the flooded village (−Infinity where there is none). */
export function waterAt(x: number, z: number) {
  let w = -Infinity;
  if (z < coastZ(x) + 40) w = SEA_Y;
  const r = riverAt(x, z);
  if (r.d < r.half + 4) w = Math.max(w, r.level);
  if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r * 1.25) w = Math.max(w, VILLAGE.water);
  return w;
}
