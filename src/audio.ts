// Engine, tyres and wind, built from recordings (see gen/library.py). The V8 is a crossfaded set of loops locked to fixed revs, split into load / overrun.
import * as THREE from 'three';
import { assetUrl, clamp, lerp, smooth } from './world';
import { Car } from './physics';
const ON = [1100, 2400, 3120, 3900, 4740, 5640], OFF = [2400, 3900, 5640];
export class Audio {
  ctx: AudioContext | null = null; private buf: Record<string, AudioBuffer> = {}; private raw: Record<string, ArrayBuffer> = {}; master!: GainNode; private v: { s: AudioBufferSourceNode; g: GainNode; r: number }[][] = [[], []]; private lp!: BiquadFilterNode; private loops: Record<string, { g: GainNode; f: BiquadFilterNode; s: AudioBufferSourceNode }> = {}; private riv: { g: GainNode; s: AudioBufferSourceNode; p: PannerNode; c: Car }[] = []; muted = false; private ld = 0; private ready = false; private was = 0; private lastS = 0;
  async preload(tick: () => void) { await Promise.all([...ON.map(r => 'on' + r), ...OFF.map(r => 'off' + r), 'gravel', 'slide', 'wind', 'thud', 'clank', 'boost', 'ignite', 'splash', 'splash2', 'crash', 'beep', 'go', 'click'].map(async n => { try { this.raw[n] = await (await fetch(assetUrl(n + '.wav'))).arrayBuffer(); } catch { /* plays silent */ } })); tick(); }
  async start(player: Car, rivals: Car[]) {
    if (this.ctx) { this.ctx.resume(); return; } const C = this.ctx = new AudioContext(); C.resume(); this.master = C.createGain(); this.master.gain.value = .8; const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; this.master.connect(comp).connect(C.destination);
    await Promise.all(Object.entries(this.raw).map(async ([k, b]) => { try { this.buf[k] = await C.decodeAudioData(b.slice(0)); } catch { /* skip */ } }));
    this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 6000; this.lp.connect(this.master);
    const loop = (n: string, to: AudioNode) => { if (!this.buf[n]) return null; const s = C.createBufferSource(); s.buffer = this.buf[n]; s.loop = true; const g = C.createGain(); g.gain.value = 0; s.connect(g).connect(to); s.start(0, Math.random() * s.buffer.duration); return { s, g }; };
    ON.forEach(r => { const l = loop('on' + r, this.lp); if (l) this.v[0].push({ ...l, r }); }); OFF.forEach(r => { const l = loop('off' + r, this.lp); if (l) this.v[1].push({ ...l, r }); });
    for (const n of ['gravel', 'slide', 'wind', 'boost']) { const f = C.createBiquadFilter(); f.type = 'lowpass'; f.connect(this.master); const l = loop(n, f); if (l) this.loops[n] = { ...l, f }; }
    for (const c of rivals) { const p = C.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 5; p.rolloffFactor = 1.3; p.connect(this.master); const l = loop('on3900', p); if (l) this.riv.push({ ...l, p, c }); }
    if (this.muted) this.master.gain.value = 0; this.ready = true;
  }
  mute(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : .8, this.ctx.currentTime, .05); }
  shot(n: string, vol: number, rate = 1) { if (!this.ctx || !this.buf[n]) return; const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g).connect(this.master); s.start(); }
  beep(go: boolean) { this.shot(go ? 'go' : 'beep', .5); }
  update(c: Car, cam: THREE.PerspectiveCamera, dt: number, inside: boolean, quiet: number) {
    const C = this.ctx; if (!C || !this.ready) return; const T = C.currentTime, rpm = c.rpm; this.ld = lerp(this.ld, c.load, Math.min(1, dt * 12)); const L = this.ld, set = (g: GainNode, v: number, k = .04) => g.gain.setTargetAtTime(v, T, k);
    this.v.forEach((vs, m) => { const tot = m ? (1 - L) * .55 * smooth(1200, 2200, rpm) : lerp(.45, 1, L) * (m ? 1 : lerp(1, .55 + .45 * L, smooth(1500, 2500, rpm))); vs.forEach((x, i) => { const lo = vs[i - 1]?.r, hi = vs[i + 1]?.r; let w = 0; if (rpm <= x.r) w = lo ? clamp((rpm - lo) / (x.r - lo), 0, 1) : 1; else w = hi ? clamp((hi - rpm) / (hi - x.r), 0, 1) : 1; set(x.g, Math.sin(w * 1.5708) * tot * .62 * quiet * (.7 + .3 * rpm / 7200)); x.s.playbackRate.setTargetAtTime(clamp(rpm / x.r, .4, 2.2), T, .025); }); });
    this.lp.frequency.setTargetAtTime(inside ? 3400 : 7500, T, .1);
    let gr = 0, sl = 0; for (const w of c.w) if (w.ground) { gr += .25; sl += Math.min(1, w.slide / 9) * .25 * Math.min(1, w.load / 2500); } const v = c.speed, q = this.loops;
    if (q.gravel) { set(q.gravel.g, gr * Math.min(1, v / 26) * .42 * quiet); q.gravel.s.playbackRate.setTargetAtTime(.6 + v / 48, T, .08); q.gravel.f.frequency.value = 1200 + v * 130; } if (q.slide) { set(q.slide.g, sl * .55 * quiet, .06); q.slide.f.frequency.value = 2600 + sl * 2500; q.slide.s.playbackRate.value = .8 + sl * .4; } if (q.wind) { set(q.wind.g, Math.min(.5, (v / 48) ** 2 * .55) * quiet + .025, .15); q.wind.f.frequency.value = 500 + v * 30; }
    if (q.boost) { set(q.boost.g, c.boosting * .85 * quiet, c.boosting ? .03 : .12); q.boost.f.frequency.value = 5200 + v * 60; q.boost.s.playbackRate.setTargetAtTime(.86 + v / 220, T, .1); } if (c.boosting && !this.was) this.shot('ignite', .9); this.was = c.boosting; let wt = 0; for (const w of c.w) wt = Math.max(wt, w.wet); if (wt > .012 && v > 5 && T - this.lastS > .28) { this.lastS = T; this.shot(Math.random() < .5 ? 'splash' : 'splash2', clamp(v / 40, .2, .9), .85 + Math.random() * .35); }
    const l = C.listener, p = cam.position, d = cam.getWorldDirection(new THREE.Vector3()); if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = d.x; l.forwardY.value = d.y; l.forwardZ.value = d.z; } else { (l as any).setPosition(p.x, p.y, p.z); (l as any).setOrientation(d.x, d.y, d.z, 0, 1, 0); }
    for (const r of this.riv) { const o = r.c.pos, D = o.distanceTo(p); set(r.g, D < 160 ? (.35 + .5 * r.c.load) * quiet : 0); r.p.positionX.value = o.x; r.p.positionY.value = o.y; r.p.positionZ.value = o.z; const rel = (r.c.vel.dot(d) - c.vel.dot(d)) / 340; r.s.playbackRate.setTargetAtTime(clamp(r.c.rpm / 3900 * (1 - rel * .5), .3, 2), T, .05); }
    if (c.landed > 2.2) { this.shot('thud', clamp(c.landed / 9, .15, .9), .9 + Math.random() * .2); this.shot('clank', clamp(c.landed / 16, .05, .4), .8 + Math.random() * .3); } if (c.impact > 2) { this.shot('thud', clamp(c.impact / 9, .2, 1), 1.1 + Math.random() * .3); this.shot(c.impact > 5 ? 'crash' : 'clank', clamp(c.impact / 11, .12, .85), .9 + Math.random() * .25); }
  }
}
