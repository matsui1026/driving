// 島の地形・当たり判定・沿道オブジェクトの配置。全員が同じシードから同じ島を生成する。
import { clamp, fbm, lerp, noise, rng, smooth } from './util.js';

export const SIZE = 2240, CELLS = 448, CELL = SIZE / CELLS, HALF = SIZE / 2;
export const SURF = { ROAD: 0, GRASS: 1, SAND: 2, DIRT: 3, PAVE: 4 };
export const PLAZA = { x0: -160, x1: 150, z0: 548, z1: 645, y: 3.95 };
const V = CELLS + 1;

export function buildTerrain(track) {
  const H = new Float32Array(V * V), E = new Float32Array(V * V).fill(99);
  const pts = track.S.filter((_, i) => i % 16 === 0);
  const near = {};
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF, id = j * V + i;
    if (x < -960 || x > 960 || z < -760 || z > 800) { H[id] = -16; continue; }
    const { d, q } = track.distAll(x, z);
    let w = 0, y = 0;
    for (const p of pts) { const dd = (p.x - x) ** 2 + (p.z - z) ** 2 + 60, k = 1 / (dd * Math.sqrt(dd)); w += k; y += k * p.y; }
    y /= w;
    let h;
    if (track.inside(x, z)) {
      h = y + (fbm(x * 0.009 + 7, z * 0.009, 5) * 46 + clamp((d - 30) * 0.32, 0, 34)) * smooth(14, 110, d);
    } else {
      const cw = 42 + q.y * 1.75 + noise(x * 0.012, z * 0.012 + 40) * 22;
      const t = d / cw, rough = fbm(x * 0.02, z * 0.02 + 90, 4) * 14 * smooth(14, 60, d) * (q.y > 10 ? 1 : 0.25);
      h = t < 1 ? lerp(q.y, -1.2, Math.pow(t, q.y > 14 ? 1.7 : 1.05)) + rough * (1 - t) : -1.2 - (d - cw) * 0.16;
    }
    // 橋の下の入り江
    h = lerp(h, -10, smooth(118, 62, Math.abs(z + 160 + noise(x * 0.02, 5) * 14)) * smooth(520, 640, x));
    // 港の岸壁（ドリフト広場）
    const px = Math.max(PLAZA.x0 - x, x - PLAZA.x1, 0), pz = Math.max(PLAZA.z0 - 14 - z, z - PLAZA.z1, 0);
    if (px === 0 && pz === 0) h = PLAZA.y; else if (z > PLAZA.z0 && Math.hypot(px, pz) < 18) h = Math.min(h, -4);
    h = Math.max(h, -16);
    // 道路にすり付け
    const r = d < 60 ? track.nearest(x, z, -1, near) : null;
    if (r) E[id] = Math.abs(r.d) - r.hw;
    if (px === 0 && pz === 0) E[id] = -2;
    if (r && track.at(r.i).type !== 'bridge') {
      const e = Math.abs(r.d) - r.hw;
      h = e < 5 ? r.y - 0.4 : lerp(r.y - 0.4, h, smooth(5, 34, e));
    } else if (r) {
      const e = Math.abs(r.d) - r.hw;
      h = Math.min(h, lerp(r.y - 1.6, h, smooth(3, 24, e)));
    }
    H[id] = h;
  }
  const grid = (x, z) => {
    const fx = clamp((x + HALF) / CELL, 0, CELLS - 1e-4), fz = clamp((z + HALF) / CELL, 0, CELLS - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * V + i;
    // 描画メッシュの三角形分割と厳密に一致させる
    return u + v < 1 ? H[a] + (H[a + 1] - H[a]) * u + (H[a + V] - H[a]) * v
      : H[a + V + 1] + (H[a + V] - H[a + V + 1]) * (1 - u) + (H[a + 1] - H[a + V + 1]) * (1 - v);
  };

  // ガードレール: 路肩の外が落ち込む側に設置
  const { S, N } = track;
  for (const side of [1, -1]) {
    const need = S.map((q) => {
      if (q.type === 'bridge' || q.type === 'shed') return 1;
      if (q.type === 'town') return 0;
      const o = (q.hw + 15) * side, o2 = (q.hw + 26) * side;
      return q.y - Math.min(grid(q.x + q.lx * o, q.z + q.lz * o), grid(q.x + q.lx * o2, q.z + q.lz * o2)) > 3.2 ? 1 : 0;
    });
    const wide = need.map((_, i) => { for (let k = -9; k <= 9; k++) if (need[(i + k + N) % N]) return 1; return 0; });
    // 短すぎる隙間・断片を除去
    S.forEach((q, i) => { q[side > 0 ? 'railL' : 'railR'] = wide[i]; });
  }

  // ジャンプ台
  const ramps = [
    { x: -40, z: 600, yaw: Math.PI / 2, w: 7, l: 11, h: 2.1 },
    { x: 95, z: 625, yaw: -Math.PI / 2, w: 7, l: 11, h: 2.1 },
  ].map((r) => ({ ...r, y: PLAZA.y, s: Math.sin(r.yaw), c: Math.cos(r.yaw) }));

  const rn = {};
  /** 接地面の高さ。y は現在の高さ（橋の上下判定用）、hint は道路インデックス */
  function height(x, z, y = 1e3, hint = -1) {
    let h = grid(x, z); height.surf = SURF.GRASS;
    const r = track.nearest(x, z, hint, rn);
    height.road = r;
    if (r) {
      const e = Math.abs(r.d) - r.hw, bridge = track.at(r.i).type === 'bridge';
      if (bridge) { if (e < 1.2 && y > r.y - 2.5) { height.surf = SURF.ROAD; return r.y; } }
      else if (e < 0.6) { height.surf = SURF.ROAD; h = r.y; }
      else if (e < 4) h = lerp(r.y, h, smooth(0.6, 4, e));
    }
    if (height.surf !== SURF.ROAD) {
      if (x > PLAZA.x0 && x < PLAZA.x1 && z > PLAZA.z0 - 14 && z < PLAZA.z1) {
        height.surf = SURF.PAVE;
        for (const q of ramps) {
          const dx = x - q.x, dz = z - q.z, u = dx * q.s + dz * q.c, v = dx * q.c - dz * q.s;
          if (u > 0 && u < q.l && Math.abs(v) < q.w / 2 && y > q.y + q.h * u / q.l - 1.2) h = Math.max(h, q.y + q.h * u / q.l);
        }
      } else if (h < 2.6) height.surf = SURF.SAND;
      else if (r && Math.abs(r.d) - r.hw < 2.5) height.surf = SURF.DIRT;
    }
    return h;
  }

  // ---- 沿道オブジェクト ----
  const R = rng(20260), trees = [], houses = [], poles = [], colliders = [], cgrid = new Map(), CG = 16;
  const ck = (a, b) => a * 10007 + b;
  function addCollider(c) {
    c.y0 ??= -99; c.y1 ??= 999;
    colliders.push(c);
    const r = c.r ?? Math.hypot(c.hx, c.hz);
    for (let a = Math.floor((c.x - r - 3) / CG); a <= Math.floor((c.x + r + 3) / CG); a++)
      for (let b = Math.floor((c.z - r - 3) / CG); b <= Math.floor((c.z + r + 3) / CG); b++) {
        const k = ck(a, b); let l = cgrid.get(k); if (!l) cgrid.set(k, (l = [])); l.push(c);
      }
  }
  const NONE = [];
  const collidersNear = (x, z) => cgrid.get(ck(Math.floor(x / CG), Math.floor(z / CG))) || NONE;
  const box = (x, z, hx, hz, yaw, y0, y1) => addCollider({ x, z, hx, hz, yaw, s: Math.sin(yaw), c: Math.cos(yaw), y0, y1 });
  const slope = (x, z) => Math.hypot(grid(x + 4, z) - grid(x - 4, z), grid(x, z + 4) - grid(x, z - 4)) / 8;
  for (const q of ramps) box(q.x + q.s * (q.l + 0.2), q.z + q.c * (q.l + 0.2), q.w / 2, 0.15, q.yaw, q.y, q.y + q.h - 0.5);

  // 町並み
  const clear = (x, z, r) => houses.every((h) => Math.hypot(h.x - x, h.z - z) > h.r + r);
  const place = (s, off, kind) => {
    const p = track.pose(s, off), q = p.q;
    const shop = kind === 'shop', w = shop ? 13 : 7.5 + R() * 3.5, dp = shop ? 9 : 7 + R() * 2.5, fl = shop ? 1 : R() < 0.55 ? 2 : 1;
    const r = Math.hypot(w, dp) / 2;
    const e = track.nearest(p.x, p.z); if (e && Math.abs(e.d) - e.hw < dp / 2 + 1.4) return;
    if (!clear(p.x, p.z, r * 0.8) || slope(p.x, p.z) > 0.5) return;
    if (p.z > PLAZA.z0 - 16 && p.x > PLAZA.x0 - 8 && p.x < PLAZA.x1 + 8) return;
    const y = Math.min(grid(p.x, p.z), grid(p.x + 4, p.z + 4), grid(p.x - 4, p.z - 4), grid(p.x + 4, p.z - 4), grid(p.x - 4, p.z + 4));
    if (y < 1.5) return;
    const yaw = Math.atan2(q.lx, q.lz) + (off > 0 ? Math.PI : 0);   // 玄関が道路側
    houses.push({ x: p.x, z: p.z, y, yaw, w, d: dp, fl, r, kind, hue: R(), v: R() });
    box(p.x, p.z, w / 2, dp / 2, yaw, y - 2, y + 9);
  };
  for (const q of S) {
    if (q.type !== 'town') continue;
    if (q.i % 7 === 0) { place(q.s, q.hw + 7.5, q.i === 140 || q.i === 266 ? 'shop' : 'house'); place(q.s, -(q.hw + 7.5), 'house'); }
    if (q.i % 9 === 0) { place(q.s, q.hw + 21 + R() * 4, 'house'); place(q.s, q.hw + 36 + R() * 6, 'house'); }
  }
  // 電柱
  for (const q of S) if ((q.type === 'town' || q.type === 'field') && q.i % 17 === 0) {
    const o = q.hw + 1.5, x = q.x + q.lx * o, z = q.z + q.lz * o, y = height(x, z);
    poles.push({ x, z, y, yaw: Math.atan2(q.tx, q.tz), i: q.i }); addCollider({ x, z, r: 0.22, y0: y - 1, y1: y + 9 });
  }

  // 植生
  for (let gz = -760; gz < 780; gz += 8.5) for (let gx = -940; gx < 940; gx += 8.5) {
    const x = gx + R() * 8, z = gz + R() * 8, a = R(), b = R(), h = grid(x, z);
    if (h < 3.2) continue;
    const r = track.nearest(x, z), e = r ? Math.abs(r.d) - r.hw : 99, sl = slope(x, z);
    if (sl > 1.05 || e < 4.2) continue;
    if (x > PLAZA.x0 - 10 && x < PLAZA.x1 + 10 && z > PLAZA.z0 - 20) continue;
    const q = r ? track.at(r.i) : null, zone = q ? q.type : 'wild';
    const dens = 0.5 + fbm(x * 0.012, z * 0.012 + 200, 3) * 0.9;
    let t = null;
    if (zone === 'sakura' && e < 16) { if (e < 7.5 ? a < 0.95 : a < 0.45) t = 'sakura'; }
    else if (zone === 'summit' && e < 38) { if (a < 0.05) t = 'pine'; }
    else if (zone === 'field' && e < 34) t = null;
    else if (zone === 'town' && e < 55) { if (a < 0.1) t = 'broad'; }
    else if (h < 14) { if (a < dens * 0.55) t = b < 0.6 ? 'pine' : 'broad'; }
    else if (a < dens * (e < 12 ? 0.85 : 1)) t = h > 55 ? (b < 0.72 ? 'cedar' : 'broad') : b < 0.35 ? 'cedar' : 'broad';
    if (!t || !clear(x, z, 3)) continue;
    const sc = 0.75 + b * 0.6;
    trees.push({ t, x, z, y: h - 0.25, s: sc, rot: a * 40, tint: R() });
    if (e < 45) addCollider({ x, z, r: 0.38 * sc, y0: h - 2, y1: h + 6 });
  }
  return { H, E, V, grid, height, trees, houses, poles, ramps, colliders, collidersNear, addCollider, box, slope };
}
