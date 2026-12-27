// キーボード・ゲームパッド・タッチをまとめて「ハンドル／アクセル／ブレーキ…」に変換する
import { clamp, damp } from './util.js';
export class Input {
  constructor($, touch) {
    this.k = new Set(); this.steer = 0; this.gas = 0; this.brake = 0; this.hand = 0; this.boost = 0; this.horn = false; this.look = false; this.on = () => {}; this.t = { s: 0, gas: 0, brake: 0, hand: 0, boost: 0 }; this.pad = null; this.pb = {};
    const typing = (e) => e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox';
    addEventListener('keydown', (e) => { if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && !document.body.classList.contains('title') && !document.body.classList.contains('paused')) e.preventDefault(); if (e.repeat) return; this.k.add(e.code); this.on(e.code === 'Escape' || e.code === 'KeyP' ? 'pause' : e.code); });
    addEventListener('keyup', (e) => this.k.delete(e.code)); addEventListener('blur', () => { this.k.clear(); this.t = { s: 0, gas: 0, brake: 0, hand: 0, boost: 0 }; });
    if (!touch) return; const st = $('tSteer'), nob = st.firstElementChild; let id = null;
    const mv = (e) => { if (e.pointerId !== id) return; const r = st.getBoundingClientRect(), x = clamp((e.clientX - r.left - r.width / 2) / (r.width * 0.36), -1, 1); this.t.s = -Math.sign(x) * Math.pow(Math.abs(x), 1.25); nob.style.transform = `translateX(${x * r.width * 0.36}px)`; };
    st.addEventListener('pointerdown', (e) => { id = e.pointerId; st.setPointerCapture(id); mv(e); }); st.addEventListener('pointermove', mv); for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, (e) => { if (e.pointerId === id) { id = null; this.t.s = 0; nob.style.transform = ''; } });
    for (const [b, k] of [['tGas', 'gas'], ['tBrake', 'brake'], ['tHand', 'hand'], ['tBoost', 'boost']]) { const el = $(b), set = (v) => { this.t[k] = v; el.classList.toggle('on', !!v); }; el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(1); }); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => set(0)); }
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  down(c) { return this.k.has(c); }
  poll() { // ゲームパッドのボタンは押した瞬間だけ通知
    const p = navigator.getGamepads?.() ?? []; this.pad = [...p].find((g) => g?.connected && g.mapping === 'standard') || null; if (!this.pad) return; for (const [i, c] of [[9, 'pause'], [3, 'KeyC'], [8, 'KeyT']]) { const d = this.pad.buttons[i]?.pressed; if (d && !this.pb[i]) this.on(c); this.pb[i] = d; }
  }
  read(dt, speed) {
    const d = (...c) => (c.some((x) => this.k.has(x)) ? 1 : 0), g = this.pad, t = this.t, b = (i) => g?.buttons[i]?.value ?? 0; let ax = g ? -g.axes[0] : 0; ax = Math.abs(ax) < 0.1 ? 0 : (ax - Math.sign(ax) * 0.1) / 0.9; ax = Math.sign(ax) * Math.pow(Math.abs(ax), 1.35);
    const key = d('KeyA', 'ArrowLeft') - d('KeyD', 'ArrowRight'), s = key ? key * (1 - Math.min(0.2, speed / 320)) : ax || t.s; this.steer = clamp(s, -1, 1); this.gas = Math.max(d('KeyW', 'ArrowUp'), b(7), t.gas); this.brake = Math.max(d('KeyS', 'ArrowDown'), b(6), t.brake); this.hand = Math.max(d('Space'), b(0), t.hand); this.boost = Math.max(d('ShiftLeft', 'ShiftRight'), b(1), b(5), t.boost); this.look = !!d('KeyB') || b(11) > 0.5; this.horn = !!d('KeyF'); void damp;
  }
}
