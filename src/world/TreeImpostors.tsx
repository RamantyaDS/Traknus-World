// The trees: a photo-scanned tropical tree (Poly Haven island_tree_02, CC0, 1.7 million triangles) baked into an
// impostor atlas: sixteen views around it, colour and surface direction. Each tree in the world is one card that
// stands upright, turns to face the camera, and shows the two views nearest to where the camera stands, blended;
// lit by the sun and sky through the baked normals. A soft shade lies on the ground under each.
import { useMemo } from 'react';
import * as THREE from 'three';

/** The baked tree: frame span (metres of the model per frame side), the model's height. */
const BAKE = { span: 5.3176, height: 3.4066, frames: 16, cols: 4 };
/** Our trees are this many times the scanned one (it is a small tree, 3.4 m): about 10 m tall at size 1. */
export const TREE_K = 2.9;

export interface TreeInst {
  x: number;
  z: number;
  h: number;
  s: number;
  r: number;
}

let tex: { alb: THREE.Texture; nrm: THREE.Texture } | null = null;
function textures() {
  if (tex) return tex;
  const load = (n: string, srgb: boolean) => {
    const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/${n}`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };
  tex = { alb: load('tree02_albedo.webp', true), nrm: load('tree02_normal.webp', false) };
  return tex;
}

/** The card's vertex: upright at the tree's foot, turned to the camera (for the shadow pass, the light's camera). */
const BILLBOARD = `// the card: upright at the tree's foot, turned to the camera
vec3 foot = instanceMatrix[3].xyz;
float size = length(instanceMatrix[0].xyz);
float yaw = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
vec3 camL = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vec2 toCam = camL.xz - foot.xz;
toCam = length(toCam) > 0.001 ? normalize(toCam) : vec2(0.0, 1.0);
vec3 right = vec3(toCam.y, 0.0, -toCam.x);
vec3 transformed = foot + right * position.x * size + vec3(0.0, position.y * size, 0.0);
// which views: the camera's direction around the tree, in the tree's own turn
float az = atan(toCam.x, toCam.y) - yaw;
float f = fract(az / 6.28318530718) * ${BAKE.frames.toFixed(1)};
float k0 = floor(f);
float k1 = mod(k0 + 1.0, ${BAKE.frames.toFixed(1)});
vT = f - k0;
vec2 cell = vec2(position.x + 0.5, position.y) / ${BAKE.cols.toFixed(1)};
float rows = ${(BAKE.frames / BAKE.cols).toFixed(1)};
vUv0 = vec2(mod(k0, ${BAKE.cols.toFixed(1)}), rows - 1.0 - floor(k0 / ${BAKE.cols.toFixed(1)})) / ${BAKE.cols.toFixed(1)} + cell;
vUv1 = vec2(mod(k1, ${BAKE.cols.toFixed(1)}), rows - 1.0 - floor(k1 / ${BAKE.cols.toFixed(1)})) / ${BAKE.cols.toFixed(1)} + cell;`;

let material: THREE.MeshLambertMaterial | null = null;
function impostorMaterial() {
  if (material) return material;
  const t = textures();
  const m = new THREE.MeshLambertMaterial({ alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uAlb = { value: t.alb };
    s.uniforms.uNrm = { value: t.nrm };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vUv0; varying vec2 vUv1; varying float vT;')
      .replace(
        '#include <begin_vertex>',
        BILLBOARD,
      )
      .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;')
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAlb; uniform sampler2D uNrm; varying vec2 vUv0; varying vec2 vUv1; varying float vT;')
      // the tree's own green (the instance colour) on the leaves only, not on the bark
      .replace(
        '#include <map_fragment>',
        'vec4 imp = mix(texture2D(uAlb, vUv0), texture2D(uAlb, vUv1), vT);\nfloat leaf = smoothstep(0.0, 0.06, imp.g - max(imp.r, imp.b) * 0.92);\ndiffuseColor *= vec4(imp.rgb * 1.12 * mix(vec3(1.0), vColor, leaf), imp.a);',
      )
      .replace('#include <color_fragment>', '')
      // light through the leaves and from the sky
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.14;')
      .replace(
        '#include <normal_fragment_maps>',
        // the baked normals are in the bake camera's view space: close to ours, the card faces the camera
        `vec3 bn = normalize(mix(texture2D(uNrm, vUv0).xyz, texture2D(uNrm, vUv1).xyz, vT) * 2.0 - 1.0);
// a crown is lit from the whole sky: lean the baked normals up and towards the viewer, so the side away from the sun
// is shaded, not black
vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
normal = normalize(bn * 0.55 + upV * 0.5 + vec3(0.0, 0.0, 0.25));`,
      );
  };
  m.customProgramCacheKey = () => 'tree-impostor';
  material = m;
  return m;
}

let depthMat: THREE.MeshDepthMaterial | null = null;
/**
 * The cards' shadow: the same card, drawn from the sun's camera, turns to the sun and shows the view of the tree from
 * there, so each tree throws the shadow of its own crown and trunk.
 */
function impostorDepth() {
  if (depthMat) return depthMat;
  const t = textures();
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uAlb = { value: t.alb };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
varying vec2 vUv0; varying vec2 vUv1; varying float vT;`)
      .replace('#include <begin_vertex>', BILLBOARD)
      .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
gl_Position = projectionMatrix * mvPosition;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uAlb; varying vec2 vUv0; varying vec2 vUv1; varying float vT;`)
      .replace('void main() {', `void main() {
if (mix(texture2D(uAlb, vUv0).a, texture2D(uAlb, vUv1).a, vT) < 0.5) discard;`);
  };
  m.customProgramCacheKey = () => 'tree-impostor-depth';
  depthMat = m;
  return m;
}

const plane = (() => {
  const g = new THREE.PlaneGeometry(1, 1);
  g.translate(0, 0.5, 0);
  return g;
})();

/** One instanced card mesh for a list of trees. */
export function useTreeCards(list: TreeInst[]) {
  return useMemo(() => {
    const mat = impostorMaterial();
    const mesh = new THREE.InstancedMesh(plane, mat, Math.max(1, list.length));
    mesh.count = list.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    list.forEach((t, i) => {
      const size = BAKE.span * TREE_K * t.s;
      mesh.setMatrixAt(i, m.compose(v.set(t.x, t.h - 0.05, t.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.r), sc.set(size, size, size)));
      // each tree its own green: the scan is a little olive, pulled towards a fresh tropical green
      c.setRGB(0.74 + 0.08 * Math.sin(t.r * 3), 1.08 + 0.1 * Math.cos(t.r * 5), 0.62 + 0.08 * Math.sin(t.r * 7));
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // cards stand up to the tree's height: the bounding sphere must cover them
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += BAKE.span * TREE_K * 1.6;
    mesh.customDepthMaterial = impostorDepth();
    mesh.castShadow = true;
    // a card in its own shadow would show dark wedges: the crown is shaded by its baked normals instead
    mesh.receiveShadow = false;
    return mesh;
  }, [list]);
}
