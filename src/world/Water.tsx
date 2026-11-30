// The water: the sea in the south, the river from the mountains down to its mouth (a ribbon that follows its falling
// level), and the flood still standing in the village. Brown where the flood stirred it up.
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { RIVER, VILLAGE, ZONES } from './map';
import { SEA_Y, riverAt } from './ground/base';
import { canvasTexture } from './util';

function ripples(repeat: number) {
  const t = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2500; i++) {
      const v = 100 + Math.random() * 60;
      g.fillStyle = `rgb(${v},${v},255)`;
      g.beginPath();
      g.ellipse(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 10, 2 + Math.random() * 3, 0, 0, Math.PI * 2);
      g.fill();
    }
  }, false);
  t.repeat.set(repeat, repeat);
  return t;
}

/** The river as a ribbon along its centre line, 6 m wider than the water each side (the banks hide the edge). */
function riverGeometry() {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let along = 0;
  for (let s = 1; s < RIVER.length; s++) {
    const [ax, az] = RIVER[s - 1];
    const [bx, bz] = RIVER[s];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(len / 12);
    for (let k = s === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const r = riverAt(x, z);
      // the direction here, eased between segments so the ribbon does not fold at the bends
      const [cx, cz] = RIVER[Math.min(RIVER.length - 1, s + 1)];
      const w = t * t;
      let dx = (bx - ax) / len + (((cx - bx) / (Math.hypot(cx - bx, cz - bz) || 1)) - (bx - ax) / len) * w * 0.5;
      let dz = (bz - az) / len + (((cz - bz) / (Math.hypot(cx - bx, cz - bz) || 1)) - (bz - az) / len) * w * 0.5;
      const l = Math.hypot(dx, dz);
      dx /= l;
      dz /= l;
      const half = r.half + 8;
      const b = pos.length / 3;
      pos.push(x - dz * half, r.level, z + dx * half, x + dz * half, r.level, z - dx * half);
      uv.push(0, along / 30, half / 15, along / 30);
      // wound to face up
      if (b > 0) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
      along += len / n;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.attributes.normal;
  for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
  g.computeBoundingSphere();
  return g;
}

export function Water() {
  const { seaTex, riverTex, river, seaMat, riverMat } = useMemo(() => {
    const seaTex = ripples(1);
    seaTex.repeat.set(200, 70);
    const riverTex = ripples(1);
    const river = riverGeometry();
    const seaMat = new THREE.MeshStandardMaterial({ color: '#1f4c5c', roughness: 0.12, metalness: 0.25, normalMap: seaTex, normalScale: new THREE.Vector2(0.4, 0.4) });
    // flood water: brown and murky
    riverTex.repeat.set(1, 3);
    const riverMat = new THREE.MeshStandardMaterial({
      // no metalness: the world's sparse environment would mirror black and white
      color: '#5a5238',
      roughness: 0.22,
      metalness: 0,
      normalMap: riverTex,
      normalScale: new THREE.Vector2(0.14, 0.14),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    return { seaTex, riverTex, river, seaMat, riverMat };
  }, []);
  useFrame((_, dt) => {
    seaTex.offset.x += dt * 0.004;
    seaTex.offset.y += dt * 0.006;
    // the river runs
    riverTex.offset.y -= dt * 0.05;
  });
  const seaZ = ZONES.port.z - 30;
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, SEA_Y, seaZ - 1000 + 60]} material={seaMat}>
        <planeGeometry args={[7000, 2000]} />
      </mesh>
      <mesh geometry={river} material={riverMat} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[VILLAGE.x, VILLAGE.water, VILLAGE.z]} material={riverMat}>
        <circleGeometry args={[VILLAGE.r * 1.25, 48]} />
      </mesh>
    </>
  );
}
