// 音はすべて合成。エンジンは「爆発パルス列」を焼いたループを回転数で再生する。
import { clamp, lerp, rng } from './util.js';
const ENG = { shimo: { cyl: 4, uneven: 0.06, res: [95, 260, 610], hi: 8200, rough: 0.35 }, kita: { cyl: 4, uneven: 0.34, res: [80, 190, 430], hi: 7200, rough: 0.55 }, mame: { cyl: 3, uneven: 0.05, res: [140, 380, 900], hi: 7600, rough: 0.5 }, ikazuchi: { cyl: 8, uneven: 0.1, res: [110, 330, 820], hi: 8800, rough: 0.3 } };

function engineLoop(ctx, e, rpm) {
  const sr = ctx.sampleRate, cycles = 10, fire = rpm / 60 * e.cyl / 2, len = Math.round(sr / (rpm / 120) * cycles), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0), r = rng(e.cyl * 91 + rpm), n = cycles * e.cyl;
  for (let i = 0; i < n; i++) {
    const at = (i + (i % 2 ? e.uneven : 0)) / n * len + (r() - 0.5) * sr / fire * 0.03, a = 0.8 + r() * 0.35 - (i % e.cyl === 0 ? 0.18 : 0), L = Math.min(len, Math.round(sr * 0.05));
    let nz = 0; for (let k = 0; k < L; k++) { const t = k / sr; nz += ((r() * 2 - 1) - nz) * 0.35; d[(Math.floor(at) + k) % len] += a * (Math.sin(6.283 * e.res[0] * t) * Math.exp(-t * 55) + 0.6 * Math.sin(6.283 * e.res[1] * t) * Math.exp(-t * 95) + 0.35 * Math.sin(6.283 * e.res[2] * t) * Math.exp(-t * 170) + nz * e.rough * Math.exp(-t * 130)); }
  }
  let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); for (let i = 0; i < len; i++) d[i] = Math.tanh(d[i] / m * 1.7) * 0.7; return b;
}
const cache = {};
class Engine {
  constructor(ctx, id, dest) {
    const e = (this.e = ENG[id] || ENG.nagi); this.ctx = ctx; this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass'; this.f.Q.value = 0.8; this.g = ctx.createGain(); this.g.gain.value = 0; this.f.connect(this.g).connect(dest);
    this.L = [1500, 3600, 6600].map((rpm) => { const s = ctx.createBufferSource(); s.buffer = cache[id + rpm] ||= engineLoop(ctx, e, rpm); s.loop = true; const g = ctx.createGain(); g.gain.value = 0; s.connect(g).connect(this.f); s.start(); return { s, g, rpm }; });
  }
  set(rpm01, load, vol, t = 0.03) {
    const now = this.ctx.currentTime, rpm = 700 + rpm01 * this.e.hi, L = this.L, x = clamp(rpm < L[1].rpm ? (rpm - L[0].rpm) / (L[1].rpm - L[0].rpm) : 1 + (rpm - L[1].rpm) / (L[2].rpm - L[1].rpm), 0, 2);
    L.forEach((l, i) => { l.g.gain.setTargetAtTime(Math.sqrt(Math.max(0, 1 - Math.abs(x - i))), now, 0.04); l.s.playbackRate.setTargetAtTime(rpm / l.rpm, now, t); });
    this.f.frequency.setTargetAtTime(420 + rpm01 * 1700 + load * (1500 + rpm01 * 5200), now, 0.05); this.g.gain.setTargetAtTime(vol * (0.42 + load * 0.45 + rpm01 * 0.2), now, 0.05);
  }
  stop() { this.L.forEach((l) => { try { l.s.stop(); } catch { /* 停止済み */ } }); this.g.disconnect(); }
}

export class Sound {
  constructor() { this.ctx = null; this.vol = { fx: 0.8, music: 0.35 }; this.others = new Map(); }
  start(id) {
    if (!this.ctx) {
      const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; const c = (this.ctx = new C());
      this.master = c.createDynamicsCompressor(); this.master.threshold.value = -14; this.master.ratio.value = 5; this.master.connect(c.destination); this.fx = c.createGain(); this.fx.connect(this.master); this.music = c.createGain(); this.music.connect(this.master);
      const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
      this.rev = c.createConvolver(); this.rev.buffer = ir; this.send = c.createGain(); this.send.gain.value = 0; this.car = c.createGain(); this.car.connect(this.fx); this.car.connect(this.send).connect(this.rev).connect(this.fx);
      const nb = (this.nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const layer = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.car); s.start(0, Math.random()); return { b, g }; };
      this.wind = layer('bandpass', 500, 0.5); this.road = layer('lowpass', 180, 0.4); this.dirt = layer('bandpass', 700, 0.6); this.skid = layer('bandpass', 1050, 7); this.skid2 = layer('bandpass', 1650, 9); this.bankN = layer('lowpass', 900, 0.4); this.boost = layer('bandpass', 2400, 1.2);
      this.setVol(); this.radio();
    }
    this.ctx.resume(); if (this.id !== id) { this.eng?.stop(); this.eng = new Engine(this.ctx, id, this.car); this.id = id; }
  }
  setVol(fx = this.vol.fx, music = this.vol.music) { this.vol = { fx, music }; if (this.ctx) { this.fx.gain.value = fx * 0.9; this.music.gain.value = music * 0.55; } }
  update(car, shed, active) {
    if (!this.ctx || !this.eng) return; const c = this.ctx.currentTime, S = (p, v, t = 0.06) => p.setTargetAtTime(v, c, t), v = car.speed, W = car.wheels, sl = Math.max(...W.map((w) => (w.on ? w.slip : 0))), ice = W.some((w) => w.on && w.surf === 2), deep = W.some((w) => w.on && (w.surf === 1 || w.surf === 3)), on = active ? 1 : 0;
    this.eng.set(car.rpm, clamp(car.input.gas * (car.shift > 0 ? 0.25 : 1), 0, 1), 0.5 * on);
    S(this.wind.g.gain, Math.min(0.3, (v / 62) ** 2 * 0.32) * on); S(this.wind.b.frequency, 350 + v * 13); S(this.road.g.gain, Math.min(0.5, v / 70) * (car.air ? 0 : 1) * on); S(this.road.b.frequency, 150 + v * 5);
    // 雪は「ザーッ」と削れ、氷だけが鋭く鳴く
    const k = clamp((sl - 0.1) * 1.3, 0, 1) * on * Math.min(1, v / 9); S(this.dirt.g.gain, (deep ? Math.min(0.5, v / 40) : 0.1 * Math.min(1, v / 20)) * on + k * 0.42); S(this.dirt.b.frequency, 620 + v * 16 + k * 500); S(this.bankN.g.gain, (car.bank || 0) * Math.min(0.8, v / 25) * on, 0.03);
    S(this.skid.g.gain, ice ? k * 0.3 : 0, 0.05); S(this.skid2.g.gain, ice ? k * k * 0.22 : 0, 0.05); S(this.boost.g.gain, car.boosting ? 0.16 * on : 0); S(this.boost.b.frequency, 1500 + v * 25); S(this.send.gain, shed ? 0.6 : 0.05, 0.12);
  }
  /** 近くの車のエンジン音（最大3台） */
  remote(list, X) {
    if (!this.ctx) return; const near = list.filter((o) => o.d < 90).sort((a, b) => a.d - b.d).slice(0, 3), ids = new Set(near.map((o) => o.key));
    for (const [k, v] of this.others) if (!ids.has(k)) { v.e.stop(); this.others.delete(k); }
    for (const o of near) { let v = this.others.get(o.key); if (!v) { const p = this.ctx.createStereoPanner(); p.connect(this.car); v = { p, e: new Engine(this.ctx, o.id, p) }; this.others.set(o.key, v); } v.p.pan.setTargetAtTime(clamp(-(o.dx * X[0] + o.dz * X[2]) / Math.max(o.d, 3), -0.85, 0.85), this.ctx.currentTime, 0.1); v.e.set(o.rpm * o.doppler, 0.6, 0.42 / (1 + (o.d / 11) ** 1.7)); }
  }
  burst({ f = 300, q = 0.7, t = 0.2, v = 0.4, type = 'lowpass', to } = {}) { if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb; const b = c.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, c.currentTime); if (to) b.frequency.exponentialRampToValueAtTime(to, c.currentTime + t); b.Q.value = q; const g = c.createGain(); g.gain.setValueAtTime(v, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + t); s.connect(b).connect(g).connect(this.car); s.start(0, Math.random()); s.stop(c.currentTime + t + 0.05); }
  tone(f, t = 0.15, v = 0.2, type = 'sine', at = 0) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), n = c.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(v, n + 0.008); g.gain.exponentialRampToValueAtTime(0.001, n + t); o.connect(g).connect(this.fx); o.start(n); o.stop(n + t + 0.05); }
  hit(i) { this.burst({ f: 240 + i * 30, t: 0.14 + i * 0.02, v: Math.min(0.9, 0.12 + i * 0.09) }); if (i > 2) this.burst({ type: 'bandpass', f: 2600, q: 1.5, t: 0.22, v: Math.min(0.4, i * 0.04) }); }
  shift() { if (this.id === 'kita' || this.id === 'shimo') this.burst({ type: 'bandpass', f: 3400, to: 900, q: 1.1, t: 0.2, v: 0.12 }); }
  horn(id = 0) { for (const f of id === 2 ? [520, 622] : id === 3 ? [392, 494, 587] : [415, 523]) this.tone(f, 0.38, 0.11, 'sawtooth'); }
  chime(n = 0) { [0, 4, 7, 12].slice(0, 2 + n).forEach((s, i) => this.tone(587 * 2 ** (s / 12), 0.32, 0.13, 'triangle', i * 0.075)); }
  /** ラジオ: 夕方向けのゆるいループを自動演奏 */
  radio() {
    const c = this.ctx, bpm = 94, st = 60 / bpm / 4, N = (m) => 440 * 2 ** ((m - 69) / 12), ch = [[53, [60, 64, 67, 72]], [52, [59, 62, 68, 74]], [57, [60, 64, 67, 71]], [55, [58, 62, 65, 69]], [53, [60, 64, 67, 69]], [55, [59, 62, 65, 69]], [52, [59, 62, 67, 71]], [57, [60, 64, 67, 71]]], mel = [79, 0, 76, 0, 74, 72, 0, 74, 0, 0, 72, 69, 0, 67, 0, 0], r = rng(11); let next = c.currentTime + 0.3, i = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800; lp.connect(this.music); const dl = c.createDelay(1), fb = c.createGain(); dl.delayTime.value = st * 3; fb.gain.value = 0.28; lp.connect(dl); dl.connect(fb).connect(dl); fb.connect(this.music);
    const ep = (f, t, d, v) => { const o = c.createOscillator(), m = c.createOscillator(), mg = c.createGain(), g = c.createGain(); o.frequency.value = f; m.frequency.value = f * 2.003; mg.gain.setValueAtTime(f * 1.1, t); mg.gain.exponentialRampToValueAtTime(f * 0.08, t + d * 0.6); m.connect(mg).connect(o.frequency); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + d); o.connect(g).connect(lp); o.start(t); m.start(t); o.stop(t + d); m.stop(t + d); };
    const nz = (t, f, d, v, ty = 'highpass') => { const s = c.createBufferSource(); s.buffer = this.nb; const b = c.createBiquadFilter(); b.type = ty; b.frequency.value = f; const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); s.connect(b).connect(g).connect(lp); s.start(t, r()); s.stop(t + d + 0.02); };
    const tick = () => {
      if (c.state !== 'running' || this.vol.music < 0.01) { next = c.currentTime + 0.1; return; }
      while (next < c.currentTime + 0.35) {
        const s = i % 16, bar = Math.floor(i / 16), [b, cs] = ch[bar % 8], t = next + (s % 2 ? st * 0.16 : 0);
        if (s === 0 || s === 6 || s === 11) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = N(b - (s === 11 ? 5 : 12)); g.gain.setValueAtTime(0.34, t); g.gain.exponentialRampToValueAtTime(0.001, t + st * 4.5); o.connect(g).connect(lp); o.start(t); o.stop(t + st * 5); }
        if (s === 0 || s === 7 || s === 10) cs.forEach((n, k) => ep(N(n), t + k * 0.012, st * (s ? 3.5 : 7), 0.075));
        if (bar % 16 > 3 && mel[(s + (bar % 2) * 5) % 16] && r() < 0.62) ep(N(mel[(s + (bar % 2) * 5) % 16]), t, st * 4, 0.09);
        if (bar % 16 > 1) { if (s === 0 || s === 10) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(125, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.11); g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24); o.connect(g).connect(lp); o.start(t); o.stop(t + 0.26); } if (s === 4 || s === 12) nz(t, 1500, 0.16, 0.2, 'bandpass'); if (s % 2 === 0) nz(t, 7000, s % 8 === 6 ? 0.14 : 0.04, 0.06); }
        next += st; i++;
      }
    };
    this.rt = setInterval(tick, 90); void lerp;
  }
  pause(p) { if (this.ctx) p ? this.ctx.suspend() : this.ctx.resume(); }
}
