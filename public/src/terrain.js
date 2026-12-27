// 雪山の地形・当たり判定・森と岩の配置。全員が同じシードから同じ山を生成する。
import { clamp, fbm, lerp, noise, rng, smooth } from './util.js';

export const SIZE = 2240, CELLS = 448, CELL = SIZE / CELLS, HALF = SIZE / 2, ICE_Y = 0;
export const SURF = { ROAD: 0, SNOW: 1, ICE: 2, BANK: 3 };
const V = CELLS + 1;
/** 湖の内側が負になる距離もどき。湖は2つ（スタート脇の大きな湖と、鉄橋の下の湖） */
export const lake = (x, z) => {
  const w = 1 + noise(x * 0.012, z * 0.012 + 60) * 0.1;
  const a = Math.hypot((x - 20) / 420, (z - 735) / 172) / w, b = Math.hypot((x - 880) / 270, (z + 160) / 104) / w;
  return Math.min((a - 1) * 172, (b - 1) * 104);
};

export function buildTerrain(track) {
  const H = new Float32Array(V * V), E = new Float32Array(V * V).fill(99);
  const pts = track.S.filter((_, i) => i % 16 === 0), near = {};
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF, id = j * V + i, { d } = track.distAll(x, z);
    let w = 0, y = 0;
    for (const p of pts) { const dd = (p.x - x) ** 2 + (p.z - z) ** 2 + 60, k = 1 / (dd * Math.sqrt(dd)); w += k; y += k * p.y; }
    y /= w;
    const ridge = 1 - Math.abs(fbm(x * 0.0042 + 3, z * 0.0042, 5)) * 1.7, rough = fbm(x * 0.012 + 7, z * 0.012, 5) * 34 * smooth(16, 120, d)
      + (0.55 - Math.abs(fbm(x * 0.0125 + 21, z * 0.0125 + 5, 4)) * 2.4) * 46 * smooth(70, 230, d) + (0.5 - Math.abs(fbm(x * 0.034, z * 0.034 + 80, 3)) * 2.2) * 15 * smooth(50, 170, d);
    let h = track.inside(x, z) ? y + rough + clamp((d - 30) * 0.32, 0, 34) * smooth(14, 110, d)
      : y + rough + Math.pow(Math.max(0, d - 22), 1.08) * lerp(0.28, 0.62, clamp(ridge, 0, 1)) * smooth(20, 260, d);
    const l = lake(x, z); h = lerp(h, ICE_Y - 2.5, smooth(26, -14, l)); if (l > -6) h = Math.max(h, lerp(-2.5, 0.9, smooth(-6, 10, l)));
    const r = d < 60 ? track.nearest(x, z, -1, near) : null;
    if (r) {
      const e = (E[id] = Math.abs(r.d) - r.hw);
      if (track.at(r.i).type === 'bridge') h = Math.min(h, lerp(r.y - 1.6, h, smooth(3, 24, e)));
      else h = e < 5.5 ? r.y - 0.45 : lerp(r.y - 0.45, h, smooth(5.5, 34, e));
    }
    H[id] = h > 230 ? 230 + (h - 230) * 0.5 : h;
  }
  const grid = (x, z) => {
    const fx = clamp((x + HALF) / CELL, 0, CELLS - 1e-4), fz = clamp((z + HALF) / CELL, 0, CELLS - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * V + i; // 描画メッシュの三角形分割と厳密に一致させる
    return u + v < 1 ? H[a] + (H[a + 1] - H[a]) * u + (H[a + V] - H[a]) * v
      : H[a + V + 1] + (H[a + V] - H[a + V + 1]) * (1 - u) + (H[a + 1] - H[a + V + 1]) * (1 - v);
  };

  // 雪壁: 湖畔の湖側だけ開けて氷上へ出られるようにする
  const { S, N } = track;
  for (const q of S) {
    q.wallL = q.wallR = 1;
    if (q.type === 'shore' && q.x > -170 && q.x < 170) q.wallR = 0;
    if (q.type === 'bridge') q.wallL = q.wallR = 2;
  }
  /** 雪壁の高さ（0.7〜1.7m） */
  const bankH = (s, side) => (0.95 + 0.55 * fbm(s * 0.021 + side * 40, side * 9, 3) + 0.4 * noise(s * 0.13, side * 5));

  const rn = {};
  /** 接地面の高さ。y は現在の高さ（橋の上下判定用）、hint は道路インデックス */
  function height(x, z, y = 1e3, hint = -1) {
    let h = grid(x, z); height.surf = SURF.SNOW;
    const r = track.nearest(x, z, hint, rn); height.road = r;
    if (r) {
      const e = Math.abs(r.d) - r.hw, q = track.at(r.i);
      if (q.type === 'bridge') { if (e < 1.6 && y > r.y - 2.5) { height.surf = SURF.ROAD; return r.y; } }
      else if (e < 0.4) { height.surf = SURF.ROAD; return r.y; }
      else if (e < 6) {
        const wall = r.d > 0 ? q.wallL : q.wallR;
        if (wall) { h = Math.max(h, r.y + bankH(r.s, r.d > 0 ? 1 : -1) * smooth(0.4, 2.2, e) * smooth(6, 3.4, e)); height.surf = SURF.BANK; }
        else h = lerp(r.y, h, smooth(0.4, 6, e));
      }
    }
    if (h < ICE_Y) { height.surf = SURF.ICE; return ICE_Y; }
    return h;
  }

  // ---- 森・岩 ----
  const R = rng(20260), trees = [], rocks = [], colliders = [], cgrid = new Map(), CG = 16, ck = (a, b) => a * 10007 + b;
  function addCollider(c) {
    c.y0 ??= -99; c.y1 ??= 999; colliders.push(c); const r = c.r ?? Math.hypot(c.hx, c.hz);
    for (let a = Math.floor((c.x - r - 3) / CG); a <= Math.floor((c.x + r + 3) / CG); a++) for (let b = Math.floor((c.z - r - 3) / CG); b <= Math.floor((c.z + r + 3) / CG); b++) {
      const k = ck(a, b); let l = cgrid.get(k); if (!l) cgrid.set(k, (l = [])); l.push(c); }
  }
  const NONE = [], collidersNear = (x, z) => cgrid.get(ck(Math.floor(x / CG), Math.floor(z / CG))) || NONE;
  const box = (x, z, hx, hz, yaw, y0, y1) => addCollider({ x, z, hx, hz, yaw, s: Math.sin(yaw), c: Math.cos(yaw), y0, y1 });
  const slope = (x, z) => Math.hypot(grid(x + 4, z) - grid(x - 4, z), grid(x, z + 4) - grid(x, z - 4)) / 8;

  // 湖畔の山小屋
  const cabins = [];
  for (const [s, o] of [[70, 17], [104, 20], [150, 16], [196, 21], [236, 17], [300, 19], [352, 22], [420, 18]]) {
    const p = track.pose(s, o), yaw = Math.atan2(-p.q.lx, -p.q.lz), y = Math.min(grid(p.x, p.z), grid(p.x + 4, p.z + 4), grid(p.x - 4, p.z - 4)); cabins.push({ x: p.x, z: p.z, y, yaw, v: R() });
  }
  const free = (x, z, r) => cabins.every((h) => Math.hypot(h.x - x, h.z - z) > 7 + r);
  for (let gz = -1100; gz < 1100; gz += 6.6) for (let gx = -1100; gx < 1100; gx += 6.6) {
    const x = gx + R() * 6.4, z = gz + R() * 6.4, a = R(), b = R(), c = R(), h = grid(x, z), r = track.nearest(x, z), e = r ? Math.abs(r.d) - r.hw : 99;
    if (e > 60 && ((gx / 6.6 + gz / 6.6) | 0) % 2) continue;      // 遠くは間引く
    const l = lake(x, z), sl = slope(x, z); if (l < 9 || sl > 1.15 || h > 235 || e < 6.2) continue;
    const zone = r ? track.at(r.i).type : 'wild', dens = 0.62 + fbm(x * 0.011, z * 0.011 + 200, 3) * 0.95; let t = null;
    if (zone === 'meadow' && e < 34) t = a < 0.03 ? 'fir' : null;
    else if (zone === 'summit' && e < 30) t = a < 0.09 ? 'fir' : null;
    else if (zone === 'birch' && e < 38) t = a < (e < 14 ? 0.72 : 0.5) ? (b < 0.86 ? 'birch' : 'fir') : null;
    else if (a < clamp(dens, 0.16, 0.97) * (e < 16 ? 0.95 : 1) * smooth(235, 150, h)) t = 'fir';
    if (!t || !free(x, z, 2)) continue;
    const s = (0.62 + b * b * 0.95) * (e < 9 ? 0.85 : 1); trees.push({ t, x, z, y: h - 0.3, s, rot: a * 40, tint: c, e });
    if (e < 60) addCollider({ x, z, r: 0.36 * s, y0: h - 2, y1: h + 6 });
  }
  // 道沿いの岩
  for (const q of S) for (const sd of [1, -1]) {
    if (q.type === 'bridge' || q.type === 'shed' || !(sd > 0 ? q.wallL : q.wallR) || R() > (q.type === 'pass' ? 0.2 : 0.085)) continue;
    const o = (q.hw + 3.6 + R() * 3.5) * sd, x = q.x + q.lx * o, z = q.z + q.lz * o, s = 0.6 + R() * R() * 2.1; if (!free(x, z, s)) continue;
    rocks.push({ x, z, y: height(x, z, 1e3, q.i) - s * 0.22, s, rot: R() * 6.3, v: R() }); addCollider({ x, z, r: s * 0.8, y0: q.y - 3, y1: q.y + s * 1.2 });
  }
  return { H, E, V, grid, height, trees, rocks, cabins, bankH, colliders, collidersNear, addCollider, box, slope };
}
