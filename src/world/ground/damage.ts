// What the flood left behind, shaped into the ground the same way on every start: landslides across roads, roads
// cut through by the water, potholed asphalt and mud. Saved play goes on top of it.
import { DAMAGE, type Damage } from '../map';
import { Mat, noise } from './base';
import { shapeTo } from './edits';

function rnd(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Local frame of a damage site: `a` along the road, `c` across it. */
const frame = (d: Damage, x: number, z: number) => {
  const s = Math.sin(d.yaw);
  const k = Math.cos(d.yaw);
  const dx = x - d.x;
  const dz = z - d.z;
  return { a: dx * s + dz * k, c: dx * k - dz * s };
};

function landslide(d: Damage) {
  // a long tongue of soil and rock that came down the slope from one side and spread across the road
  shapeTo(d.x, d.z, d.r * 1.9, (x, z, _w, h) => {
    const { a, c } = frame(d, x, z);
    const u = a / d.r;
    const v = (c + d.r * 0.35) / (d.r * 1.5);
    const t = 1 - u * u - v * v;
    if (t <= 0) return null;
    const lump = 0.75 + 0.5 * noise(x / 3.1, z / 3.1);
    const y = h + 4.6 * Math.pow(t, 0.8) * lump;
    return { y, mat: noise(x / 2.3 + 7, z / 2.3) > 0.68 ? Mat.Rock : Mat.Loose, wet: 120 };
  });
}

function washout(d: Damage) {
  // the water cut a channel straight across the road: steep raw banks, mud in the bottom
  shapeTo(d.x, d.z, d.r * 4, (x, z, _w, h) => {
    const { a, c } = frame(d, x, z);
    const across = Math.abs(c) / (d.r * 4);
    const along = Math.abs(a) / d.r;
    if (along >= 1 || across >= 1) return null;
    const depth = 2.6 * (1 - along * along) * (1 - Math.pow(across, 6)) * (0.85 + 0.3 * noise(x / 2, z / 2));
    return { y: h - depth, mat: along < 0.55 ? Mat.Mud : Mat.Loose, wet: along < 0.55 ? 255 : 90 };
  });
}

function potholes(d: Damage) {
  const r = rnd(Math.round(d.x * 7 + d.z * 13));
  for (let n = 0; n < 16; n++) {
    const a = (r() - 0.5) * 2 * d.r;
    const c = (r() - 0.5) * 6;
    const s = Math.sin(d.yaw);
    const k = Math.cos(d.yaw);
    const px = d.x + a * s + c * k;
    const pz = d.z + a * k - c * s;
    const rad = 0.6 + r() * 0.9;
    const deep = 0.12 + r() * 0.18;
    shapeTo(px, pz, rad, (_x, _z, w, h) => ({ y: h - deep * Math.min(1, w * 2.2), mat: w > 0.15 ? Mat.Loose : undefined, wet: w > 0.5 ? 200 : 60 }));
  }
}

function mud(d: Damage) {
  shapeTo(d.x, d.z, d.r, (x, z, w, h) => {
    if (w + (noise(x / 6, z / 6) - 0.5) * 0.6 < 0.2) return null;
    return { y: h - 0.18 * w, mat: Mat.Mud, wet: 255 };
  });
}

/** Shape every damage site into the ground. */
export function seedDamage() {
  for (const d of DAMAGE) {
    if (d.kind === 'landslide') landslide(d);
    else if (d.kind === 'washout') washout(d);
    else if (d.kind === 'potholes') potholes(d);
    else mud(d);
  }
}
