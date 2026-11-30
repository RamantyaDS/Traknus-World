// Ground that can be worked: wherever someone digs, dumps, pushes, rolls or paves (or the flood did), a 32 m detail
// tile with 0.5 m cells takes over from the 8 m base grid. Each tile vertex keeps how far the ground was moved from
// the base (dh), its surface material, how compacted it is and how wet. Tiles share their border vertices: every
// change is written to each tile that has the vertex, so neighbouring tiles always meet.
// All changes conserve volume except the authored flood damage and paving (which brings its own material).
import { MAP, ZONE_LIST, inRect } from '../map';
import { Mat, baseH, baseMatFine } from './base';

export const TILE = 32;
export const CELL = 0.5;
export const TN = TILE / CELL; // cells per tile side
export const TV = TN + 1; // vertices per tile side
export const TCOLS = Math.ceil((MAP.x1 - MAP.x0) / TILE);
export const TROWS = Math.ceil((MAP.z1 - MAP.z0) / TILE);
const GV = TCOLS * TN + 1; // global vertices per row

export interface Tile {
  ti: number;
  tj: number;
  x0: number;
  z0: number;
  base: Float32Array;
  dh: Float32Array;
  mat: Uint8Array;
  comp: Uint8Array; // 0 loose … 255 rolled hard
  wet: Uint8Array;
  /** bumped on every change: the renderer rebuilds when it differs from what it drew */
  version: number;
  /** changed by play (saved), not just the authored damage */
  touched: boolean;
}

/** Per material: angle of repose, how much tyres sink in it (0…1), grip and extra rolling resistance. */
export const MATS: Record<Mat, { name: string; repose: number; soft: number; grip: number; roll: number }> = {
  [Mat.Grass]: { name: 'Tanah berumput', repose: 55, soft: 0.04, grip: 0.58, roll: 0.012 },
  [Mat.Dirt]: { name: 'Tanah', repose: 45, soft: 0.25, grip: 0.6, roll: 0.02 },
  [Mat.Sand]: { name: 'Pasir', repose: 33, soft: 0.5, grip: 0.45, roll: 0.035 },
  [Mat.Mud]: { name: 'Lumpur', repose: 18, soft: 1, grip: 0.34, roll: 0.055 },
  [Mat.Rock]: { name: 'Batu', repose: 70, soft: 0, grip: 0.7, roll: 0.012 },
  [Mat.Gravel]: { name: 'Kerikil', repose: 40, soft: 0.06, grip: 0.65, roll: 0.018 },
  [Mat.Asphalt]: { name: 'Aspal', repose: 80, soft: 0, grip: 0.8, roll: 0.008 },
  [Mat.Loose]: { name: 'Tanah urug', repose: 36, soft: 0.8, grip: 0.42, roll: 0.045 },
};
const START_COMP: Record<Mat, number> = { 0: 190, 1: 150, 2: 110, 3: 40, 4: 255, 5: 220, 6: 255, 7: 30 };

const tiles = new Map<number, Tile>();
export const tileKey = (ti: number, tj: number) => tj * TCOLS + ti;
/** One byte per tile, 255 where a detail tile exists: the coarse ground and the roads are not drawn there. */
export const occupancy = new Uint8Array(TCOLS * TROWS);
/** Bumped when a tile is created or removed. */
export const occ = { version: 0 };

export const allTiles = () => tiles.values();
export const getTile = (ti: number, tj: number) => tiles.get(tileKey(ti, tj));

/** No editing in a zone (its simulator owns that ground). */
export function editable(x: number, z: number) {
  if (x <= MAP.x0 + 1 || x >= MAP.x1 - 1 || z <= MAP.z0 + 1 || z >= MAP.z1 - 1) return false;
  for (const d of ZONE_LIST) if (inRect(d, x, z, 1)) return false;
  return true;
}

function makeTile(ti: number, tj: number): Tile {
  const x0 = MAP.x0 + ti * TILE;
  const z0 = MAP.z0 + tj * TILE;
  const n = TV * TV;
  const t: Tile = { ti, tj, x0, z0, base: new Float32Array(n), dh: new Float32Array(n), mat: new Uint8Array(n), comp: new Uint8Array(n), wet: new Uint8Array(n), version: 1, touched: false };
  for (let j = 0; j < TV; j++)
    for (let i = 0; i < TV; i++) {
      const k = j * TV + i;
      const x = x0 + i * CELL;
      const z = z0 + j * CELL;
      t.base[k] = baseH(x, z);
      const m = baseMatFine(x, z);
      t.mat[k] = m;
      t.comp[k] = START_COMP[m];
      t.wet[k] = m === Mat.Mud ? 255 : 0;
    }
  // the shared border takes what the neighbours already have
  for (const [di, dj] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const nb = tiles.get(tileKey(ti + di, tj + dj));
    if (!nb) continue;
    for (let j = 0; j < TV; j++)
      for (let i = 0; i < TV; i++) {
        const li = i - di * TN;
        const lj = j - dj * TN;
        if (li < 0 || li > TN || lj < 0 || lj > TN) continue;
        const a = j * TV + i;
        const b = lj * TV + li;
        t.dh[a] = nb.dh[b];
        t.mat[a] = nb.mat[b];
        t.comp[a] = nb.comp[b];
        t.wet[a] = nb.wet[b];
      }
  }
  return t;
}

function tileFor(ti: number, tj: number, create: boolean) {
  if (ti < 0 || tj < 0 || ti >= TCOLS || tj >= TROWS) return undefined;
  const k = tileKey(ti, tj);
  let t = tiles.get(k);
  if (!t && create) {
    t = makeTile(ti, tj);
    tiles.set(k, t);
    occupancy[k] = 255;
    occ.version++;
  }
  return t;
}

// ---------- global vertices ----------

/** Global vertex index of a world coordinate (rounded to the nearest vertex). */
export const vi = (x: number) => Math.round((x - MAP.x0) / CELL);
export const vx = (i: number) => MAP.x0 + i * CELL;

/** Every tile holding this vertex, with the vertex's index in it. */
function owners(gi: number, gj: number, create: boolean, out: [Tile, number][]) {
  out.length = 0;
  const ti = Math.floor(gi / TN);
  const tj = Math.floor(gj / TN);
  const li = gi - ti * TN;
  const lj = gj - tj * TN;
  for (const [a, la] of li === 0 && ti > 0 ? [[ti, 0], [ti - 1, TN]] : [[ti, li]])
    for (const [b, lb] of lj === 0 && tj > 0 ? [[tj, 0], [tj - 1, TN]] : [[tj, lj]]) {
      const t = tileFor(a, b, create);
      if (t) out.push([t, lb * TV + la]);
    }
  return out;
}
const own: [Tile, number][] = [];

/** The vertex's ground height. */
export function vh(gi: number, gj: number) {
  const o = owners(gi, gj, false, own);
  if (o.length) return o[0][0].base[o[0][1]] + o[0][0].dh[o[0][1]];
  return baseH(vx(gi), vx(gj));
}
function vget(gi: number, gj: number) {
  const o = owners(gi, gj, false, own);
  if (!o.length) return null;
  const [t, k] = o[0];
  return { dh: t.dh[k], mat: t.mat[k] as Mat, comp: t.comp[k], wet: t.wet[k], base: t.base[k] };
}
/** Write one vertex in every tile that has it (creating tiles as needed). */
function vset(gi: number, gj: number, dh: number | null, mat: number | null = null, comp: number | null = null, wet: number | null = null, play = true) {
  for (const [t, k] of owners(gi, gj, true, own)) {
    if (dh !== null) t.dh[k] = dh;
    if (mat !== null) t.mat[k] = mat;
    if (comp !== null) t.comp[k] = comp;
    if (wet !== null) t.wet[k] = wet;
    t.version++;
    if (play) t.touched = true;
  }
}

// ---------- queries ----------

/** Ground height at a world point: the detail tile where there is one, else the base grid. */
export function heightAt(x: number, z: number) {
  const ti = Math.floor((x - MAP.x0) / TILE);
  const tj = Math.floor((z - MAP.z0) / TILE);
  const t = tiles.get(tileKey(ti, tj));
  if (!t || ti < 0 || tj < 0 || ti >= TCOLS || tj >= TROWS) return baseH(x, z);
  const u = Math.max(0, Math.min(TN - 1e-6, (x - t.x0) / CELL));
  const w = Math.max(0, Math.min(TN - 1e-6, (z - t.z0) / CELL));
  const i = Math.floor(u);
  const j = Math.floor(w);
  const fx = u - i;
  const fz = w - j;
  const k = j * TV + i;
  const h = (q: number) => t.base[q] + t.dh[q];
  // the same split as the tile mesh (diagonal from (i+1, j) to (i, j+1))
  if (fx + fz <= 1) return h(k) + (h(k + 1) - h(k)) * fx + (h(k + TV) - h(k)) * fz;
  return h(k + TV + 1) + (h(k + TV) - h(k + TV + 1)) * (1 - fx) + (h(k + 1) - h(k + TV + 1)) * (1 - fz);
}

/** Surface at a world point: material, compaction (0…1) and wetness (0…1). */
export function surfaceAt(x: number, z: number): { mat: Mat; comp: number; wet: number } {
  const v = vget(vi(x), vi(z));
  if (v) return { mat: v.mat, comp: v.comp / 255, wet: v.wet / 255 };
  const mat = baseMatFine(x, z);
  return { mat, comp: START_COMP[mat] / 255, wet: mat === Mat.Mud ? 1 : 0 };
}

// ---------- edits ----------

const AREA = CELL * CELL;
const fall = (d: number, r: number) => {
  const t = 1 - d / r;
  return t <= 0 ? 0 : t * t * (3 - 2 * t);
};

/** Visit the vertices within r of (x, z) that may be edited, with their falloff weight. */
function brush(x: number, z: number, r: number, f: (gi: number, gj: number, w: number) => void) {
  const n = Math.ceil(r / CELL);
  const ci = vi(x);
  const cj = vi(z);
  for (let gj = cj - n; gj <= cj + n; gj++)
    for (let gi = ci - n; gi <= ci + n; gi++) {
      const px = vx(gi);
      const pz = vx(gj);
      const d = Math.hypot(px - x, pz - z);
      if (d >= r || !editable(px, pz) || gi < 0 || gj < 0 || gi >= GV || gj >= GV) continue;
      f(gi, gj, fall(d, r));
    }
}

/** Cells waiting to be checked for slumping. */
const active = new Set<number>();
const wake = (gi: number, gj: number) => {
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) active.add((gj + dj) * GV + gi + di);
};

/**
 * Dig: lower the ground within r by up to `depth` (smoothly less towards the edge), never below `floor`. Returns the
 * bank volume taken (m³) and the material most of it was.
 */
export function cut(x: number, z: number, r: number, depth: number, floor = -Infinity) {
  let vol = 0;
  const count = new Map<Mat, number>();
  brush(x, z, r, (gi, gj, w) => {
    const h = vh(gi, gj);
    const d = Math.min(depth * w, Math.max(0, h - floor));
    if (d <= 0) return;
    const v = vget(gi, gj);
    const m = v ? v.mat : baseMatFine(vx(gi), vx(gj));
    const dh = (v ? v.dh : 0) - d;
    // under the grass, the road or the gravel there is plain soil
    const under = m === Mat.Grass || m === Mat.Asphalt || m === Mat.Gravel ? Mat.Dirt : m;
    vset(gi, gj, dh, under, null);
    count.set(m, (count.get(m) ?? 0) + d);
    vol += d * AREA;
    wake(gi, gj);
  });
  let mat = Mat.Dirt;
  let most = 0;
  for (const [m, v] of count) if (v > most) (most = v), (mat = m);
  return { vol, mat };
}

/** Dump `vol` m³ of loose material in a heap within r (more in the middle). Returns what was placed. */
export function fill(x: number, z: number, r: number, vol: number, mat: Mat = Mat.Loose) {
  let wsum = 0;
  brush(x, z, r, (_gi, _gj, w) => (wsum += w));
  if (wsum <= 0) return 0;
  const per = vol / (wsum * AREA);
  let placed = 0;
  brush(x, z, r, (gi, gj, w) => {
    const v = vget(gi, gj);
    const add = per * w;
    vset(gi, gj, (v ? v.dh : 0) + add, mat, Math.min(v ? v.comp : 255, 30), null);
    placed += add * AREA;
    wake(gi, gj);
  });
  return placed;
}

/** Roll or tamp: harder ground; loose material settles a little as it is compacted. */
export function compact(x: number, z: number, r: number, amount: number) {
  brush(x, z, r, (gi, gj, w) => {
    const v = vget(gi, gj);
    const comp = v ? v.comp : START_COMP[baseMatFine(vx(gi), vx(gj))];
    if (comp >= 255) return;
    const add = Math.min(255 - comp, amount * w * 255);
    const m = v ? v.mat : baseMatFine(vx(gi), vx(gj));
    // loose fill shrinks about 15 % from loose to rolled hard, its volume goes into density
    const settle = m === Mat.Loose || m === Mat.Sand || m === Mat.Dirt ? (add / 255) * 0.04 : 0;
    vset(gi, gj, (v ? v.dh : 0) - settle, null, comp + add);
  });
}

/** Lay a surface (gravel or asphalt) of the given thickness: brings its own material. */
export function pave(x: number, z: number, r: number, mat: Mat, thick = 0.05) {
  brush(x, z, r, (gi, gj, w) => {
    if (w < 0.35) return;
    const v = vget(gi, gj);
    vset(gi, gj, (v ? v.dh : 0) + thick, mat, mat === Mat.Asphalt ? 120 : 90, 0);
  });
}

/**
 * A wheel rolling over the ground: soft ground (mud, sand, loose fill, wet soil) sinks into a rut and is pressed
 * harder each pass. `load` is the wheel's load in tonnes, `wet` (0…1) how much rain has soaked the soil, `pass` the
 * share of a full pass this step makes (a wheel moving less than its contact patch). Returns the full-pass depth.
 */
export function rut(x: number, z: number, w: number, load: number, wet: number, pass = 1) {
  const { mat, comp } = surfaceAt(x, z);
  const soft = MATS[mat].soft * (mat === Mat.Grass || mat === Mat.Dirt ? 1 + 4 * wet : 1);
  const full = Math.min(0.15, soft * (1 - comp) * load * 0.035);
  if (full < 0.004 || !editable(x, z)) return 0;
  brush(x, z, w, (gi, gj, f) => {
    const v = vget(gi, gj);
    const c = v ? v.comp : START_COMP[mat];
    vset(gi, gj, (v ? v.dh : 0) - full * f * pass, mat === Mat.Grass ? Mat.Dirt : null, Math.min(255, c + 50 * f * pass));
    wake(gi, gj);
  });
  return full;
}

/**
 * Slopes steeper than the material's angle of repose slump: material slides to the lower neighbour until the slope
 * stands. Works through the cells that changed, at most `budget` per call. Volume is conserved.
 */
export function relax(budget = 4000) {
  let n = 0;
  for (const key of active) {
    active.delete(key);
    if (++n > budget) break;
    const gi = key % GV;
    const gj = (key - gi) / GV;
    const a = vget(gi, gj);
    if (!a) continue;
    const ha = a.base + a.dh;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const bi = gi + di;
      const bj = gj + dj;
      if (!editable(vx(bi), vx(bj))) continue;
      const b = vget(bi, bj);
      const hb = b ? b.base + b.dh : baseH(vx(bi), vx(bj));
      const diff = ha - hb;
      // the higher side's material decides how steep it may stand; firm natural ground holds much steeper
      const m = a.mat;
      const firm = a.comp > 200 && m !== Mat.Loose && m !== Mat.Mud && m !== Mat.Sand;
      const max = Math.tan(((firm ? Math.max(60, MATS[m].repose) : MATS[m].repose) * Math.PI) / 180) * CELL;
      if (diff <= max + 1e-4) continue;
      const move = (diff - max) * 0.5;
      const ga = vget(gi, gj)!;
      vset(gi, gj, ga.dh - move, null, null, null, false);
      vset(bi, bj, (b ? b.dh : 0) + move, m === Mat.Grass ? Mat.Loose : m, Math.min(b ? b.comp : 255, 60), null, false);
      // slumping is play too when it follows play
      for (const [t] of owners(gi, gj, false, own)) t.touched ||= ga.dh !== 0;
      wake(gi, gj);
      wake(bi, bj);
      break;
    }
  }
  return active.size;
}

// ---------- authored damage (not saved: made again the same on every start) ----------

/** Set the ground at a vertex to an absolute height (authored shapes only). */
export function shapeTo(x: number, z: number, r: number, f: (px: number, pz: number, w: number, h: number) => { y: number; mat?: Mat; wet?: number } | null) {
  const n = Math.ceil(r / CELL);
  const ci = vi(x);
  const cj = vi(z);
  for (let gj = cj - n; gj <= cj + n; gj++)
    for (let gi = ci - n; gi <= ci + n; gi++) {
      const px = vx(gi);
      const pz = vx(gj);
      const d = Math.hypot(px - x, pz - z);
      if (d >= r || !editable(px, pz)) continue;
      const v = vget(gi, gj);
      const b = v ? v.base : baseH(px, pz);
      const out = f(px, pz, fall(d, r), b + (v ? v.dh : 0));
      if (!out) continue;
      vset(gi, gj, out.y - b, out.mat ?? null, out.mat !== undefined ? START_COMP[out.mat] : null, out.wet ?? null, false);
    }
}

// ---------- save ----------

export interface SavedTile {
  ti: number;
  tj: number;
  dh: Int16Array; // cm
  mat: Uint8Array;
  comp: Uint8Array;
  wet: Uint8Array;
}

/** The tiles changed by play, quantized for saving. */
export function exportTouched(): SavedTile[] {
  const out: SavedTile[] = [];
  for (const t of tiles.values()) {
    if (!t.touched) continue;
    const dh = new Int16Array(t.dh.length);
    for (let k = 0; k < dh.length; k++) dh[k] = Math.max(-32767, Math.min(32767, Math.round(t.dh[k] * 100)));
    out.push({ ti: t.ti, tj: t.tj, dh, mat: t.mat.slice(), comp: t.comp.slice(), wet: t.wet.slice() });
  }
  return out;
}

/** Put saved tiles back (over the authored damage). */
export function importTiles(list: SavedTile[]) {
  for (const s of list) {
    const t = tileFor(s.ti, s.tj, true);
    if (!t) continue;
    for (let k = 0; k < t.dh.length; k++) t.dh[k] = s.dh[k] / 100;
    t.mat.set(s.mat);
    t.comp.set(s.comp);
    t.wet.set(s.wet);
    t.touched = true;
    t.version++;
  }
}

/** Forget every tile (a fresh world). */
export function clearTiles() {
  tiles.clear();
  occupancy.fill(0);
  active.clear();
  occ.version++;
}

/** Total ground volume above the base over a set of tiles' unique vertices (for tests). */
export function volumeIn(ti0: number, tj0: number, ti1: number, tj1: number) {
  let v = 0;
  for (let gj = tj0 * TN; gj <= tj1 * TN + TN; gj++)
    for (let gi = ti0 * TN; gi <= ti1 * TN + TN; gi++) {
      const a = vget(gi, gj);
      if (a) v += a.dh * AREA;
    }
  return v;
}
