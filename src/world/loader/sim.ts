// The WA600-8 as a machine of the world: centre-articulated four-wheel drive with a torque converter and a 4-speed
// powershift (automatic, kick-down to 1st when it digs), the lift arm and bucket on their cylinders at the brochure's
// cycle times, the bucket digging into the world's ground (it takes what it cuts, up to its heaped capacity; hard
// ground resists, asphalt it cannot cut) and dumping it back as loose fill (or into whatever takes it, such as a
// truck body), the weight of the load on the front axle and the warning when the machine gets close to tipping.
// No drawing here: the ground and the world's walls come in through `LoaderWorld`, so it runs in tests.
import { Mat } from '../ground/base';
import { DENSITY, SWELL, WA600 } from './spec';

export interface LoaderWorld {
  height(x: number, z: number): number;
  surface(x: number, z: number): { mat: Mat; comp: number; wet: number };
  /** Lower the ground within r of (x, z) by up to `depth`, not below `floor`: returns the bank volume taken. */
  cut(x: number, z: number, r: number, depth: number, floor: number): { vol: number; mat: Mat };
  /** Put `vol` m³ of loose material down within r. Returns what was placed. */
  fill(x: number, z: number, r: number, vol: number, mat: Mat): number;
  /** Something that takes the dumped material (a truck body) at this point and height: returns the volume it took. */
  receive?(x: number, z: number, y: number, vol: number, mat: Mat): number;
  /** Push a circle out of walls and solids; true when it touched one. */
  collide?(p: { x: number; z: number }, r: number, y: number, h: number, part?: 'bucket'): boolean;
  /** Water depth over the ground. */
  water?(x: number, z: number): number;
}

export interface LoaderInput {
  throttle: number; // 0…1 (W in forward, S in reverse)
  brake: number; // 0…1
  steer: number; // −1…1, + = left
  boom: number; // −1 lower … +1 raise
  bucket: number; // −1 dump … +1 tilt back
  hand: boolean; // parking brake
}

export interface Loader {
  /** hitch position and the rear frame's heading */
  x: number;
  z: number;
  yaw: number;
  /** articulation: the front frame's heading is yaw + artic */
  artic: number;
  y: number;
  pitch: number;
  roll: number;
  /** rear axle speed along the rear frame, m/s */
  v: number;
  dir: 1 | -1;
  gear: number; // 1…4
  rpm: number;
  gas: number;
  shifts: number;
  /** lift arm angle above horizontal and the bucket's pitch (world), rad */
  boom: number;
  tilt: number;
  /** what is in the bucket: bank m³ and of what */
  load: number;
  loadMat: Mat;
  /** digging this frame: depth of the edge in the ground (m) */
  dig: number;
  /** rolled the wheels this far (for drawing) */
  wheel: number;
  /** 0 … 1: how close to tipping forward (1 = the rear wheels lift) */
  tip: number;
  running: boolean;
  msg: string;
}

const G = 9.81;
const d2 = (a: number): [number, number] => [Math.sin(a), Math.cos(a)];
const n2 = (a: number): [number, number] => [Math.cos(a), -Math.sin(a)];

export function newLoader(x: number, z: number, yaw: number): Loader {
  return {
    x,
    z,
    yaw,
    artic: 0,
    y: 0,
    pitch: 0,
    roll: 0,
    v: 0,
    dir: 1,
    gear: 2,
    rpm: 0,
    gas: 0,
    shifts: 0,
    boom: WA600.boomCarry,
    tilt: 0.55,
    load: 0,
    loadMat: Mat.Loose,
    dig: 0,
    wheel: 0,
    tip: 0,
    running: false,
    msg: '',
  };
}

/** Bank volume the bucket holds when heaped. */
export const capacity = () => WA600.bucket.heaped / SWELL;
export const loadKg = (l: Loader) => l.load * DENSITY * 1000;
export const massKg = (l: Loader) => WA600.operatingKg + loadKg(l);

/** The front axle and the rear axle centres (ground plane). */
export function axles(l: Loader) {
  const [rx, rz] = d2(l.yaw);
  const [fx, fz] = d2(l.yaw + l.artic);
  return {
    front: { x: l.x + fx * WA600.half, z: l.z + fz * WA600.half, yaw: l.yaw + l.artic },
    rear: { x: l.x - rx * WA600.half, z: l.z - rz * WA600.half, yaw: l.yaw },
  };
}

/** A point of the front frame (x left, y up from the ground under the axle, z forward from the front axle) in the world. */
export function frontPoint(l: Loader, x: number, y: number, z: number) {
  const a = axles(l).front;
  const [fx, fz] = d2(a.yaw);
  const [nx, nz] = n2(a.yaw);
  // the front frame pitches with the machine (small angles: height grows with distance ahead)
  return { x: a.x + fx * z + nx * x, z: a.z + fz * z + nz * x, y: l.y + y + Math.sin(l.pitch) * (z + WA600.half) - Math.sin(l.roll) * x };
}

/** The bucket's hinge pin and cutting edge in front-frame coordinates (y up, z forward). */
export function bucketGeometry(boom: number, tilt: number) {
  const hy = WA600.pivot.y + WA600.boomLen * Math.sin(boom);
  const hz = WA600.pivot.z + WA600.boomLen * Math.cos(boom);
  const rot = (p: { y: number; z: number }) => ({ y: hy + p.y * Math.cos(tilt) + p.z * Math.sin(tilt), z: hz - p.y * Math.sin(tilt) + p.z * Math.cos(tilt) });
  return { hinge: { y: hy, z: hz }, edge: rot(WA600.bucket.edge), heel: rot(WA600.bucket.heel), back: rot(WA600.bucket.back) };
}

/** How hard each surface is to cut, N per m² of cutting face (fit); asphalt cannot be cut by the bucket. */
const HARD: Partial<Record<Mat, number>> = {
  [Mat.Loose]: 55e3,
  [Mat.Mud]: 40e3,
  [Mat.Sand]: 70e3,
  [Mat.Dirt]: 120e3,
  [Mat.Grass]: 140e3,
  [Mat.Gravel]: 160e3,
  [Mat.Rock]: 380e3,
};

/** One step of the machine. */
export function stepLoader(l: Loader, inp: LoaderInput, w: LoaderWorld, dt: number) {
  l.msg = '';
  const m = massKg(l);
  // ---- hydraulics: lift arm and bucket (slower with a full bucket going up) ----
  const full = l.load / capacity();
  const range = WA600.boomMax - WA600.boomMin;
  const up = (range / WA600.raiseS) * (1.15 - 0.15 * full);
  const down = range / WA600.lowerS;
  l.boom = Math.max(WA600.boomMin, Math.min(WA600.boomMax, l.boom + (inp.boom > 0 ? inp.boom * up : inp.boom * down) * dt));
  const tiltRate = (WA600.tiltBackMax - WA600.dumpMax) / WA600.dumpS;
  l.tilt = Math.max(WA600.dumpMax, Math.min(WA600.tiltBackMax, l.tilt + inp.bucket * tiltRate * dt));

  // ---- the bucket in the ground ----
  const b = bucketGeometry(l.boom, l.tilt);
  const half = WA600.bucket.width / 2 - 0.25;
  let resist = 0;
  l.dig = 0;
  const edgePts = [-half, 0, half].map((x) => frontPoint(l, x, b.edge.y, b.edge.z));
  let deepest = 0;
  for (const p of edgePts) deepest = Math.max(deepest, w.height(p.x, p.z) - p.y);
  if (deepest > 0.02) {
    const s = w.surface(edgePts[1].x, edgePts[1].z);
    const hard = HARD[s.mat];
    if (hard === undefined) {
      // asphalt: the edge rides on it
      if (Math.abs(l.v) > 0.3) l.msg = 'Bucket menggesek aspal: angkat sedikit.';
    } else {
      l.dig = deepest;
      // the face the machine pushes into, and what the cylinders and the push can take from it this step
      const face = WA600.bucket.width * Math.min(deepest, 1.2);
      resist = hard * face * (0.6 + 0.8 * full);
      const room = capacity() - l.load;
      const push = Math.max(0, l.v) * dt + Math.max(0, inp.bucket) * 0.5 * dt + Math.max(0, inp.boom) * 0.25 * dt;
      if (room > 0 && push > 0) {
        // dig: slice off what is above the edge in front of the cutting edge, as far as the bucket moved into it
        const want = Math.min(room, face * push * (hard > 200e3 ? 0.35 : 1));
        let got = 0;
        for (const p of edgePts) {
          const c = w.cut(p.x, p.z, WA600.bucket.width / 3, Math.min(deepest, (want / 3 / (WA600.bucket.width / 3) ** 2) * 1.3 + 0.01), p.y);
          got += c.vol;
          if (c.vol > 0) l.loadMat = c.mat === Mat.Grass ? Mat.Dirt : c.mat;
        }
        l.load = Math.min(capacity() * 1.05, l.load + got);
      }
      if (room <= 0 && l.v > 0.2) l.msg = 'Bucket penuh: mundur dan angkat.';
    }
  }

  // ---- dumping: tilted forward far enough, the load slides out over the edge ----
  if (l.load > 0) {
    const spill = -0.1 - 0.25 * (1 - full); // a heaped bucket spills sooner
    if (l.tilt < spill) {
      const out = Math.min(l.load, (l.tilt < -0.6 ? 3.5 : 1.6) * (spill - l.tilt) * dt * 4);
      const e = frontPoint(l, 0, b.edge.y, b.edge.z);
      let left = out;
      if (w.receive) left -= w.receive(e.x, e.z, e.y, out, l.loadMat);
      if (left > 1e-6) {
        // three streams across the bucket's width
        for (const p of edgePts) w.fill(p.x, p.z, 1.3, left / 3, Mat.Loose);
      }
      l.load -= out;
    }
  }

  // ---- drive: torque converter and powershift, all four wheels ----
  const ax = axles(l);
  const sf = w.surface(ax.front.x, ax.front.z);
  const sr = w.surface(ax.rear.x, ax.rear.z);
  const grip = Math.min(0.75, Math.max(0.25, 0.5 * (gripOf(sf) + gripOf(sr))));
  const kmh = l.dir > 0 ? WA600.fwdKmh : WA600.revKmh;
  const vmax = kmh[l.gear - 1] / 3.6;
  const speed = Math.abs(l.v);
  // automatic shifting (a gear up near the top of each, down when slowing), kick-down to 1st when it digs in
  if (l.dig > 0.05 && l.gear > 1 && speed < 2) {
    l.gear = 1;
    l.shifts++;
  } else if (l.gear < 4 && speed > vmax * 0.92 && inp.throttle > 0.5 && l.dig === 0) {
    l.gear++;
    l.shifts++;
  } else if (l.gear > 2 && speed < (kmh[l.gear - 2] / 3.6) * 0.55) {
    l.gear--;
    l.shifts++;
  }
  const power = WA600.engine.kw * 1000 * 0.8;
  const cap = WA600.pull[l.gear - 1] * m * G;
  let drive = inp.throttle * Math.min(cap, power / Math.max(speed, 0.4)) * Math.max(0, 1 - Math.pow(speed / vmax, 4));
  drive = Math.min(drive, grip * m * G);
  const soft = 0.5 * (rollOf(sf) + rollOf(sr));
  const roll = (0.02 + soft) * m * G;
  const brake = (inp.hand ? 0.6 : inp.brake * 0.55) * m * G;
  const slope = -m * G * Math.sin(l.pitch) * l.dir; // uphill (nose up) holds a forward-going machine back
  // the push the cutting face takes, only while going into it
  const dig = l.v > 0 ? resist : 0;
  const net = drive * l.dir + slope - Math.sign(l.v || l.dir) * (roll + brake) - dig;
  let v = l.v + (net / m) * dt;
  // brakes, rolling and the face stop it, they do not push it back
  if (Math.abs(l.v) < 0.05 && Math.abs(drive) < roll + brake + dig) v = Math.abs(slope) > roll + brake ? l.v + (slope / m) * dt : 0;
  if (l.v !== 0 && Math.sign(v) !== Math.sign(l.v) && drive < 1) v = 0;
  if (dig > drive && l.v >= 0 && v < 0) v = 0;
  l.v = Math.max(-WA600.revKmh[3] / 3.6, Math.min(WA600.fwdKmh[3] / 3.6, v));
  l.gas = inp.throttle;
  // engine speed: the converter lets it run up while the wheels hold back, the gear and speed set the rest
  const want = WA600.engine.idle + inp.throttle * (WA600.engine.high - WA600.engine.idle) * (0.78 + 0.22 * Math.min(1, speed / vmax));
  l.rpm += (want - l.rpm) * Math.min(1, dt * 4);
  l.running = true;

  // ---- steering and the articulated frames ----
  const oldA = l.artic;
  l.artic = Math.max(-WA600.articMax, Math.min(WA600.articMax, l.artic + inp.steer * WA600.articRate * dt));
  const dA = (l.artic - oldA) / dt;
  const L = WA600.half;
  const yawRate = (l.v * Math.sin(l.artic) - L * dA) / (L * (1 + Math.cos(l.artic)));
  const [dx, dz] = d2(l.yaw);
  const [nx, nz] = n2(l.yaw);
  const ox = l.x;
  const oz = l.z;
  const oyaw = l.yaw;
  l.x += (l.v * dx + L * yawRate * nx) * dt;
  l.z += (l.v * dz + L * yawRate * nz) * dt;
  l.yaw += yawRate * dt;
  // walls: circles down both frames and the bucket
  if (w.collide) {
    const a2 = axles(l);
    let hit = false;
    for (const p of [
      { x: a2.rear.x - Math.sin(l.yaw) * 1.6, z: a2.rear.z - Math.cos(l.yaw) * 1.6 },
      { x: a2.rear.x, z: a2.rear.z },
      { x: l.x, z: l.z },
      { x: a2.front.x, z: a2.front.z },
    ])
      if (w.collide(p, 1.75, l.y, 3.5)) hit = true;
    const e = frontPoint(l, 0, b.edge.y, b.edge.z);
    if (w.collide({ x: e.x, z: e.z }, 1.6, e.y - 0.5, 1.8, 'bucket')) hit = true;
    if (hit) {
      l.x = ox;
      l.z = oz;
      l.yaw = oyaw;
      if (Math.abs(l.v) > 1.5) l.msg = 'Menabrak!';
      l.v = 0;
    }
  }
  if (w.water && w.water(l.x, l.z) > 1.4) {
    l.x = ox;
    l.z = oz;
    l.v = 0;
    l.msg = 'Air terlalu dalam.';
  }

  // ---- standing on the ground: axle heights give the pitch; the front axle (fixed) the roll ----
  const a3 = axles(l);
  const side = (a: { x: number; z: number; yaw: number }, s: number) => {
    const [px, pz] = n2(a.yaw);
    return w.height(a.x + px * s * (WA600.tread / 2), a.z + pz * s * (WA600.tread / 2));
  };
  const fl = side(a3.front, 1);
  const fr = side(a3.front, -1);
  const rl = side(a3.rear, 1);
  const rr = side(a3.rear, -1);
  const yf = (fl + fr) / 2;
  const yr = (rl + rr) / 2;
  l.y = (yf + yr) / 2;
  l.pitch = Math.atan2(yf - yr, WA600.wheelbase);
  l.roll = Math.atan2(fl - fr, WA600.tread);
  l.wheel += (l.v / WA600.tyreR) * dt;

  // ---- tipping: the load's moment about the front axle against the machine's (brochure tipping loads) ----
  const reachZ = b.hinge.z + 0.9;
  const restoring = WA600.tippingStraightKg * (WA600.pivot.z + WA600.boomLen + 0.9);
  const turnLoss = (WA600.tippingStraightKg - WA600.tippingTurnKg) / WA600.tippingStraightKg;
  const slopeLoss = Math.max(0, -Math.sin(l.pitch)) * 2.2; // nose down on a slope
  const eff = restoring * (1 - turnLoss * Math.abs(l.artic) / WA600.articMax) * Math.max(0.2, 1 - slopeLoss);
  l.tip = Math.max(0, (loadKg(l) * reachZ) / eff);
  if (Math.abs(l.roll) > 0.38) l.msg = 'Miring berbahaya! Turunkan bucket dan keluar dari lereng.';
  else if (l.tip > 0.85) l.msg = 'Hampir terguling ke depan: turunkan bucket.';
}

function gripOf(s: { mat: Mat; wet: number }) {
  const g: Record<number, number> = { [Mat.Asphalt]: 0.75, [Mat.Gravel]: 0.65, [Mat.Rock]: 0.6, [Mat.Dirt]: 0.6, [Mat.Grass]: 0.55, [Mat.Sand]: 0.45, [Mat.Loose]: 0.5, [Mat.Mud]: 0.35 };
  return (g[s.mat] ?? 0.55) * (1 - 0.2 * s.wet);
}
function rollOf(s: { mat: Mat; comp: number }) {
  const r: Record<number, number> = { [Mat.Mud]: 0.05, [Mat.Sand]: 0.03, [Mat.Loose]: 0.035, [Mat.Dirt]: 0.012 };
  return (r[s.mat] ?? 0.005) * (1 - 0.5 * s.comp);
}
