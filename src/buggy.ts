// The buggy: tube-frame, V8, articulated suspension, knobbly tyres, crew. +Z is forward, +X is the car's left.
import * as THREE from 'three';
import { Kit, V, M4, bar, panel, rbox, cyl, lathe, sph, tor, LOD, Mat } from './kit';
import { patch, rng, noise } from './world';
import { Flame, Booster, BOOSTERS } from './boost';

const STEEL: Mat = { c: 0x232427, m: .35, r: .42 }, ALU: Mat = { c: 0xb9bcc0, m: 1, r: .34 }, RAW: Mat = { c: 0x8a8d90, m: 1, r: .5 }, DARK: Mat = { c: 0x17181a, m: .1, r: .6 }, PLA: Mat = { c: 0x1f2022, m: 0, r: .72 },
  RUB: Mat = { c: 0x242220, m: 0, r: .9 }, FAB: Mat = { c: 0x26272b, m: 0, r: .95 }, RED: Mat = { c: 0x8f1710, m: .4, r: .38 }, GOLD: Mat = { c: 0xb8862e, m: 1, r: .32 }, CHR: Mat = { c: 0xe6e8ea, m: 1, r: .1 }, HOT: Mat = { c: 0x6d5a48, m: 1, r: .42 }, LENS: Mat = { c: 0xfff3dc, m: 0, r: .1, e: 1 }, TAIL: Mat = { c: 0xff1a08, m: 0, r: .2, e: .5 };

export const WHEEL_R = .45, WHEEL_W = .32;
export const HUBS = [V(.98, -.20, 1.46), V(-.98, -.20, 1.46), V(.96, -.20, -1.42), V(-.96, -.20, -1.42)]; // rest (static) hub centres; left, right, left, right

// ---- shared kit material: per-vertex colour/metal/rough + a dust film that builds up during the race
const DIRT_PARS = /* glsl */`varying vec3 vOP; varying vec3 vON; uniform float uDirt;
float dirtAt(vec3 p, vec3 n){ float a = texture2D(uNoise, p.zy * .23 + p.x * .17).r, b = texture2D(uNoise, p.xz * 1.1 + p.y * .4).g; float low = smoothstep(.55, -.45, p.y), back = smoothstep(.6, -1.9, p.z) * .35; return clamp(uDirt * (.18 + low * .95 + back + .30 * max(n.y, 0.)) * smoothstep(.62 - uDirt * .42, .80, a * .62 + b * .4 + low * .22) , 0., .94); }
const vec3 DUST = vec3(.40, .235, .135);`;
const kitMat = (u: any, emis: THREE.IUniform, wheel = 0) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1 }), {
  key: 'kit', refl: true, uniforms: { ...u, uLight: emis, uWheel: { value: wheel } }, vertPars: 'attribute vec3 aMR; varying vec3 vMR; varying vec3 vOP; varying vec3 vON;', vert: 'vMR = aMR; vOP = position; vON = normal;',
  fragPars: `varying vec3 vMR; uniform float uLight; uniform float uWheel; ${DIRT_PARS}`,
  frag: 'metalnessFactor = vMR.x; roughnessFactor = vMR.y; { float d = max(dirtAt(vOP, vON), uWheel * (.30 + .45 * smoothstep(.15, .6, uDirt)) * smoothstep(.25, .62, texture2D(uNoise, vOP.yz * 1.3 + vOP.x * 2.).r)); diffuseColor.rgb = mix(diffuseColor.rgb, DUST, d); metalnessFactor *= 1. - d; roughnessFactor = mix(roughnessFactor, .95, d); totalEmissiveRadiance += vColor.rgb * vMR.z * uLight * (1. - d * .5); }'
});
const paintMat = (u: any) => patch(new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: .45, roughness: .40, clearcoat: 1, clearcoatRoughness: .035, side: THREE.DoubleSide }), {
  key: 'paint', refl: true, uniforms: u, vertPars: 'varying vec3 vOP; varying vec3 vON;', vert: 'vOP = position; vON = normal;',
  fragPars: `uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; ${DIRT_PARS} float gDirt;`,
  frag: `{ vec3 p = vOP; float w = fwidth(p.z) + fwidth(p.y) + .002; float s1 = p.z * .55 - p.y * 1.0 + .20 * sin(p.z * 1.3); vec3 c = uC1; c = mix(c, uC2, smoothstep(-.02 - w, -.02 + w, -s1 - .22) * smoothstep(-.02 - w, -.02 + w, s1 + .42)); c = mix(c, uC3, smoothstep(-w, w, -p.y - .015 + .10 * p.z * step(0., p.z)));
    c = mix(c, uC3, (1. - smoothstep(.055, .055 + w, abs(p.x))) * step(.08, vON.y) * step(.2, p.y)); 
    float fl = texture2D(uNoise, p.xz * 9. + p.yy * 7.).g; c *= .94 + .12 * fl; gDirt = dirtAt(p, vON); float sc = smoothstep(.70, .74, texture2D(uNoise, vec2(p.z * 3., p.y * 34. + p.x * 4.)).r) * .3; c = mix(c, c * 1.5 + .05, sc * .4);
    diffuseColor.rgb = mix(c, DUST, gDirt); roughnessFactor = mix(roughnessFactor, .95, gDirt); metalnessFactor *= 1. - gDirt; }`,
  // metal flake: tiny tilted mirrors under the clear coat
  normalFrag: 'float fd = length(vViewPosition); if (fd < 14.) { vec3 fl3 = vec3(texture2D(uNoise, vOP.zy * 17. + vOP.x * 9.).r, texture2D(uNoise, vOP.xz * 19. + vOP.y * 7.).g, texture2D(uNoise, vOP.xy * 16. + vOP.z * 11.).r) - .5; normal = normalize(normal + fl3 * .16 * (1. - smoothstep(5., 14., fd))); }'
});

function tyre(q: number): Kit { // axis along X, centred
  const k = new Kit(), R = WHEEL_R, W = WHEEL_W / 2, s = q > .6 ? 48 : q > .3 ? 28 : 36;
  const pr: [number, number][] = [[.205, -W * .80], [.225, -W * .98], [.27, -W * 1.04], [.33, -W * 1.03], [.385, -W * .96], [R - .035, -W * .80], [R - .022, -W * .45], [R - .018, 0], [R - .022, W * .45], [R - .035, W * .80], [.385, W * .96], [.33, W * 1.03], [.27, W * 1.04], [.225, W * .98], [.205, W * .80]];
  const lt = lathe(pr.map(p => [p[0], p[1]]), s); k.add(lt, RUB, M4(0, 0, 0, 0, 0, Math.PI / 2));
  const n = q > .6 ? 26 : q > .3 ? 13 : 0; const block = (a: number, x: number, w: number, l: number, skew: number, r: number, h: number, tilt = 0) => {
    const g = new THREE.BoxGeometry(w, h, l), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const t = P.getY(i) > 0 ? .80 : 1; P.setX(i, P.getX(i) * t + P.getZ(i) * skew); P.setZ(i, P.getZ(i) * t); }
    const M = new THREE.Matrix4().makeRotationX(a).multiply(M4(x, r, 0, 0, 0, tilt)); k.add(g, { c: 0x292623, m: 0, r: .86 }, M, true);
  };
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, st = Math.PI / n; const h = .032; block(a, -.040, .066, .062, .35, R - .012, h); block(a + st, .040, .066, .062, -.35, R - .012, h); block(a + st * .5, -.108, .052, .070, .5, R - .020, h, .22); block(a + st * 1.5, .108, .052, .070, -.5, R - .020, h, -.22); if (q > .6) { block(a, -W * .96, .024, .055, 0, R - .062, .05, .95); block(a + st, W * .96, .024, .055, 0, R - .062, .05, -.95); block(a + st, -W * .90, .03, .05, 0, R - .040, .045, .6); block(a, W * .90, .03, .05, 0, R - .040, .045, -.6); } }
  return k;
}
function wheel(q: number, side: number): Kit { // side: +1 outer face towards +X
  const k = tyre(q), s = q > .6 ? 44 : 26, o = side; const X = Math.PI / 2;
  const rot = (x: number) => M4(x * o, 0, 0, 0, 0, -X * o);
  k.add(lathe([[.213, -.135], [.222, -.13], [.205, -.10], [.190, -.06], [.188, .05], [.205, .10], [.222, .128], [.213, .134], [.196, .10], [.180, .05], [.180, -.06], [.196, -.10], [.213, -.135]], s), { c: 0x26282b, m: .9, r: .38 }, rot(0));
  k.add(lathe([[.196, .128], [.232, .128], [.238, .138], [.232, .150], [.200, .150], [.196, .128]], s), ALU, rot(0)); // beadlock ring
  if (q > .6) for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; k.add(cyl(.0065, .0065, .012, 6), RAW, M4(.156 * o, Math.cos(a) * .216, Math.sin(a) * .216, 0, 0, X)); }
  const sp = 8; for (let i = 0; i < sp; i++) { const a = i / sp * Math.PI * 2; const g = rbox(.030, .150, .040, .008); const M = new THREE.Matrix4().makeRotationX(a).multiply(M4(.075 * o, .118, 0, 0, 0, .28 * o)); k.add(g, { c: 0x2b2d31, m: .9, r: .32 }, M); const M2 = new THREE.Matrix4().makeRotationX(a + .19).multiply(M4(.068 * o, .125, 0, .24, 0, .28 * o)); if (q > .6) k.add(rbox(.02, .13, .018, .005), { c: 0x2b2d31, m: .9, r: .32 }, M2); }
  k.add(cyl(.062, .075, .05, s / 2), { c: 0x2b2d31, m: .9, r: .32 }, rot(.075)); k.add(cyl(.030, .034, .04, 16), RED, rot(.108));
  if (q > .6) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; k.add(cyl(.009, .009, .022, 6), CHR, M4(.105 * o, Math.cos(a) * .049, Math.sin(a) * .049, 0, 0, X)); }
  k.add(cyl(.150, .150, .010, s), { c: 0x7a7470, m: 1, r: .38 }, rot(-.055)); k.add(cyl(.082, .082, .016, 20), RAW, rot(-.055));
  if (q > .6) for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; k.add(cyl(.006, .006, .012, 6), DARK, M4(-.055 * o, Math.cos(a) * .118, Math.sin(a) * .118, 0, 0, X)); }
  return k;
}

const mir = (p: THREE.Vector3) => V(-p.x, p.y, p.z);
function chassis(q: number): { kit: Kit; paint: Kit } {
  const k = new Kit(), P = new Kit(), hi = q > .6, S = hi ? 10 : 6; const T = .0235, t2 = .017;
  const tb = (pts: THREE.Vector3[], r = T, both = true, m = STEEL) => { const g = bar(pts, r, S, .10); k.add(g, m); if (both) k.add(bar(pts.map(mir), r, S, .10), m); };
  // main cage
  tb([V(.60, -.20, .72), V(.63, .40, .70), V(.515, 1.08, .14), V(.515, 1.13, -.58), V(.44, .50, -1.78), V(.40, .06, -1.86)]);
  tb([V(.66, -.22, -.54), V(.70, .45, -.58), V(.52, 1.12, -.58), V(-.52, 1.12, -.58), V(-.70, .45, -.58), V(-.66, -.22, -.54)], T, false);
  tb([V(.515, 1.08, .15), V(-.515, 1.08, .15)], T, false); tb([V(.62, .43, .69), V(-.62, .43, .69)], T, false); tb([V(0, 1.085, .15), V(0, 1.13, -.58)], t2, false);
  tb([V(.60, -.20, .72), V(.735, -.19, .52), V(.75, -.19, -.42), V(.66, -.22, -.54)]); tb([V(.63, .22, .70), V(.755, .20, .46), V(.765, .20, -.38), V(.69, .28, -.57)]); tb([V(.75, -.18, .35), V(.765, .19, -.25)], t2);
  tb([V(.42, -.25, 1.18), V(.44, -.27, -.6), V(.36, -.20, -1.80)]); tb([V(.30, -.18, 1.92), V(.42, -.25, 1.18)]);
  // nose and front shock hoop
  tb([V(.61, .38, .70), V(.40, .40, 1.32), V(.25, .06, 2.02), V(.27, -.16, 1.95), V(.42, -.25, 1.2)]); tb([V(.40, -.2, 1.42), V(.39, .47, 1.40), V(-.39, .47, 1.40), V(-.40, -.2, 1.42)], T, false);
  tb([V(.39, .46, 1.40), V(.60, .42, .70)], t2); tb([V(.25, .05, 2.02), V(-.25, .05, 2.02)], t2, false);
  tb([V(.20, -.12, 1.95), V(.34, -.10, 2.20), V(.34, .10, 2.22), V(-.34, .10, 2.22), V(-.34, -.10, 2.20), V(-.20, -.12, 1.95)], T, false, { c: 0xa9abad, m: 1, r: .4 }); tb([V(.14, -.10, 2.205), V(.14, .10, 2.215)], t2, true, { c: 0xa9abad, m: 1, r: .4 });
  // rear structure
  tb([V(.52, 1.10, -.60), V(.69, .10, -.56)], t2); tb([V(.46, .62, -1.55), V(-.46, .62, -1.55)], T, false); tb([V(.44, .50, -1.78), V(-.44, .50, -1.78)], T, false); tb([V(.40, .06, -1.86), V(-.40, .06, -1.86)], T, false); tb([V(.52, 1.05, -.72), V(-.45, .60, -1.60)], t2); tb([V(.68, -.1, -.56), V(.45, .52, -1.70)], t2); tb([V(.68, .35, -.58), V(.42, .02, -1.84)], t2);
  tb([V(.40, .06, -1.86), V(.36, -.20, -1.80)]); tb([V(.36, -.20, -1.80), V(-.36, -.20, -1.80)], T, false); tb([V(.60, .72, -.60), V(-.60, .1, -.57)], t2);
  // rear bumper
  tb([V(.36, -.12, -1.84), V(.40, -.10, -2.06), V(-.40, -.10, -2.06), V(-.36, -.12, -1.84)], T, false, { c: 0xa9abad, m: 1, r: .4 }); tb([V(.40, .30, -1.83), V(.40, .28, -2.06), V(.40, -.10, -2.06)], T, true, { c: 0xa9abad, m: 1, r: .4 });
  // weld gussets
  if (hi) for (const [x, y, z, a] of [[.545, 1.02, .19, .5], [.525, 1.05, -.54, 0], [.64, .36, .70, .9], [.46, .56, -1.66, .4]] as number[][]) k.sym(rbox(.006, .09, .09, .002), STEEL, M4(x, y, z, a));
  // floor, skid plate, firewall
  k.add(rbox(1.30, .012, 1.45, .004), { c: 0x6f7378, m: .95, r: .5 }, V(0, -.265, .02)); k.add(rbox(.82, .012, .82, .004), ALU, M4(0, -.215, 1.55, -.17)); k.add(rbox(.80, .012, 1.2, .004), { c: 0x6f7378, m: .95, r: .5 }, M4(0, -.235, -1.20, .045)); k.add(rbox(1.20, .78, .012, .004), DARK, M4(0, .12, -.52, -.06)); k.add(rbox(1.12, .52, .012, .004), DARK, M4(0, .06, .76));
  // ---- painted body
  const hood = (u: number, v: number) => { const a = (v - .5) * Math.PI, z = .50 + 1.52 * u, w = .625 - .345 * Math.pow(u, 1.25), yt = .505 - .10 * u - .31 * Math.pow(u, 2.6), yb = .20 - .26 * u, sn = Math.sin(a), cs = Math.cos(a); const x = w * Math.sign(sn) * Math.pow(Math.abs(sn), .62); let y = yb + (yt - yb) * Math.pow(Math.max(cs, 0), .48); y += .032 * Math.exp(-((Math.abs(x) - .24) ** 2) / .004) * (1 - u) * Math.sin(Math.PI * Math.min(1, u * 1.4 + .15)); return V(x, y, z - .10 * Math.abs(sn) ** 3 * (1 - u) + .03 * cs * u); };
  P.add(panel((u, v) => hood(u, 1 - v), hi ? 30 : 12, hi ? 36 : 16), STEEL);
  const door = (u: number, v: number) => { const z = .66 - 1.24 * u, top = .30 + .10 * Math.sin(u * Math.PI) - .06 * u + .16 * Math.pow(u, 6), y = -.21 + (top + .21) * v; const x = .775 + .055 * Math.sin(Math.PI * u) + .030 * Math.sin(v * Math.PI) - .06 * Math.pow(v, 4) - .13 * Math.pow(Math.max(0, (.12 - u) / .12), 2) + .012 * Math.exp(-((v - .55 + .15 * u) ** 2) / .003); return V(x, y, z); };
  const dg = panel(door, hi ? 28 : 12, hi ? 16 : 8); P.sym(dg, STEEL);
  const quarter = (u: number, v: number) => { const z = -.60 - .82 * u, top = .60 - .05 * u + .05 * Math.sin(u * 3), bot = .12 + .24 * u; const y = bot + (top - bot) * v; return V(.735 - .20 * u + .05 * Math.sin(v * Math.PI) - .10 * v * v, y, z); }; P.sym(panel(quarter, hi ? 16 : 8, hi ? 12 : 6), STEEL);
  const roof = (u: number, v: number) => { const x = (.5 - v) * 1.10; return V(x, 1.165 - .10 * Math.pow(Math.abs(x) / .55, 3.2) + .03 * Math.sin(u * Math.PI) - .035 * Math.pow(1 - u, 2) + .012 * Math.exp(-((Math.abs(x) - .27) ** 2) / .002), .23 - .86 * u); }; P.add(panel((u, v) => roof(u, v), hi ? 18 : 8, hi ? 28 : 12), STEEL);
  k.add(panel((u, v) => { const p = hood(u * .10, 1 - v); return V(p.x * 1.012, p.y + .008, p.z - .045 * (1 - u)); }, 4, 36, .02), PLA);
  // ---- fascia, lights
  k.add(panel((u, v) => { const a = (v - .5) * Math.PI; return V(-.262 * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), .6) * (1 - u * .02), -.055 + (.155) * Math.pow(Math.max(Math.cos(a), 0), .5) - .12 * u, 2.028 - .02 * u); }, 2, 24), PLA); if (hi) for (let i = 0; i < 7; i++) k.add(rbox(.40, .007, .014, .003), RAW, V(0, .055 - i * .022, 2.035));
  const pod = (x: number, y: number, z: number, r: number, rx = 0) => { const X = Math.PI / 2; k.add(cyl(r, r * .82, .062, hi ? 24 : 12), DARK, M4(x, y, z, X + rx)); k.add(tor(r * .97, .006, 8, hi ? 24 : 12), RAW, M4(x, y - Math.sin(rx) * .032, z + .032, rx)); k.add(cyl(r * .92, r * .92, .004, hi ? 24 : 12), LENS, M4(x, y - Math.sin(rx) * .03, z + .031, X + rx)); if (hi) { for (let i = 0; i < 6; i++) k.add(rbox(r * 1.5, .004, .05, .001), DARK, M4(x, y - r * .8 + i * r * .32, z - .038)); k.add(bar([V(x, y - r, z - .01), V(x, y - r - .05, z - .02)], .008, 6), RAW); } };
  pod(.155, .215, 2.135, .068); pod(-.155, .215, 2.135, .068); pod(.42, .57, 1.36, .058); pod(-.42, .57, 1.36, .058);
  k.add(rbox(.92, .062, .06, .012), DARK, M4(0, 1.215, .235)); k.add(rbox(.89, .040, .006, .002), LENS, M4(0, 1.215, .267)); if (hi) for (let i = 0; i < 18; i++) k.add(rbox(.004, .042, .008, .001), DARK, V(-.425 + i * .05, 1.215, .271)); k.sym(rbox(.03, .06, .03, .004), RAW, M4(.40, 1.165, .22));
  k.sym(rbox(.13, .035, .02, .006), TAIL, M4(.33, .53, -1.815)); k.add(rbox(.30, .03, .02, .006), { ...TAIL, c: 0xff7a00 }, V(0, .66, -1.585));
  // ---- cockpit
  const seat = (sx: number) => {
    const sh = (u: number, v: number) => { const x = (v - .5) * 2, s = u * 1.30; let y, z; if (s < .5) { z = .30 - s * .95; y = -.10 - .05 * Math.sin(s * 3) + .07 * Math.abs(x) ** 3; } else { const t = (s - .5) / .8; z = -.175 - .19 * t - .02 * Math.sin(t * 5); y = -.13 + .92 * t; z += .10 * Math.abs(x) ** 3 * (1 - .35 * t); } const w = .245 - .07 * smoothT(s) - .05 * Math.max(0, s - 1.05); return V(sx + x * w, y, z); };
    k.add(panel((u, v) => sh(u, v), hi ? 26 : 10, hi ? 14 : 8, .045), FAB); k.add(rbox(.19, .14, .09, .03, 2), { c: 0x7c130d, m: 0, r: .9 }, M4(sx, .70, -.345, -.2));
    for (const d of [-.085, .085]) { k.add(panel((u, v) => V(sx + d + (v - .5) * .046, .60 - .58 * u, -.265 + .10 * Math.sin(u * 2.6) + .20 * u * u), 10, 1, .004), { c: 0xb3150f, m: 0, r: .85 }); } k.add(rbox(.07, .07, .02, .01), CHR, M4(sx, .08, .02, -.5));
  };
  const smoothT = (s: number) => { const t = Math.min(1, Math.max(0, (s - .5) / .7)); return t * t * (3 - 2 * t); };
  seat(.29); seat(-.29);
  k.add(rbox(1.08, .20, .10, .03, 2), PLA, M4(0, .37, .63, .25)); k.add(rbox(.30, .035, .16, .01), PLA, M4(.29, .485, .60, .15));
  if (hi) { for (const [x, r] of [[.36, .046], [.24, .046], [.13, .03], [.06, .03]]) { k.add(cyl(r, r, .02, 20), ALU, M4(x, .40, .572, Math.PI / 2 + .25)); k.add(cyl(r * .88, r * .88, .022, 20), { c: 0x0c0f12, m: 0, r: .25 }, M4(x, .40, .571, Math.PI / 2 + .25)); for (let i = 0; i < 9; i++) { const a = -2.2 + i * .55; k.add(rbox(.0022, r * .20, .001, .0004), { c: 0xf4efe2, m: 0, r: .5, e: .05 }, new THREE.Matrix4().copy(M4(x, .40, .5595, .25)).multiply(M4(Math.sin(a) * r * .72, Math.cos(a) * r * .72, 0, 0, 0, -a))); } k.add(rbox(.0032, r * .8, .001, .0004), { c: 0xff5a1f, m: 0, r: .5, e: .12 }, new THREE.Matrix4().copy(M4(x, .40, .5585, .25)).multiply(M4(-r * .2, r * .2, 0, 0, 0, .8))); } for (let i = 0; i < 8; i++) k.add(rbox(.02, .03, .02, .004), i % 3 ? CHR : RED, M4(-.10 - i * .045, .40, .572, .25)); k.add(rbox(.24, .15, .018, .008), PLA, M4(-.33, .52, .60, .3)); k.add(rbox(.216, .126, .004, .002), { c: 0x101a20, m: 0, r: .2 }, M4(-.33, .5215, .591, .3)); for (let i = 0; i < 9; i++) k.add(rbox(.004, .030 , .001, .0004), { c: 0xff7a3a, m: 0, r: .5, e: .10 }, new THREE.Matrix4().copy(M4(-.33, .5215, .588, .3)).multiply(M4(-.08 + i * .020, Math.sin(i * .9) * .028, 0, 0, 0, -1.2 + Math.cos(i * .9) * .7))); }
  k.add(rbox(.14, .14, 1.02, .03), PLA, V(0, -.18, .08)); k.add(bar([V(0, -.12, .12), V(.02, .16, .08)], .010, 8), CHR); k.add(sph(.026, 14, 10), RED, V(.02, .18, .08)); k.add(bar([V(.29, .12, .66), V(.29, .27, .40)], .016, 10), RAW);
  if (hi) for (const x of [.21, .29, .37]) { k.add(rbox(.05, .08, .012, .004), ALU, M4(x, -.10, .66, -.5)); k.add(bar([V(x, -.09, .67), V(x, .06, .74)], .007, 6), RAW); }
  k.add(cyl(.055, .055, .32, 20), RED, M4(-.29, -.16, .42, 0, 0, Math.PI / 2)); k.add(cyl(.05, .05, .02, 16), CHR, M4(-.12, -.16, .42, 0, 0, Math.PI / 2)); // extinguisher
  // ---- crew
  for (const [sx, c, hc] of [[.29, 0x1d2430, 0xe9e6df], [-.29, 0x1d2430, 0xb8231a]]) {
    const suit: Mat = { c, m: 0, r: .92 }; k.add(sph(1, 20, 14), suit, M4(sx, .22, -.13, -.18, 0, 0, .185, .33, .135));
    for (const d of [-1, 1]) { k.add(sph(.078, 14, 10), suit, V(sx + d * .165, .42, -.13)); k.add(bar([V(sx + d * .09, -.02, -.02), V(sx + d * .11, .10, .36), V(sx + d * .09, -.14, .64)], .072, 12, .14), suit); k.add(rbox(.085, .075, .22, .02), DARK, M4(sx + d * .09, -.17, .68, -.35)); }
    k.add(cyl(.058, .07, .12, 14), suit, V(sx, .51, -.13)); k.add(rbox(.26, .035, .17, .015), PLA, V(sx, .515, -.14)); // HANS
    const hm: Mat = { c: hc, m: .1, r: .22 }; k.add(sph(1, 28, 20), hm, M4(sx, .685, -.125, 0, 0, 0, .128, .142, .155)); k.add(rbox(.15, .075, .11, .03, 2), hm, M4(sx, .612, -.005, .1)); k.add(sph(1, 28, 12, Math.PI * .14, Math.PI * .72, Math.PI * .36, Math.PI * .24), { c: 0x0a0d12, m: .9, r: .08 }, M4(sx, .685, -.122, 0, 0, 0, .1315, .145, .1595)); k.add(rbox(.17, .008, .07, .003), hm, M4(sx, .785, .02, .18)); k.add(cyl(.018, .018, .10, 10), PLA, M4(sx + .1, .70, -.23, .6));
  }
  if (true) { // co-driver's hands on the grab bar
    k.add(bar([V(-.50, .27, .42), V(-.08, .27, .42)], .012, 8), RAW); for (const d of [-1, 1]) { k.add(bar([V(-.29 + d * .17, .42, -.12), V(-.29 + d * .25, .20, .10), V(-.29 + d * .12, .27, .40)], .046, 10, .08), { c: 0x1d2430, m: 0, r: .92 }); k.add(sph(.045, 10, 8), DARK, V(-.29 + d * .12, .275, .42)); }
  }
  // ---- engine bay
  const ez = -1.10; k.add(rbox(.30, .26, .54, .03, 2), { c: 0x55585c, m: .9, r: .55 }, V(0, .02, ez)); k.add(rbox(.24, .11, .46, .03), DARK, V(0, -.15, ez));
  for (const d of [-1, 1]) {
    k.add(rbox(.13, .20, .52, .02), { c: 0x9a9da1, m: .95, r: .45 }, M4(d * .165, .15, ez, 0, 0, d * -.75)); k.add(rbox(.10, .075, .50, .024, 2), RED, M4(d * .232, .225, ez, 0, 0, d * -.75)); if (hi) for (let i = 0; i < 6; i++) k.add(cyl(.007, .007, .02, 6), CHR, M4(d * (.262 + (i % 2 ? .02 : -.03)), .262 + (i % 2 ? -.03 : .02), ez - .2 + i * .08, 0, 0, d * -.75));
    for (let i = 0; i < 4; i++) { const z = ez - .195 + i * .13; k.add(bar([V(d * .06, .20, z), V(d * .045, .33, z), V(d * .055, .40, z)], .026, hi ? 14 : 8), ALU); k.add(lathe([[.026, 0], [.028, .03], [.040, .055], [.044, .058]], hi ? 18 : 8), CHR, V(d * .055, .39, z)); k.add(bar([V(d * .24, .07, z), V(d * .37, .04, z - .02), V(d * .38, -.04, z - .10 - i * .03), V(d * .35, -.06, ez - .36)], .019, hi ? 10 : 6, .06), HOT); }
    k.add(bar([V(d * .35, -.06, ez - .30), V(d * .35, -.04, ez - .52), V(d * .30, .34, ez - .72), V(d * .28, .40, ez - .98)], .036, hi ? 16 : 8, .12), HOT); k.add(cyl(.062, .062, .30, hi ? 24 : 12), { c: 0x9d9fa1, m: 1, r: .3 }, M4(d * .29, .30, ez - .70, .35)); k.add(cyl(.042, .040, .07, 16, true), DARK, M4(d * .28, .405, ez - 1.0, Math.PI / 2 - .2));
    if (hi) for (let i = 0; i < 4; i++) k.add(bar([V(d * .26, .27, ez - .17 + i * .12), V(d * .12, .36, ez - .12 + i * .08), V(d * .02, .24, ez + .27)], .006, 6), { c: 0xc03010, m: 0, r: .6 });
  }
  for (const [x, y, r] of [[0, -.02, .078], [.12, .14, .045], [-.12, .13, .05], [0, .20, .04]]) { k.add(cyl(r, r, .035, 24), RAW, M4(x, y, ez + .305, Math.PI / 2)); k.add(cyl(r * .4, r * .4, .045, 12), DARK, M4(x, y, ez + .305, Math.PI / 2)); }
  k.add(rbox(.34, .26, .36, .05, 2), { c: 0x7e8286, m: .9, r: .5 }, V(0, -.06, ez - .42)); k.sym(cyl(.07, .085, .12, 18), RAW, M4(.21, -.08, -1.42, 0, 0, Math.PI / 2)); if (hi) for (let i = 0; i < 6; i++) k.add(rbox(.36, .27, .01, .004), { c: 0x7e8286, m: .9, r: .5 }, V(0, -.06, ez - .28 - i * .055));
  // front diff + rack
  k.add(sph(1, 18, 12), RAW, M4(0, -.10, 1.46, 0, 0, 0, .13, .11, .14)); k.add(bar([V(0, -.12, 1.3), V(0, -.16, -.7)], .026, 10), RAW); k.add(bar([V(.32, .02, 1.60), V(-.32, .02, 1.60)], .026, 10), ALU);
  // radiators and fans behind the cage
  k.add(rbox(.66, .34, .06, .01), DARK, M4(0, .82, -1.06, -.62)); if (hi) for (let i = 0; i < 16; i++) k.add(rbox(.64, .004, .062, .001), RAW, new THREE.Matrix4().copy(M4(0, .82, -1.06, -.62)).multiply(M4(0, -.155 + i * .0206, 0)));
  // fuel cell, tool roll
  k.add(rbox(.62, .24, .22, .03, 2), { c: 0x2a2c2e, m: .2, r: .6 }, V(0, .05, -.68)); 
  // spare on the back, whip aerials, mirrors, mudflaps
  const sp = wheel(q, 1); k.merge(sp, M4(0, .70, -1.62, -.95, 0, Math.PI / 2)); 
  k.add(bar([V(-.44, .62, -1.55), V(-.46, 1.6, -1.72), V(-.46, 2.55, -2.02)], .006, 6, .5), { c: 0xd8d8d0, m: 0, r: .5 });
  k.sym(rbox(.12, .075, .02, .01), DARK, M4(.72, .72, .47, 0, .2)); k.sym(rbox(.108, .063, .004, .002), CHR, M4(.722, .72, .457, 0, .2)); k.sym(bar([V(.60, .62, .54), V(.70, .69, .48)], .008, 6), DARK);
  // window net + bolts
  if (hi) { for (let i = 0; i < 6; i++) k.sym(bar([V(.72 - i * .028, .42 + i * .105, -.50), V(.70 - i * .022, .40 + i * .105, .12 - i * .012)], .0045, 4), { c: 0x101113, m: 0, r: .95 }); for (let i = 0; i < 7; i++) k.sym(bar([V(.715 - .0, .40, -.48 + i * .10), V(.545, 1.02, -.48 + i * .085)], .0045, 4), { c: 0x101113, m: 0, r: .95 }); for (let i = 0; i < 8; i++) k.sym(cyl(.008, .008, .006, 6), CHR, M4(.835 - Math.abs(i - 3.5) * .006, -.14, .55 - i * .145, 0, 0, Math.PI / 2)); }
  return { kit: k, paint: P };
}

// suspension parts are modelled from (0,0,0) to (0,0,1) metres and stretched between their joints
function links(q: number) {
  const s = q > .6 ? 10 : 6, z = (f: (k: Kit) => void) => { const k = new Kit(); f(k); return k.geo(); };
  return {
    aarm: z(k => { for (const d of [-1, 1]) k.add(bar([V(0, d * .17, 0), V(0, 0, .97)], .017, s), { c: 0xb0201a, m: .5, r: .4 }); k.add(bar([V(0, -.11, .36), V(0, .11, .36)], .013, s), { c: 0xb0201a, m: .5, r: .4 }); for (const d of [-1, 1]) k.add(cyl(.026, .026, .06, 12), RAW, M4(0, d * .17, 0)); k.add(sph(.03, 10, 8), RAW, V(0, 0, .98)); }),
    trail: z(k => { k.add(bar([V(0, 0, 0), V(0, .05, .35), V(0, .02, 1)], .032, s, .2), { c: 0xb0201a, m: .5, r: .4 }); k.add(bar([V(0, -.05, .05), V(0, -.06, .5), V(0, 0, 1)], .022, s, .2), { c: 0xb0201a, m: .5, r: .4 }); for (let i = 1; i < 5; i++) k.add(rbox(.008, .09, .05, .002), { c: 0xb0201a, m: .5, r: .4 }, V(0, 0, i * .18)); k.add(cyl(.035, .035, .08, 14), RAW, M4(0, 0, 0, 0, 0, Math.PI / 2)); }),
    rod: z(k => { k.add(bar([V(0, 0, 0), V(0, 0, 1)], .011, s), CHR); k.add(sph(.021, 10, 8), RAW); k.add(sph(.021, 10, 8), RAW, V(0, 0, 1)); }),
    axle: z(k => { k.add(bar([V(0, 0, 0), V(0, 0, 1)], .019, s), RAW); for (const e of [.02, .90]) k.add(lathe([[.055, 0], [.058, .02], [.044, .04], [.05, .055], [.036, .07], [.04, .085], [.024, .10]], 16), RUB, M4(0, 0, e + (e > .5 ? .08 : 0), e > .5 ? -Math.PI / 2 : Math.PI / 2)); }),
    body: z(k => { const X = Math.PI / 2; k.add(cyl(.036, .036, .34, 20), GOLD, M4(0, 0, .19, X)); k.add(cyl(.041, .041, .03, 20), DARK, M4(0, 0, .35, X)); k.add(cyl(.022, .022, .24, 14), DARK, M4(.066, 0, .17, X)); k.add(rbox(.07, .03, .04, .008), DARK, V(.03, 0, .06)); k.add(cyl(.024, .024, .06, 12), RAW, M4(0, 0, 0, 0, 0, X)); if (q > .6) for (let i = 0; i < 9; i++) k.add(cyl(.0385, .0385, .003, 18), DARK, M4(0, 0, .10 + i * .018, X)); }),
    shaft: z(k => { const X = Math.PI / 2; k.add(cyl(.013, .013, .42, 12), CHR, M4(0, 0, .21, X)); k.add(cyl(.050, .046, .022, 20), ALU, M4(0, 0, .055, X)); k.add(cyl(.024, .024, .05, 12), RAW, M4(0, 0, 0, 0, 0, X)); k.add(cyl(.024, .020, .05, 12), { c: 0xc7a024, m: 0, r: .7 }, M4(0, 0, .10, X)); }),
    spring: z(k => { const p: THREE.Vector3[] = [], n = q > .6 ? 8 * 12 : 8 * 6; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2 * 7.5; p.push(V(Math.cos(a) * .050, Math.sin(a) * .050, i / n)); } k.add(bar(p, .0078, q > .6 ? 7 : 4, .0001), { c: 0xd8d2c4, m: .3, r: .35 }); }),
    upright: z(k => { k.add(rbox(.05, .28, .07, .012), ALU, V(0, 0, 0)); k.add(cyl(.05, .05, .09, 18), RAW, M4(.02, 0, 0, 0, 0, Math.PI / 2)); k.add(rbox(.055, .10, .15, .014, 2), { c: 0x9c1710, m: .3, r: .4 }, M4(.055, .105, -.055, .45)); k.add(rbox(.03, .03, .10, .006), ALU, V(-.01, -.02, .08)); }),
    steer: z(k => { k.add(tor(.150, .0155, 10, q > .6 ? 40 : 16), { c: 0x141416, m: 0, r: .85 }); for (const a of [0, 2.2, -2.2]) k.add(bar([V(0, 0, -.02), V(Math.sin(a + Math.PI) * .145, Math.cos(a + Math.PI) * .145, 0)], .010, 6), RAW); k.add(cyl(.032, .032, .03, 16), RED, M4(0, 0, -.01, Math.PI / 2)); k.add(rbox(.03, .012, .006, .002), { c: 0xffc21a, m: 0, r: .6 }, V(0, .150, .014)); }),
    arm: z(k => { k.add(bar([V(0, 0, 0), V(0, 0, 1)], .043, s), { c: 0x1d2430, m: 0, r: .92 }); k.add(sph(.047, 12, 8), { c: 0x1d2430, m: 0, r: .92 }); }),
    hand: z(k => { k.add(sph(1, 12, 10), DARK, M4(0, 0, 0, 0, 0, 0, .042, .05, .042)); })
  };
}

let cache: Record<string, any> = {};
function parts(q: number) { const key = 'q' + q; if (!cache[key]) { LOD.k = q > .6 ? 1 : q > .3 ? .5 : .28; const c = chassis(q); cache[key] = { kit: c.kit.geo(), paint: c.paint.geo(), wl: wheel(q, 1).geo(), wr: wheel(q, -1).geo(), links: q > .6 ? links(q) : null }; if (q < .6) { /* far cars: suspension folded into the body mesh */ } LOD.k = 1; } return cache[key]; }
export const partStats = () => Object.fromEntries(Object.entries(cache).map(([k, p]) => [k, ['kit', 'paint', 'wl'].map(n => Math.round(p[n].attributes.position.count / 3))]));

export interface Livery { c1: number; c2: number; c3: number; num: string; name: string; }
export const LIVERIES: Livery[] = [
  { c1: 0xc8401a, c2: 0xefe6d6, c3: 0x16181b, num: '27', name: 'You' }, { c1: 0x1c4f8a, c2: 0xf2efe8, c3: 0x10141a, num: '08', name: 'A. Mehra' }, { c1: 0xe8e4da, c2: 0xb3231b, c3: 0x1a1b1d, num: '51', name: 'J. Calder' },
  { c1: 0x2c6b4a, c2: 0xe9b949, c3: 0x121614, num: '14', name: 'R. Solano' }, { c1: 0x1a1b1e, c2: 0xd9d4c8, c3: 0x8f1a14, num: '99', name: 'K. Ito' }, { c1: 0xd9a514, c2: 0x17181a, c3: 0x17181a, num: '33', name: 'T. Okafor' }
];
function decal(l: Livery) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d')!; x.clearRect(0, 0, 1024, 512);
  x.fillStyle = '#f3f0e8'; x.beginPath(); x.roundRect(20, 20, 330, 300, 26); x.fill(); x.fillStyle = '#121315'; x.font = 'italic 900 270px "Barlow Condensed", "Arial Narrow", Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(l.num, 180, 182, 290);
  x.fillStyle = '#141517'; x.beginPath(); x.roundRect(366, 20, 456, 290, 18); x.fill(); x.fillStyle = '#f3f0e8'; x.textAlign = 'left'; x.font = 'italic 800 76px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText('MESA SHOCKS', 384, 70, 420); x.font = '700 62px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText('OCHRE OIL CO.', 384, 160, 420); x.fillStyle = '#d2481f'; x.fillRect(380, 212, 428, 82); x.fillStyle = '#f3f0e8'; x.fillText('DRIFTSTONE', 398, 256, 392);
  x.fillStyle = '#f3f0e8'; x.font = 'italic 800 120px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText('RED CANYON', 20, 420); x.font = '600 60px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(l.name === 'You' ? 'DRIVER 27' : l.name.toUpperCase(), 640, 425);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const _x = V(0, 0, 0), _y = V(0, 0, 0), _z = V(0, 0, 0), _m = new THREE.Matrix4();
function place(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, ref: THREE.Vector3, stretch = true, sx = 1) { // z axis a->b, y axis close to ref
  _z.subVectors(b, a); const L = _z.length(); _z.multiplyScalar(1 / L); _x.crossVectors(ref, _z).normalize(); _y.crossVectors(_z, _x); _m.makeBasis(_x, _y, _z); o.quaternion.setFromRotationMatrix(_m); o.position.copy(a); o.scale.set(sx, 1, stretch ? L : 1); return L;
}
const FWD = V(0, 0, 1), UP = V(0, 1, 0), LEFT = V(1, 0, 0);

export class Buggy {
  root = new THREE.Group(); wheels: THREE.Object3D[] = []; spins: THREE.Object3D[] = []; u: any; light = { value: 6 }; flame: Flame; private L: any[] = []; private detail: THREE.Object3D[] = []; steerW: THREE.Object3D; private arms: THREE.Object3D[] = []; flag: THREE.Mesh; lod: THREE.Object3D[][] = [[], [], []]; paint: THREE.MeshPhysicalMaterial; private cur = 0; private hubs = HUBS.map(h => h.clone());
  constructor(public liv: Livery, booster: Booster = BOOSTERS[0], steps = 22, player = false) {
    this.u = { uDirt: { value: .12 }, uC1: { value: new THREE.Color(liv.c1) }, uC2: { value: new THREE.Color(liv.c2) }, uC3: { value: new THREE.Color(liv.c3) } };
    const km = kitMat(this.u, this.light), wm = kitMat(this.u, this.light, 1), pm = paintMat(this.u); this.paint = pm; this.km = km; this.full = player;
    const A = parts(1), B = parts(.4), C = parts(.2), sh = (o: THREE.Mesh) => { o.castShadow = false; o.receiveShadow = true; return o; }, px = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, km); m.castShadow = m.receiveShadow = true; m.layers.set(3); return m; }; // px: seen by the sun only
    for (const [i, p] of [A, B, C].entries()) { if (!i && !player) continue; const a = sh(new THREE.Mesh(p.kit, km)), b = sh(new THREE.Mesh(p.paint, pm)); this.root.add(a, b); this.lod[i].push(a, b); } { const P = player ? B : C; this.root.add(px(P.kit), px(P.paint)); }
    // wheels
    for (let i = 0; i < 4; i++) { const w = new THREE.Group(), s = new THREE.Group(); for (const [q, p] of [A, B, C].entries()) { if (!q && !player) continue; const m = sh(new THREE.Mesh(i % 2 ? p.wr : p.wl, wm)); s.add(m); this.lod[q].push(m); } s.add(px(i % 2 ? C.wr : C.wl)); w.add(s); if (player) { const up = sh(new THREE.Mesh(A.links.upright, km)); up.position.x = i % 2 ? .10 : -.10; up.scale.x = i % 2 ? -1 : 1; w.add(up); this.detail.push(up); } this.root.add(w); this.wheels.push(w); this.spins.push(s); }
    const L = player ? A.links : (cache.simple ||= (() => { LOD.k = .5; const l = links(.4); LOD.k = 1; return l; })()); const lk = (n: string) => { const m = sh(new THREE.Mesh(L[n], km)); this.root.add(m); this.detail.push(m); return m; };
    for (let i = 0; i < 4; i++) { const f = i < 2; this.L.push(f ? { lo: lk('aarm'), up: lk('aarm'), tie: lk('rod'), ax: lk('axle'), body: lk('body'), shaft: lk('shaft'), spr: lk('spring') } : { lo: lk('trail'), up: lk('rod'), tie: lk('rod'), ax: lk('axle'), body: lk('body'), shaft: lk('shaft'), spr: lk('spring') }); }
    this.steerW = lk('steer'); this.steerW.position.set(.29, .375, .335); this.steerW.rotation.x = -.52 + Math.PI; for (let i = 0; i < 6; i++) this.arms.push(lk(i < 4 ? 'arm' : 'hand'));
    if (player) { const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const x = c.getContext('2d')!; x.translate(512, 512); x.fillStyle = '#d9d2c2'; x.font = '800 74px "Barlow Condensed","Arial Narrow",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const [t, a0] of [['MESA CRAWLER', 0], ['35 x 12.50 R15', Math.PI]] as [string, number][]) { const st = .118; [...t].forEach((ch, i) => { x.save(); x.rotate(a0 + (i - (t.length - 1) / 2) * st); x.fillText(ch, 0, -412); x.restore(); }); } x.strokeStyle = 'rgba(217,210,194,.5)'; x.lineWidth = 3; for (const r of [366, 460]) { x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const tm = patch(new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { key: 'letter', frag: 'diffuseColor.a *= .82 * smoothstep(.72, .38, texture2D(uNoise, vWP.yz * .9 + vWP.x).r);' }); for (let i = 0; i < 4; i++) { const g = new THREE.RingGeometry(.262, .372, 48, 1), P = g.attributes.position, T = g.attributes.uv; for (let k = 0; k < P.count; k++) { const u = P.getX(k), v = P.getY(k); T.setXY(k, .5 + u / .372 * .455, .5 + v / .372 * .455); P.setZ(k, Math.hypot(u, v) > .33 ? .1615 : .1695); } g.computeVertexNormals(); const m = new THREE.Mesh(g, tm); m.receiveShadow = true; m.rotation.y = i % 2 ? -Math.PI / 2 : Math.PI / 2; this.spins[i].add(m); this.detail.push(m); } }
    // decals sit a few mm off the bodywork
    const dm = patch(new THREE.MeshStandardMaterial({ map: decal(liv), transparent: true, roughness: .5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { key: 'decal' });
    const dec = (x0: number, y0: number, x1: number, y1: number, f: (u: number, v: number) => THREE.Vector3, n = 10) => { const g = new THREE.PlaneGeometry(1, 1, n, n), P = g.attributes.position, T = g.attributes.uv; for (let i = 0; i < P.count; i++) { const u = P.getX(i) + .5, v = P.getY(i) + .5, p = f(u, v); P.setXYZ(i, p.x, p.y, p.z); T.setXY(i, (x0 + (x1 - x0) * u) / 1024, 1 - (y1 + (y0 - y1) * v) / 512); } g.computeVertexNormals(); const m = new THREE.Mesh(g, dm); m.receiveShadow = true; this.root.add(m); this.detail.push(m); };
    const dx = (z: number, y: number) => { const u = (.66 - z) / 1.24, top = .30 + .10 * Math.sin(u * Math.PI) - .06 * u + .16 * Math.pow(Math.max(u, 0), 6), v = (y + .21) / (top + .21); return .775 + .055 * Math.sin(Math.PI * u) + .030 * Math.sin(v * Math.PI) - .06 * Math.pow(v, 4) + .012 * Math.exp(-((v - .55 + .15 * u) ** 2) / .003) + .004; };
    dec(20, 20, 350, 320, (u, v) => { const z = .40 - .36 * u, y = -.09 + .33 * v; return V(dx(z, y), y, z); }); dec(20, 20, 350, 320, (u, v) => { const z = .04 + .36 * u, y = -.09 + .33 * v; return V(-dx(z, y), y, z); });
    dec(366, 20, 822, 310, (u, v) => { const z = -.02 - .46 * u, y = -.05 + .27 * v; return V(dx(z, y), y, z); }); dec(366, 20, 822, 310, (u, v) => { const z = -.48 + .46 * u, y = -.05 + .27 * v; return V(-dx(z, y), y, z); });
    dec(20, 20, 350, 320, (u, v) => { const x = -.21 + .42 * u, z = -.40 + .38 * v; return V(x, 1.176 + .03 * Math.sin((.23 - z) / .86 * Math.PI) - .10 * Math.pow(Math.abs(x) / .55, 3.2), z); });
    // whip flag
    const fg = new THREE.PlaneGeometry(.34, .21, 14, 6); fg.translate(-.17, 0, 0); this.flag = new THREE.Mesh(fg, patch(new THREE.MeshStandardMaterial({ color: liv.c1, side: THREE.DoubleSide, roughness: .8 }), { key: 'flag', vert: 'float fk = -position.x / .42; transformed.z += fk * .07 * sin(position.x * 16. + uTime * 19.) ; transformed.y += fk * .02 * sin(uTime * 13. + position.x * 7.) - fk * fk * .05;' }));  this.flag.position.set(-.46, 2.38, -1.98); this.flag.rotation.y = -Math.PI / 2; this.root.add(this.flag);
    this.flame = new Flame(booster, steps); this.root.add(this.flame.mesh); if (!player) this.root.traverse(o => { if ((o as any).isMesh && o !== this.flame.mesh) o.layers.enable(1); });
    this.cur = -1; this.setLod(0); this.pose([0, 1, 2, 3].map(() => ({ travel: 0, angle: 0 })), 0);
  }
  get lodNow() { return this.cur; } private near = true;
  setLod(l: number, near = true) { if (l === 0 && !this.full) l = 1; if (l === this.cur && near === this.near) return; this.cur = l; this.near = near; for (let k = 0; k < 3; k++) for (const o of this.lod[k]) o.visible = l === k; for (const o of this.detail) o.visible = near; }
  setBooster(b: Booster, steps: number) { this.root.remove(this.flame.mesh); this.flame = new Flame(b, steps); this.root.add(this.flame.mesh); }
  /** live rear-view mirrors for the cockpit camera */
  addMirrors(tex: THREE.Texture) { const mk = (w: number, h: number, u0: number, u1: number, x: number, y: number, z: number, ry: number, rx = 0) => { const g = new THREE.PlaneGeometry(w, h), T = g.attributes.uv; for (let i = 0; i < T.count; i++) T.setX(i, u1 + (u0 - u1) * T.getX(i)); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color: 0xc9d2d6 })); m.position.set(x, y, z); m.rotation.set(rx, Math.PI + ry, 0, 'YXZ'); this.root.add(m); this.mirrors.push(m); m.visible = false; };
    mk(.34, .092, 0, 1, .06, .915, .462, .16, .04); mk(.108, .063, .62, 1, -.7225, .72, .4525, -.2); mk(.108, .063, 0, .38, .7225, .72, .4525, .2); const f = new Kit(); f.add(rbox(.36, .108, .016, .008), PLA, M4(.06, .915, .471, -.04, .16)); f.add(bar([V(.05, .955, .475), V(.02, 1.02, .34), V(0, 1.085, .16)], .008, 6), RAW); const m = new THREE.Mesh(f.geo(), this.km); m.receiveShadow = true; this.root.add(m); this.mirrors.push(m); m.visible = false; }
  mirrors: THREE.Object3D[] = []; private full = false; private km: THREE.Material;
  setColor(hex: number) { this.u.uC1.value.setHex(hex); (this.flag.material as any).color.setHex(hex); }
  private a = V(0, 0, 0); private b = V(0, 0, 0); private c = V(0, 0, 0); private d = V(0, 0, 0);
  /** ws: upward hub movement in metres from rest and spin angle per wheel; steer: wheel angle (rad, + left) */
  pose(ws: { travel: number; angle: number }[], steer: number) {
    const { a, b, c, d } = this;
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? -1 : 1, f = i < 2, w = this.wheels[i], t = ws[i].travel, h = this.hubs[i]; h.copy(HUBS[i]); h.y += t; h.x -= s * t * t * .35; if (!f) h.z += t * t * .2; w.position.copy(h); const ack = steer * (f ? (steer * s > 0 ? 1.12 : .92) : 0); w.rotation.set(0, ack, -s * t * (f ? .10 : .05)); this.spins[i].rotation.x = ws[i].angle; if (this.cur > 1) continue; const L = this.L[i];
      if (f) {
        place(L.lo, a.set(s * .40, -.20, 1.44), b.set(h.x - s * .13, h.y - .12, h.z), FWD); place(L.up, a.set(s * .40, .06, 1.42), b.set(h.x - s * .14, h.y + .13, h.z - .01), FWD);
        c.set(h.x - s * .12 - Math.sin(ack) * .12, h.y - .02, h.z + .13 * Math.cos(ack)); place(L.tie, a.set(s * .32, .02, 1.60), c, UP); place(L.ax, a.set(s * .11, -.10, 1.46), b.set(h.x - s * .10, h.y, h.z), UP);
        a.set(s * .40, .47, 1.40); b.set(s * .40, -.20, 1.44).lerp(d.set(h.x - s * .13, h.y - .12, h.z), .62); b.y += .03;
      } else {
        place(L.lo, a.set(s * .60, -.16, -.56), b.set(h.x - s * .13, h.y, h.z), LEFT); place(L.up, a.set(s * .16, .06, -1.52), b.set(h.x - s * .13, h.y + .10, h.z - .02), UP); place(L.tie, a.set(s * .16, -.16, -1.52), b.set(h.x - s * .13, h.y - .10, h.z - .02), UP); place(L.ax, a.set(s * .22, -.08, -1.42), b.set(h.x - s * .10, h.y, h.z), UP);
        a.set(s * .50, .66, -1.12); b.set(s * .60, -.16, -.56).lerp(d.set(h.x - s * .13, h.y, h.z), .74); b.y += .04;
      }
      const len = a.distanceTo(b); place(L.body, a, b, FWD, false); d.subVectors(b, a).normalize(); c.copy(a).addScaledVector(d, .075); const e = this.d2.copy(b).addScaledVector(d, -.07); place(L.spr, c, e, FWD); place(L.shaft, b, a, FWD, false); void len;
    }
    if (this.cur < 2) { // driver's arms follow the wheel
      const sa = -steer * 3.2; this.steerW.rotation.z = sa; const W = this.steerW; for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, an = (i ? Math.PI : 0) + .15 * -s; a.set(Math.cos(an) * -.150, Math.sin(an) * .150, 0).applyQuaternion(W.quaternion).add(W.position); const hand = a; const sho = b.set(.29 + (hand.x > .29 ? 1 : -1) * .165, .42, -.13); c.addVectors(hand, sho).multiplyScalar(.5); const D = hand.distanceTo(sho), up = Math.sqrt(Math.max(.002, .31 * .31 - D * D / 4)); c.y -= up * .8; c.x += Math.sign(sho.x - .29) * up * .6; place(this.arms[i * 2], sho, c, UP); place(this.arms[i * 2 + 1], c, hand, UP, true); this.arms[4 + i].position.copy(hand); }
    }
  }
  private d2 = V(0, 0, 0);
}
void rng; void noise;
