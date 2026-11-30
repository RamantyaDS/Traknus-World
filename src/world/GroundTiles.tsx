// The worked ground: one mesh per detail tile (0.5 m cells near the camera, 2 m farther away), coloured by what the
// surface is (grass, soil, sand, mud, rock, gravel, asphalt, loose fill), darker where wet, rebuilt when the ground
// changes (a couple per frame). The coarse ground and the roads leave a gap exactly where a tile is, through a one
// texel per tile map, and everything leaves the mounted zone's footprint to the zone.
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MAP } from './map';
import { COLS, Mat, ROWS, STEP, base, baseMatFine, gx, gz, noise, roadEdge, zoneDist } from './ground/base';
import { CELL, TCOLS, TILE, TN, TROWS, TV, allTiles, occ, occupancy, relax, tileKey, vh, type Tile } from './ground/edits';
import { origin } from './state';
import { hole, setWeights, terrainMaterial } from './groundMat';

export { hole };

/** Ground colour of each surface material. */
export const MAT_COLOR: Record<Mat, THREE.Color> = {
  [Mat.Grass]: new THREE.Color('#5b7f34'),
  [Mat.Dirt]: new THREE.Color('#9a6a42'),
  [Mat.Sand]: new THREE.Color('#d2c194'),
  [Mat.Mud]: new THREE.Color('#5a4630'),
  [Mat.Rock]: new THREE.Color('#8a8580'),
  [Mat.Gravel]: new THREE.Color('#a39b8c'),
  [Mat.Asphalt]: new THREE.Color('#4a4b4d'),
  [Mat.Loose]: new THREE.Color('#8e6440'),
};

const c = new THREE.Color();
const hill = new THREE.Color('#47672c');
const grass2 = new THREE.Color('#7b8f3e');
const dry = new THREE.Color('#8f8a55');

/** The ground's colour at a point (the coarse ground and the tiles both, so they match where they meet). */
export function groundColor(c: THREE.Color, x: number, z: number, h: number, m: Mat) {
  c.copy(MAT_COLOR[m]);
  if (m === Mat.Grass) {
    c.lerp(grass2, noise(x / 37, z / 37));
    if (noise(x / 90 + 4, z / 90) > 0.68) c.lerp(dry, 0.5);
    if (h > 8) c.lerp(hill, Math.min(1, (h - 8) / 30));
  }
  if (m === Mat.Rock) c.multiplyScalar(0.85 + 0.3 * noise(x / 13, z / 13));
  if (m === Mat.Mud) c.lerp(MAT_COLOR[Mat.Dirt], 0.3 * noise(x / 17, z / 17));
  if (m === Mat.Grass || m === Mat.Dirt) {
    // the road beds: a laterite shoulder
    const e = roadEdge(x, z);
    if (e > 0 && e < 5) c.lerp(MAT_COLOR[Mat.Dirt], 0.6 * (1 - e / 5));
    const zd = zoneDist(x, z);
    if (zd < 10) c.lerp(MAT_COLOR[Mat.Dirt], 0.35 * (1 - zd / 10));
  }
  return c;
}

let coarse: Float32Array | null = null;
/** The coarse ground's colour at every base grid point (the tiles blend between them on untouched ground). */
export function coarseColors() {
  if (coarse) return coarse;
  const { h, mat } = base();
  coarse = new Float32Array(COLS * ROWS * 3);
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      groundColor(c, gx(i), gz(j), h[k], mat[k] as Mat);
      coarse[k * 3] = c.r;
      coarse[k * 3 + 1] = c.g;
      coarse[k * 3 + 2] = c.b;
    }
  return coarse;
}

let tints: Float32Array | null = null;
/** The coarse ground's tint at every grid point: its colour relative to its material's own (1 = the photo as is). */
export function coarseTints() {
  if (tints) return tints;
  const cc = coarseColors();
  const { mat } = base();
  tints = new Float32Array(cc.length);
  for (let k = 0; k < mat.length; k++) {
    const m = MAT_COLOR[mat[k] as Mat];
    tints[k * 3] = tintOf(cc[k * 3], m.r);
    tints[k * 3 + 1] = tintOf(cc[k * 3 + 1], m.g);
    tints[k * 3 + 2] = tintOf(cc[k * 3 + 2], m.b);
  }
  return tints;
}
const tintOf = (v: number, base: number) => Math.max(0.55, Math.min(1.5, v / Math.max(0.02, base)));

/** The coarse ground at a point, blended between grid points like its mesh: tint and material weights. */
function coarseAt(x: number, z: number, tint: Float32Array, w0: Float32Array, w1: Float32Array, o: number) {
  const tt = coarseTints();
  const { mat } = base();
  const u = Math.max(0, Math.min(COLS - 1.0001, (x - MAP.x0) / STEP));
  const w = Math.max(0, Math.min(ROWS - 1.0001, (z - MAP.z0) / STEP));
  const i = Math.floor(u);
  const j = Math.floor(w);
  const fx = u - i;
  const fz = w - j;
  const ks = [j * COLS + i, j * COLS + i + 1, (j + 1) * COLS + i, (j + 1) * COLS + i + 1];
  const ws = [(1 - fx) * (1 - fz), fx * (1 - fz), (1 - fx) * fz, fx * fz];
  tint.fill(0, o * 3, o * 3 + 3);
  w0.fill(0, o * 4, o * 4 + 4);
  w1.fill(0, o * 4, o * 4 + 4);
  for (let q = 0; q < 4; q++) {
    const k = ks[q];
    for (let ch = 0; ch < 3; ch++) tint[o * 3 + ch] += tt[k * 3 + ch] * ws[q];
    const m = mat[k] === Mat.Asphalt || mat[k] === Mat.Gravel ? Mat.Dirt : mat[k];
    if (m < 4) w0[o * 4 + m] += ws[q];
    else w1[o * 4 + m - 4] += ws[q];
  }
}

/** One texel per tile: 255 where a detail tile is drawn. */
export const occMap = (() => {
  const t = new THREE.DataTexture(occupancy, TCOLS, TROWS, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const NEAR = 260; // full detail within this distance of the camera

/** A tile's mesh at a level of detail (every `step`-th vertex). */
function buildTile(t: Tile, step: number, geo: THREE.BufferGeometry | null) {
  const n = TN / step + 1;
  const pos = new Float32Array(n * n * 3);
  const nrm = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const w0 = new Float32Array(n * n * 4);
  const w1 = new Float32Array(n * n * 4);
  const gi0 = Math.round((t.x0 - MAP.x0) / CELL);
  const gj0 = Math.round((t.z0 - MAP.z0) / CELL);
  const H = (i: number, j: number) => (i >= 0 && i <= TN && j >= 0 && j <= TN ? t.base[j * TV + i] + t.dh[j * TV + i] : vh(gi0 + i, gj0 + j));
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const i = a * step;
      const j = b * step;
      const k = j * TV + i;
      const o = (b * n + a) * 3;
      const x = t.x0 + i * CELL;
      const z = t.z0 + j * CELL;
      const h = t.base[k] + t.dh[k];
      pos[o] = x;
      pos[o + 1] = h;
      pos[o + 2] = z;
      // the normal from the neighbours (across tile borders too, so neighbouring tiles light the same)
      const nx = H(i - step, j) - H(i + step, j);
      const nz = H(i, j - step) - H(i, j + step);
      const l = Math.hypot(nx, 2 * step * CELL, nz);
      nrm[o] = nx / l;
      nrm[o + 1] = (2 * step * CELL) / l;
      nrm[o + 2] = nz / l;
      const m = t.mat[k] as Mat;
      const vi3 = b * n + a;
      // untouched natural ground looks exactly like the coarse ground around the tile; roads and worked ground sharp
      if (m !== Mat.Asphalt && m !== Mat.Gravel && m === baseMatFine(x, z) && Math.abs(t.dh[k]) < 0.01) coarseAt(x, z, col, w0, w1, vi3);
      else {
        setWeights(w0, w1, vi3, m);
        groundColor(c, x, z, h, m);
        const mc = MAT_COLOR[m];
        // loose fill is lighter, rolled ground darker and smoother; wet soil darker (mud is dark anyway)
        let f = 1;
        const comp = t.comp[k] / 255;
        if (m === Mat.Loose || m === Mat.Dirt) f *= 1.06 - 0.14 * comp;
        if (m !== Mat.Mud) f *= 1 - 0.38 * (t.wet[k] / 255);
        // a fresh rut in mud shows wetter
        if (m === Mat.Mud && t.dh[k] < -0.01) f *= Math.max(0.72, 1 + t.dh[k] * 2.5);
        col[vi3 * 3] = tintOf(c.r, mc.r) * f;
        col[vi3 * 3 + 1] = tintOf(c.g, mc.g) * f;
        col[vi3 * 3 + 2] = tintOf(c.b, mc.b) * f;
      }
    }
  const g = geo ?? new THREE.BufferGeometry();
  if (!geo || (g.attributes.position as THREE.BufferAttribute).count !== n * n) {
    const idx: number[] = [];
    for (let b = 0; b < n - 1; b++)
      for (let a = 0; a < n - 1; a++) {
        const v00 = b * n + a;
        idx.push(v00, v00 + n, v00 + 1, v00 + n + 1, v00 + 1, v00 + n);
      }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aW0', new THREE.BufferAttribute(w0, 4));
    g.setAttribute('aW1', new THREE.BufferAttribute(w1, 4));
  } else {
    (g.attributes.position as THREE.BufferAttribute).set(pos);
    (g.attributes.normal as THREE.BufferAttribute).set(nrm);
    (g.attributes.color as THREE.BufferAttribute).set(col);
    (g.attributes.aW0 as THREE.BufferAttribute).set(w0);
    (g.attributes.aW1 as THREE.BufferAttribute).set(w1);
    for (const a of ['position', 'normal', 'color', 'aW0', 'aW1']) g.attributes[a].needsUpdate = true;
  }
  g.computeBoundingSphere();
  return g;
}

interface Drawn {
  mesh: THREE.Mesh;
  version: number;
  step: number;
}

export function GroundTiles() {
  const camera = useThree((s) => s.camera);
  const group = useRef<THREE.Group>(null);
  const drawn = useMemo(() => new Map<number, Drawn>(), []);
  const mat = useMemo(() => {
    return terrainMaterial({ hole: true });
  }, []);
  const seen = useRef(-1);
  useFrame(() => {
    // whatever was dug or dumped settles a little every frame
    relax(2500);
    if (seen.current !== occ.version) {
      seen.current = occ.version;
      occMap.needsUpdate = true;
      // tiles that are gone (a reset)
      for (const [k, d] of drawn)
        if (!occupancy[k]) {
          group.current!.remove(d.mesh);
          d.mesh.geometry.dispose();
          drawn.delete(k);
        }
    }
    const cx = camera.position.x + origin.x;
    const cz = camera.position.z + origin.z;
    // the tiles out of date, nearest first; rebuild a few per frame
    const todo: { t: Tile; d: number; step: number }[] = [];
    for (const t of allTiles()) {
      const dist = Math.hypot(t.x0 + TILE / 2 - cx, t.z0 + TILE / 2 - cz);
      const step = dist < NEAR ? 1 : 4;
      const d = drawn.get(tileKey(t.ti, t.tj));
      if (!d || d.version !== t.version || d.step !== step) todo.push({ t, d: dist, step });
    }
    if (!todo.length) return;
    todo.sort((a, b) => a.d - b.d);
    // everything at once the first time (the coarse ground already leaves the gaps), then a few per frame
    let budget = drawn.size === 0 ? Infinity : 3;
    for (const { t, step } of todo) {
      const k = tileKey(t.ti, t.tj);
      const d = drawn.get(k);
      if (d) {
        buildTile(t, step, d.mesh.geometry);
        d.version = t.version;
        d.step = step;
      } else {
        const mesh = new THREE.Mesh(buildTile(t, step, null), mat);
        mesh.receiveShadow = true;
        group.current!.add(mesh);
        drawn.set(k, { mesh, version: t.version, step });
      }
      if (--budget <= 0) break;
    }
  });
  return <group ref={group} />;
}
