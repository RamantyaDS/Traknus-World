// The Komatsu WA600-8 drawn to the brochure: the rear frame with the engine hood sloping to the radiator grille and
// the counterweight, twin exhaust stacks and the pre-cleaner, the ROPS cab over the hitch with its walkway, handrails
// and the stairway behind the front wheel; the front frame with the lift arm tower, two lift arms (KOMATSU on them),
// the Z-bar linkage (tilt cylinder, bell crank, link), the boom cylinders and the stockpile bucket with teeth and
// segments; four 35/65-33 tyres with a rock tread on yellow rims. The frames fold about the hitch, the arms, bucket,
// linkage and cylinders follow the machine every frame, and the load shows heaped in the bucket.
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { KitMesh, type Kit } from '@forklift/scene/truckKit';
import { daylight } from '../Sky';
import { look, useWorld } from '../state';
import { Mat } from '../ground/base';
import { WA600 } from './spec';
import { capacity, bucketGeometry, type Loader } from './sim';

type V3 = [number, number, number];
const std = (color: string, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
export const LM = {
  yellow: std('#f2bd10', 0.25, 0.45),
  yellowDark: std('#d9a70c', 0.25, 0.5),
  dark: std('#2a2b2d', 0.4, 0.55),
  black: std('#161718', 0.3, 0.6),
  steel: std('#8a8e92', 0.5, 0.35),
  rod: std('#dfe3e6', 0.55, 0.2),
  rubber: std('#1b1b1c', 0.0, 0.92),
  grille: std('#0e0f10', 0.4, 0.5),
  glass: new THREE.MeshStandardMaterial({ color: '#2a3b44', metalness: 0.3, roughness: 0.08, transparent: true, opacity: 0.55, depthWrite: false }),
  lamp: new THREE.MeshStandardMaterial({ color: '#f8f6ee', emissive: '#fff3d6', emissiveIntensity: 0.2, roughness: 0.2 }),
  amber: new THREE.MeshStandardMaterial({ color: '#e08a10', emissive: '#ff9a20', emissiveIntensity: 0.3, roughness: 0.3 }),
  wear: std('#6c6a66', 0.55, 0.45),
};

const LOAD_COLOR: Partial<Record<Mat, string>> = { [Mat.Loose]: '#7d5a3a', [Mat.Dirt]: '#8a5f3c', [Mat.Sand]: '#c9b48a', [Mat.Mud]: '#4d3c2a', [Mat.Rock]: '#7c7a76', [Mat.Gravel]: '#9a958a' };

/** A decal: white or dark lettering on a transparent plane. */
function decal(text: string, w: number, h: number, color = '#1b1b1b', font = 'bold 150px Arial') {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.round((1024 * h) / w);
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const size = Math.min(c.height * 0.8, (1024 / Math.max(1, text.length)) * 1.6);
  g.font = font.replace(/\d+px/, `${Math.round(size)}px`);
  g.fillText(text, 512, c.height / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** The hood's side decal: WA600 in black italics, three blue stripes running back from it. */
function stripeDecal() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 216;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1b1b1b';
  g.font = 'italic bold 150px Arial';
  g.textBaseline = 'middle';
  g.fillText('WA600', 20, 112);
  g.fillStyle = '#1d3f94';
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(520 + i * 12, 40 + i * 52);
    g.lineTo(1010, 40 + i * 52);
    g.lineTo(1000, 76 + i * 52);
    g.lineTo(508 + i * 12, 76 + i * 52);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** The 35/65-33 tyre and its rim, one geometry per material, centred, axle along x. */
function wheelParts() {
  const R = WA600.tyreR;
  const W = WA600.tyreW;
  // the tyre's cross-section as a lathe profile (bead, sidewall, shoulder, tread), turned about x
  const prof: [number, number][] = [
    [0.68, -W / 2 + 0.05],
    [0.86, -W / 2],
    [R - 0.06, -W / 2 + 0.03],
    [R, -W / 2 + 0.13],
    [R, W / 2 - 0.13],
    [R - 0.06, W / 2 - 0.03],
    [0.86, W / 2],
    [0.68, W / 2 - 0.05],
  ];
  const tyre = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40).rotateZ(Math.PI / 2);
  // a rock tread (L-4): heavy lugs from each shoulder, staggered, a solid centre band
  const lugs: THREE.BufferGeometry[] = [];
  const n = 22;
  for (let i = 0; i < n; i++) {
    for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / n) * Math.PI * 2;
      const g = new THREE.BoxGeometry(0.46, 0.09, 0.24).rotateY(s * 0.5).translate(s * 0.2, R + 0.04, 0);
      lugs.push(g.rotateX(a));
      // the lug runs on down the shoulder
      lugs.push(new THREE.BoxGeometry(0.09, 0.2, 0.22).translate(s * (W / 2 - 0.08), R - 0.07, 0).rotateX(a));
    }
  }
  const rim: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.69, 0.69, W - 0.16, 28, 1, true).rotateZ(Math.PI / 2),
    new THREE.CylinderGeometry(0.69, 0.4, 0.06, 28).rotateZ(Math.PI / 2).translate(W / 2 - 0.12, 0, 0),
    new THREE.CylinderGeometry(0.4, 0.4, 0.16, 20).rotateZ(Math.PI / 2).translate(W / 2 - 0.16, 0, 0),
    new THREE.CylinderGeometry(0.72, 0.72, 0.05, 28).rotateZ(Math.PI / 2).translate(W / 2 - 0.1, 0, 0),
  ];
  const nuts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    nuts.push(new THREE.CylinderGeometry(0.028, 0.028, 0.06, 6).rotateZ(Math.PI / 2).translate(W / 2 - 0.05, Math.cos(a) * 0.33, Math.sin(a) * 0.33));
    if (i % 2 === 0) nuts.push(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6).rotateZ(Math.PI / 2).translate(W / 2 - 0.09, Math.cos(a) * 0.62, Math.sin(a) * 0.62));
  }
  return { tyre, lugs, rim, nuts };
}

function Wheel({ side }: { side: number }) {
  const parts = useMemo(wheelParts, []);
  return (
    <group scale={[side, 1, 1]}>
      <KitMesh
        build={(k) => {
          k.add(LM.rubber, parts.tyre.clone());
          for (const g of parts.lugs) k.add(LM.rubber, g.clone());
          for (const g of parts.rim) k.add(LM.yellow, g.clone());
          for (const g of parts.nuts) k.add(LM.steel, g.clone());
        }}
      />
    </group>
  );
}

/** Handrail along points (a top rail and posts every metre or so). */
function rail(k: Kit, pts: V3[], h = 1.0) {
  for (let i = 1; i < pts.length; i++) {
    const a = new THREE.Vector3(...pts[i - 1]);
    const b = new THREE.Vector3(...pts[i]);
    const top = (p: THREE.Vector3) => [p.x, p.y + h, p.z] as V3;
    k.tube(LM.black, [top(a), top(a.clone().lerp(b, 0.5)), top(b)], 0.025, 6);
    k.tube(LM.black, [[a.x, a.y + h * 0.5, a.z], [(a.x + b.x) / 2, a.y + h * 0.5, (a.z + b.z) / 2], [b.x, b.y + h * 0.5, b.z]], 0.018, 6);
    const n = Math.max(1, Math.round(a.distanceTo(b) / 1.1));
    for (let j = 0; j <= n; j++) {
      const p = a.clone().lerp(b, j / n);
      k.cyl(LM.black, 0.022, h, [p.x, p.y + h / 2, p.z], 'y', 6);
    }
  }
}

/** The rear frame: z back from the hitch (negative), y up from the ground. */
function buildRear(k: Kit, cabDecal: THREE.Material, sideDecal: THREE.Material) {
  const rz = -WA600.half; // rear axle
  // main frame rails, the hitch box, the axle housing and the rear axle's oscillation centre
  for (const s of [-1, 1]) k.box(LM.dark, [0.22, 0.75, 4.6], [s * 0.6, 1.05, -2.2]);
  k.box(LM.dark, [1.5, 0.9, 0.9], [0, 1.25, -0.45]);
  k.cyl(LM.dark, 0.32, 2.3, [0, WA600.tyreR, rz], 'x', 18);
  k.box(LM.dark, [0.8, 0.6, 0.9], [0, WA600.tyreR, rz]);
  // fenders over the rear tyres
  for (const s of [-1, 1]) {
    k.box(LM.yellow, [1.0, 0.07, 2.3], [s * 1.33, 2.2, rz], [0, 0, 0], 0.03);
    k.box(LM.yellow, [1.0, 0.07, 0.8], [s * 1.33, 1.95, rz - 1.45], [0.6, 0, 0]);
    k.box(LM.yellow, [1.0, 0.07, 0.7], [s * 1.33, 1.98, rz + 1.4], [-0.55, 0, 0]);
  }
  // engine hood: from behind the cab, sloping down to the grille; side doors with louvres
  const hood0 = -2.35;
  const hood1 = -5.0;
  k.box(LM.yellow, [2.25, 1.55, hood0 - hood1], [0, 2.75, (hood0 + hood1) / 2], [0, 0, 0], 0.06);
  k.box(LM.yellow, [2.35, 0.12, hood0 - hood1 + 0.1], [0, 3.55, (hood0 + hood1) / 2], [-0.035, 0, 0], 0.04);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) k.box(LM.yellowDark, [0.02, 0.9, 0.55], [s * 1.13, 2.75, hood0 - 0.45 - i * 0.62]);
    for (let i = 0; i < 8; i++) k.box(LM.grille, [0.02, 0.04, 0.5], [s * 1.135, 2.45 + i * 0.07, hood0 - 0.45 - 3 * 0.62]);
  }
  // the radiator grille across the back, the counterweight under it with the tail lamps and the tow hitch
  k.box(LM.yellow, [2.6, 1.9, 0.3], [0, 2.55, hood1 - 0.15], [0, 0, 0], 0.05);
  k.box(LM.grille, [2.1, 1.45, 0.05], [0, 2.6, hood1 - 0.31]);
  for (let i = 0; i < 12; i++) k.box(LM.dark, [2.1, 0.025, 0.03], [0, 1.95 + i * 0.115, hood1 - 0.33]);
  k.box(LM.dark, [2.8, 0.95, 0.6], [0, 1.1, hood1 - 0.1], [0, 0, 0], 0.08);
  for (const s of [-1, 1]) {
    k.box(LM.amber, [0.18, 0.12, 0.04], [s * 1.15, 1.35, hood1 - 0.41]);
    k.box(LM.lamp, [0.22, 0.14, 0.04], [s * 0.9, 1.35, hood1 - 0.41]);
  }
  k.box(LM.dark, [0.4, 0.3, 0.3], [0, 0.75, hood1 - 0.45]);
  // exhaust stacks and the pre-cleaner on the hood, the air intake
  for (const x of [-0.55, -0.85]) {
    k.cyl(LM.dark, 0.11, 1.15, [x, 4.05, -2.7], 'y', 12);
    k.cyl(LM.dark, 0.11, 0.3, [x, 4.68, -2.62], 'z', 12);
  }
  k.cyl(LM.dark, 0.17, 0.45, [0.65, 3.8, -4.2], 'y', 14);
  k.cyl(LM.black, 0.22, 0.1, [0.65, 4.05, -4.2], 'y', 14);
  // the cab platform (walkway) round the cab and along the hood, with handrails
  k.box(LM.dark, [3.4, 0.08, 2.6], [0, 2.15, -1.1]);
  for (const s of [-1, 1]) k.box(LM.dark, [0.55, 0.06, 3.0], [s * 1.45, 2.15, -3.3]);
  rail(k, [[-1.7, 2.15, -0.05], [-1.7, 2.15, -4.6], [-1.2, 2.15, -4.9]]);
  rail(k, [[1.7, 2.15, -0.6], [1.7, 2.15, -4.6], [1.2, 2.15, -4.9]]);
  rail(k, [[-1.7, 2.15, -0.05], [0.9, 2.15, -0.05]]);
  // the stairway down the left side behind the front wheel: stringers and treads
  for (const z of [0.3, 0.8]) k.box(LM.black, [0.07, 2.0, 0.07], [1.72, 1.15, z]);
  for (let i = 0; i < 6; i++) k.box(LM.black, [0.05, 0.04, 0.5], [1.72, 0.35 + i * 0.32, 0.55]);
  for (const z of [0.3, 0.8]) k.tube(LM.black, [[1.72, 2.15, z], [1.72, 2.9, z - 0.1], [1.7, 3.1, z - 0.3]], 0.025, 6);
  // the cab: ROPS posts, roof, glass all round, door on the left, wipers, mirrors and work lamps
  const c0 = -0.25;
  const c1 = -2.15;
  const cy = 2.2;
  const ch = WA600.cabH - 0.12 - cy;
  for (const x of [-0.95, 0.95]) for (const z of [c0, c1]) k.box(LM.black, [0.11, ch, 0.11], [x, cy + ch / 2, z]);
  k.box(LM.yellow, [2.05, 0.14, 2.05], [0, WA600.cabH - 0.07, (c0 + c1) / 2], [0, 0, 0], 0.04);
  k.box(LM.yellow, [2.05, 0.5, 2.05], [0, cy + 0.25, (c0 + c1) / 2]);
  k.box(LM.glass, [1.85, ch - 0.6, 0.02], [0, cy + 0.5 + (ch - 0.6) / 2, c0 + 0.03]);
  k.box(LM.glass, [1.85, ch - 0.6, 0.02], [0, cy + 0.5 + (ch - 0.6) / 2, c1 - 0.03]);
  for (const s of [-1, 1]) k.box(LM.glass, [0.02, ch - 0.6, 1.8], [s * 0.98, cy + 0.5 + (ch - 0.6) / 2, (c0 + c1) / 2]);
  k.box(LM.black, [0.05, ch - 0.55, 0.07], [0.99, cy + 0.5 + (ch - 0.55) / 2, -1.1]);
  k.box(LM.black, [2.0, 0.08, 2.0], [0, cy + 0.5, (c0 + c1) / 2]);
  // the wiper, parked along the bottom of the windscreen
  k.box(LM.black, [0.03, 0.9, 0.03], [0.1, cy + 0.62, c0 + 0.06], [0, 0, 1.47]);
  for (const s of [-1, 1]) {
    k.box(LM.black, [0.04, 0.04, 0.5], [s * 1.25, WA600.cabH - 0.4, c0 + 0.2], [0, s * 0.4, 0]);
    k.box(LM.black, [0.05, 0.32, 0.22], [s * 1.45, WA600.cabH - 0.45, c0 + 0.4]);
    k.box(LM.lamp, [0.22, 0.14, 0.08], [s * 0.7, WA600.cabH + 0.04, c0 + 0.1]);
    k.box(LM.lamp, [0.22, 0.14, 0.08], [s * 0.7, WA600.cabH + 0.04, c1 - 0.1]);
  }
  k.box(LM.amber, [0.16, 0.16, 0.16], [0, WA600.cabH + 0.08, (c0 + c1) / 2]);
  // seat and console seen through the glass
  k.box(LM.black, [0.6, 0.5, 0.6], [0, cy + 0.75, -1.4]);
  k.box(LM.black, [0.6, 0.8, 0.12], [0, cy + 1.2, -1.75]);
  k.box(LM.dark, [0.25, 0.55, 0.5], [-0.45, cy + 0.75, -1.2]);
  k.add(cabDecal, new THREE.PlaneGeometry(0.95, 0.24), [-1.181, 2.95, -3.25], [0, -Math.PI / 2, 0]);
  k.add(sideDecal, new THREE.PlaneGeometry(1.9, 0.4), [1.181, 3.05, -3.4], [0, Math.PI / 2, 0]);
  k.add(sideDecal, new THREE.PlaneGeometry(1.9, 0.4), [-1.181, 3.05, -3.4], [0, -Math.PI / 2, 0]);
  for (const sd of [-1, 1]) for (let i = 0; i < 10; i++) k.box(LM.grille, [0.03, 0.05, 0.5], [sd * 1.15, 2.2 + i * 0.1, -4.75]);
}

/** The front frame: z forward from the front axle, y up from the ground. */
function buildFront(k: Kit) {
  const hz = -WA600.half; // the hitch
  for (const s of [-1, 1]) k.box(LM.dark, [0.22, 0.85, 3.1], [s * 0.6, 1.15, hz + 1.55]);
  k.box(LM.dark, [1.4, 0.8, 0.7], [0, 1.25, hz + 0.3]);
  k.cyl(LM.dark, 0.34, 2.3, [0, WA600.tyreR, 0], 'x', 18);
  k.box(LM.dark, [0.9, 0.7, 1.0], [0, WA600.tyreR, 0]);
  // the lift arm tower: two side plates up to the pivot, a cross plate, the tilt cylinder's anchor
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape([new THREE.Vector2(-0.9, 1.2), new THREE.Vector2(0.55, 1.2), new THREE.Vector2(0.62, 3.45), new THREE.Vector2(0.0, 3.62), new THREE.Vector2(-0.45, 3.3), new THREE.Vector2(-0.9, 2.1)]);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false });
    g.rotateY(-Math.PI / 2);
    k.add(LM.yellow, g, [s * 0.8 + (s > 0 ? 0.07 : 0.07), 0, 0]);
  }
  k.box(LM.yellow, [1.45, 0.55, 0.1], [0, 2.1, -0.75]);
  k.cyl(LM.steel, 0.12, 1.85, [0, WA600.pivot.y, WA600.pivot.z], 'x', 14);
  // front fenders (on the front frame, they turn with it), lamps on the tower, the frame's nose
  for (const s of [-1, 1]) {
    k.box(LM.yellow, [1.0, 0.07, 1.2], [s * 1.33, 2.2, -0.3], [0, 0, 0], 0.02);
    k.box(LM.yellow, [1.0, 0.07, 0.7], [s * 1.33, 2.02, 0.55], [-0.5, 0, 0]);
    k.box(LM.yellow, [1.0, 0.07, 0.5], [s * 1.33, 1.95, -1.1], [0.6, 0, 0]);
    k.box(LM.lamp, [0.26, 0.18, 0.1], [s * 0.6, 3.1, 0.55]);
  }
  k.box(LM.dark, [1.0, 0.6, 0.7], [0, 1.0, 1.1]);
}

/** The stockpile bucket, origin at its hinge pins, at pitch 0 (z forward, y up). */
function buildBucket(k: Kit) {
  const B = WA600.bucket;
  const W = B.width;
  // the bucket's side profile: cutting edge, floor, heel, curved back, top of the back, spill guard
  const prof: [number, number][] = [
    [B.edge.z, B.edge.y],
    [1.2, B.edge.y - 0.08],
    [B.heel.z, B.heel.y],
    [-0.1, -0.35],
    [-0.2, 0.2],
    [-0.15, 0.8],
    [B.back.z, B.back.y],
    [0.45, B.back.y + 0.12],
  ];
  // the wrapper plate between consecutive points, full width
  for (let i = 1; i < prof.length; i++) {
    const [z0, y0] = prof[i - 1];
    const [z1, y1] = prof[i];
    const len = Math.hypot(z1 - z0, y1 - y0);
    const a = Math.atan2(y1 - y0, z1 - z0);
    k.box(LM.yellow, [W - 0.1, 0.06, len + 0.03], [0, (y0 + y1) / 2, (z0 + z1) / 2], [-a, 0, 0]);
  }
  // side plates (the profile closed along the top) with their side cutters
  const side = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  side.lineTo(B.edge.z - 0.2, 0.15);
  for (const s of [-1, 1]) {
    const g = new THREE.ShapeGeometry(side);
    g.rotateY(-Math.PI / 2);
    k.add(LM.yellow, g, [s * (W / 2 - 0.03), 0, 0]);
    k.box(LM.wear, [0.07, 0.6, 0.5], [s * (W / 2), B.edge.y + 0.25, B.edge.z - 0.25], [-0.5, 0, 0]);
  }
  // wear liner and the cutting edge, teeth and bolt-on segments between them
  k.box(LM.wear, [W - 0.12, 0.05, 0.35], [0, B.edge.y + 0.02, B.edge.z - 0.2], [0.05, 0, 0]);
  for (let i = 0; i < 11; i++) {
    const x = -W / 2 + 0.22 + (i * (W - 0.44)) / 10;
    k.box(LM.yellow, [0.14, 0.11, 0.36], [x, B.edge.y - 0.01, B.edge.z + 0.12]);
    k.box(LM.wear, [0.11, 0.07, 0.2], [x, B.edge.y - 0.015, B.edge.z + 0.38]);
    if (i < 10) k.box(LM.wear, [(W - 0.44) / 10 - 0.16, 0.06, 0.16], [x + (W - 0.44) / 20, B.edge.y, B.edge.z + 0.05]);
  }
  for (const x of [-W / 3, 0, W / 3]) k.box(LM.wear, [0.5, 0.03, 1.2], [x, B.edge.y - 0.02 + 0.04, 1.0], [0.04, 0, 0]);
  // spill guard: bars across over the back and their uprights
  for (let i = 0; i < 3; i++) k.cyl(LM.yellow, 0.035, W - 0.2, [0, B.back.y + 0.12 + i * 0.13, 0.35 - i * 0.12], 'x', 8);
  for (let i = 0; i < 7; i++) k.box(LM.yellow, [0.05, 0.42, 0.06], [-W / 2 + 0.3 + (i * (W - 0.6)) / 6, B.back.y + 0.25, 0.25], [0.3, 0, 0]);
  // hinge bosses and the link boss on the back
  for (const x of [-0.85, 0.85]) {
    k.box(LM.yellow, [0.18, 0.5, 0.55], [x, 0.05, -0.12]);
    k.cyl(LM.steel, 0.1, 0.26, [x, 0, 0], 'x', 12);
  }
  for (const x of [-0.12, 0.12]) k.box(LM.yellow, [0.08, 0.5, 0.45], [x, 0.95, -0.2]);
}

/** A cylinder (barrel and rod) between two points, set every frame. */
function placeRam(barrel: THREE.Object3D, rod: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, barrelLen: number, r: number) {
  const d = b.clone().sub(a);
  const len = d.length();
  const u = d.divideScalar(len || 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);
  const bl = Math.min(barrelLen, len - 0.15);
  barrel.position.copy(a).addScaledVector(u, bl / 2);
  barrel.quaternion.copy(q);
  barrel.scale.set(r, bl, r);
  rod.position.copy(a).addScaledVector(u, (bl + len) / 2 - 0.05);
  rod.quaternion.copy(q);
  rod.scale.set(r * 0.55, Math.max(0.05, len - bl + 0.1), r * 0.55);
}

const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12);

export function LoaderModel({ l }: { l: Loader }) {
  const root = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null);
  const arms = useRef<THREE.Group>(null);
  const bucket = useRef<THREE.Group>(null);
  const heap = useRef<THREE.Mesh>(null);
  const crank = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.Group[]>([]);
  const rams = useRef<{ b: THREE.Mesh; r: THREE.Mesh }[]>([]);
  const decals = useMemo(
    () => ({ cab: decal('KOMATSU', 0.95, 0.24, '#1b1b1b'), side: stripeDecal(), arm: decal('KOMATSU', 2.2, 0.36, '#1d3f94', 'bold 150px Arial') }),
    [],
  );
  const heapMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7d5a3a', roughness: 1 }), []);
  const heapGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    return g;
  }, []);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }), []);
  useFrame(() => {
    const g = root.current!;
    g.position.set(l.x, l.y, l.z);
    g.rotation.set(0, 0, 0);
    g.rotateY(l.yaw);
    g.rotateX(-l.pitch);
    g.rotateZ(l.roll * 0.5);
    front.current!.rotation.y = l.artic;
    const geo = bucketGeometry(l.boom, l.tilt);
    // lift arms turn about the pivot; the bucket hangs on the arm's tip at its own pitch
    arms.current!.rotation.x = -l.boom;
    bucket.current!.position.set(0, geo.hinge.y, geo.hinge.z);
    bucket.current!.rotation.x = -l.tilt;
    // the load, heaped in the bucket
    const full = Math.min(1, l.load / capacity());
    heap.current!.visible = full > 0.02;
    heap.current!.scale.set(WA600.bucket.width / 2 - 0.15, 0.25 + 0.75 * full, 0.55 + 0.45 * full);
    heap.current!.position.set(0, -0.25 + 0.15 * full, 0.75);
    heapMat.color.set(LOAD_COLOR[l.loadMat] ?? '#7d5a3a');
    for (const w of wheels.current) w.rotation.x = l.wheel;
    // Z-bar: the bell crank on the arms' cross tube points its lower end at the bucket's link boss
    const pv = (y: number, z: number) => tmp.a.set(0, y, z);
    const cr = { y: WA600.pivot.y + 2.3 * Math.sin(l.boom), z: WA600.pivot.z + 2.3 * Math.cos(l.boom) };
    const boss = { y: geo.hinge.y + 0.95 * Math.cos(l.tilt) - 0.2 * Math.sin(l.tilt), z: geo.hinge.z - 0.95 * Math.sin(l.tilt) - 0.2 * Math.cos(l.tilt) };
    // u: from the crank's pivot towards the bucket's link boss; the crank's lower end points that way, its top away
    const ul = Math.hypot(boss.y - cr.y, boss.z - cr.z) || 1;
    const uy = (boss.y - cr.y) / ul;
    const uz = (boss.z - cr.z) / ul;
    crank.current!.position.set(0, cr.y, cr.z);
    crank.current!.rotation.x = Math.atan2(-uz, -uy);
    const low = { y: cr.y + 0.75 * uy, z: cr.z + 0.75 * uz };
    const top = { y: cr.y - 0.95 * uy, z: cr.z - 0.95 * uz };
    const [tilt, link, boomL, boomR] = rams.current;
    if (tilt) placeRam(tilt.b, tilt.r, pv(2.45, -0.85).clone(), tmp.b.set(0, top.y, top.z), 1.7, 0.14);
    if (link) placeRam(link.b, link.r, tmp.a.set(0, low.y, low.z).clone(), tmp.b.set(0, boss.y, boss.z), 0.05, 0.1);
    const armPt = (t: number) => ({ y: WA600.pivot.y + WA600.boomLen * t * Math.sin(l.boom) - 0.35, z: WA600.pivot.z + WA600.boomLen * t * Math.cos(l.boom) });
    const ap = armPt(0.5);
    for (const [r, s] of [
      [boomL, 1],
      [boomR, -1],
    ] as const)
      if (r) placeRam(r.b, r.r, tmp.a.set(s * 0.72, 1.3, -0.15).clone(), tmp.b.set(s * 0.72, ap.y, ap.z), 1.3, 0.12);
    // work lamps at night
    const dark = daylight(useWorld.getState().time) < 0.35;
    LM.lamp.emissiveIntensity = dark ? 2.5 : 0.2;
    // from the seat the glass is clear; from outside it is tinted
    LM.glass.opacity = look.cab ? 0.1 : 0.55;
  });
  const reg = (i: number) => (o: THREE.Group | null) => {
    if (o) wheels.current[i] = o;
  };
  const ramReg = (i: number) => (b: THREE.Mesh | null) => {
    if (!b) return;
    const r = b.parent!.children[b.parent!.children.indexOf(b) + 1] as THREE.Mesh;
    rams.current[i] = { b, r };
  };
  const ramRadius = [0.13, 0.11, 0.12, 0.12];
  return (
    <group ref={root} name="wa600">
      <KitMesh build={(k) => buildRear(k, decals.cab, decals.side)} />
      {[1, -1].map((s, i) => (
        <group key={s} ref={reg(i)} position={[s * (WA600.tread / 2), WA600.tyreR, -WA600.half]}>
          <Wheel side={s} />
        </group>
      ))}
      <group ref={front}>
        <group position={[0, 0, WA600.half]}>
          <KitMesh build={buildFront} />
          {[1, -1].map((s, i) => (
            <group key={s} ref={reg(i + 2)} position={[s * (WA600.tread / 2), WA600.tyreR, 0]}>
              <Wheel side={s} />
            </group>
          ))}
          {/* lift arms about the pivot, with the cross tube; KOMATSU on the outside of each */}
          <group position={[0, WA600.pivot.y, WA600.pivot.z]}>
            <group ref={arms}>
              <KitMesh
                build={(k) => {
                  for (const s of [-1, 1]) {
                    const sh = new THREE.Shape([
                      new THREE.Vector2(-0.2, -0.2),
                      new THREE.Vector2(WA600.boomLen * 0.58, -0.34),
                      new THREE.Vector2(WA600.boomLen + 0.12, -0.15),
                      new THREE.Vector2(WA600.boomLen + 0.12, 0.15),
                      new THREE.Vector2(WA600.boomLen * 0.58, 0.18),
                      new THREE.Vector2(-0.2, 0.2),
                    ]);
                    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 });
                    // shape x along the arm → z, y up
                    g.rotateY(-Math.PI / 2);
                    k.add(LM.yellow, g, [s * 0.85 + 0.08, 0, 0]);
                    k.add(decals.arm, new THREE.PlaneGeometry(2.0, 0.34), [s * 0.95 + (s > 0 ? 0.04 : -0.04), 0, 1.8], [0, (s * Math.PI) / 2, 0]);
                  }
                  k.cyl(LM.yellow, 0.2, 1.6, [0, -0.1, WA600.boomLen * 0.58], 'x', 14);
                  k.cyl(LM.steel, 0.1, 2.0, [0, 0, WA600.boomLen], 'x', 12);
                }}
              />
            </group>
          </group>
          {/* bell crank (its own pivot on the cross tube) */}
          <group ref={crank}>
            <KitMesh
              build={(k) => {
                for (const x of [-0.14, 0.14]) k.box(LM.yellow, [0.09, 1.85, 0.42], [x, 0.1, 0], [0, 0, 0], 0.04);
                k.cyl(LM.steel, 0.12, 0.42, [0, 0, 0], 'x', 12);
              }}
            />
          </group>
          {/* cylinders: tilt, link, two boom cylinders (barrel then rod) */}
          {ramRadius.map((r, i) => (
            <group key={i}>
              <mesh ref={ramReg(i)} geometry={unitCyl} material={i === 1 ? LM.yellow : LM.dark} scale={[r, 0.01, r]} castShadow />
              <mesh geometry={unitCyl} material={i === 1 ? LM.yellow : LM.rod} scale={[r * 0.55, 0.01, r * 0.55]} castShadow />
            </group>
          ))}
          <group ref={bucket}>
            <KitMesh build={buildBucket} />
            <mesh ref={heap} geometry={heapGeo} material={heapMat} castShadow />
          </group>
        </group>
      </group>
    </group>
  );
}
