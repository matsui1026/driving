// マルチプレイ通信。全経路で「自分の最新状態を配るだけ」にそろえ、途中参加や欠落に強くしている。
//   room      … Claude アーティファクト上（ページを開いている人同士）
//   ws        … server/server.js を動かした場合
//   webrtc    … GitHub Pages などの静的配信（PeerJS でつなぐ P2P メッシュ）
//   local     … 同じブラウザのタブ同士（?net=local）
import { clamp } from './util.js';

const num = (v, a, b, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);
const vec = (v, n, a, b) => { if (!Array.isArray(v) || v.length !== n) return null; for (const x of v) if (typeof x !== 'number' || !Number.isFinite(x) || x < a || x > b) return null; return v.slice(); };
export const cleanName = (s) => String(s ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 12) || 'ドライバー';
export const cleanRoom = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 16);

/** 他人から届いたデータは信用せず、形と範囲を確かめた値だけを通す */
export function sanitize(d) {
  if (!d || typeof d !== 'object') return null;
  const p = vec(d.p, 3, -3000, 3000), q = vec(d.q, 4, -1.01, 1.01), v = vec(d.v, 3, -150, 150); if (!p || !q || !v) return null;
  const l = Math.hypot(...q); if (l < 0.5) return null;
  const o = { t: num(d.t, 0, 1e15, -1), u: String(d.u ?? '').slice(0, 24), n: cleanName(d.n), c: num(d.c, 0, 9) | 0, k: num(d.k, 0, 9) | 0, p, q: q.map((x) => x / l), v, w: num(d.w, -10, 10), s: num(d.s, -1, 1), f: num(d.f, 0, 255) | 0, rp: num(d.rp, 0, 1.2, 0.2), sl: num(d.sl, 0, 1),
    d: num(d.d, 0, 1e9), g: num(d.g, -1e6, 1e6), e: Array.isArray(d.e) ? [num(d.e[0], 0, 1e9) | 0, num(d.e[1], 0, 9) | 0] : [0, 0], r: null };
  if (o.t < 0) return null;
  if (d.r && typeof d.r === 'object') o.r = { i: String(d.r.i ?? '').slice(0, 24), a: num(d.r.a, 0, 1e15), l: clamp(num(d.r.l, 1, 9, 1) | 0, 1, 5), e: num(d.r.e, 0, 3.6e6), h: d.r.h === true };
  return o;
}

/** 受信状態を少し遅らせて補間し、足りない分だけ速度で外挿する */
export class Remote {
  constructor(id) { this.id = id; this.buf = []; this.off = Infinity; this.jit = 0; this.delay = 100; this.seen = 0; this.state = null; this.out = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] }; }
  push(s, now) {
    const o = now - s.t; if (o < this.off) this.off = o; else this.off += Math.min(1, (o - this.off) * 0.002);
    this.jit += (Math.abs(o - this.off) - this.jit) * 0.1; this.delay += (clamp(55 + this.jit * 2.2, 70, 260) - this.delay) * 0.05;
    const last = this.buf[this.buf.length - 1]; if (last && s.t <= last.t) return false; // 古い順序で届いた分は捨てる
    this.buf.push(s); if (this.buf.length > 40) this.buf.shift(); this.state = s; this.seen = now; return true;
  }
  /** 相手の時計を自分の時計へ換算 */
  toLocal(t) { return t + this.off; }
  sample(now, lead = 0) {
    const b = this.buf, T = now - this.off - this.delay + lead; if (!b.length) return null;
    let i = b.length - 1; while (i > 0 && b[i].t > T) i--;
    const a = b[i], c = b[i + 1], o = this.out;
    if (!c || a.t > T) {
      const dt = clamp((T - a.t) / 1000, -0.05, 0.35), h = a.w * dt / 2, cs = Math.cos(h), sn = Math.sin(h), [x, y, z, w] = a.q;
      for (let k = 0; k < 3; k++) { o.p[k] = a.p[k] + a.v[k] * dt; o.v[k] = a.v[k]; } o.q[0] = cs * x + sn * z; o.q[1] = cs * y + sn * w; o.q[2] = cs * z - sn * x; o.q[3] = cs * w - sn * y; return o;
    }
    const D = (c.t - a.t) / 1000, t = clamp((T - a.t) / (c.t - a.t), 0, 1), jump = Math.hypot(c.p[0] - a.p[0], c.p[2] - a.p[2]) > 14 + 90 * D;
    if (jump) { const s = t < 0.5 ? a : c; for (let k = 0; k < 3; k++) { o.p[k] = s.p[k]; o.v[k] = s.v[k]; } for (let k = 0; k < 4; k++) o.q[k] = s.q[k]; return o; }
    const t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
    for (let k = 0; k < 3; k++) { o.p[k] = h0 * a.p[k] + h1 * D * a.v[k] + h2 * c.p[k] + h3 * D * c.v[k]; o.v[k] = a.v[k] + (c.v[k] - a.v[k]) * t; }
    const dot = a.q.reduce((s, x, k) => s + x * c.q[k], 0) < 0 ? -1 : 1; let l = 0; for (let k = 0; k < 4; k++) { o.q[k] = a.q[k] + (c.q[k] * dot - a.q[k]) * t; l += o.q[k] ** 2; } l = Math.sqrt(l); for (let k = 0; k < 4; k++) o.q[k] /= l;
    return o;
  }
}

// ---------------- 経路 ----------------
async function roomTransport(code, cb) {
  if (!globalThis.claude?.use) return null;
  const lobby = await Promise.race([globalThis.claude.use('room'), new Promise((r) => setTimeout(() => r(null), 12000))]); if (!lobby) return null;
  const room = code ? await lobby.join('r-' + code) : lobby;
  const dead = () => cb.status('off'), feed = (l) => l.forEach((p) => { if (!p.sameTab && p.kind === 'viewer' && p.presence.g) cb.msg(p.peer, p.presence.g); });
  const u1 = room.onPeers((c) => { feed(c.joined); feed(c.updated); c.left.forEach((p) => cb.leave(p.peer)); }, dead), u2 = room.onConnection((on) => cb.status(on ? 'on' : 'wait'), dead);
  return { name: 'room', rate: 15, send: (s) => { room.presence({ g: s }).catch(() => {}); }, stop: () => { u1(); u2(); room.presence({ g: null }).catch(() => {}); if (code) room.leave(); } };
}

async function wsTransport(code, cb) {
  if (!location.protocol.startsWith('http')) return null;
  try { const c = new AbortController(), t = setTimeout(() => c.abort(), 2500), r = await fetch('./net-info', { signal: c.signal, cache: 'no-store' }); clearTimeout(t); if (!r.ok || (await r.json()).ws !== true) return null; } catch { return null; }
  let ws, stop = false, wait = 500;
  const open = () => { ws = new WebSocket(new URL(`./ws?room=${encodeURIComponent(code || 'lobby')}`, location.href.replace(/^http/, 'ws')));
    ws.onopen = () => { wait = 500; cb.status('on'); };
    ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.x) cb.leave(m.x); else if (m.i) cb.msg(m.i, m.d); } catch { /* 壊れた電文は無視 */ } };
    ws.onclose = (e) => { if (stop) return; cb.status(e.code === 4001 ? 'full' : 'wait'); setTimeout(() => !stop && open(), (wait = Math.min(wait * 1.7, 8000))); }; };
  open();
  return { name: 'ws', rate: 20, send: (s) => { if (ws.readyState === 1 && ws.bufferedAmount < 20000) ws.send(JSON.stringify(s)); }, stop: () => { stop = true; ws.close(); } };
}

const loadScript = (src) => new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ng; document.head.append(s); });
async function rtcTransport(code, cb) {
  if (typeof RTCPeerConnection === 'undefined') return null;
  if (!globalThis.Peer) { try { await loadScript('./vendor/peerjs.min.js'); } catch { return null; } }
  const qs = new URLSearchParams(location.search).get('peer'), opt = { debug: 0 }; if (qs) { const [host, port] = qs.split(':'); Object.assign(opt, { host, port: +port || 443, path: '/', secure: location.protocol === 'https:' }); }
  const hostId = 'setsurei-rally-v1-' + (code || 'lobby'), conns = new Map(), MAX = 11; let me, host, stop = false, link, timer;
  const wire = (c) => {
    c.on('open', () => { if (conns.size >= MAX) return c.close(); conns.set(c.peer, c); });
    c.on('data', (d) => cb.msg(c.peer, d)); const bye = () => { if (conns.get(c.peer) === c) { conns.delete(c.peer); cb.leave(c.peer); } }; c.on('close', bye); c.on('error', bye);
    c.on('iceStateChanged', (s) => { if (s === 'failed' || s === 'closed') bye(); });
  };
  const again = (ms) => { clearTimeout(timer); if (!stop) timer = setTimeout(claim, ms + Math.random() * ms); };
  // 部屋の「受付」を1人が担当する。受付が抜けたら残った誰かが引き継ぐ
  function claim() {
    if (stop) return; const h = new globalThis.Peer(hostId, opt); let mine = false; const list = new Set([me.id]);
    h.on('open', () => { mine = true; host = h; cb.status('on'); });
    h.on('connection', (c) => { c.on('data', (d) => { if (typeof d?.hello !== 'string') return; const id = d.hello.slice(0, 64); c.send({ peers: [...list].filter((x) => x !== id).slice(0, MAX) }); list.add(id); c.on('close', () => list.delete(id)); }); });
    h.on('disconnected', () => { if (mine && !stop) h.reconnect(); });
    h.on('error', (e) => { if (mine) return; h.destroy(); if (e.type === 'unavailable-id') join(); else { cb.status('wait'); again(3000); } });
  }
  function join() {
    if (stop) return; const c = (link = me.connect(hostId, { serialization: 'json', reliable: true })); let ok = false; const t = setTimeout(() => { if (!ok) { c.close(); again(1200); } }, 7000);
    c.on('open', () => { ok = true; clearTimeout(t); cb.status('on'); c.send({ hello: me.id }); });
    c.on('data', (d) => { if (Array.isArray(d?.peers)) for (const id of d.peers.slice(0, MAX)) if (typeof id === 'string' && id !== me.id && !conns.has(id)) wire(me.connect(id, { serialization: 'json', reliable: false })); });
    c.on('close', () => { if (ok) again(400); });
  }
  me = new globalThis.Peer(opt); await new Promise((r) => { me.on('open', r); me.on('error', (e) => { if (e.type === 'network' || e.type === 'server-error') { cb.status('wait'); r(); } }); setTimeout(r, 9000); });
  if (!me.id) { me.destroy(); return null; }
  me.on('connection', wire); me.on('disconnected', () => { if (!stop) setTimeout(() => !stop && !me.destroyed && me.reconnect(), 1500); }); claim();
  return { name: 'webrtc', rate: 20, send: (s) => conns.forEach((c) => { if (c.open && (c.dataChannel?.bufferedAmount ?? 0) < 30000) c.send(s); }), stop: () => { stop = true; clearTimeout(timer); link?.close(); host?.destroy(); me.destroy(); } };
}

function localTransport(code, cb) {
  const id = Math.random().toString(36).slice(2), ch = new BroadcastChannel('setsurei-' + (code || 'lobby')); ch.onmessage = (e) => (e.data.x ? cb.leave(e.data.x) : cb.msg(e.data.i, e.data.d));
  const bye = () => ch.postMessage({ x: id }); addEventListener('pagehide', bye); cb.status('on');
  return { name: 'local', rate: 20, send: (d) => ch.postMessage({ i: id, d }), stop: () => { bye(); ch.close(); removeEventListener('pagehide', bye); } };
}

export class Net {
  constructor({ onJoin, onLeave, onState, onStatus }) { this.peers = new Map(); this.h = { onJoin, onLeave, onState, onStatus }; this.t = null; this.status = 'off'; this.name = ''; this.acc = 0; this.gen = 0; }
  async connect(code) {
    this.close(); const gen = this.gen, live = () => gen === this.gen; this.code = code; this.set('wait');
    const cb = { msg: (id, d) => live() && this.recv(String(id), d), leave: (id) => live() && this.drop(String(id)), status: (s) => live() && this.set(s) };
    const want = new URLSearchParams(location.search).get('net'), order = want === 'local' ? [localTransport] : want === 'rtc' ? [rtcTransport] : globalThis.claude?.use ? [roomTransport] : [wsTransport, rtcTransport, localTransport];
    for (const f of order) { let t = null; try { t = await f(code, cb); } catch { t = null; } if (!live()) { t?.stop(); return false; } if (t) { this.t = t; this.name = t.name; return true; } }
    this.set('off'); return false;
  }
  set(s) { this.status = s; this.h.onStatus?.(s, this.name); }
  recv(id, d) {
    const s = sanitize(d); if (!s) return; let r = this.peers.get(id); const now = Date.now();
    if (!r) { if (this.peers.size >= 15) return; r = new Remote(id); this.peers.set(id, r); r.push(s, now); this.h.onJoin?.(r); this.h.onState?.(r, s); return; }
    if (r.push(s, now)) this.h.onState?.(r, s);
  }
  drop(id) { const r = this.peers.get(id); if (r) { this.peers.delete(id); this.h.onLeave?.(r); } }
  tick(dt, make) {
    if (!this.t) return; this.acc += dt; if (this.acc >= 1 / this.t.rate) { this.acc = Math.min(this.acc - 1 / this.t.rate, 0.05); this.t.send(make()); }
    const now = Date.now(); for (const r of this.peers.values()) if (now - r.seen > 8000) this.drop(r.id);
  }
  close() { this.gen++; this.t?.stop(); this.t = null; this.name = ''; for (const id of [...this.peers.keys()]) this.drop(id); this.set('off'); }
}
