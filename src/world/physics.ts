// Ground height and walls for the operator and the truck, in world coordinates.
import { loaded } from '../zones';
import type { Blocker } from '../zones/types';

export type { Blocker };

/** Machines of the world that others run into (the WA600): each gives its solid boxes, by name. */
export const movers: { name: string; boxes: () => Blocker[] }[] = [];
import { BRIDGES, ZONES, ZONE_LIST, inRect } from './map';
import { useWorld } from './state';
import { houses, plants } from './Land';
import { terrainH, waterAt } from './terrain';
import { baseH } from './ground/base';
import { solidRocks } from './ground/scatter';

/** Spans of a bridge (as many as the drawing has). */
const spansOf = (len: number) => Math.max(3, Math.round(len / 25));

/** The deck of a bridge at a world point: its height, or −Infinity off the bridges (or over a fallen span). */
export function deckAt(x: number, z: number) {
  for (const b of BRIDGES) {
    const dx = b.b[0] - b.a[0];
    const dz = b.b[1] - b.a[1];
    const len = Math.hypot(dx, dz);
    const t = ((x - b.a[0]) * dx + (z - b.a[1]) * dz) / (len * len);
    if (t < 0 || t > 1) continue;
    const side = Math.abs((x - b.a[0]) * dz - (z - b.a[1]) * dx) / len;
    if (side > b.half) continue;
    const n = spansOf(len);
    if (b.fallen && t > 1 / n && t < 1 - 1 / n) return -Infinity;
    return baseH(b.a[0], b.a[1]) + (baseH(b.b[0], b.b[1]) - baseH(b.a[0], b.a[1])) * t;
  }
  return -Infinity;
}

/** How deep the water stands over the ground here (0 on dry ground). */
export const waterDepth = (x: number, z: number) => Math.max(0, waterAt(x, z) - groundH(x, z));

/** The houses and the bridges' railings as solid boxes (built once). */
let statics: Blocker[] | null = null;
function staticBlockers() {
  if (statics) return statics;
  statics = houses().map((o) => ({ x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2, yaw: o.yaw, y0: o.y - 1, y1: o.y + o.h + 1.5 }));
  for (const b of BRIDGES) {
    const dx = b.b[0] - b.a[0];
    const dz = b.b[1] - b.a[1];
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const y = Math.min(baseH(b.a[0], b.a[1]), baseH(b.b[0], b.b[1]));
    for (const s of [-1, 1])
      statics.push({ x: (b.a[0] + b.b[0]) / 2 + Math.cos(yaw) * s * b.half, z: (b.a[1] + b.b[1]) / 2 - Math.sin(yaw) * s * b.half, hx: 0.2, hz: len / 2 - 1, yaw, y0: y - 1, y1: y + 3 });
  }
  return statics;
}
import { truck } from './state';

/** Ground height at a world point: the mounted zone's own ground on its footprint, the world terrain elsewhere. */
export function groundH(wx: number, wz: number) {
  const id = useWorld.getState().zone;
  if (id) {
    const d = ZONES[id];
    const m = loaded[id];
    if (m && inRect(d, wx, wz)) return m.groundAt ? m.groundAt(wx - d.x, wz - d.z) : 0;
  }
  for (const d of ZONE_LIST) if (inRect(d, wx, wz)) return 0;
  return Math.max(terrainH(wx, wz), deckAt(wx, wz));
}

let cache: { t: number; list: Blocker[] } = { t: -1, list: [] };

/** Solid boxes of the mounted zone in world coordinates (refreshed once per frame). */
export function blockers(frame: number) {
  if (cache.t === frame) return cache.list;
  const id = useWorld.getState().zone;
  const m = id ? loaded[id] : null;
  const list: Blocker[] = [];
  if (id && m) {
    const d = ZONES[id];
    for (const b of m.blockers()) list.push({ ...b, x: b.x + d.x, z: b.z + d.z });
  }
  cache = { t: frame, list };
  return list;
}

/** The truck's solid boxes (truck frame: x across, z forward from its centre): cab, deck, headboard. */
export const TRUCK_BOXES = [
  { x: 0, z: 3.45, hx: 1.25, hz: 1.15, y0: 0.15, y1: 3.2 },
  { x: 0, z: -1.6, hx: 1.25, hz: 3.3, y0: 0.15, y1: 1.38 },
  { x: 0, z: 1.6, hx: 1.25, hz: 0.12, y0: 1.3, y1: 2.95 },
];

/** The truck's boxes in world coordinates (for someone on foot). */
function truckBlockers(): Blocker[] {
  return TRUCK_BOXES.map((b) => ({
    x: truck.x + b.x * Math.cos(truck.yaw) + b.z * Math.sin(truck.yaw),
    z: truck.z - b.x * Math.sin(truck.yaw) + b.z * Math.cos(truck.yaw),
    hx: b.hx,
    hz: b.hz,
    yaw: truck.yaw,
    y0: truck.y + b.y0,
    y1: truck.y + (truck.cargo ? 3.8 : b.y1),
  }));
}

/** Trunks of the world's palms and trees in an 8 m grid (built once). */
const CELL = 8;
let trunks: Map<string, { x: number; z: number; r: number; rock?: boolean }[]> | null = null;
function trunkGrid() {
  if (trunks) return trunks;
  trunks = new Map();
  const { palms, trees } = plants();
  const add = (x: number, z: number, r: number, rock = false) => {
    const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const list = trunks!.get(k) ?? [];
    list.push({ x, z, r, rock });
    trunks!.set(k, list);
  };
  for (const it of palms.flat()) add(it.x, it.z, 0.4 * it.s);
  // the scanned tree's trunk is thicker than the old ones
  for (const it of trees.flat()) add(it.x, it.z, 0.5 * it.s);
  // the big boulders
  for (const k of solidRocks()) add(k.x, k.z, k.r, true);
  return trunks;
}

/** Push a circle out of the trunks (and boulders, unless `skipRocks`) around it. */
function collideTrunks(p: { x: number; z: number }, r: number, skipRocks = false) {
  let hit = false;
  const g = trunkGrid();
  const cx = Math.floor(p.x / CELL);
  const cz = Math.floor(p.z / CELL);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const t of g.get(`${cx + i},${cz + j}`) ?? []) {
        if (skipRocks && t.rock) continue;
        const dx = p.x - t.x;
        const dz = p.z - t.z;
        const d = Math.hypot(dx, dz);
        const min = r + t.r;
        if (d >= min) continue;
        hit = true;
        const k = d > 1e-4 ? (min - d) / d : 0;
        p.x += d > 1e-4 ? dx * k : min;
        p.z += dz * k;
      }
  return hit;
}

/**
 * Keep a circle (radius r, standing between y and y + h) out of the mounted zone's solids, the world's tree and palm
 * trunks and, for someone on foot (`onFoot`), the truck. Boxes lower than `step` above the feet are stepped over.
 * Returns true when it touched something.
 */
export function collide(p: { x: number; z: number }, r: number, y: number, h: number, step: number, frame: number, onFoot = false, self = '') {
  // a loader's bucket shoves boulders along rather than stopping on them
  let hit = collideTrunks(p, r, self === 'loader-bucket');
  const near = staticBlockers();
  const others = movers.filter((m) => !self.startsWith(m.name)).flatMap((m) => m.boxes());
  // the truck is solid for everyone but itself (the truck calls this with onFoot false and no name)
  const withTruck = onFoot || self !== '';
  for (const b of withTruck ? [...blockers(frame), ...near, ...others, ...truckBlockers()] : [...blockers(frame), ...near, ...others]) {
    if (b.y1 < y + step || b.y0 > y + h) continue;
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    if (Math.abs(dx) > b.hx + b.hz + r && Math.abs(dz) > b.hx + b.hz + r) continue;
    const s = Math.sin(b.yaw);
    const c = Math.cos(b.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const cx = Math.max(-b.hx, Math.min(b.hx, lx));
    const cz = Math.max(-b.hz, Math.min(b.hz, lz));
    let ox = lx - cx;
    let oz = lz - cz;
    const dist = Math.hypot(ox, oz);
    if (dist >= r) continue;
    hit = true;
    if (dist < 1e-4) {
      // centre inside the box: leave by the nearest face
      const ex = b.hx - Math.abs(lx);
      const ez = b.hz - Math.abs(lz);
      if (ex < ez) {
        ox = Math.sign(lx) || 1;
        oz = 0;
        const push = ex + r;
        p.x += ox * c * push;
        p.z += -ox * s * push;
      } else {
        const sz = Math.sign(lz) || 1;
        const push = ez + r;
        p.x += sz * s * push;
        p.z += sz * c * push;
      }
      continue;
    }
    const k = (r - dist) / dist;
    ox *= k;
    oz *= k;
    // back from box axes to world: local x → (c, −s), local z → (s, c)
    p.x += ox * c + oz * s;
    p.z += -ox * s + oz * c;
  }
  return hit;
}
