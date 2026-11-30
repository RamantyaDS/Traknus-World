// The ground's look: photo-scanned textures (Poly Haven, CC0), one layer per surface material in two texture arrays
// (colour; normal and roughness), blended per pixel from material weights carried by the vertices. Where two materials
// meet, the higher grains of each win (a height blend), so grass thins out into soil and gravel pokes through mud
// instead of a soft smear. Each layer is also sampled a second time at a larger scale against tiling. Used by the
// coarse ground, the worked tiles and the roads, which can also leave a gap for the mounted zone and for tiles.
import * as THREE from 'three';
import { MAP } from './map';
import { TCOLS, TILE, TROWS } from './ground/edits';
import { Mat } from './ground/base';

export const LAYERS = 8;
/** Metres per texture repeat, per material (the order of Mat). */
const SCALE = [2.6, 3.2, 3.0, 2.4, 4.5, 2.2, 3.4, 2.6];

/** Local rect of the mounted zone (render coordinates = the zone's own), where the world's ground is not drawn. */
export const hole = { value: new THREE.Vector4(1e7, 1e7, 1e7, 1e7) };

function placeholder(colors: [number, number, number][], srgb: boolean) {
  const data = new Uint8Array(4 * LAYERS);
  colors.forEach((c, i) => data.set([c[0], c[1], c[2], 255], i * 4));
  const t = new THREE.DataArrayTexture(data, 1, 1, LAYERS);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** The arrays, a flat colour per layer until the photos have loaded. */
export const groundTex = {
  albedo: { value: placeholder([[92, 120, 58], [150, 96, 62], [205, 188, 150], [88, 70, 50], [135, 130, 124], [160, 152, 138], [74, 75, 78], [140, 100, 66]], true) as THREE.Texture },
  nr: { value: placeholder(Array.from({ length: LAYERS }, () => [128, 128, 230] as [number, number, number]), false) as THREE.Texture },
};

/** Load a vertical strip of square layers into a texture array. */
function loadStrip(url: string, srgb: boolean): Promise<THREE.DataArrayTexture> {
  return new THREE.ImageLoader().loadAsync(url).then((img) => {
    const w = img.width;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = w * LAYERS;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const data = new Uint8Array(g.getImageData(0, 0, w, w * LAYERS).data.buffer);
    const t = new THREE.DataArrayTexture(data, w, w, LAYERS);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  });
}

let loading = false;
/** Fetch the photo textures (about 3 MB) once; the ground switches over when they are in. */
export function loadGroundTextures() {
  if (loading) return;
  loading = true;
  const base = import.meta.env.BASE_URL + 'tex/';
  loadStrip(base + 'ground_albedo.jpg', true).then((t) => (groundTex.albedo.value = t)).catch(() => {});
  loadStrip(base + 'ground_nr.jpg', false).then((t) => (groundTex.nr.value = t)).catch(() => {});
}

/** One-hot material weights for a vertex (two vec4 attributes). */
export function setWeights(w0: Float32Array, w1: Float32Array, i: number, m: Mat) {
  w0.fill(0, i * 4, i * 4 + 4);
  w1.fill(0, i * 4, i * 4 + 4);
  if (m < 4) w0[i * 4 + m] = 1;
  else w1[i * 4 + m - 4] = 1;
}

const OCC_MIN = new THREE.Vector2(MAP.x0, MAP.z0);
const OCC_SIZE = new THREE.Vector2(TCOLS * TILE, TROWS * TILE);

/**
 * A ground material. The geometry must be in world coordinates and carry `aW0`, `aW1` (material weights) and
 * `color` (a tint, 1 = the photo as it is). `hole`: leave the mounted zone's footprint to the zone. `tiles`: leave a
 * gap where a worked tile is drawn (except along a tile's edge to open ground, where the two overlap so no crack
 * shows; `occ` is the one-texel-per-tile map). `marks`: road paint from the ribbon's uv (edge lines, centre dashes).
 */
export function terrainMaterial(o: { hole?: boolean; tiles?: boolean; occ?: THREE.Texture; marks?: boolean; offset?: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  if (o.offset) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = o.offset;
    m.polygonOffsetUnits = o.offset * 2;
  }
  m.onBeforeCompile = (s) => {
    s.uniforms.uHole = hole;
    s.uniforms.uOcc = { value: o.occ ?? null };
    s.uniforms.uOccMin = { value: OCC_MIN };
    s.uniforms.uOccSize = { value: OCC_SIZE };
    s.uniforms.uAlb = groundTex.albedo;
    s.uniforms.uNR = groundTex.nr;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aW0; attribute vec4 aW1;
varying vec4 vW0; varying vec4 vW1; varying vec2 vWorld; varying vec2 vWxz; varying vec3 vNW; varying vec2 vRUv;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vW0 = aW0; vW1 = aW1; vWorld = position.xz; vNW = normal; vRUv = uv;
vWxz = (modelMatrix * vec4(transformed, 1.0)).xz;`,
      );
    let main = 'void main() {\n';
    if (o.hole) main += 'if (vWxz.x > uHole.x && vWxz.x < uHole.z && vWxz.y > uHole.y && vWxz.y < uHole.w) discard;\n';
    if (o.tiles)
      main += `#define OCC(o) texture2D(uOcc, (vWorld + o - uOccMin) / uOccSize).r
if (OCC(vec2(0.0)) > 0.5 && OCC(vec2(0.6, 0.0)) > 0.5 && OCC(vec2(-0.6, 0.0)) > 0.5 && OCC(vec2(0.0, 0.6)) > 0.5 && OCC(vec2(0.0, -0.6)) > 0.5) discard;
`;
    main += `
// ---- the ground's surface: the two strongest materials here, blended ----
float wt[8];
wt[0] = vW0.x; wt[1] = vW0.y; wt[2] = vW0.z; wt[3] = vW0.w; wt[4] = vW1.x; wt[5] = vW1.y; wt[6] = vW1.z; wt[7] = vW1.w;
int i1 = 0; int i2 = 0; float w1 = -1.0; float w2 = -1.0;
for (int i = 0; i < 8; i++) {
  if (wt[i] > w1) { w2 = w1; i2 = i1; w1 = wt[i]; i1 = i; }
  else if (wt[i] > w2) { w2 = wt[i]; i2 = i; }
}
// near: the full look (two scales against the repeat, the normal map); far: one sample, flat
float near = 1.0 - smoothstep(90.0, 160.0, length(vViewPosition));
// blotchy noise from the rubble photo's strong light and shade: varies the large sampling and wobbles the borders
// between materials so they never follow the 8 m grid
float n1 = dot(texture(uAlb, vec3(vWorld / 9.0, 4.0)).rgb, vec3(0.333));
float n2 = dot(texture(uAlb, vec3(vWorld / 23.0 + 0.31, 4.0)).rgb, vec3(0.333));
vec3 gAlb; vec3 gN; float gR;
{
  float l1 = float(i1);
  vec2 uv = vWorld / layerScale(i1);
  vec4 a = sampleAlb(uv, l1, near, n2);
  vec4 nn = near > 0.0 ? texture(uNR, vec3(uv, l1)) : vec4(0.5, 0.5, 0.8, 1.0);
  gAlb = a.rgb; gN = vec3(nn.rg * 2.0 - 1.0, 0.0); gR = nn.b;
  if (w2 > 0.01) {
    float l2 = float(i2);
    vec2 uvb = vWorld / layerScale(i2);
    vec4 b = sampleAlb(uvb, l2, near, n2);
    vec4 nb = near > 0.0 ? texture(uNR, vec3(uvb, l2)) : vec4(0.5, 0.5, 0.8, 1.0);
    // the brighter (higher) grains win where two materials meet, the border wobbles
    // (each material its own wobble, whichever of the two is stronger)
    float h1 = w1 + dot(a.rgb, vec3(0.333)) * 0.4 + wobble(i1, n1, n2) * (1.0 - w1 * w1);
    float h2 = w2 + dot(b.rgb, vec3(0.333)) * 0.4 + wobble(i2, n1, n2) * (1.0 - w2 * w2);
    float top = max(h1, h2);
    float k1 = max(h1 - (top - 0.18), 0.0);
    float k2 = max(h2 - (top - 0.18), 0.0);
    float kw = k1 + k2;
    gAlb = (gAlb * k1 + b.rgb * k2) / kw;
    gN = (gN * k1 + vec3(nb.rg * 2.0 - 1.0, 0.0) * k2) / kw;
    gR = (gR * k1 + nb.b * k2) / kw;
  }
  gN *= near;
  // large patches of lighter and darker ground (wetter, drier), so a wide field never looks printed
  float macro = dot(texture(uAlb, vec3(vWorld / 160.0 + 0.5, 4.0)).rgb, vec3(0.333));
  gAlb *= 0.8 + 0.45 * smoothstep(0.15, 0.75, macro) + 0.12 * (n2 - 0.4);
}
`;
    if (o.marks)
      main += `
// road paint: white edge lines, a dashed yellow centre line
float paint = 0.0; vec3 pc = vec3(0.9, 0.89, 0.84);
if (vRUv.x < 0.055 || vRUv.x > 0.945) paint = 1.0;
if (abs(vRUv.x - 0.5) < 0.018 && fract(vRUv.y * 0.83) < 0.3) { paint = 1.0; pc = vec3(0.86, 0.68, 0.12); }
paint *= 0.85 * smoothstep(0.25, 0.6, dot(gAlb, vec3(0.333)) + 0.35);
gAlb = mix(gAlb, pc, paint); gR = mix(gR, 0.65, paint);
`;
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uAlb; uniform sampler2DArray uNR;
uniform vec4 uHole; uniform sampler2D uOcc; uniform vec2 uOccMin; uniform vec2 uOccSize;
varying vec4 vW0; varying vec4 vW1; varying vec2 vWorld; varying vec2 vWxz; varying vec3 vNW; varying vec2 vRUv;
float wobble(int i, float n1, float n2) {
  int k = i - (i / 3) * 3;
  float w = k == 0 ? n1 * 0.6 + n2 * 0.4 : k == 1 ? n2 * 0.7 + (1.0 - n1) * 0.3 : (1.0 - n2) * 0.6 + n1 * 0.4;
  return (w - 0.42) * 1.6;
}
// a layer's colour: near, its own scale mixed with a larger, turned sampling (against the repeat); far, only the
// larger one (the repeat would show from afar)
vec4 sampleAlb(vec2 uv, float l, float near, float n2) {
  vec4 big = texture(uAlb, vec3(mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.14, l));
  if (near <= 0.0) return big;
  return mix(big, mix(texture(uAlb, vec3(uv, l)), big, 0.2 + 0.35 * n2), near);
}
float layerScale(int i) {
  ${SCALE.map((v, i) => `if (i == ${i}) return ${v.toFixed(2)};`).join(' ')}
  return 3.0;
}`,
      )
      .replace('void main() {', main)
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= gAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.25, 1.0);')
      .replace(
        '#include <normal_fragment_maps>',
        `{
  // the texture's tangent space lies along the world's x and z (uv = world xz)
  vec3 N = normalize(vNW);
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
  vec3 B = normalize(cross(N, T));
  vec2 d = gN.xy * vec2(1.0, -1.0) * 1.15;
  vec3 nW = normalize(N * sqrt(max(0.0, 1.0 - dot(d, d))) + T * d.x + B * d.y);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`,
      );
  };
  m.customProgramCacheKey = () => `terrain-${o.hole ? 1 : 0}${o.tiles ? 1 : 0}${o.marks ? 1 : 0}`;
  return m;
}
