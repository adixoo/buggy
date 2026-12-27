// Terrain: quadtree LOD (CDLOD) with geomorphing, five photoscanned layers, procedural
// strata and tyre ruts. Plus the distant canyon ring and the sky dome.
import * as THREE from 'three';
import { U, patch, GLSL_COMMON, sky, FAR, FARSH, SUN, loadImage, pixels, noise } from './world';

const LAYERS = ['sand', 'scrub', 'gravel', 'stone', 'rock'];
const K = 2.5, LEAF = 12, LEVELS = 8;

export async function loadLayers(size: number, aniso: number, tick: () => void) {
  const n = LAYERS.length, alb = new Uint8Array(size * size * 4 * n), nrm = new Uint8Array(size * size * 4 * n);
  await Promise.all(LAYERS.map(async (l, k) => {
    const [c, m, h] = await Promise.all(['c', 'n', 'h'].map(s => loadImage(`${l}_${s}.jpg`)));
    const C = pixels(c, size, size), M = pixels(m, size, size), Hh = pixels(h, size, size); let o = k * size * size * 4;
    for (let i = 0; i < size * size * 4; i += 4, o += 4) { alb[o] = C[i]; alb[o + 1] = C[i + 1]; alb[o + 2] = C[i + 2]; alb[o + 3] = Hh[i]; nrm[o] = M[i]; nrm[o + 1] = M[i + 1]; nrm[o + 2] = M[i + 2]; nrm[o + 3] = 255; }
    tick();
  }));
  const mk = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataArrayTexture(d, size, size, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t; };
  U.uAlb = { value: mk(alb, true) }; U.uNrm = { value: mk(nrm, false) };
}

const PUD = /* glsl */`
float pudZone(vec2 p, vec2 lw, vec2 g){ return smoothstep(.53, .62, textureLod(uNoise, p / 143., 0.).r) * (1. - smoothstep(.035, .075, length(g))) * (1. - smoothstep(lw.y + 1., lw.y + 4., abs(lw.x))); }
float pudLevel(float z){ return mix(-.15, -.022, z); }`;
export const GLSL_GROUND = /* glsl */`
uniform highp sampler2D uHeight; uniform sampler2D uLat; uniform sampler2D uGrad;
float hAt(ivec2 p){ return texelFetch(uHeight, clamp(p, ivec2(0), ivec2(1023)), 0).r; }
float hBil(vec2 p){ vec2 f = p / 1.5 + 512.; ivec2 i = ivec2(floor(f)); f -= vec2(i); return mix(mix(hAt(i), hAt(i + ivec2(1,0)), f.x), mix(hAt(i + ivec2(0,1)), hAt(i + ivec2(1,1)), f.x), f.y); }
float cr4(vec4 v, float t){ return v.y + .5 * t * (v.z - v.x + t * (2. * v.x - 5. * v.y + 4. * v.z - v.w + t * (3. * (v.y - v.z) + v.w - v.x))); }
float hCub(vec2 p){ vec2 f = p / 1.5 + 512.; ivec2 i = ivec2(floor(f)); f -= vec2(i); vec4 r; for (int y = 0; y < 4; y++) { ivec2 q = i + ivec2(-1, y - 1); r[y] = cr4(vec4(hAt(q), hAt(q + ivec2(1,0)), hAt(q + ivec2(2,0)), hAt(q + ivec2(3,0))), f.x); } return cr4(r, f.y); }
float gs(float x, float s){ return exp(-(x * x) / (s * s)); }
vec2 latW(vec2 p){ return texture2D(uLat, (p / 1.5 + 512.5) / 1024.).rg; }
float micro(vec2 p, vec2 lw){
  float on = 1. - smoothstep(lw.y - .5, lw.y + 2.5, abs(lw.x));
  float wob = (textureLod(uNoise, p / 190., 0.).g - .5) * 9., r = 0., a = lw.x - wob;
  r -= .085 * (gs(a - .95, .30) + gs(a + .95, .30)); r += .035 * (gs(a - 1.45, .28) + gs(a + 1.45, .28) + gs(a, .42));
  float b = lw.x + wob * .7 + 2.6; r -= .055 * (gs(b - .95, .34) + gs(b + .95, .34));
  return r * on + (textureLod(uNoise, p / 23., 0.).r - .5) * mix(.27, .055, on) + (textureLod(uNoise, p / 71., 0.).g - .5) * mix(.8, .10, on);
}`;

const TERRAIN_FRAG = /* glsl */`
uniform float uLod; uniform vec2 uHs; uniform sampler2D uHist; uniform mat4 uPrevVP; uniform samplerCube uCube; uniform lowp sampler2DArray uAlb; uniform lowp sampler2DArray uNrm; uniform vec4 uCars[6]; uniform float uCarY[6];
vec3 gN; float gR; float gAO; float gMs; float gWater; float gWet;
// screen-space reflection against the previous frame, falling back to the live cube map around the car
vec3 waterRefl(vec3 P, vec3 R){
  vec3 fb = textureLod(uCube, R, .6).rgb; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFr, vec2(.06711056, .00583715)))); float t = .10 + .12 * j, t0 = 0.; vec2 hit = vec2(-1.);
  for (int i = 0; i < SSRN; i++) { vec4 q = uPrevVP * vec4(P + R * t, 1.); if (q.w < .1) break; vec2 uv = q.xy / q.w * .5 + .5; if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) break; float d = q.w - texture2D(uHist, uv * uHs).a;
    if (d > .02 && d < .35 + t * .22) { float a = t0, b = t; for (int k = 0; k < 5; k++) { float m = (a + b) * .5; vec4 z = uPrevVP * vec4(P + R * m, 1.); if (z.w - texture2D(uHist, (z.xy / z.w * .5 + .5) * uHs).a > .02) b = m; else a = m; } vec4 z = uPrevVP * vec4(P + R * b, 1.); hit = z.xy / z.w * .5 + .5; break; }
    t0 = t; t *= SSRG; }
  if (hit.x < 0.) { vec4 q = uPrevVP * vec4(P + R * 700., 1.); vec2 uv = q.xy / q.w * .5 + .5; if (q.w > 0. && uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1. && texture2D(uHist, uv * uHs).a > 60.) hit = uv; }
  if (hit.x < 0.) return min(fb, vec3(12.)); vec2 e = smoothstep(vec2(0.), vec2(.09), hit) * smoothstep(vec2(0.), vec2(.09), 1. - hit); return mix(min(fb, vec3(12.)), min(texture2D(uHist, hit * uHs).rgb, vec3(24.)), e.x * e.y);
}
struct Ly { vec4 a; vec3 n; };
Ly lay(float k, vec2 uv, float v){ // two scales of the same scan hide the tiling; far away only the large one is read
  vec2 dx = dFdx(uv) * uLod, dy = dFdy(uv) * uLod; vec4 a = vec4(0.), a2 = a, n = a, n2 = a; const mat2 R = mat2(.788, .616, -.616, .788) * .31;
  if (v < .985) { a = textureGrad(uAlb, vec3(uv, k), dx, dy); n = textureGrad(uNrm, vec3(uv, k), dx, dy); n.xy = n.xy * 2. - 1.; }
  if (v > .015) { vec2 u2 = R * uv + .37, ex = R * dx, ey = R * dy; a2 = textureGrad(uAlb, vec3(u2, k), ex, ey); n2 = textureGrad(uNrm, vec3(u2, k), ex, ey); vec2 t = transpose(mat2(.788, .616, -.616, .788)) * ((n2.xy * 2. - 1.) * vec2(1., -1.)); n2.xy = vec2(t.x, -t.y); }
  Ly o; o.a = mix(a, a2, v); o.n = mix(n.xyz, n2.xyz, v); return o;
}
void hb(inout vec3 c, inout vec2 n, inout float r, inout float h, Ly l, vec3 tint, float w){ // height-aware blend
  if (w < .004) return; float b = clamp((l.a.a + w * 2.2 - 1.) - (h + (1. - w) * 2.2 - 1.), -.22, .22) / .44 + .5; b = mix(w, b, .75) * smoothstep(0., .06, w);
  if (w > .995) b = 1.; c = mix(c, l.a.rgb * tint, b); n = mix(n, l.n.xy, b); r = mix(r, l.n.z, b); h = mix(h, l.a.a, b);
}
vec3 strata(float y, vec2 p, float nz){
  float w = y + (texture2D(uNoise, p / 260.).r - .5) * 14. + nz * 1.6;
  float a = texture2D(uNoise, vec2(w * .0105, .31)).r, b = texture2D(uNoise, vec2(w * .046, .77)).g;
  vec3 c = mix(vec3(.80, .56, .44), vec3(1.10, .97, .84), smoothstep(.40, .62, a)); c = mix(c, vec3(.70, .45, .36), smoothstep(.56, .70, b) * .8); return c;
}
void ground(vec3 P, inout vec3 col){
  vec2 p = P.xz; float D = distance(P, cameraPosition);
  vec2 g = texture2D(uGrad, (p / 1.5 + 512.5) / 1024.).rg; vec2 lw = latW(p); vec3 bk = texture2D(uMaps, mapUv(p)).rgb;
  vec2 gB = g; float near = 1. - smoothstep(25., 70., D);
  if (near > 0.) { float e = .07 + D * .004, m0 = micro(p, lw); vec2 mg = vec2(micro(p + vec2(e, 0.), latW(p + vec2(e, 0.))) - m0, micro(p + vec2(0., e), latW(p + vec2(0., e))) - m0) / e; g += mg * near; }
  vec3 N = normalize(vec3(-g.x, 1., -g.y));
  float n1 = texture2D(uNoise, p / 37.).r, n2 = texture2D(uNoise, p / 7.3).g, n3 = texture2D(uNoise, p / 310.).r, n4 = texture2D(uNoise, p / 119.).g;
  float sl = 1. - N.y; float track = 1. - smoothstep(lw.y - 1.2, lw.y + 1.8, abs(lw.x) + (n2 - .5) * 3.);
  float cliff = smoothstep(.20, .34, sl + (n2 - .5) * .10), talus = smoothstep(.055, .16, sl + (n1 - .5) * .10) * (1. - cliff);
  float v = .18 + .82 * smoothstep(6., 78., D);
  gMs = 1.; gWater = gWet = 0.;
  { float zn = D < 190. ? pudZone(p, lw, gB) : 0.; if (zn > .02) { float wd = pudLevel(zn) - micro(p, lw); gWater = smoothstep(0., .010 + D * .0004, wd); gWet = smoothstep(-.075, -.004, wd) * smoothstep(.02, .2, zn); } }
  vec2 pg = p;
#ifdef FINE
  if (D < 26.) { vec3 V = normalize(cameraPosition - P); float hp = textureLod(uAlb, vec3(p / 2.1, 2.), 1.).a - .5; p -= V.xz / max(V.y, .22) * hp * .038 * (1. - smoothstep(12., 26., D)) * (1. - gWater); } // parallax
#endif
  vec3 c = vec3(0.); vec2 n = vec2(0.); float r = .95, h = 0.;
  // valley floor
  float scrub = smoothstep(.34, .70, n1 * .5 + n3 * .5 + (n2 - .5) * .30) * .85;
  if (cliff < .995) {
    Ly s = lay(0., p / 3.7, v); c = s.a.rgb * mix(vec3(.93, .90, .87), vec3(1.03, 1.02, 1.0), n4); n = s.n.xy * 1.3; r = .93; h = s.a.a;
    hb(c, n, r, h, lay(1., p / 2.6, v), vec3(1.22, 1.13, 1.04), scrub * (1. - track * .85));
    float gv = max(talus, smoothstep(.55, .72, n4 * .55 + n2 * .45) * .8); gv = max(gv, smoothstep(.54, .75, bk.b) * .5);
    hb(c, n, r, h, lay(2., p / 2.1, v), mix(vec3(1.0, .90, .82), vec3(1.05, .78, .62), talus), max(gv * (1. - track * .4), track * .55 * smoothstep(.36, .62, n2 * .6 + n1 * .4)));
    c *= .86 + .28 * mix(.5, texture2D(uNoise, p * 1.31).g, near);
#ifdef FINE
    if (D < 34.) { // grains and pebbles shade each other along the sun direction
      vec2 sd = normalize(uSun.xz); float o = .030 + D * .002; float h1 = textureLod(uAlb, vec3((p + sd * o) / 2.1, 2.), D * .06).a, h0 = textureLod(uAlb, vec3(p / 2.1, 2.), D * .06).a, k1 = textureLod(uAlb, vec3((p + sd * o) / 3.7, 0.), D * .06).a, k0 = textureLod(uAlb, vec3(p / 3.7, 0.), D * .06).a;
      gMs = 1. - clamp((mix(k1 - k0, h1 - h0, .55)) * 1.9, -.12, .62) * (1. - smoothstep(16., 34., D)); }
#endif
    // race line: compacted, dusty, with darker damp ruts and loose marbles between them
    float wob = (textureLod(uNoise, p / 190., 0.).g - .5) * 9., a = lw.x - wob, b = lw.x + wob * .7 + 2.6;
    float rut = max(gs(a - .95, .34) + gs(a + .95, .34), .75 * (gs(b - .95, .36) + gs(b + .95, .36))) * track;
    c = mix(c, c * vec3(1.12, 1.08, 1.03) + .012, track * (1. - rut)); c *= 1. - .22 * rut * (.6 + .8 * n2); n *= 1. - .55 * rut; r = mix(r, .82, rut * .6);
    if (near > 0. && rut > .02) { float tw = sin(lw.x * 34.) * sin((p.x + p.y) * 21. + (p.x - p.y) * 9.); n += near * rut * .05 * vec2(tw, sin((p.x - p.y) * 26.)); }
  }
  vec3 wn = normalize(vec3(N.x + n.x * .85, N.y, N.z - n.y * .85));
  if (cliff > .004) {
    vec3 w = pow(abs(normalize(N * vec3(1., .75, 1.))), vec3(5.)); w /= w.x + w.y + w.z; float sc = 1. / 6.4;
    Ly x, y, z; x.a = y.a = z.a = vec4(0.); x.n = y.n = z.n = vec3(0.); w *= step(.07, w); w /= w.x + w.y + w.z; float cv = .35 + .65 * smoothstep(35., 130., D);
    if (w.x > 0.) x = lay(3., vec2(P.z, -P.y) * sc, cv); if (w.z > 0.) z = lay(3., vec2(P.x, -P.y) * sc, cv); if (w.y > 0.) y = lay(4., p * sc, cv);
    float dk = smoothstep(.45, .62, texture2D(uNoise, vec2((p.x + p.y) / 70., P.y / 150.)).r);
    vec3 rc = x.a.rgb * w.x + z.a.rgb * w.z + y.a.rgb * w.y * vec3(1.3, 1.12, 1.0); float rh = x.a.a * w.x + z.a.a * w.z + y.a.a * w.y;
    vec3 st = strata(P.y, p, (rh - .5)); rc *= st; float streak = smoothstep(.52, .78, texture2D(uNoise, vec2((p.x * .8 + p.y * .6) / 9., P.y / 90.)).g);
    rc *= mix(vec3(1.), vec3(.50, .42, .40), streak * .55 * (w.x + w.z)); rc *= mix(vec3(1.), vec3(.82, .72, .68), dk);
    float ly = P.y + (texture2D(uNoise, p / 260.).r - .5) * 14., bd = texture2D(uNoise, vec2(ly * .046, .77)).g - texture2D(uNoise, vec2(ly * .046 + .006, .77)).g, bd2 = texture2D(uNoise, vec2(ly * .19, .41)).r - texture2D(uNoise, vec2(ly * .19 + .02, .41)).r;
    vec3 rn = N; rn.y += (bd * 7. + bd2 * 1.6) * (w.x + w.z); vec2 chunk = vec2(texture2D(uNoise, vec2(p.x + p.y, P.y * .6) / 31.).r, texture2D(uNoise, vec2(p.x - p.y, P.y * .6) / 31.).g) - .5; rn.xz += chunk * 1.1;
    // close up: finer grain, thin bedding planes and vertical joints
    if (D < 55.) { float cl = 1. - smoothstep(22., 55., D); vec2 fu = (w.x > w.z ? vec2(P.z, -P.y) : vec2(P.x, -P.y)) * .62; vec3 fn = texture(uNrm, vec3(fu, 4.)).xyz * 2. - 1.; float fh = texture(uAlb, vec3(fu, 4.)).a; rn += cl * .55 * (w.x > w.z ? vec3(0., fn.y, fn.x) : vec3(fn.x, fn.y, 0.)); rc *= mix(1., .72 + .56 * fh, cl * .8);
      float jt = texture2D(uNoise, vec2((p.x - p.y) * .115, P.y * .012)).r, bdl = abs(fract(ly * .85 + rh * .25) - .5) * 2.; rc *= 1. - cl * .38 * smoothstep(.10, .0, abs(jt - .5)); rn.y += cl * .35 * smoothstep(.25, .0, bdl); rc *= 1. - cl * .22 * smoothstep(.16, .0, bdl); }
    rn += 1.0 * (w.x * vec3(0., x.n.y, x.n.x) + w.z * vec3(z.n.x, z.n.y, 0.) + w.y * vec3(y.n.x, 0., -y.n.y)); rn = normalize(rn);
    float b = clamp(cliff + (rh - .5) * .5 * (1. - abs(cliff * 2. - 1.)), 0., 1.); c = mix(c, rc, b); wn = normalize(mix(wn, rn, b)); r = mix(r, .86, b); h = mix(h, rh, b);
  }
  if (gWet > 0.) { c *= mix(vec3(1.), vec3(.42, .40, .40), gWet); r = mix(r, .34, gWet); wn = normalize(mix(wn, N, gWet * .5)); gMs = mix(gMs, 1., gWet); }
  if (gWater > 0.) { float t = uTime; vec2 w1 = vec2(texture2D(uNoise, p * .23 + t * .021).r, texture2D(uNoise, p * .23 - t * .017 + .4).g) - .5, w2 = vec2(texture2D(uNoise, p * .9 - t * .05).g, texture2D(uNoise, p * .9 + t * .043).r) - .5; vec2 rp = (w1 * .05 + w2 * .035) / (1. + D * .05);
    for (int i = 0; i < 6; i++) { vec2 d = p - uCars[i].xy; float l = length(d); if (l < 5.) rp += d / max(l, .1) * sin(l * 13. - t * 17.) * .045 * exp(-l * .7); } wn = normalize(mix(wn, vec3(rp.x, 1., rp.y), gWater)); c = mix(c, c * vec3(.55, .52, .50) + vec3(.012, .008, .005), gWater); r = mix(r, .9, gWater); }
  p = pg; c *= .90 + .28 * n3; c *= mix(.80, 1.10, bk.b);
  float ca = 1.; if (D < 70.) for (int i = 0; i < 6; i++) { vec2 d = p - uCars[i].xy + uSun.xz * .20; if (dot(d, d) < 14.) { d = vec2(d.x * uCars[i].w - d.y * uCars[i].z, d.x * uCars[i].z + d.y * uCars[i].w); float hh = clamp(1. - uCarY[i] * 1.3, 0., 1.); vec2 b = max(abs(d) - vec2(.55, 1.45), 0.); float body = exp(-dot(b, b) * 5.); vec2 w = vec2(abs(d.x) - .97, abs(abs(d.y) - 1.44)); w = max(abs(w) - vec2(.10, .08), 0.); float wh = exp(-dot(w, w) * 34.); ca *= 1. - hh * (1. - (1. - .72 * body) * (1. - .75 * wh)); } }
  gN = wn; gR = clamp(r, .55, 1.); gAO = (.55 + .45 * smoothstep(0., .55, h)) * ca; col = c;
}`;

export class Terrain {
  mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; group = new THREE.Group();
  private attr: THREE.InstancedBufferAttribute; private geo: THREE.InstancedBufferGeometry; private fr = new THREE.Frustum(); private box = new THREE.Box3(); private pm = new THREE.Matrix4();
  private mm: Float32Array[] = [];
  constructor(G: number, H: Float32Array, tier = 2) {
    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) pos.push(i / G, 0, j / G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * (G + 1) + i, b = a + 1, c = a + G + 1, d = c + 1; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array(1200 * 4), 4); this.attr.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aN', this.attr); this.geo = g;
    this.mat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95, metalness: 0 }), {
      key: 'terrain' + G, uniforms: U,
      vertPars: `attribute vec4 aN;\n${GLSL_GROUND}${PUD}`,
      vert: /* glsl */`{
        vec2 q = position.xz, w = aN.xy + q * aN.z; float e = aN.z * ${(2 * K).toFixed(2)}; float k = clamp((distance(w, uCam.xz) - e * .8) / (e * .18), 0., 1.);
        q -= fract(q * ${(G / 2).toFixed(1)}) * ${(2 / G).toFixed(6)} * k; w = aN.xy + q * aN.z;
        float h = aN.w < ${G === 32 ? '1.5' : '.5'} ? hCub(w) : hBil(w); float nr = 1. - smoothstep(55., 110., distance(w, uCam.xz)); if (nr > 0.) { vec2 lw = latW(w); float mi = micro(w, lw); float zn = pudZone(w, lw, textureLod(uGrad, (w / 1.5 + 512.5) / 1024., 0.).rg); if (zn > .02) mi = max(mi, pudLevel(zn)); h += mi * nr; }
        transformed = vec3(w.x, h, w.y); }`,
      fragPars: GLSL_GROUND + PUD + TERRAIN_FRAG,
      light: 'directLight.color *= gMs;',
      frag: `if (gWater > .01) { vec3 V = normalize(cameraPosition - vWP), wN = normalize(gN); wN = normalize(mix(wN, vec3(0., 1., 0.), .35)); float F = .025 + .975 * pow(1. - clamp(dot(V, wN), 0., 1.), 5.); vec3 R = reflect(-V, wN); R.y = max(R.y, .012); R = normalize(R);
        vec3 rc = waterRefl(vWP, R) + vec3(1., .82, .6) * 26. * pow(max(dot(R, uSun), 0.), 900.) * bakedL.r; totalEmissiveRadiance += applyFog(rc, cameraPosition) * F * gWater; diffuseColor.rgb *= 1. - F * gWater; }`,
      replaceMap: 'ground(vWP, diffuseColor.rgb);',
      normalFrag: 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz); roughnessFactor = gR;',
      ao: 'a *= gAO; reflectedLight.directSpecular *= mix(.10, .22, gWet * (1. - gWater)); reflectedLight.indirectSpecular *= mix(.4, 1.0, gWet * (1. - gWater));'
    });
    this.mat.defines = { ...this.mat.defines, SSRN: tier > 1 ? 20 : 11, SSRG: tier > 1 ? '1.36' : '1.7', ...(tier > 1 ? { FINE: '' } : {}) }; 
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.castShadow = false; this.mesh.renderOrder = 2; this.group.add(this.mesh); // drawn after the cars and rocks so hidden ground costs nothing
    // min/max heights per quadtree node
    for (let l = 0; l < LEVELS; l++) {
      const n = 128 >> l, a = new Float32Array(n * n * 2);
      if (!l) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let lo = 1e9, hi = -1e9; for (let y = 0; y <= 8; y++) for (let x = 0; x <= 8; x++) { const v = H[Math.min(1023, j * 8 + y) * 1024 + Math.min(1023, i * 8 + x)]; lo = Math.min(lo, v); hi = Math.max(hi, v); } a[(j * n + i) * 2] = lo - .8; a[(j * n + i) * 2 + 1] = hi + .8; }
      else { const p = this.mm[l - 1], m = n * 2; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let lo = 1e9, hi = -1e9; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const q = ((j * 2 + y) * m + i * 2 + x) * 2; lo = Math.min(lo, p[q]); hi = Math.max(hi, p[q + 1]); } a[(j * n + i) * 2] = lo; a[(j * n + i) * 2 + 1] = hi; } }
      this.mm.push(a);
    }
    this.group.add(farRing(), skyDome(), reflGround(H));
  }
  update(cam: THREE.PerspectiveCamera) {
    this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const cx = cam.position.x, cz = cam.position.z, a = this.attr.array as Float32Array; let n = 0;
    U.uCam.value.copy(cam.position);
    const visit = (l: number, i: number, j: number) => {
      const s = LEAF << l, x = i * s - 768, z = j * s - 768, m = this.mm[l], q = (j * (128 >> l) + i) * 2;
      this.box.min.set(x, m[q], z); this.box.max.set(x + s, m[q + 1], z + s); if (!this.fr.intersectsBox(this.box)) return;
      const dx = Math.max(x - cx, 0, cx - x - s), dz = Math.max(z - cz, 0, cz - z - s);
      if (l > 0 && Math.hypot(dx, dz) < s * K) { visit(l - 1, i * 2, j * 2); visit(l - 1, i * 2 + 1, j * 2); visit(l - 1, i * 2, j * 2 + 1); visit(l - 1, i * 2 + 1, j * 2 + 1); return; }
      if (n < 1200) { a[n * 4] = x; a[n * 4 + 1] = z; a[n * 4 + 2] = s; a[n * 4 + 3] = l; n++; }
    };
    visit(7, 0, 0); this.geo.instanceCount = n; this.attr.clearUpdateRanges(); this.attr.addUpdateRange(0, n * 4); this.attr.needsUpdate = true;
  }
}

function farRing() { // 12 km of canyon country beyond the playable map
  const S = 128, C = 96, pos = new Float32Array((S + 1) * (S + 1) * 3), sh = new Float32Array((S + 1) * (S + 1)), idx: number[] = [];
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
    const k = j * (S + 1) + i, x = (i - S / 2) * C, z = (j - S / 2) * C, q = Math.min(511, j * 4) * 512 + Math.min(511, i * 4); const inside = Math.max(Math.abs(x), Math.abs(z)) < 720;
    pos[k * 3] = x; pos[k * 3 + 1] = FAR[q] - (inside ? 40 : 0); pos[k * 3 + 2] = z; sh[k] = FARSH[q];
    if (i < S && j < S) { const m = Math.max(Math.abs(x + C / 2), Math.abs(z + C / 2)); if (m > 672) idx.push(k, k + S + 1, k + 1, k + 1, k + S + 1, k + S + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSh', new THREE.BufferAttribute(sh, 1)); g.setIndex(idx); g.computeVertexNormals();
  const m = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    key: 'far', vertPars: 'attribute float aSh; varying float vSh;', vert: 'vSh = aSh;',
    fragPars: `varying float vSh; ${TERRAIN_FRAG.slice(TERRAIN_FRAG.indexOf('vec3 strata'), TERRAIN_FRAG.indexOf('void ground'))}`,
    replaceMap: `{ vec3 N = normalize(cross(dFdx(vWP), dFdy(vWP))); float cl = smoothstep(.12, .35, 1. - abs(N.y)); float n = texture2D(uNoise, vWP.xz / 700.).r;
      vec3 a = mix(vec3(.46, .27, .155), vec3(.40, .25, .15), n), b = vec3(.50, .235, .115) * strata(vWP.y, vWP.xz, 0.); diffuseColor.rgb = mix(a, b, cl) * (.8 + .4 * texture2D(uNoise, vWP.xz / 90.).g); }`,
    light: 'directLight.color *= vSh;', ao: 'a *= .8;'
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = false; mesh.layers.enable(1); return mesh;
}

// coarse ground that only the reflection cameras see: cheap, split into tiles so each cube face draws little
function reflGround(H: Float32Array) {
  const G = new THREE.Group(), T = 8, C = 24, S = 768 * 2 / T, m = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    key: 'rfl', fragPars: `uniform lowp sampler2DArray uAlb; uniform sampler2D uLat; ${TERRAIN_FRAG.slice(TERRAIN_FRAG.indexOf('vec3 strata'), TERRAIN_FRAG.indexOf('void ground'))}`,
    replaceMap: `{ vec3 N = normalize(cross(dFdx(vWP), dFdy(vWP))); float cl = smoothstep(.16, .34, 1. - abs(N.y)); vec2 lw = texture2D(uLat, (vWP.xz / 1.5 + 512.5) / 1024.).rg; vec3 a = texture(uAlb, vec3(vWP.xz / 3.7, 0.)).rgb * (.8 + .35 * texture2D(uNoise, vWP.xz / 37.).r); a = mix(a, a * 1.14, 1. - smoothstep(lw.y - 1., lw.y + 2., abs(lw.x)));
      vec3 b = texture(uAlb, vec3(vec2(vWP.x + vWP.z, -vWP.y) / 7., 3.)).rgb * strata(vWP.y, vWP.xz, 0.); diffuseColor.rgb = mix(a, b, cl); }`
  });
  for (let tj = 0; tj < T; tj++) for (let ti = 0; ti < T; ti++) {
    const p: number[] = [], ix: number[] = []; for (let j = 0; j <= C; j++) for (let i = 0; i <= C; i++) { const x = -768 + ti * S + i * S / C, z = -768 + tj * S + j * S / C; p.push(x, H[Math.min(1023, Math.round(z / 1.5 + 512)) * 1024 + Math.min(1023, Math.round(x / 1.5 + 512))] - .05, z); if (i < C && j < C) { const a = j * (C + 1) + i; ix.push(a, a + C + 1, a + 1, a + 1, a + C + 1, a + C + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); const q = new THREE.Mesh(g, m); q.layers.set(1); G.add(q);
  } return G;
}

function skyDome() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: { ...U, uSky: { value: sky } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform sampler2D uSky; ${GLSL_COMMON}
      void main(){ vec3 d = normalize(vD); vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + .5, clamp(1. - asin(clamp(d.y, 0., 1.)) / 1.5707963, 0., .996));
      vec3 e = pow(texture2D(uSky, uv).rgb, vec3(2.2)); vec3 c = e / max(1. - e, .03); c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, 1.12);
      c *= 1. + (fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFr, vec2(.06711056, .00583715)))) - .5) * .035; float s = max(dot(d, uSun), 0.); c += vec3(1., .72, .45) * (.5 * pow(s, 24.) + 1.6 * pow(s, 400.)) + vec3(1., .85, .65) * 60. * smoothstep(.99982, .99990, s);
      vec3 hz = applyFog(vec3(0.), cameraPosition + d * 9000.); c = mix(c, hz, exp(-max(d.y, 0.) * 14.) * .85); gl_FragColor = vec4(c, 1.); }`
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.layers.enable(1); return mesh;
}
