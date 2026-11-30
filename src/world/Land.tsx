// The valley between the zones: the ground in 1 km chunks from the 8 m base grid (with a hole where the mounted zone
// draws its own ground, and none where a worked detail tile takes over), the roads by kind, the sea, the river and
// the flooded village's water, the bridges, the town and the village, and instanced trees and oil palms. All of it
// sits in the shifted world group (world coordinates).
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SITE_TREES } from '@crane/scene/siteTrees';
import { crownGeometry, palmMaterials, palmTrunkH } from '@tractor/scene/palmKit';
import { EDGE_TREES } from '@excavator/scene/edgeTrees';
import { shape } from '@excavator/sim/site';
import { MAT_OF, TREE_LAYOUT, TREE_TINT, treeParts } from '@excavator/scene/treeKit';
import { BRIDGES, MAP, ROADS, VILLAGE, ZONES, type Bridge, type RoadKind } from './map';
import { COLS, Mat, ROWS, STEP, base, baseH, coastZ, gx, gz, noise, roadEdge, waterAt, zoneDist } from './ground/base';
import { initGround } from './ground/init';
import { GroundTiles, coarseColors, groundShader, groundTexture, hole } from './GroundTiles';

export { hole };
import { Grass, groundMaps } from './Grass';
import { Water } from './Water';
import { canvasTexture } from './util';

/** The dig site's own ground height (its trees stand on it). */
const EXC_GROUND = (x: number, z: number) => shape(x, z).h;

const CHUNK = 125; // cells per chunk side (1 km)
function Ground() {
  const { chunks, mat } = useMemo(() => {
    const { h, mat: mats } = base();
    // per grid point: colour, and the maps for the grass (height and how much grass grows; ground colour)
    const hg = new Uint16Array(COLS * ROWS * 4);
    const gc = new Uint8Array(COLS * ROWS * 4);
    const cols = coarseColors();
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLS; i++) {
        const k = j * COLS + i;
        const x = gx(i);
        const z = gz(j);
        const m = mats[k] as Mat;
        let grow = m === Mat.Grass ? 1 : m === Mat.Dirt ? 0.35 : 0;
        const e = roadEdge(x, z);
        if (e < 1.5) grow = 0;
        else if (e < 4) grow *= 0.5;
        if (zoneDist(x, z) < 1 || h[k] < waterAt(x, z) + 0.15) grow = 0;
        if (noise(x / 90 + 4, z / 90) > 0.68) grow *= 0.7;
        hg[k * 4] = THREE.DataUtils.toHalfFloat(h[k]);
        hg[k * 4 + 1] = THREE.DataUtils.toHalfFloat(grow);
        hg[k * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
        gc[k * 4] = Math.round(cols[k * 3] * 255);
        gc[k * 4 + 1] = Math.round(cols[k * 3 + 1] * 255);
        gc[k * 4 + 2] = Math.round(cols[k * 3 + 2] * 255);
        gc[k * 4 + 3] = 255;
      }
    const ht = new THREE.DataTexture(hg, COLS, ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    const ct = new THREE.DataTexture(gc, COLS, ROWS, THREE.RGBAFormat, THREE.UnsignedByteType);
    for (const t of [ht, ct]) {
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
    }
    groundMaps.height = ht;
    groundMaps.color = ct;
    groundMaps.min.set(MAP.x0 - STEP / 2, MAP.z0 - STEP / 2);
    groundMaps.size.set(COLS * STEP, ROWS * STEP);
    // chunks of 125 × 125 cells, triangles split the same way as baseH
    const chunks: THREE.BufferGeometry[] = [];
    for (let cj = 0; cj < (ROWS - 1) / CHUNK; cj++)
      for (let ci = 0; ci < (COLS - 1) / CHUNK; ci++) {
        const n = CHUNK + 1;
        const pos = new Float32Array(n * n * 3);
        const col = new Float32Array(n * n * 3);
        const nrm = new Float32Array(n * n * 3);
        for (let b = 0; b < n; b++)
          for (let a = 0; a < n; a++) {
            const i = ci * CHUNK + a;
            const j = cj * CHUNK + b;
            const k = j * COLS + i;
            const o = (b * n + a) * 3;
            pos.set([gx(i), h[k], gz(j)], o);
            col.set(cols.subarray(k * 3, k * 3 + 3), o);
            // normal from the neighbours in the grid (the same across chunk borders)
            const hl = h[j * COLS + Math.max(0, i - 1)];
            const hr = h[j * COLS + Math.min(COLS - 1, i + 1)];
            const hd = h[Math.max(0, j - 1) * COLS + i];
            const hu = h[Math.min(ROWS - 1, j + 1) * COLS + i];
            const v = new THREE.Vector3(hl - hr, 2 * STEP, hd - hu).normalize();
            nrm.set([v.x, v.y, v.z], o);
          }
        const idx: number[] = [];
        for (let b = 0; b < CHUNK; b++)
          for (let a = 0; a < CHUNK; a++) {
            const v00 = b * n + a;
            const v10 = v00 + 1;
            const v01 = v00 + n;
            const v11 = v01 + 1;
            idx.push(v00, v01, v10, v11, v10, v01);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setIndex(idx);
        g.computeBoundingSphere();
        chunks.push(g);
      }
    const tex = groundTexture();
    tex.repeat.set(1 / 9, 1 / 9);
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
    groundShader(m, { hole: true, tiles: true, worldUv: 9 });
    return { chunks, mat: m };
  }, []);
  return (
    <>
      {chunks.map((g, i) => (
        <mesh key={i} geometry={g} material={mat} receiveShadow />
      ))}
    </>
  );
}

// ---- roads ----

function roadTexture(kind: RoadKind) {
  return canvasTexture(128, 256, (c) => {
    if (kind === 'asphalt') {
      c.fillStyle = '#4a4b4d';
      c.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 3000; i++) {
        const v = 55 + Math.random() * 40;
        c.fillStyle = `rgb(${v},${v},${v + 2})`;
        c.fillRect(Math.random() * 128, Math.random() * 256, 1.5, 1.5);
      }
      c.fillStyle = '#d9d6c8';
      c.fillRect(5, 0, 3, 256);
      c.fillRect(120, 0, 3, 256);
      c.fillStyle = '#e8c21c';
      c.fillRect(62, 0, 4, 140);
    } else if (kind === 'gravel') {
      c.fillStyle = '#9c9384';
      c.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 5000; i++) {
        const v = 110 + Math.random() * 90;
        c.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
        c.fillRect(Math.random() * 128, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2);
      }
      // two worn wheel tracks
      c.fillStyle = 'rgba(70,64,56,0.18)';
      c.fillRect(22, 0, 22, 256);
      c.fillRect(84, 0, 22, 256);
    } else {
      c.fillStyle = '#93623d';
      c.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 2500; i++) {
        const v = Math.random() * 40;
        c.fillStyle = `rgba(${120 + v},${78 + v},${48 + v},0.6)`;
        c.beginPath();
        c.arc(Math.random() * 128, Math.random() * 256, 1 + Math.random() * 3, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = 'rgba(60,40,25,0.25)';
      c.fillRect(24, 0, 20, 256);
      c.fillRect(84, 0, 20, 256);
      // grass down the middle and along the edges
      c.fillStyle = 'rgba(90,120,50,0.55)';
      c.fillRect(54, 0, 20, 256);
      c.fillRect(0, 0, 8, 256);
      c.fillRect(120, 0, 8, 256);
    }
  });
}

/** Is this point on a bridge's span (the road there is the bridge's deck, not a ribbon on the ground)? */
const onBridge = (x: number, z: number) =>
  BRIDGES.some((b) => Math.hypot(b.a[0] - x, b.a[1] - z) + Math.hypot(b.b[0] - x, b.b[1] - z) < Math.hypot(b.a[0] - b.b[0], b.a[1] - b.b[1]) + 0.5);

function Roads() {
  const meshes = useMemo(() => {
    const out: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    for (const kind of ['asphalt', 'gravel', 'dirt'] as RoadKind[]) {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const half = kind === 'asphalt' ? 4 : kind === 'gravel' ? 3.5 : 2.8;
      ROADS.filter((r) => r.kind === kind).forEach((r, ri) => {
        const lift = 0.05 + ri * 0.004 + (kind === 'asphalt' ? 0.02 : kind === 'gravel' ? 0.01 : 0);
        // walk the polyline in steps of about 4 m, so the ribbon follows the ground's grade
        let along = 0;
        let started = false;
        for (let s = 1; s < r.pts.length; s++) {
          const [ax, az] = r.pts[s - 1];
          const [bx, bz] = r.pts[s];
          const len = Math.hypot(bx - ax, bz - az);
          const dx = (bx - ax) / len;
          const dz = (bz - az) / len;
          const n = Math.max(1, Math.round(len / 4));
          for (let k = s === 1 ? 0 : 1; k <= n; k++) {
            const t = k / n;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            if (onBridge(x, z)) {
              started = false;
              continue;
            }
            // at a corner, the mitre between the two directions
            let nx = -dz;
            let nz = dx;
            if (k === n && s < r.pts.length - 1) {
              const [cx, cz] = r.pts[s + 1];
              const l2 = Math.hypot(cx - bx, cz - bz);
              const ex = (cx - bx) / l2;
              const ez = (cz - bz) / l2;
              const mx = -(dz + ez);
              const mz = dx + ex;
              const ml = Math.hypot(mx, mz);
              const cos = (mx / ml) * nx + (mz / ml) * nz;
              nx = mx / ml / Math.max(0.5, cos);
              nz = mz / ml / Math.max(0.5, cos);
            }
            const lx = x + nx * half;
            const lz = z + nz * half;
            const rx = x - nx * half;
            const rz = z - nz * half;
            const b = pos.length / 3;
            pos.push(lx, baseH(lx, lz) + lift, lz, rx, baseH(rx, rz) + lift, rz);
            uv.push(0, along / 10, 1, along / 10);
            if (started) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
            started = true;
            along += len / n;
          }
        }
        started = false;
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      // a ribbon whose vertices are added left-right faces down where it is wound the other way: make it face up
      const nr = g.attributes.normal;
      for (let i = 0; i < nr.count; i++) if (nr.getY(i) < 0) nr.setXYZ(i, -nr.getX(i), -nr.getY(i), -nr.getZ(i));
      g.computeBoundingSphere();
      const tex = roadTexture(kind);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      const m = new THREE.MeshStandardMaterial({ map: tex, roughness: kind === 'asphalt' ? 0.85 : 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      groundShader(m, { hole: true, tiles: true });
      out.push({ geo: g, mat: m });
    }
    return out;
  }, []);
  return (
    <>
      {meshes.map((m, i) => (
        <mesh key={i} geometry={m.geo} material={m.mat} receiveShadow />
      ))}
    </>
  );
}

// ---- props: bridges, the town and the flooded village (one merged mesh with vertex colours) ----

type Piece = { size: [number, number, number]; at: [number, number, number]; c: string; yaw?: number; tilt?: number; roll?: number };

function bridgePieces(b: Bridge): Piece[] {
  const p: Piece[] = [];
  const [ax, az] = b.a;
  const [bx, bz] = b.b;
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az);
  const ya = baseH(ax, az);
  const yb = baseH(bx, bz);
  const at = (t: number, up = 0, side = 0): [number, number, number] => {
    const x = ax + (bx - ax) * t + Math.cos(yaw) * side;
    const z = az + (bz - az) * t - Math.sin(yaw) * side;
    return [x, ya + (yb - ya) * t + up, z];
  };
  const spans = Math.max(3, Math.round(len / 25));
  const deckC = b.fallen ? '#8c8c86' : '#7d7a72';
  for (let s = 0; s < spans; s++) {
    const t0 = s / spans;
    const t1 = (s + 1) / spans;
    const mid = (t0 + t1) / 2;
    const fallen = b.fallen && s > 0 && s < spans - 1;
    if (fallen) {
      // the middle spans broke off their piers and lie tilted in the river
      const [x, y, z] = at(mid, -3.2);
      p.push({ size: [b.half * 2, 0.8, (len / spans) * 0.96], at: [x + (s % 2 ? 1.5 : -1), y, z], c: '#77766f', yaw: yaw + (s % 2 ? 0.12 : -0.08), tilt: s % 2 ? 0.22 : -0.3, roll: 0.1 });
    } else {
      p.push({ size: [b.half * 2, 0.7, (len / spans) * 1.001], at: at(mid, -0.36), c: deckC, yaw });
      // railings (steel truss on the old bridge, concrete parapet on the highway one)
      for (const side of [-1, 1]) {
        if (b.fallen) p.push({ size: [0.3, 0.9, len / spans], at: at(mid, 0.45, side * (b.half - 0.15)), c: '#a5a39b', yaw });
        else {
          p.push({ size: [0.2, 0.16, len / spans], at: at(mid, 2.4, side * (b.half - 0.1)), c: '#5b6b74', yaw });
          p.push({ size: [0.24, 0.24, len / spans], at: at(mid, 0.12, side * (b.half - 0.1)), c: '#5b6b74', yaw });
          for (let k = 0; k < 4; k++) p.push({ size: [0.16, 2.6, 0.16], at: at(t0 + ((t1 - t0) * k) / 4, 1.2, side * (b.half - 0.1)), c: '#5b6b74', yaw });
        }
      }
    }
    // a pier under every joint
    if (s > 0) {
      const [x, y, z] = at(t0, 0);
      const ground = baseH(x, z);
      const hgt = y - 0.7 - ground + 1;
      p.push({ size: [b.half * 1.6, hgt, 1.6], at: [x, ground - 1 + hgt / 2, z], c: '#8d8b84', yaw });
    }
  }
  if (b.fallen) {
    // the broken edges hanging off the standing end spans: jagged slabs and bent reinforcement
    for (const t of [1 / spans, 1 - 1 / spans]) {
      const [x, y, z] = at(t, -0.9);
      p.push({ size: [b.half * 1.8, 0.5, 2.4], at: [x, y, z], c: '#6f6e68', yaw, tilt: t < 0.5 ? 0.55 : -0.55 });
    }
  }
  return p;
}

export interface House {
  x: number;
  z: number;
  yaw: number;
  y: number;
  w: number;
  d: number;
  h: number;
  lean: number;
  wall: string;
  roof: string;
}

let houseList: House[] | null = null;
/** The harbour town's houses along its streets and the flooded village's houses standing in the water. */
export function houses(): House[] {
  if (houseList) return houseList;
  const town: [number, number, number][] = [
    [-110, -1528, 0.17],
    [-150, -1490, 0.17],
    [-230, -1498, 0.2],
    [-270, -1462, -0.42],
    [-260, -1535, 0.2],
    [-400, -1455, -0.2],
    [-420, -1395, -0.2],
    [40, -1440, 0.2],
    [42, -1395, 0.2],
    [-60, -1420, 0.2],
    [-68, -1370, 0.21],
    [60, -1520, 0],
  ];
  const walls = ['#d9cfb8', '#c9d3c8', '#e2d6c2', '#cfc4a8', '#bfc9cf'];
  const roofs = ['#9c4a32', '#6b6f75', '#8a5a3a', '#a85b3b'];
  const mk = (x: number, z: number, yaw: number, sink: number, i: number, lean: number): House => ({
    x,
    z,
    yaw,
    y: baseH(x, z) - sink,
    w: 6 + noise(x, z) * 3,
    d: 7 + noise(z, x) * 3,
    h: 3 + noise(x / 3, z / 3) * 0.8,
    lean,
    wall: walls[i % walls.length],
    roof: roofs[i % roofs.length],
  });
  houseList = town.map(([x, z, yaw], i) => mk(x, z, yaw, 0.2, i, 0));
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4;
    const r = 25 + ((i * 37) % 110);
    houseList.push(mk(VILLAGE.x + Math.cos(a) * r, VILLAGE.z + Math.sin(a) * r, a * 0.7, 0.3, i + 2, i % 5 === 0 ? 0.12 : i % 7 === 0 ? -0.09 : 0));
  }
  return houseList;
}

function house(p: Piece[], o: House) {
  p.push({ size: [o.w, o.h, o.d], at: [o.x, o.y + o.h / 2, o.z], c: o.wall, yaw: o.yaw, roll: o.lean });
  // a pitched roof: two slabs
  for (const s of [-1, 1]) {
    const ox = Math.cos(o.yaw) * s * o.w * 0.25;
    const oz = -Math.sin(o.yaw) * s * o.w * 0.25;
    p.push({ size: [o.w * 0.56, 0.18, o.d + 0.8], at: [o.x + ox, o.y + o.h + 0.75, o.z + oz], c: o.roof, yaw: o.yaw, roll: s * 0.5 + o.lean });
  }
}

function Props() {
  const geo = useMemo(() => {
    const p: Piece[] = [];
    for (const b of BRIDGES) p.push(...bridgePieces(b));
    for (const o of houses()) house(p, o);
    const geos = p.map((q) => {
      const g = new THREE.BoxGeometry(...q.size);
      g.rotateZ(q.roll ?? 0);
      g.rotateX(q.tilt ?? 0);
      g.rotateY(q.yaw ?? 0);
      g.translate(...q.at);
      const col = new THREE.Color(q.c);
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g.toNonIndexed();
    });
    return mergeGeometries(geos)!;
  }, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), []);
  return <mesh geometry={geo} material={mat} castShadow receiveShadow />;
}

// ---- trees ----

function rand(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export const palmTrunkGeo = () => {
  const g = new THREE.CylinderGeometry(0.32, 0.42, 1, 7, 1, true);
  g.translate(0, 0.5, 0);
  return g;
};

interface Inst {
  x: number;
  z: number;
  s: number;
  r: number;
  h: number;
}

function useInstances(list: Inst[], geo: THREE.BufferGeometry, mat: THREE.Material, place: (m: THREE.Matrix4, i: Inst) => void, tint?: (c: THREE.Color, i: Inst) => void) {
  return useMemo(() => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.count = list.length;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    list.forEach((it, k) => {
      place(m, it);
      mesh.setMatrixAt(k, m);
      if (tint) {
        tint(c, it);
        mesh.setColorAt(k, c);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }, [list, geo, mat]); // eslint-disable-line react-hooks/exhaustive-deps
}

const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const sc = new THREE.Vector3();

/** The palm estate around the plantation zone on the plateau. */
const ESTATE = { x0: 480, x1: 1520, z0: 920, z1: 1820 };
/** Trees and palms are drawn in a 3 × 3 grid of chunks, so the ones behind the camera are culled. */
const chunkOf = (x: number, z: number) => Math.min(2, Math.floor((x - MAP.x0) / 1334)) + 3 * Math.min(2, Math.floor((z - MAP.z0) / 1334));

let planted: ReturnType<typeof plant> | null = null;
/** Every palm and tree (the same every run): for drawing, and their trunks for collisions. */
export const plants = () => (planted ??= plant());

function clear(x: number, z: number, h: number, road: number, zone: number) {
  if (roadEdge(x, z) < road || zoneDist(x, z) < zone) return false;
  if (h < waterAt(x, z) + 0.4 || z < coastZ(x) + 14) return false;
  // not on the bridges' approaches, in the town or the village
  if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r * 1.3) return false;
  if (x > -520 && x < 120 && z > -1600 && z < -1330) return false;
  const m = base().mat[Math.round((z - MAP.z0) / STEP) * COLS + Math.round((x - MAP.x0) / STEP)];
  return m === Mat.Grass || m === Mat.Dirt;
}

function plant() {
  const palms: Inst[][] = Array.from({ length: 9 }, () => []);
  const trees: Inst[][] = Array.from({ length: 9 }, () => []);
  const rnd = rand(42);
  // oil palm estate: triangular planting 9 m, rows 7.8 m apart, harvest roads every 24 rows
  for (let row = 0; ; row++) {
    const z = ESTATE.z0 + row * 7.8;
    if (z > ESTATE.z1) break;
    if (row % 24 === 23) continue;
    for (let x = ESTATE.x0 + (row % 2) * 4.5; x < ESTATE.x1; x += 9) {
      if ((x - ESTATE.x0) % 300 < 9) continue; // block roads
      const px = x + (rnd() - 0.5) * 0.8;
      const pz = z + (rnd() - 0.5) * 0.8;
      // the estate's edge is ragged
      if (noise(px / 140, pz / 140) < 0.28) continue;
      const h = baseH(px, pz);
      if (!clear(px, pz, h, 7, 6) || h > 30) continue;
      palms[chunkOf(px, pz)].push({ x: px, z: pz, s: 0.75 + rnd() * 0.45, r: rnd() * Math.PI * 2, h });
    }
  }
  // tropical trees in clumps, thicker on the hills and along the river, none above the tree line or in the estate
  for (let x = MAP.x0 + 20; x < MAP.x1 - 20; x += 14)
    for (let z = MAP.z0 + 20; z < MAP.z1 - 20; z += 14) {
      const px = x + (rnd() - 0.5) * 11;
      const pz = z + (rnd() - 0.5) * 11;
      if (px > ESTATE.x0 - 20 && px < ESTATE.x1 + 20 && pz > ESTATE.z0 - 20 && pz < ESTATE.z1 + 20) continue;
      const h = baseH(px, pz);
      let dens = noise(px / 120, pz / 120) + (h > 15 ? 0.15 : 0);
      if (h > 95) dens -= (h - 95) / 30;
      if (dens < 0.55 || rnd() > (dens - 0.45) * 2.2) continue;
      if (!clear(px, pz, h, 6, 14)) continue;
      trees[chunkOf(px, pz)].push({ x: px, z: pz, s: 0.7 + rnd() * 0.8, r: rnd() * Math.PI * 2, h });
    }
  // the trees of the crane site and the dig site, which those simulators leave to the world when embedded
  for (const [zone, list] of [
    ['crane', SITE_TREES.map(([x, h, z]) => ({ x, z, s: h / 4.6 }))],
    ['excavator', EDGE_TREES.map(([x, z, s]) => ({ x, z, s: s * 1.15 }))],
  ] as const) {
    const d = ZONES[zone];
    for (const t of list) {
      const px = d.x + t.x;
      const pz = d.z + t.z;
      trees[chunkOf(px, pz)].push({ x: px, z: pz, s: t.s, r: rnd() * Math.PI * 2, h: zone === 'excavator' ? EXC_GROUND(t.x, t.z) : 0 });
    }
  }
  return { palms, trees };
}

function Trees() {
  const { palms, trees } = plants();
  const mats = useMemo(
    () => ({
      // the estate's own bark and fronds (the tractor simulator's), so the plantation reads the same near and far
      trunk: palmMaterials().trunkMat,
      frond: palmMaterials().crownMat,
      ...treeParts().mat,
    }),
    [],
  );
  const geos = useMemo(() => ({ palmTrunk: palmTrunkGeo(), crown: crownGeometry(14, 5), ...treeParts().geo }), []);
  const meshes: THREE.Object3D[] = [];
  // fixed number of chunks, so the hooks below run in the same order every render
  palms.forEach((list) => {
    meshes.push(
      useInstances(list, geos.palmTrunk, mats.trunk, (m, it) => m.compose(v.set(it.x, it.h - 0.1, it.z), q.setFromEuler(e.set(0, it.r, 0)), sc.set(it.s, palmTrunkH(it.s), it.s))),
      useInstances(list, geos.crown, mats.frond, (m, it) => m.compose(v.set(it.x, it.h + palmTrunkH(it.s) - 0.2, it.z), q.setFromEuler(e.set(0, it.r, 0)), sc.set(it.s, it.s, it.s))),
    );
  });
  trees.forEach((list) => {
    meshes.push(
      ...(['trunk', 'canopy', 'core', 'shade'] as const).map((part) =>
        // eslint-disable-next-line react-hooks/rules-of-hooks
        useInstances(list, geos[part], mats[MAT_OF[part]], (m, it) => TREE_LAYOUT[part](m, it), TREE_TINT[part]),
      ),
    );
  });
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}

export function Land() {
  useMemo(() => initGround(), []);
  return (
    <>
      <Ground />
      <GroundTiles />
      <Water />
      <Roads />
      <Props />
      <Trees />
      <Grass />
    </>
  );
}
