// Small modelling kit: everything is merged into one mesh whose vertices carry colour,
// metalness and roughness, so a very detailed part still costs one draw call.
import * as THREE from 'three';
export interface Mat { c: number; m: number; r: number; e?: number; }
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const LOD = { k: 1 }; const seg = (n: number, lo = 4) => Math.max(lo, Math.round(n * LOD.k));
export const sph = (r: number, w: number, h: number, ...a: number[]) => new THREE.SphereGeometry(r, seg(w, 5), seg(h, 4), ...(a as [])); export const tor = (r: number, t: number, a: number, b: number) => new THREE.TorusGeometry(r, t, seg(a, 4), seg(b, 8));
const col = new THREE.Color(), nm = new THREE.Matrix3(), v3 = new THREE.Vector3();
export class Kit {
  p: number[] = []; n: number[] = []; c: number[] = []; mr: number[] = []; uv: number[] = [];
  add(g: THREE.BufferGeometry, mat: Mat, x?: THREE.Matrix4 | THREE.Vector3, flat = false) {
    if (g.index) g = g.toNonIndexed(); if (flat) g.computeVertexNormals();
    const M = x instanceof THREE.Matrix4 ? x : new THREE.Matrix4(); if (x instanceof THREE.Vector3) M.setPosition(x); nm.getNormalMatrix(M); const neg = M.determinant() < 0;
    const P = g.attributes.position, Q = g.attributes.normal, T = g.attributes.uv; col.setHex(mat.c);
    for (let i = 0; i < P.count; i++) { const k = neg ? i - (i % 3) + (2 - (i % 3)) : i; v3.fromBufferAttribute(P, k).applyMatrix4(M); this.p.push(v3.x, v3.y, v3.z); v3.fromBufferAttribute(Q, k).applyMatrix3(nm).normalize(); this.n.push(v3.x, v3.y, v3.z); this.c.push(col.r, col.g, col.b); this.mr.push(mat.m, mat.r, mat.e || 0); this.uv.push(T ? T.getX(k) : 0, T ? T.getY(k) : 0); }
    return this;
  }
  /** add for both sides of the car */
  sym(g: THREE.BufferGeometry, mat: Mat, x?: THREE.Matrix4, flat = false) { const M = x || new THREE.Matrix4(); this.add(g, mat, M, flat); this.add(g, mat, new THREE.Matrix4().makeScale(-1, 1, 1).multiply(M), flat); return this; }
  merge(k: Kit, x: THREE.Matrix4) { nm.getNormalMatrix(x); for (let i = 0; i < k.p.length; i += 3) { v3.set(k.p[i], k.p[i + 1], k.p[i + 2]).applyMatrix4(x); this.p.push(v3.x, v3.y, v3.z); v3.set(k.n[i], k.n[i + 1], k.n[i + 2]).applyMatrix3(nm).normalize(); this.n.push(v3.x, v3.y, v3.z); } this.c.push(...k.c); this.mr.push(...k.mr); this.uv.push(...k.uv); return this; }
  geo() {
    const g = new THREE.BufferGeometry(); const f = (a: number[], s: number) => new THREE.BufferAttribute(new Float32Array(a), s);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('color', f(this.c, 3)); g.setAttribute('aMR', f(this.mr, 3)); g.setAttribute('uv', f(this.uv, 2)); g.computeBoundingSphere(); return g;
  }
}
export const M4 = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz));
/** round bar through points with bent corners */
export function bar(pts: THREE.Vector3[], r: number, sg = 10, bend = .09, caps = true) {
  const seg = Math.max(LOD.k < .4 ? 3 : 4, Math.round(sg * Math.min(1, LOD.k * 1.25))), bs = LOD.k > .8 ? 5 : LOD.k > .4 ? 2 : 1; if (LOD.k < .8) caps = false;
  const P: THREE.Vector3[] = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) { const a = pts[i - 1], b = pts[i], c = pts[i + 1], d1 = a.clone().sub(b), d2 = c.clone().sub(b), q = Math.min(bend, d1.length() * .45, d2.length() * .45); d1.setLength(q).add(b); d2.setLength(q).add(b); for (let k = 0; k <= bs; k++) { const t = k / bs; P.push(d1.clone().multiplyScalar((1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(d2, t * t)); } }
  P.push(pts[pts.length - 1].clone());
  const pos: number[] = [], nor: number[] = [], idx: number[] = []; const T = V(0, 0, 0), N = V(0, 0, 0), B = V(0, 0, 0);
  P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; T.copy(b).sub(a).normalize(); if (!i) N.set(0, 1, 0).cross(T).lengthSq() < .01 ? N.set(1, 0, 0) : N.normalize(); N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N); for (let k = 0; k <= seg; k++) { const t = k / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nx = N.x * c + B.x * s, ny = N.y * c + B.y * s, nz = N.z * c + B.z * s; pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r); nor.push(nx, ny, nz); } });
  for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  if (caps) for (const e of [0, P.length - 1]) { const a = P[e], d = (e ? a.clone().sub(P[e - 1]) : a.clone().sub(P[1])).normalize(), o = pos.length / 3; pos.push(a.x, a.y, a.z); nor.push(d.x, d.y, d.z); for (let k = 0; k <= seg; k++) { const q = (e * (seg + 1) + k) * 3; pos.push(pos[q], pos[q + 1], pos[q + 2]); nor.push(d.x, d.y, d.z); } for (let k = 0; k < seg; k++) e ? idx.push(o, o + 1 + k, o + 2 + k) : idx.push(o, o + 2 + k, o + 1 + k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
/** sheet panel with real thickness from a parametric surface */
export function panel(f: (u: number, v: number) => THREE.Vector3, nu: number, nv: number, th = .014) {
  if (LOD.k < .8) { nu = Math.max(1, Math.round(nu * LOD.k)); nv = Math.max(1, Math.round(nv * LOD.k)); }
  const O: THREE.Vector3[] = [], Nn: THREE.Vector3[] = []; const e = 1e-3, a = V(0, 0, 0), b = V(0, 0, 0);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, p = f(u, v); a.copy(f(Math.min(1, u + e), v)).sub(f(Math.max(0, u - e), v)); b.copy(f(u, Math.min(1, v + e))).sub(f(u, Math.max(0, v - e))); O.push(p); Nn.push(a.clone().cross(b).normalize()); }
  const pos: number[] = [], nor: number[] = [], uv: number[] = []; const W = nu + 1; const I = (i: number, j: number) => j * W + i;
  const put = (k: number, inner: boolean, n?: THREE.Vector3) => { const p = O[k], m = Nn[k], q = inner ? th : 0, w = n || m, s = n ? 1 : inner ? -1 : 1; pos.push(p.x - m.x * q, p.y - m.y * q, p.z - m.z * q); nor.push(w.x * s, w.y * s, w.z * s); uv.push((k % W) / nu, Math.floor(k / W) / nv); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = [I(i, j), I(i + 1, j), I(i + 1, j + 1), I(i, j + 1)]; for (const k of [0, 1, 2, 0, 2, 3]) put(q[k], false); for (const k of [0, 2, 1, 0, 3, 2]) put(q[k], true); }
  const edge = (k0: number, k1: number) => { const d = O[k1].clone().sub(O[k0]).normalize().cross(Nn[k0]).normalize(); put(k0, false, d); put(k0, true, d); put(k1, false, d); put(k1, false, d); put(k0, true, d); put(k1, true, d); };
  for (let i = 0; i < nu; i++) { edge(I(i, 0), I(i + 1, 0)); edge(I(i + 1, nv), I(i, nv)); } for (let j = 0; j < nv; j++) { edge(I(0, j + 1), I(0, j)); edge(I(nu, j), I(nu, j + 1)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}
/** box with bevelled edges */
export function rbox(w: number, h: number, d: number, r = .012, s = 1) {
  if (LOD.k < .8 || Math.max(w, h, d) < .06) return new THREE.BoxGeometry(w, h, d) as THREE.BufferGeometry;
  const g = new THREE.BoxGeometry(1, 1, 1, s + 2, s + 2, s + 2).toNonIndexed(), P = g.attributes.position; const q = V(0, 0, 0), k = V(0, 0, 0); const hw = [w / 2, h / 2, d / 2];
  const snap = (x: number, h2: number) => { const t = Math.abs(x) * 2 * (s + 2) / (s + 2); return Math.sign(x) * (t > .999 ? h2 : t > 1 - 2 / (s + 2) + 1e-3 ? h2 : (h2 - r) * t / (1 - 2 / (s + 2))); };
  const nor: number[] = [];
  for (let i = 0; i < P.count; i++) { q.set(snap(P.getX(i), hw[0]), snap(P.getY(i), hw[1]), snap(P.getZ(i), hw[2])); k.set(Math.min(Math.max(q.x, -hw[0] + r), hw[0] - r), Math.min(Math.max(q.y, -hw[1] + r), hw[1] - r), Math.min(Math.max(q.z, -hw[2] + r), hw[2] - r)); const d2 = q.clone().sub(k); const l = d2.length() || 1; d2.multiplyScalar(1 / l); P.setXYZ(i, k.x + d2.x * r, k.y + d2.y * r, k.z + d2.z * r); nor.push(d2.x, d2.y, d2.z); }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
export const cyl = (r0: number, r1: number, h: number, s = 20, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg(s, LOD.k < .4 ? 4 : 5), 1, open);
export function lathe(pr: [number, number][], s = 40) { return new THREE.LatheGeometry(pr.map(p => new THREE.Vector2(p[0], p[1])), seg(s, 8)); }
