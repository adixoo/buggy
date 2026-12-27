// Race line, AI drivers, lap logic.
import { track, TN, TSTEP, TLEN, clamp, smooth, lerp, rng } from './world';
import { Car } from './physics';

export const line = new Float32Array(TN), vmax = new Float32Array(TN);
{ // relax a lateral offset towards minimum curvature, then a forward/backward speed pass
  const x = new Float32Array(TN), z = new Float32Array(TN);
  for (let it = 0; it < 900; it++) { const s = it < 500 ? 9 : it < 800 ? 4 : 1; for (let i = 0; i < TN; i++) { const t = track[i]; x[i] = t.x - t.tz * line[i]; z[i] = t.z + t.tx * line[i]; } for (let i = 0; i < TN; i++) { const a = (i - s + TN) % TN, b = (i + s) % TN, t = track[i], mx = (x[a] + x[b]) / 2 - x[i], mz = (z[a] + z[b]) / 2 - z[i]; line[i] = clamp(line[i] + (-mx * t.tz + mz * t.tx) * .45, -(t.w - 2.1), t.w - 2.1); } }
  const k = new Float32Array(TN); for (let i = 0; i < TN; i++) { const p = (j: number) => { const q = track[(j + TN) % TN], l = line[(j + TN) % TN]; return [q.x - q.tz * l, q.z + q.tx * l]; }; const A = p(i - 6), B = p(i), C = p(i + 6); const ax = B[0] - A[0], az = B[1] - A[1], bx = C[0] - B[0], bz = C[1] - B[1]; k[i] = Math.abs(ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz)) / (6 * TSTEP); }
  for (let i = 0; i < TN; i++) { const y = (j: number) => track[(j + TN) % TN].y, cr = (y(i + 5) - 2 * y(i) + y(i - 5)) / (25 * TSTEP * TSTEP); vmax[i] = Math.min(50, Math.sqrt(8.0 / Math.max(k[i], .0032)), cr < -.006 ? Math.sqrt(19 / -cr) : 50); }
  for (let p = 0; p < 2; p++) for (let i = TN - 1; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[(i + 1) % TN] ** 2 + 2 * 6.2 * TSTEP));
}

// what a good lap looks like everywhere on the track: corner limits plus what the engine can really do on the straights
export const vref = new Float32Array(TN); { vref.set(vmax); for (let p = 0; p < 2; p++) for (let i = 0; i < TN; i++) { const v = vref[i], a = Math.min(6.4, 225000 / (1180 * Math.max(v, 8))) - .00062 * v * v; const j = (i + 1) % TN; vref[j] = Math.min(vref[j], Math.sqrt(v * v + 2 * Math.max(.1, a) * TSTEP)); } }
// Rivals drive to the pace of the player. pace = player's progress speed / vref, averaged over about 25 s.
export class Pace { n = 0; d = 0; v = .8; reset(v: number) { this.v = v; this.n = v * 30 * 14; this.d = 30 * 14; } add(speed: number, i: number, dt: number) { const k = Math.exp(-dt / 25); this.n = this.n * k + Math.max(0, speed) * dt; this.d = this.d * k + vref[i] * dt; this.v = this.n / Math.max(1, this.d); } }
export interface Racer { car: Car; name: string; num: string; lap: number; prog: number; last: number; lapT: number; best: number; total: number; done: boolean; pos: number; ai?: AI; wrong: number; laps: number[]; }
export class AI {
  lane = 0; laneT = 0; stuck = 0; react: number; private r: () => number; think = 0; err = 0; anchor = 0; late = 0; fixed = 0; private bt = 0;
  constructor(public car: Car, public skill: number, public top: number, seed: number) { this.r = rng(seed * 71 + 5); this.react = this.r() * .35 + .1; this.laneT = (this.r() - .5) * 3; }
  drive(all: Racer[], me: Racer, dt: number, gap: number, pace = 1, t0 = 99) {
    const c = this.car, v = Math.max(0, c.fwd), i = c.idx; const la = 7 + v * .42, j = (i + Math.round(la / TSTEP)) % TN, t = track[j];
    this.think -= dt; if (this.think < 0) { this.think = .25; this.err = (this.r() - .5) * .9; // overtaking: look for someone slower ahead and pick the emptier side
      this.laneT *= .8; for (const o of all) { if (o === me) continue; const dx = o.car.pos.x - c.pos.x, dz = o.car.pos.z - c.pos.z, ah = dx * c.f.x + dz * c.f.z, sd = dx * c.l.x + dz * c.l.z; if (ah > -2 && ah < 8 + v * .7 && Math.abs(sd) < 2.6 && o.car.fwd < v + 3) this.laneT += sd > 0 ? 1.7 : -1.7; } this.laneT = clamp(this.laneT, -5, 5); }
    this.lane += clamp(this.laneT - this.lane, -3 * dt, 3 * dt); const off = clamp(line[j] + this.lane + this.err * .4, -(t.w - 1.6), t.w - 1.6); const dx = t.x - t.tz * off - c.pos.x, dz = t.z + t.tx * off - c.pos.z; const side = dx * c.l.x + dz * c.l.z, ah = dx * c.f.x + dz * c.f.z; const ang = Math.atan2(side, ah);
    c.steerIn = clamp(ang * 2.6 / lerp(1, .45, smooth(4, 44, v)), -1, 1);
    // skill = [difficulty offset, ceiling]. gap > 0: the player is ahead by that many metres
    const g = gap - this.anchor * (1 - this.late), f = this.fixed || clamp(pace * (1 + this.skill) * (1 + clamp(g * .0020, -.17, .13)), .46, this.top); const a = (i + Math.round(v * .12 / TSTEP)) % TN; let vt = Math.min(vref[a] * f * 1.02, vmax[a]) * (Math.abs(ang) > .5 ? .6 : 1);
    this.bt -= dt; if (!this.fixed) { const k = Math.abs(track[(i + 12) % TN].k) + Math.abs(track[(i + 30) % TN].k); if (this.bt < -4 && c.fuel > .85 && k < .008 && t0 > 9 && Math.abs(ang) < .12 && (g > 12 || this.r() < dt * .06)) this.bt = c.booster.burn * (.35 + this.r() * .4); } c.boostIn = this.bt > 0; if (this.bt > 0) vt *= 1.10;
    // never drive into the car in front
    for (const o of all) { if (o === me) continue; const x = o.car.pos.x - c.pos.x, z = o.car.pos.z - c.pos.z, fw = x * c.f.x + z * c.f.z; if (fw < 1 || fw > 5 + v * 1.3) continue; const sd = x * c.l.x + z * c.l.z; if (Math.abs(sd) > 2.05) continue; const rel = o.car.vel.x * c.f.x + o.car.vel.z * c.f.z; if (rel < v + 1.5) { vt = Math.min(vt, Math.max(2.5, rel + (fw - 5) * 1.1)); if (rel < 4) this.laneT = clamp(this.laneT + (sd > 0 ? 7 : -7) * dt, -5, 5); } } const e = vt - v; c.throttle = c.air > .1 ? .35 : clamp(e * .45 + .25, 0, t0 < 4 ? .82 : 1); c.brake = clamp(-e * .35 - .25, 0, 1); c.hand = 0;
    this.stuck = c.speed < 1.5 ? this.stuck + dt : 0; if (this.stuck > 3.2 || c.flip > 1.6) { this.stuck = 0; c.place(i, line[i], 4); }
  }
}
export function updateRacer(r: Racer, t: number, dt: number, laps: number, onLap?: (r: Racer, lt: number) => void) {
  const i = r.car.idx; let d = i - r.last; if (d < -TN / 2) d += TN; if (d > TN / 2) d -= TN; if (Math.abs(d) < 80) r.prog += d; r.last = i;
  const lp = Math.floor(r.prog / TN); if (lp >= r.lap && !r.done) { if (r.lap > 0 || lp > 0) { const lt = t - r.lapT; if (r.lap >= 1) { r.laps.push(lt); r.best = Math.min(r.best, lt); onLap?.(r, lt); } r.lapT = t; } r.lap = lp + 1; if (r.lap > laps) { r.done = true; r.total = t; r.lap = laps; } }
  const tr = track[i]; r.wrong = r.car.vel.x * tr.tx + r.car.vel.z * tr.tz < -3 ? r.wrong + dt : 0;
}
export const kmProg = (r: Racer) => r.prog * TSTEP; void TLEN;
