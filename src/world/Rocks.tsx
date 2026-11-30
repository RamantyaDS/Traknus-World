// The boulders and stones: photo-scanned rocks (Poly Haven, CC0, simplified to about a thousand triangles with their
// colour, normal and roughness maps), instanced per model in a 3 × 3 grid of chunks so the ones out of view are culled.
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MAP } from './map';
import { ROCK_MODELS, rocks } from './ground/scatter';

const chunkOf = (x: number, z: number) => Math.min(2, Math.floor((x - MAP.x0) / 1334)) + 3 * Math.min(2, Math.floor((z - MAP.z0) / 1334));

/** A model's geometry scaled to a metre across, its base at y 0, and its material. */
async function loadRock(name: string) {
  const g = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
  let mesh: THREE.Mesh | null = null;
  g.scene.traverse((o) => {
    if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
  });
  const m = mesh! as THREE.Mesh;
  m.updateWorldMatrix(true, false);
  const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  const size = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  geo.scale(1 / size, 1 / size, 1 / size);
  const mat = (m.material as THREE.MeshStandardMaterial).clone();
  // no metal: the world's sparse environment would turn it black
  mat.metalness = 0;
  mat.metalnessMap = null;
  // the scans come from dry red country: here they are weathered grey-brown, damp and a little darker
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
float rockLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(vec3(rockLum), diffuseColor.rgb, 0.3) * vec3(0.86, 0.85, 0.8);`,
    );
  };
  mat.customProgramCacheKey = () => 'scan-rock';
  return { geo, mat };
}

export function Rocks() {
  const [meshes, setMeshes] = useState<THREE.InstancedMesh[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all(ROCK_MODELS.map(loadRock))
      .then((models) => {
        if (!live) return;
        const all = rocks();
        const out: THREE.InstancedMesh[] = [];
        const m4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const e = new THREE.Euler();
        const v = new THREE.Vector3();
        const s = new THREE.Vector3();
        models.forEach((md, mi) => {
          for (let c = 0; c < 9; c++) {
            const list = all.filter((k) => k.model === mi && chunkOf(k.x, k.z) === c);
            if (!list.length) continue;
            const im = new THREE.InstancedMesh(md.geo, md.mat, list.length);
            list.forEach((k, i) => {
              // squash some a little, so the same rock never looks twice the same
              const flat = 0.75 + ((i * 37) % 10) / 20;
              im.setMatrixAt(i, m4.compose(v.set(k.x, k.y, k.z), q.setFromEuler(e.set(k.tilt * 0.4, k.yaw, k.tilt)), s.set(k.s, k.s * flat, k.s)));
            });
            im.instanceMatrix.needsUpdate = true;
            im.computeBoundingSphere();
            im.castShadow = true;
            im.receiveShadow = true;
            out.push(im);
          }
        });
        setMeshes(out);
      })
      .catch(() => {
        // no rocks rather than a broken world
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}
