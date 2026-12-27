// World data: loads the baked maps and answers "how high is the ground here?" for
// physics, scatter and shaders. JS and GLSL versions of the height function match.
import * as THREE from 'three';
import trackData from './track.json';

export const N = 1024, CELL = 1.5, HALF = 768;
export const SUN = new THREE.Vector3(0.73086, 0.39073, 0.55962).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.845, 0.665);

export const H = new Float32Array(N * N);
export const SED = new Float32Array(N * N);
export let maps: Uint8ClampedArray; // 1024² copy of the baked light map: R sun, G sky, B curvature

export function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- tiling noise shared with the GPU (256², two channels)
const NN = 256;
const noiseA = new Float32Array(NN * NN * 2);
{
  const r = rng(11);
  const layer = (period: number, amp: number, ch: number) => {
    const g = new Float32Array(period * period).map(() => r());
    for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
      const x = (i / NN) * period, y = (j / NN) * period; const a = Math.floor(x), b = Math.floor(y); let u = x - a, v = y - b; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const q = (p: number, s: number) => g[((s % period) * period) + (p % period)];
      noiseA[(j * NN + i) * 2 + ch] += amp * lerp(lerp(q(a, b), q(a + 1, b), u), lerp(q(a, b + 1), q(a + 1, b + 1), u), v);
    }
  };
  for (let c = 0; c < 2; c++) { layer(8, .5, c); layer(16, .25, c); layer(32, .13, c); layer(64, .08, c); layer(128, .04, c); }
}
export function noise(x: number, y: number, ch = 0) { // x,y in tiles of 1.0
  x = (x - Math.floor(x)) * NN - .5; y = (y - Math.floor(y)) * NN - .5;
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b;
  const i0 = a & 255, i1 = (a + 1) & 255, j0 = (b & 255) * NN, j1 = ((b + 1) & 255) * NN;
  return (noiseA[(j0 + i0) * 2 + ch] * (1 - u) + noiseA[(j0 + i1) * 2 + ch] * u) * (1 - v) + (noiseA[(j1 + i0) * 2 + ch] * (1 - u) + noiseA[(j1 + i1) * 2 + ch] * u) * v;
}

// ---------- track
export interface TP { x: number; z: number; y: number; bank: number; k: number; w: number; tx: number; tz: number; }
export const TLEN = (trackData as any).len as number, TSTEP = (trackData as any).step as number;
export const track: TP[] = [];
{
  const p = (trackData as any).p as number[];
  for (let i = 0; i < p.length; i += 6) track.push({ x: p[i], z: p[i + 1], y: p[i + 2], bank: p[i + 3], k: p[i + 4], w: p[i + 5], tx: 0, tz: 0 });
  const n = track.length;
  track.forEach((t, i) => { const a = track[(i + n - 1) % n], b = track[(i + 1) % n]; const l = Math.hypot(b.x - a.x, b.z - a.z); t.tx = (b.x - a.x) / l; t.tz = (b.z - a.z) / l; });
}
export const TN = track.length;

// lateral position on the track, 1024² field; 99 = far away. +lat is to the right-hand side of travel
export const LAT = new Float32Array(N * N).fill(99);
export const WID = new Float32Array(N * N).fill(6);
function buildLat() {
  const best = new Float32Array(N * N).fill(1e9), R = 18;
  for (let q = 0; q < TN; q++) {
    const a = track[q], b = track[(q + 1) % TN], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez, L = Math.sqrt(L2);
    const ci = Math.round(a.x / CELL + N / 2), cj = Math.round(a.z / CELL + N / 2);
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      const px = (i - N / 2) * CELL - a.x, pz = (j - N / 2) * CELL - a.z, t = clamp((px * ex + pz * ez) / L2, 0, 1), d = Math.hypot(px - ex * t, pz - ez * t), k = j * N + i;
      if (d < best[k]) { best[k] = d; const s = ex * pz - ez * px; LAT[k] = d * (s >= 0 ? 1 : -1); WID[k] = a.w; }
    }
  }
}
function bil(a: Float32Array, x: number, z: number) {
  const fx = clamp(x / CELL + N / 2, 0, N - 1.001), fz = clamp(z / CELL + N / 2, 0, N - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * N + i;
  return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + N] * (1 - u) + a[k + N + 1] * u) * v;
}
export const latAt = (x: number, z: number) => bil(LAT, x, z);
export const widAt = (x: number, z: number) => bil(WID, x, z);
export const sedAt = (x: number, z: number) => bil(SED, x, z);

const cr = (a: number, b: number, c: number, d: number, t: number) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
export function baseHeight(x: number, z: number) { // Catmull-Rom over the baked grid
  const fx = clamp(x / CELL + N / 2, 1, N - 3.001), fz = clamp(z / CELL + N / 2, 1, N - 3.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  let k = (j - 1) * N + i - 1; const r0 = cr(H[k], H[k + 1], H[k + 2], H[k + 3], u); k += N;
  const r1 = cr(H[k], H[k + 1], H[k + 2], H[k + 3], u); k += N; const r2 = cr(H[k], H[k + 1], H[k + 2], H[k + 3], u); k += N;
  return cr(r0, r1, r2, cr(H[k], H[k + 1], H[k + 2], H[k + 3], u), v);
}
const g = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
export function micro(x: number, z: number) { // ruts, pebbly bumps and soft lumps, in metres
  const l = latAt(x, z), w = widAt(x, z), on = 1 - smooth(w - .5, w + 2.5, Math.abs(l));
  const wob = (noise(x / 190, z / 190, 1) - .5) * 9;
  let r = 0; const a = l - wob;
  r -= .085 * (g(a - .95, .30) + g(a + .95, .30)); r += .035 * (g(a - 1.45, .28) + g(a + 1.45, .28) + g(a, .42));
  const b = l + wob * .7 + 2.6; r -= .055 * (g(b - .95, .34) + g(b + .95, .34));
  const n1 = noise(x / 23, z / 23) - .5, n2 = noise(x / 71, z / 71, 1) - .5;
  return r * on + n1 * lerp(.27, .055, on) + n2 * lerp(.8, .10, on);
}
export const height = (x: number, z: number) => baseHeight(x, z) + micro(x, z);
// rain puddles: water stands wherever the ruts dip below a local level, only on flat ground
const GRAD = new Float32Array(N * N * 2);
export function water(x: number, z: number) { // depth of water in metres, 0 when dry
  const l = Math.abs(latAt(x, z)), w = widAt(x, z); if (l > w + 4) return 0; const zn = smooth(PUD0, PUD1, noise(x / 143, z / 143)); if (zn < .02) return 0;
  const i = clamp(Math.round(x / CELL + N / 2), 0, N - 1), j = clamp(Math.round(z / CELL + N / 2), 0, N - 1), k = (j * N + i) * 2, q = zn * (1 - smooth(.035, .075, Math.hypot(GRAD[k], GRAD[k + 1]))) * (1 - smooth(w + 1, w + 4, l)); if (q < .02) return 0;
  return Math.max(0, lerp(-.15, -.022, q) - micro(x, z));
}
export const PUD0 = .53, PUD1 = .62;
export function normalAt(x: number, z: number, out: THREE.Vector3, e = .35) {
  return out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
}
export const sunAt = (x: number, z: number) => { const i = clamp(Math.round(x / CELL + N / 2), 0, N - 1), j = clamp(Math.round(z / CELL + N / 2), 0, N - 1); return maps[(j * N + i) * 4] / 255; };

// nearest track index, searched locally from a hint
export function nearest(x: number, z: number, hint = -1) {
  let bi = 0, bd = 1e12; const n = hint < 0 ? TN : 90, s = hint < 0 ? 0 : hint - 30;
  for (let q = 0; q < n; q += hint < 0 ? 4 : 1) { const i = (s + q + TN) % TN, d = (track[i].x - x) ** 2 + (track[i].z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  return hint < 0 ? nearest(x, z, bi) : bi;
}

// ---------- GLSL shared by every material
export const U: Record<string, THREE.IUniform> = {
  uHeight: { value: null }, uMaps: { value: null }, uNoise: { value: null }, uLat: { value: null }, uGrad: { value: null },
  uSun: { value: SUN }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: 1 }, uCars: { value: Array.from({ length: 6 }, () => new THREE.Vector4(1e6, 0, 0, 1)) }, uCarY: { value: new Float32Array(6) },
  uFr: { value: 0 }, uLod: { value: 1 }, uHs: { value: new THREE.Vector2(1, 1) }, uCube: { value: null }, uHist: { value: null }, uPrevVP: { value: new THREE.Matrix4() }, uBlk: { value: null }, uBlkM: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, uCasc: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  uFire: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uFireC: { value: [new THREE.Color(), new THREE.Color()] }
};
export const GLSL_COMMON = /* glsl */`
uniform sampler2D uMaps; uniform sampler2D uNoise; uniform vec3 uSun; uniform float uTime; uniform vec3 uCam; uniform float uFr;
// slow cloud shadows drifting over the canyon
float cloud(vec2 p){ return 1. - .62 * smoothstep(.50, .66, textureLod(uNoise, p / 1150. + uTime * vec2(.0011, .0004), 2.).g * .7 + textureLod(uNoise, p / 420. - uTime * vec2(.0009, .0), 1.).r * .3); }
vec2 mapUv(vec2 p){ return (p + 768.) / 1536.; }
vec3 bakedLight(vec3 p){ vec2 a = abs(p.xz); if (max(a.x, a.y) > 764.) return vec3(1., 1., .5); vec3 m = texture2D(uMaps, mapUv(p.xz)).rgb; m.r *= cloud(p.xz); return m; }
vec3 applyFog(vec3 c, vec3 wp){
  vec3 d = wp - cameraPosition; float L = length(d); vec3 r = d / max(L, 1e-3);
  float hf = .010, k = r.y * hf; float f = .00052 * exp(-hf * max(cameraPosition.y, 0.)) * (abs(k) < 1e-5 ? L : (1. - exp(-L * k)) / k);
  float s = max(dot(r, uSun), 0.);
  vec3 fc = mix(vec3(.50, .55, .60), vec3(.78, .70, .60), .35 + .3 * s) + vec3(1.0, .74, .46) * (.35 * pow(s, 5.) + .55 * pow(s, 40.));
  vec3 ext = exp(-f * vec3(.85, 1., 1.2));
  return c * ext + fc * (1. - ext);
}`;

const sunHook = 'getSunLightInfo( sunLight, directLight );';
export const SHADE = { taps: 16, blk: 5 };
// Contact-hardening sun shadows. A blocker search measures how far the caster is along the sun direction, so a shadow is
// crisp where a tyre touches the sand and melts away with distance. Each tap also follows the slope of the receiving surface.
const SUN_SOFT = () => /* glsl */`
uniform sampler2D uBlk; uniform mat4 uBlkM[2]; uniform vec4 uCasc[2];
float sunSoft(sampler2DShadow sm, vec2 size, float bias, vec4 c, vec4 wp, vec3 N, int i){
  c.xyz /= c.w; c.z += bias; vec2 lo = vec2(float(i) * .5, 0.) + 3. / size, hi = vec2(float(i) * .5 + .5, 1.) - 3. / size; if (c.x < lo.x || c.x > hi.x || c.y < lo.y || c.y > hi.y || c.z > 1.) return 1.;
  mat4 M = uBlkM[i]; vec4 k = uCasc[i]; vec4 b = M * wp; vec2 perM = k.yz; float phi = interleavedGradientNoise(gl_FragCoord.xy + 5.588238 * uFr) * PI2;
  float s = 0., n = 0.; for (int j = 0; j < ${SHADE.blk}; j++) { float d = texture2D(uBlk, clamp(b.xy + vogelDiskSample(j, ${SHADE.blk}, phi) * .62 * perM, lo, hi)).r; float g = (b.z - d) * k.x; if (g > .05) { s += g; n += 1.; } }
  if (n < .5) return 1.; float pen = clamp(s / n * .030, .018, .60);
  vec3 X = normalize(vec3(M[0][0], M[1][0], M[2][0])), Y = normalize(vec3(M[0][1], M[1][1], M[2][1])); vec2 sl = clamp(vec2(dot(N, X), dot(N, Y)) / max(dot(N, uSun), .22), -2.5, 2.5);
  float r = 0.; for (int j = 0; j < ${SHADE.taps}; j++) { vec2 o = vogelDiskSample(j, ${SHADE.taps}, phi) * pen; r += texture(sm, vec3(clamp(c.xy + o * perM, lo, hi), c.z + min(dot(o, sl), 0.) / k.x - pen * .10 / k.x)); }
  return smoothstep(0., 1., r / ${SHADE.taps.toFixed(1)});
}`;
const shadowChunk = () => THREE.ShaderChunk.shadowmap_pars_fragment.replace(/#if NUM_SUN_LIGHT_SHADOWS > 0\s+float getSunShadow\(/, m => `#if NUM_SUN_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )\n${SUN_SOFT()}\n#endif\n${m}`)
  .replace(/float cascadeShadow = getShadow\([\s\S]*?\);/, 'float cascadeShadow = sunSoft( shadowMap, sunLightShadow.shadowMapSize, sunLightShadow.shadowBias, sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition, shadowWorldPosition, normalize( vSunShadowWorldNormal ), i );');
const FIRE = /* glsl */`uniform vec4 uFire[2]; uniform vec3 uFireC[2];
vec3 fireLight(vec3 n){ vec3 r = vec3(0.); for (int i = 0; i < 2; i++) { if (uFire[i].w <= 0.) continue; vec3 L = uFire[i].xyz - vWP; float d2 = dot(L, L); if (d2 > 170.) continue; vec3 l = (viewMatrix * vec4(L, 0.)).xyz / sqrt(d2); float w = 1. - d2 / 170.; r += uFireC[i] * uFire[i].w * w * w / (d2 + .35) * clamp(dot(n, l) * .75 + .25, 0., 1.); } return r; }`;
const REFL_PARS = /* glsl */`uniform samplerCube uCube;
vec3 localRefl(vec3 V, vec3 n, float r){ vec3 R = reflect(-V, n); R = normalize(mix(R, n, r * r * r * r)); R = (vec4(R, 0.) * viewMatrix).xyz; float lod = r * 6.5; vec3 c = textureLod(uCube, R, lod).rgb; return min(c, vec3(9.)) * mix(1., .55, smoothstep(.0, -.6, R.y)); }`;
const REFL = /* glsl */`
#if defined( RE_IndirectDiffuse )
  iblIrradiance += getIBLIrradiance( geometryNormal );
#endif
#if defined( RE_IndirectSpecular )
  radiance += mix( localRefl( geometryViewDir, geometryNormal, material.roughness ), getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ), smoothstep( .45, .8, material.roughness ) );
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += localRefl( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif`;
export interface PatchOpts { vert?: string; vertPars?: string; normalVert?: string; frag?: string; fragPars?: string; light?: string; ao?: string; key?: string; uniforms?: Record<string, THREE.IUniform>; tier?: number; replaceMap?: string; normalFrag?: string; refl?: boolean; }
/** Adds baked terrain shadow, sky occlusion and aerial haze to a standard material, plus optional hooks. */
export function patch<T extends THREE.Material>(m: T, o: PatchOpts = {}): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms || {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform vec3 uCam; uniform float uTime; uniform sampler2D uNoise;\n${o.vertPars || ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.normalVert || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert || ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          q = instanceMatrix * q;
        #endif
        vWP = (modelMatrix * q).xyz; }`);
    let lf = THREE.ShaderChunk.lights_fragment_begin.replace(sunHook, `${sunHook}\n directLight.color *= bakedL.r; ${o.light || ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${GLSL_COMMON}\n${FIRE}\n${o.refl ? REFL_PARS : ''}\n${o.fragPars || ''}`)
      .replace('#include <shadowmap_pars_fragment>', shadowChunk()).replace('#include <lights_fragment_maps>', o.refl ? REFL : '#include <lights_fragment_maps>')
      .replace('#include <map_fragment>', `${o.replaceMap ?? '#include <map_fragment>'}\n vec3 bakedL = bakedLight(vWP);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normalFrag || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.frag || ''}`)
      .replace('#include <lights_fragment_begin>', lf + '\n reflectedLight.directDiffuse += fireLight(geometryNormal) * diffuseColor.rgb * (1. - metalnessFactor * .5);')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n { float a = bakedL.g; ${o.ao || ''} reflectedLight.indirectDiffuse *= a; reflectedLight.indirectSpecular *= a; }`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vWP);');
  };
  const key = (o.key || 'base') + SHADE.taps; m.customProgramCacheKey = () => key;
  return m;
}

// ---------- loading
const url = (f: string) => new URL(`a/${f}`, document.baseURI).href;
export async function loadImage(f: string): Promise<HTMLImageElement> {
  const im = new Image(); im.decoding = 'async'; im.src = url(f); await im.decode(); return im;
}
export const assetUrl = url;
export function pixels(im: HTMLImageElement, w = im.width, h = im.height) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!; x.drawImage(im, 0, 0, w, h); return x.getImageData(0, 0, w, h).data;
}
export const FAR = new Float32Array(512 * 512), FARSH = new Float32Array(512 * 512);
export let sky: THREE.Texture, envSource: THREE.DataTexture;

export async function loadWorld(tick: () => void) {
  const [hi, fi, mi, si] = await Promise.all(['height.png', 'far.png', 'maps.jpg', 'sky.jpg'].map(async f => { const i = await loadImage(f); tick(); return i; }));
  let d = pixels(hi); for (let i = 0; i < N * N; i++) { H[i] = ((d[i * 4] << 8) | d[i * 4 + 1]) / 65535 * 200 - 20; SED[i] = d[i * 4 + 2] / 255; }
  d = pixels(fi); for (let i = 0; i < 512 * 512; i++) { FAR[i] = ((d[i * 4] << 8) | d[i * 4 + 1]) / 65535 * 200 - 20; FARSH[i] = d[i * 4 + 2] / 248; }
  maps = pixels(mi, N, N);
  buildLat();
  const tex = (data: any, w: number, h: number, f: THREE.PixelFormat, t: THREE.TextureDataType, lin: boolean, wrap = false) => {
    const x = new THREE.DataTexture(data, w, h, f, t); x.magFilter = lin ? THREE.LinearFilter : THREE.NearestFilter; x.minFilter = lin ? THREE.LinearFilter : THREE.NearestFilter; x.wrapS = x.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; x.needsUpdate = true; return x;
  };
  U.uHeight.value = tex(H, N, N, THREE.RedFormat, THREE.FloatType, false);
  const hf = (a: Float32Array) => { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = THREE.DataUtils.toHalfFloat(a[i]); return o; };
  const nt = tex(hf(noiseA), NN, NN, THREE.RGFormat, THREE.HalfFloatType, true, true); nt.minFilter = THREE.LinearMipmapLinearFilter; nt.generateMipmaps = true; U.uNoise.value = nt;
  const lw = new Float32Array(N * N * 2); for (let i = 0; i < N * N; i++) { lw[i * 2] = LAT[i]; lw[i * 2 + 1] = WID[i]; }
  U.uLat.value = tex(hf(lw), N, N, THREE.RGFormat, THREE.HalfFloatType, true);
  const gr = GRAD; for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; gr[k * 2] = (H[k + 1] - H[k - 1]) / (2 * CELL); gr[k * 2 + 1] = (H[k + N] - H[k - N]) / (2 * CELL); }
  const gt = tex(hf(gr), N, N, THREE.RGFormat, THREE.HalfFloatType, true); gt.minFilter = THREE.LinearMipmapLinearFilter; gt.generateMipmaps = true; U.uGrad.value = gt;
  const mt = new THREE.Texture(mi); mt.flipY = false; mt.generateMipmaps = true; mt.anisotropy = 4; mt.needsUpdate = true; U.uMaps.value = mt;
  sky = new THREE.Texture(si); sky.flipY = false; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.wrapS = THREE.RepeatWrapping; sky.needsUpdate = true;
  // small HDR environment: photographed sky above, sunlit desert below with a mesa skyline
  const EW = 512, EH = 256, sp = pixels(si, EW, EH / 2), e = new Float32Array(EW * EH * 4);
  const dec = (v: number) => { const x = Math.pow(v / 255, 2.2); return x / Math.max(1 - x, .02); };
  for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
    const o = ((EH - 1 - j) * EW + i) * 4, el = (.5 - (j + .5) / EH) * 180, sk = 3 + 9 * noise(i / EW, .13) * (noise(i / EW * 3, .7, 1) > .45 ? 1 : .35);
    if (el > sk) { const q = (j * EW + i) * 4; e[o] = dec(sp[q]); e[o + 1] = dec(sp[q + 1]); e[o + 2] = dec(sp[q + 2]); }
    else { const m = noise(i / 60, j / 60); const s = el > 0 ? .55 : .62 + .5 * smooth(0, -50, el); e[o] = (.92 + .4 * m) * s; e[o + 1] = (.56 + .28 * m) * s; e[o + 2] = (.33 + .18 * m) * s; }
    e[o + 3] = 1;
  }
  envSource = new THREE.DataTexture(e, EW, EH, THREE.RGBAFormat, THREE.FloatType); envSource.mapping = THREE.EquirectangularReflectionMapping; envSource.magFilter = envSource.minFilter = THREE.LinearFilter; envSource.colorSpace = THREE.LinearSRGBColorSpace; envSource.needsUpdate = true;
}
