// The WA600 in the world: one machine, parked by the landslide on the quarry road at the start. Its keys, the ground
// and walls it works against, its solid boxes for everyone else, and saving where it stands and what it carries.
import { axis, held } from '../input';
import { DAMAGE } from '../map';
import { cut, fill, surfaceAt } from '../ground/edits';
import { collide, groundH, movers, waterDepth, type Blocker } from '../physics';
import { WA600 } from './spec';
import { axles, newLoader, stepLoader, type LoaderWorld } from './sim';

const slide = DAMAGE.find((d) => d.kind === 'landslide')!;
/** Parked on the quarry road 115 m short of the landslide, facing it. */
const START = { x: slide.x + 90, z: slide.z - 75 };
export const loader = newLoader(START.x, START.z, Math.atan2(slide.x - START.x, slide.z - START.z));
loader.running = false;

let frameNo = 0;
const adapter: LoaderWorld = {
  height: groundH,
  surface: surfaceAt,
  cut,
  fill,
  water: waterDepth,
  collide: (p, r, y, h, part) => collide(p, r, y, h, 0.6, frameNo, false, part === 'bucket' ? 'loader-bucket' : 'loader'),
};

let holdDir = 0;
/** Keys: W gas, S brake (held at a standstill: reverse), A D steer, ↑ ↓ lift arm, ← → bucket back / dump, Space parking brake. */
export function stepLoaderWorld(dt: number, frame: number, driving: boolean) {
  frameNo = frame;
  const l = loader;
  const fwd = driving ? Math.max(0, axis(['s'], ['w'])) : 0;
  const back = driving ? Math.max(0, axis(['w'], ['s'])) : 0;
  const throttle = l.dir > 0 ? fwd : back;
  const brake = l.dir > 0 ? back : fwd;
  if (Math.abs(l.v) < 0.3 && brake > 0.5) {
    holdDir += dt;
    if (holdDir > 0.35) {
      l.dir = l.dir > 0 ? -1 : 1;
      l.gear = 2;
      holdDir = 0;
    }
  } else holdDir = 0;
  stepLoader(
    l,
    {
      throttle,
      brake,
      steer: driving ? axis(['d'], ['a']) : 0,
      boom: driving ? axis(['arrowdown'], ['arrowup']) : 0,
      bucket: driving ? axis(['arrowright'], ['arrowleft']) : 0,
      hand: !driving || held.has(' '),
    },
    adapter,
    dt,
  );
  l.running = driving;
  if (!driving) l.rpm = 0;
}

/** The machine's solid boxes for the operator on foot and the truck. */
export function loaderBlockers(): Blocker[] {
  const a = axles(loader);
  const box = (x: number, z: number, yaw: number, hx: number, hz: number, y1: number): Blocker => ({ x, z, hx, hz, yaw, y0: loader.y, y1: loader.y + y1 });
  const ry = loader.yaw;
  const fy = loader.yaw + loader.artic;
  return [
    // rear frame with the cab, from the hitch back to the grille
    box(loader.x - Math.sin(ry) * 2.6, loader.z - Math.cos(ry) * 2.6, ry, WA600.widthOverTires / 2, 2.6, WA600.cabH),
    // front frame and tyres
    box(a.front.x, a.front.z, fy, WA600.widthOverTires / 2, 1.3, 3.5),
    // the bucket out ahead
    box(a.front.x + Math.sin(fy) * 4.2, a.front.z + Math.cos(fy) * 4.2, fy, WA600.bucket.width / 2, 1.1, 2.5),
  ];
}

movers.push({ name: 'loader', boxes: loaderBlockers });

const KEY = 'traknus-world-loader-v1';
export function saveLoader() {
  try {
    const l = loader;
    localStorage.setItem(KEY, JSON.stringify({ x: l.x, z: l.z, yaw: l.yaw, artic: l.artic, boom: l.boom, tilt: l.tilt, load: l.load, loadMat: l.loadMat }));
  } catch {
    /* private mode */
  }
}
export function loadLoader() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (d) Object.assign(loader, d);
  } catch {
    /* start fresh */
  }
}
export function clearLoader() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing saved */
  }
}

// development and headless checks
if (import.meta.env.DEV) Object.assign(globalThis, { loader });
