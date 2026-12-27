// Boosters. The flame is a real volume: each pixel marches through a turbulent supersonic jet with a white-hot core,
// shock diamonds, electric filaments and a cooling tail, so it looks right from any angle and lights the scene around it.
import * as THREE from 'three';
import { U, rng, patch } from './world';

export interface Booster { id: string; name: string; force: number; burn: number; refill: number; hot: number[]; mid: number[]; tail: number[]; root: number[]; len: number; fil: number; light: number; css: string; }
export const BOOSTERS: Booster[] = [
  { id: 'plasma', name: 'Plasma: balanced', force: 7600, burn: 3.4, refill: 10, hot: [.80, .92, 1.0], mid: [.10, .27, 1.0], tail: [.55, .05, 1.0], root: [.30, .75, 1.0], len: 2.5, fil: 1.0, light: 0x5a7dff, css: '#6f9bff' },
  { id: 'nitro', name: 'Nitro: short, hard kick', force: 11200, burn: 1.9, refill: 8, hot: [1.0, .93, .74], mid: [1.0, .34, .035], tail: [.95, .07, .01], root: [.20, .42, 1.0], len: 2.9, fil: .35, light: 0xff8a3a, css: '#ff9a45' },
  { id: 'ion', name: 'Ion: long, gentle push', force: 5400, burn: 6, refill: 13, hot: [.86, 1.0, .96], mid: [.02, .85, .62], tail: [.03, .25, 1.0], root: [.40, 1.0, .85], len: 2.1, fil: .7, light: 0x59cfc8, css: '#4fe8cf' }
];
let vol: THREE.Data3DTexture;
function noise3() { // tiling 48³ value-noise fbm, two channels
  if (vol) return vol; const S = 48, d = new Uint8Array(S * S * S * 2), a = new Float32Array(S * S * S * 2), r = rng(91); for (const [P, amp] of [[6, .52], [12, .28], [24, .20]]) for (let c = 0; c < 2; c++) { const g = new Float32Array(P * P * P).map(() => r()); const G = (x: number, y: number, z: number) => g[((z % P) * P + (y % P)) * P + (x % P)]; for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const X = x / S * P, Y = y / S * P, Z = z / S * P, i = X | 0, j = Y | 0, k = Z | 0; let u = X - i, v = Y - j, w = Z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); const L = (p: number, q: number, t: number) => p + (q - p) * t; a[((z * S + y) * S + x) * 2 + c] += amp * L(L(L(G(i, j, k), G(i + 1, j, k), u), L(G(i, j + 1, k), G(i + 1, j + 1, k), u), v), L(L(G(i, j, k + 1), G(i + 1, j, k + 1), u), L(G(i, j + 1, k + 1), G(i + 1, j + 1, k + 1), u), v), w); } }
  for (let i = 0; i < d.length; i++) d[i] = Math.max(0, Math.min(255, (a[i] - .5) * 1.7 * 255 + 128)); vol = new THREE.Data3DTexture(d, S, S, S); vol.format = THREE.RGFormat; vol.type = THREE.UnsignedByteType; vol.minFilter = vol.magFilter = THREE.LinearFilter; vol.wrapS = vol.wrapT = vol.wrapR = THREE.RepeatWrapping; vol.unpackAlignment = 1; vol.needsUpdate = true; return vol;
}
const BOX = [2.1, 1.7, 3.5]; // metres: width, height, length; the jets start at the +z face
export const TIP = new THREE.Vector3(0, .41, -2.10);
export class Flame {
  mesh: THREE.Mesh; m: THREE.ShaderMaterial; k = 0; private b = new THREE.Vector2(); 
  constructor(public type: Booster, steps: number) {
    const g = new THREE.BoxGeometry(BOX[0], BOX[1], BOX[2]); g.translate(0, .12, -BOX[2] / 2 + .04); const v = (a: number[]) => ({ value: new THREE.Vector3(...(a as [number, number, number])) });
    this.m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uTime: U.uTime, uFr: U.uFr, uN: { value: noise3() }, uK: { value: 0 }, uLen: { value: type.len }, uBend: { value: new THREE.Vector2() }, uHot: v(type.hot), uMid: v(type.mid), uTail: v(type.tail), uRoot: v(type.root), uFil: { value: type.fil }, uSeed: { value: Math.random() * 9 } },
      vertexShader: 'varying vec3 vP; varying vec3 vE; void main(){ vP = position; vE = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */`precision highp sampler3D; varying vec3 vP; varying vec3 vE; uniform sampler3D uN; uniform float uTime; uniform float uK; uniform float uLen; uniform vec2 uBend; uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uTail; uniform vec3 uRoot; uniform float uFil; uniform float uSeed; uniform float uFr;
        void main(){
          vec3 rd = normalize(vP - vE), ro = vE; vec3 c0 = vec3(0., .12, ${(-BOX[2] / 2 + .04).toFixed(3)}), hs = vec3(${(BOX[0] / 2).toFixed(3)}, ${(BOX[1] / 2).toFixed(3)}, ${(BOX[2] / 2).toFixed(3)});
          vec3 iv = 1. / rd, a = (c0 - hs - ro) * iv, b = (c0 + hs - ro) * iv, mn = min(a, b), mx = max(a, b); float t0 = max(max(mn.x, mn.y), max(mn.z, 0.)), t1 = min(mx.x, min(mx.y, mx.z)); if (t1 <= t0) discard;
          float L = uLen * (.35 + .65 * uK), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFr, vec2(.06711056, .00583715)))); vec3 col = vec3(0.); float T = 1.; float tm = uTime + uSeed;
          // turbulent sheath, marched only where a jet can be
          t1 = min(t1, t0 + 4.4); float ds = (t1 - t0) / ${steps.toFixed(1)};
          for (int i = 0; i < ${steps}; i++) {
            vec3 p = ro + rd * (t0 + (float(i) + j) * ds); float s = -p.z; if (s < -.01) continue; float u = s / L; if (u > 1.2) continue;
            vec2 q = vec2(p.x - uBend.x * s * s, p.y - s * .03 - uBend.y * s * s); float side = q.x < 0. ? 0. : .37; q.x = abs(q.x) - .28 + s * .045; if (dot(q, q) > .16) continue;
            vec2 n = texture(uN, vec3(q * .95 + side, s * .42 - tm * 3.9)).rg, n2 = texture(uN, vec3(q * 2.3 + side, s * .95 - tm * 7.7)).rg;
            vec2 w = q + (vec2(n.r, n2.g) - .5) * .26 * smoothstep(.03, .75, u); float R = mix(.050, .165, smoothstep(0., .55, u)) * mix(1., .50, smoothstep(.5, 1.1, u)); float r = length(w) / R;
            float body = smoothstep(1.1, .10, r + (n2.r - .5) * 1.15 * smoothstep(.0, .45, u)) * smoothstep(1.08, .30, u + (n.g - .5) * .9);
            float rg = 1. - abs(n2.g * 2. - 1.), fil = pow(rg, 9.) * smoothstep(1.6, .45, r) * smoothstep(1.05, .25, u) * uFil * smoothstep(.03, .2, u);
            float heat = body * (1. - u * .62) * (1.05 - r * .45); vec3 cc = mix(uTail, uMid, smoothstep(.10, .52, heat)); cc = mix(cc, mix(uMid, uHot, .38), smoothstep(.70, 1.05, heat)); cc = mix(cc, uRoot, smoothstep(.16, .0, u) * .7);
            vec3 e = cc * body * (3.7 - 2.1 * u) + mix(uMid, uHot, .35) * fil * 5.; col += T * e * ds * 3.4; T *= exp(-body * ds * 2.4);
          }
          // needle core and shock diamonds, solved exactly for each jet so they stay razor sharp
          for (int k = 0; k < 2; k++) { float sg = k == 0 ? 1. : -1.; vec3 A = vec3(sg * .28, 0., 0.), D = normalize(vec3(-sg * .045, .03, -1.)); float s = 0., d = 1., si = 1.;
            for (int m = 0; m < 2; m++) { vec3 o = ro - A - vec3(uBend * s * s, 0.); float bb = dot(rd, D), dd = dot(rd, o), ee = dot(D, o), den = max(1. - bb * bb, .004); s = clamp((ee - bb * dd) / den, 0., L * 1.1); float tt = max(dot(D * s - o, rd), 0.); d = length(o + rd * tt - D * s); si = sqrt(den); }
            float u = s / L, wv = .85 + .3 * texture(uN, vec3(.2 + sg * .1, s * .5, tm * 2.3)).r, rc = mix(.030, .050, smoothstep(0., .4, u)); float path = min(1. / si, 3.2);
            float core = exp(-d * d / (rc * rc)) * exp(-u * 3.3) * smoothstep(1., .5, u), halo = exp(-d * d / (rc * rc * 9.)) * exp(-u * 2.6);
            float dp = .5 + .5 * cos(s * 27. * wv - .5), dw = .020 + .016 * dp; float dia = exp(-d * d / (dw * dw)) * pow(dp, 5.) * exp(-s * 1.7) * smoothstep(.02, .10, s) * smoothstep(.75, .35, u);
            col += (mix(uMid, uHot, clamp(core * 1.3, 0., 1.)) * core * 3.6 + mix(uMid, uRoot, .3) * halo * 1.0) * path * .62 + mix(uMid, uHot, .72) * dia * 9.; T *= 1. - .5 * core; }
          col *= uK * (.88 + .24 * fract(sin(floor(uTime * 47.) * 91.7) * 437.5)); gl_FragColor = vec4(min(col, vec3(60.)), (1. - T) * uK * .55); }` });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.position.copy(TIP); this.mesh.renderOrder = 25; this.mesh.visible = false; this.mesh.layers.enable(2);
  }
  /** on: target intensity 0..1; side/up: how the airflow bends the jet */
  update(on: number, side: number, up: number, dt: number) { this.k += (on - this.k) * Math.min(1, dt * (on > this.k ? 16 : 9)); const v = this.k > .02; this.mesh.visible = v; if (!v) return; this.m.uniforms.uK.value = this.k; this.b.lerp({ x: side, y: up } as any, Math.min(1, dt * 8)); this.m.uniforms.uBend.value.copy(this.b); }
}
export class Sparks { // hot flecks torn off the jet
  mesh: THREE.InstancedMesh; private s: { p: THREE.Vector3; v: THREE.Vector3; t: number; l: number }[] = []; private h = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private z = new THREE.Vector3(0, 0, 1); private a = new THREE.Vector3(); private sc = new THREE.Vector3(); private c = new THREE.Color();
  constructor(n: number) { const mt = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mt, n); this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.mesh.frustumCulled = false; this.mesh.renderOrder = 26; for (let i = 0; i < n; i++) this.s.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, l: 1 }); }
  emit(p: THREE.Vector3, dir: THREE.Vector3, vel: THREE.Vector3, col: THREE.Color, n: number) { this.c.copy(col); while (n-- > 0 || Math.random() < n + 1 && n > -1) { const s = this.s[this.h]; this.h = (this.h + 1) % this.s.length; s.p.copy(p); s.p.x += (Math.random() - .5) * .7; s.p.y += (Math.random() - .5) * .12; s.p.z += (Math.random() - .5) * .3; s.v.copy(vel).multiplyScalar(.7).addScaledVector(dir, 6 + Math.random() * 12); s.v.x += (Math.random() - .5) * 5; s.v.y += Math.random() * 3.4 - .8; s.v.z += (Math.random() - .5) * 5; s.t = s.l = .25 + Math.random() * .6; if (n < 0) break; } }
  update(dt: number, floor: (x: number, z: number) => number) { let n = 0; for (const s of this.s) { if (s.t <= 0) continue; s.t -= dt; s.v.y -= 7 * dt; s.v.multiplyScalar(1 - 1.3 * dt); s.p.addScaledVector(s.v, dt); const h = floor(s.p.x, s.p.z) + .02; if (s.p.y < h) { s.p.y = h; s.v.y *= -.4; } const k = Math.max(0, s.t / s.l); this.q.setFromUnitVectors(this.z, this.a.copy(s.v).normalize()); this.m.compose(s.p, this.q, this.sc.set(.0065, .0065, .03 + s.v.length() * .006)); this.mesh.setMatrixAt(n, this.m); this.mesh.setColorAt(n, this.a2.copy(this.c).lerp(W, .30).multiplyScalar(7 * k * k)); n++; } this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
  private a2 = new THREE.Color();
}
const W = new THREE.Color(1, 1, 1); void patch;
