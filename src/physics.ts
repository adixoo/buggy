// Rapier carries the rigid bodies; on top of it each wheel has its own spring, damper, spin and tyre model.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { H, N, CELL, height, baseHeight, latAt, widAt, sedAt, normalAt, clamp, lerp, smooth, track, TN, nearest, water } from './world';
import { Booster, BOOSTERS } from './boost';
import { HUBS, WHEEL_R } from './buggy';

export const G_TER = 0x0001, G_CAR = 0x0002, G_OBJ = 0x0004;
const grp = (m: number, f: number) => (m << 16) | f;
export const DT = 1 / 120;
export let world: RAPIER.World;
export async function initPhysics() {
  await RAPIER.init(); world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = DT; world.numSolverIterations = 4;
  (world as any).mapNewSoftBodies = () => {}; // after every step the wrapper re-lists every collider looking for soft-body changes; there are none here, and it was a third of all garbage
  const h = new Float32Array(N * N); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) h[i * N + j] = H[j * N + i];
  world.createCollider(RAPIER.ColliderDesc.heightfield(N - 1, N - 1, h, { x: (N - 1) * CELL, y: 1, z: (N - 1) * CELL }).setTranslation(-CELL / 2, 0, -CELL / 2).setFriction(.7).setCollisionGroups(grp(G_TER, G_CAR | G_OBJ)));
}
export function addRock(pts: Float32Array, p: THREE.Vector3, q: THREE.Quaternion) { const d = RAPIER.ColliderDesc.convexHull(pts); if (d) world.createCollider(d.setTranslation(p.x, p.y, p.z).setRotation(q).setFriction(.8).setCollisionGroups(grp(G_OBJ, G_CAR | G_OBJ))); }
export function addProp(p: THREE.Vector3, yaw: number, shape: 'tyre' | 'drum' | 'box' | 'post' | 'trunk', mass: number, nrm?: THREE.Vector3) {
  const Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw); if (nrm) Q.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm)); // stand square on sloping ground
  const b = world.createRigidBody((shape === 'post' || shape === 'trunk' ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(p.x, p.y, p.z).setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }).setLinearDamping(.25).setAngularDamping(.9).setCanSleep(true));
  const c = shape === 'tyre' ? RAPIER.ColliderDesc.cylinder(.12, .36) : shape === 'drum' ? RAPIER.ColliderDesc.cylinder(.44, .29) : shape === 'post' ? RAPIER.ColliderDesc.cylinder(3, .35) : shape === 'trunk' ? RAPIER.ColliderDesc.cylinder(1.7, .17) : RAPIER.ColliderDesc.cuboid(.94, .42, .24);
  if (shape === 'box') c.setMassProperties(mass, { x: 0, y: -.24, z: 0 }, { x: mass * .08, y: mass * .32, z: mass * .33 }, { x: 0, y: 0, z: 0, w: 1 }); else c.setMass(mass); // barriers are part-filled with water, so the weight sits low
  world.createCollider(c.setFriction(.8).setRestitution(.15).setCollisionGroups(grp(G_OBJ, G_TER | G_CAR | G_OBJ)), b); b.sleep(); return b;
}

const V = () => new THREE.Vector3();
const REST = HUBS.map(h => h.y);
const MASS = 1180, UPT = .27, DROOP = .15;      // bump travel and droop from the ride height
const SPEC = { kF: 25000, kR: 27500, cB: 1800, cR: 3300, arbF: 9500, arbR: 5000 };
const GEARS = [3.05, 2.05, 1.5, 1.16, .93], FINAL = 4.35, REV = -2.9;
const torque = (r: number) => { const x = r / 1000; return x < 1 ? 230 : Math.max(0, 300 + 128 * Math.min(x - 1, 3.2) - 9.5 * Math.pow(Math.max(0, x - 1.4), 2) - (x > 6.6 ? (x - 6.6) * 130 : 0)); };

export interface Wheel { comp: number; travel: number; omega: number; angle: number; load: number; slipX: number; slipY: number; slide: number; ground: boolean; px: number; py: number; pz: number; nx: number; ny: number; nz: number; loose: number; vx: number; wet: number; }
export class Car {
  body: RAPIER.RigidBody; w: Wheel[] = []; steer = 0; throttle = 0; brake = 0; hand = 0; steerIn = 0; gear = 1; rpm = 950; shiftT = 0; speed = 0; fwd = 0; assist = 1; load = 0; impact = 0; landed = 0; air = 0; power = 1; grip = 1; gCam = new THREE.Vector3();
  pos = V(); quat = new THREE.Quaternion(); vel = V(); ang = V(); f = V(); l = V(); u = V(); prevVel = V(); idx = 0; flip = 0; limiter = 0; booster: Booster = BOOSTERS[0]; boostIn = false; boosting = 0; fuel = 1; draft = 0; pop = 0;
  private a = V(); private b = V(); private c = V(); private n = V(); private F = V(); private sumF = V(); private sumT = V(); ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  // state one step back, for render interpolation
  p0 = V(); q0 = new THREE.Quaternion(); 
  constructor(public player: boolean) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setLinearDamping(0).setAngularDamping(.12).setCcdEnabled(true).setAdditionalMassProperties(MASS, { x: 0, y: -.10, z: -.13 }, { x: 1050, y: 1230, z: 420 }, { x: 0, y: 0, z: 0, w: 1 }));
    const c = (hx: number, hy: number, hz: number, x: number, y: number, z: number, r = .08) => world.createCollider(RAPIER.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r).setTranslation(x, y, z).setDensity(0).setFriction(.35).setRestitution(.12).setCollisionGroups(grp(G_CAR, G_TER | G_CAR | G_OBJ)), this.body);
    c(.74, .27, .75, 0, .03, 0); c(.40, .20, .62, 0, .02, 1.45); c(.44, .30, .62, 0, .16, -1.40); c(.52, .34, .36, 0, .80, -.22); for (const s of [-1, 1]) for (const z of [1.46, -1.42]) c(.13, .22, .36, s * .97, -.02, z, .1);
    for (let i = 0; i < 4; i++) this.w.push({ comp: 0, travel: 0, omega: 0, angle: Math.random() * 6, load: 0, slipX: 0, slipY: 0, slide: 0, ground: false, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0, loose: 0, vx: 0, wet: 0 });
  }
  place(i: number, lat = 0, sp = 0) {
    const t = track[((i % TN) + TN) % TN], x = t.x - t.tz * lat, z = t.z + t.tx * lat; const y = height(x, z) + .70; const yaw = Math.atan2(t.tx, t.tz); normalAt(x, z, this.n, 1.2);
    this.quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    this.body.setTranslation({ x, y, z }, true); this.body.setRotation(this.quat, true); this.body.setLinvel({ x: t.tx * sp, y: 0, z: t.tz * sp }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.w) { w.omega = sp / WHEEL_R; w.comp = 0; } this.gear = 1; this.rpm = 950; this.idx = i; this.steer = 0; this.sync(); this.p0.copy(this.pos); this.q0.copy(this.quat); this.flip = 0; this.prevVel.copy(this.vel); this.boosting = 0;
  }
  sync() { const t = this.body.translation(), r = this.body.rotation(), v = this.body.linvel(), w = this.body.angvel(); this.pos.set(t.x, t.y, t.z); this.quat.set(r.x, r.y, r.z, r.w); this.vel.set(v.x, v.y, v.z); this.ang.set(w.x, w.y, w.z); this.f.set(0, 0, 1).applyQuaternion(this.quat); this.l.set(1, 0, 0).applyQuaternion(this.quat); this.u.set(0, 1, 0).applyQuaternion(this.quat); this.speed = this.vel.length(); this.fwd = this.vel.dot(this.f); }
  /** one 1/120 s step: suspension, tyres, drivetrain, aero */
  step() {
    this.p0.copy(this.pos); this.q0.copy(this.quat); this.sync(); const dt = DT, { a, b, c, n, F, sumF, sumT } = this; sumF.set(0, 0, 0); sumT.set(0, 0, 0);
    const cm = this.body.worldCom(), v = this.fwd, av = Math.abs(v);
    // impacts felt by the camera and heard by the player
    const dv = c.copy(this.vel).sub(this.prevVel); this.gCam.copy(dv).multiplyScalar(1 / dt); const dl = dv.length(); if (dl > .9) this.impact = Math.max(this.impact, dl); this.prevVel.copy(this.vel);
    // steering: less lock at speed, gentle automatic counter-steer in slides
    const max = lerp(.60, .19, smooth(4, 42, av)); const slip = av > 5 && v > 0 ? Math.atan2(this.vel.dot(this.l), v) : 0; let tgt = this.steerIn * max + clamp(slip, -.5, .5) * .55 * this.assist; tgt = clamp(tgt, -.62, .62); const rate = this.player ? 3.4 : 4.5; this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt);
    // suspension
    let grounded = 0, load = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.w[i], hub = HUBS[i], f = i < 2; const st = f ? this.steer : 0;
      a.set(hub.x, REST[i] + UPT, hub.z).applyQuaternion(this.quat).add(this.pos); // top of travel
      b.copy(this.f).multiplyScalar(Math.cos(st)).addScaledVector(this.l, Math.sin(st)); const fx = b.x, fy = b.y, fz = b.z;
      let t = 9, nx = 0, ny = 1, nz = 0; // the tyre rolls over bumps with its whole contact arc
      for (const o of [0, .24, -.24]) { const x = a.x + fx * o, z = a.z + fz * o, h = height(x, z); const y = a.y + fy * o; const d = (y - h) - Math.sqrt(WHEEL_R * WHEEL_R - o * o); const tt = d / Math.max(this.u.y, .35); if (tt < t) { t = tt; if (!o) w.loose = 0; } }
      normalAt(a.x, a.z, n, .30); nx = n.x; ny = n.y; nz = n.z; t = this.u.y > .2 ? t * Math.max(ny, .5) / Math.max(this.u.x * nx + this.u.y * ny + this.u.z * nz, .4) * this.u.y : 9;
      this.ray.origin = { x: a.x, y: a.y, z: a.z }; this.ray.dir = { x: -this.u.x, y: -this.u.y, z: -this.u.z }; const hit = world.castRayAndGetNormal(this.ray, UPT + DROOP + WHEEL_R, true, undefined, grp(G_OBJ, G_OBJ)); let rock = false;
      if (hit) { const r = hit.timeOfImpact - WHEEL_R; if (r < t) { t = r; nx = hit.normal.x; ny = hit.normal.y; nz = hit.normal.z; rock = true; if (ny < .3) { ny = .8; const q = Math.hypot(nx, ny, nz); nx /= q; ny /= q; nz /= q; } } }
      const maxT = UPT + DROOP, prev = w.comp; w.comp = clamp(maxT - t, 0, maxT + .06); const cv = (w.comp - prev) / dt; w.ground = t < maxT && this.u.y > .15; w.nx = nx; w.ny = ny; w.nz = nz;
      if (!w.ground) { w.comp = Math.max(0, prev - 2.2 * dt); w.load = 0; } else {
        const k = f ? SPEC.kF : SPEC.kR, over = Math.max(0, w.comp - maxT + .07); let s = k * w.comp + k * 9 * over * over / .07 + (cv > 0 ? SPEC.cB * Math.min(cv, 3.2) + (cv > 3.2 ? 700 * (cv - 3.2) : 0) : SPEC.cR * cv); w.load = clamp(s, 0, 42000); grounded++;
        if (cv > 2.2 && this.air > .25) this.landed = Math.max(this.landed, cv);
      }
      const y = a.y - this.u.y * Math.min(t, maxT); w.px = a.x - this.u.x * (Math.min(t, maxT)) - nx * WHEEL_R; w.py = y - ny * WHEEL_R; w.pz = a.z - this.u.z * Math.min(t, maxT) - nz * WHEEL_R; w.travel = w.comp - DROOP;
      const lt = Math.abs(latAt(w.px, w.pz)) - widAt(w.px, w.pz); w.wet = w.ground && !rock ? water(w.px, w.pz) : 0; w.loose = rock ? 0 : w.wet > .008 ? .62 : clamp(.25 + .55 * smooth(-1, 3, lt) + .4 * sedAt(w.px, w.pz) * smooth(-1, 3, lt), 0, 1);
    }
    for (const q of [0, 2]) { const A = this.w[q], B = this.w[q + 1], d = (A.comp - B.comp) * (q ? SPEC.arbR : SPEC.arbF); if (A.ground) A.load = Math.max(0, A.load + d); if (B.ground) B.load = Math.max(0, B.load - d); }
    this.air = grounded ? 0 : this.air + dt;
    // drivetrain
    const wF = (this.w[0].omega + this.w[1].omega) * .5, wR = (this.w[2].omega + this.w[3].omega) * .5, wm = wF * .4 + wR * .6; const rev = this.gear < 0, ratio = (rev ? REV : GEARS[this.gear - 1]) * FINAL; const wr = Math.abs(wm * ratio) * 9.549; let thr = this.throttle, brk = this.brake;
    if (this.player || true) { if (v < 1.2 && brk > .1 && thr < .1) { if (this.gear > 0 && av < 1.2) this.gear = -1; } else if (this.gear < 0 && thr > .1 && v > -1.5) this.gear = 1; if (this.gear < 0) { const q = thr; thr = brk; brk = q; } }
    if (this.shiftT > 0) { this.shiftT -= dt; thr *= .05; }
    const free = 1100 + thr * 3300; const tr = Math.max(wr, free * smooth(2600, 900, wr) , 950); this.rpm += (tr - this.rpm) * Math.min(1, dt * (this.shiftT > 0 ? 9 : 26)); if (this.rpm > 7350) this.limiter = .05; if (this.limiter > 0) { this.limiter -= dt; thr = 0; }
    if (this.gear > 0 && this.shiftT <= 0) { if (wr > 6850 && this.gear < 5 && grounded > 1) { this.gear++; this.shiftT = .13; if (thr > .6) this.pop = .11; } else if (this.gear > 1) { const dn = wr * GEARS[this.gear - 2] / GEARS[this.gear - 1]; if (dn < (thr > .7 ? 5200 : 3700)) { this.gear--; this.shiftT = .10; } } }
    // light traction control keeps wheelspin fun but usable
    let spin = 0; for (const w of this.w) if (w.ground) spin = Math.max(spin, w.slipX); const tc = this.assist ? 1 - .55 * smooth(.30, 1.1, spin) : 1; this.load = thr;
    const Te = (torque(this.rpm) * thr * tc * this.power - (thr < .05 ? 34 + this.rpm * .009 : 0) * (this.gear > 0 ? Math.sign(wm) * Math.min(1, Math.abs(wm) / 4) : 0)) * ratio * .88; const Ff = .34;
    for (let i = 0; i < 4; i++) {
      const w = this.w[i], f = i < 2, o = this.w[i ^ 1], st = f ? this.steer : 0; n.set(w.nx, w.ny, w.nz);
      let T = Te * (f ? Ff : 1 - Ff) * .5 + clamp((o.omega - w.omega) * (f ? 45 : 110), -900, 900); // limited-slip
      const bt = (brk * (f ? 2700 : 1700) + (f ? 0 : this.hand * 4200)); const I = 2.1;
      a.set(w.px - cm.x, w.py - cm.y, w.pz - cm.z); c.copy(this.ang).cross(a).add(this.vel); // contact velocity
      b.copy(this.f).multiplyScalar(Math.cos(st)).addScaledVector(this.l, Math.sin(st)); b.addScaledVector(n, -b.dot(n)).normalize(); const s = F.crossVectors(n, b); const vx = c.dot(b), vy = c.dot(s); w.vx = vx;
      const mu = this.grip * lerp(1.06, .84, w.loose) * (1 - clamp((w.load - 5200) / 52000, 0, .3)), kp = lerp(.13, .24, w.loose), ap = lerp(.17, .27, w.loose); let Fx = 0, Fy = 0; const N0 = w.load;
      if (w.ground && N0 > 0) {
        for (let q = 0; q < 4; q++) {
          const h = dt / 4, den = Math.max(Math.abs(vx), Math.abs(w.omega) * WHEEL_R * .6, 1.6), sx = (w.omega * WHEEL_R - vx) / den / kp, sy = vy / den / ap, r = Math.hypot(sx, sy), g = mu * N0 * (r < 1 ? Math.sin(r * 1.5708) * (1 - 0 * r) : lerp(1, lerp(.78, .90, w.loose), smooth(1, 5, r))), k = r > 1e-4 ? g / r : mu * N0 * 1.5708; Fx = k * sx; Fy = -k * sy;
          const Kd = k * WHEEL_R * WHEEL_R / den / kp; let bq = bt; if (this.assist && !this.hand && vx > 3 && sx * kp < -.20) bq *= .35; const wn = (w.omega + h * (T - Fx * WHEEL_R + Kd * w.omega) / I) / (1 + h * Kd / I); const bd = h * bq / I; w.omega = Math.abs(wn) <= bd ? 0 : wn - Math.sign(wn) * bd;
          w.slipX = Math.abs(sx * kp); w.slipY = Math.abs(sy * ap);
        }
        Fx -= Math.sign(vx) * Math.min(1, Math.abs(vx) / 2) * N0 * (lerp(.014, .050, w.loose) + Math.min(.06, w.wet * .9)); w.slide = Math.hypot(w.omega * WHEEL_R - vx, vy);
        F.copy(s).multiplyScalar(Fy).addScaledVector(b, Fx).addScaledVector(n, N0); sumF.add(F); 
        c.copy(a); c.addScaledVector(this.u, .16); sumT.add(c.cross(F)); // slightly raised roll centre
      } else { const o0 = w.omega; w.omega += dt * T / (I * 1.6); const bd = dt * bt / I; w.omega = Math.abs(w.omega) <= bd ? 0 : w.omega - Math.sign(w.omega) * bd; w.omega = clamp(w.omega, -60, 150); w.slide = 0; w.slipX = w.slipY = 0; sumT.addScaledVector(this.l, -(w.omega - o0) / dt * I * .9); }
      w.angle = (w.angle + w.omega * dt) % (Math.PI * 2);
    }
    // booster: thrust along the chassis; the tank refills by itself, and three times faster while drifting, flying or slipstreaming
    { const B = this.booster, sl = Math.abs(slip) > .16 && av > 9; if (this.boosting) { if (!this.boostIn || this.fuel <= 0 || this.gear < 0) this.boosting = 0; } else if (this.boostIn && this.fuel > .14 && this.gear > 0) this.boosting = 1;
      if (this.boosting) { this.fuel = Math.max(0, this.fuel - dt / B.burn); const fade = 1 - smooth(58, 72, av); sumF.addScaledVector(this.f, B.force * fade * (grounded ? 1 : .55)); if (grounded) sumF.addScaledVector(this.u, -B.force * .12); } else this.fuel = Math.min(1, this.fuel + dt / B.refill * (sl || this.air > .15 || this.draft ? 3 : 1)); this.pop = Math.max(0, this.pop - dt); }
    // aero drag, a little downforce, and pilot trim in the air
    sumF.addScaledVector(this.vel, -.62 * this.speed); sumF.addScaledVector(this.u, -.55 * v * v);
    if (this.air > .08) { sumT.addScaledVector(this.f, -this.ang.dot(this.f) * 900); sumT.addScaledVector(this.l, -this.ang.dot(this.l) * 1100); const pitch = this.f.y - clamp(this.vel.y / Math.max(8, this.speed), -.35, .2) * .7; sumT.addScaledVector(this.l, pitch * 3600 * this.assist); sumT.addScaledVector(this.f, -this.l.y * 3800 * this.assist); }
    else if (grounded > 1) { const ay = Math.abs(slip); sumT.addScaledVector(this.u, -this.ang.dot(this.u) * (420 + 5200 * smooth(.42, .95, ay)) * this.assist); if (ay > .5 && av > 6) sumT.addScaledVector(this.u, clamp(slip, -1.2, 1.2) * 3600 * smooth(.5, .9, ay) * this.assist); }
    this.body.resetForces(false); this.body.resetTorques(false); this.body.addForce(sumF, true); this.body.addTorque(sumT, true);
    this.flip = this.u.y < .25 && this.speed < 4 ? this.flip + dt : 0; this.idx = nearest(this.pos.x, this.pos.z, this.idx);
    if (this.pos.y < baseHeight(this.pos.x, this.pos.z) - 1.2 || !isFinite(this.pos.x)) this.place(this.idx);
  }
}
