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

/** 林間ルート（コース外の走り道）。[x, z] を滑らかにつなぐ。道・湖・先に作ったルートに触れる点は高さを合わせる */
const TRAILS = [
  [[-50, 45], [-20, 115], [60, 195], [-10, 290], [-45, 380], [-20, 470], [5, 545]],                                                        // 山頂から湖へ下る
  [[600, 170], [480, 190], [330, 230], [180, 300], [-10, 290], [-150, 270], [-300, 220], [-400, 180], [-455, 140]],                         // 内側の谷を横切る
  [[-395, 740], [-560, 690], [-720, 560], [-790, 380], [-760, 180], [-640, 20], [-660, -160], [-640, -330], [-500, -470], [-330, -480]],     // 外周の西
  [[-330, -480], [-140, -470], [30, -500], [200, -520], [330, -600], [520, -640], [720, -600], [880, -450], [930, -320], [905, -245]],       // 外周の北
  [[880, -70], [860, 60], [800, 240], [740, 400], [640, 560], [500, 680], [430, 740]],                                                      // 外周の東
  [[200, -520], [160, -640], [20, -740], [-150, -760], [-300, -650], [-330, -480]],                                                         // 北の高台
  [[-590, 290], [-690, 300], [-790, 380]], [[-340, -300], [-380, -390], [-330, -480]], [[110, -345], [90, -430], [30, -500]], [[500, -440], [545, -540], [520, -640]], [[640, 110], [720, 150], [800, 240]], // コースとの連絡路
];
export const EDGE = 1040; // これより外は雪の斜面で囲う

export function buildTerrain(track) {
  const H = new Float32Array(V * V), E = new Float32Array(V * V).fill(99);
  const pts = track.S.filter((_, i) => i % 16 === 0), near = {};
  const natural = (x, z) => {
    const { d } = track.distAll(x, z);
    let w = 0, y = 0;
    for (const p of pts) { const dd = (p.x - x) ** 2 + (p.z - z) ** 2 + 60, k = 1 / (dd * Math.sqrt(dd)); w += k; y += k * p.y; }
    y /= w;
    const ridge = 1 - Math.abs(fbm(x * 0.0042 + 3, z * 0.0042, 5)) * 1.7, rough = fbm(x * 0.012 + 7, z * 0.012, 5) * 34 * smooth(16, 120, d)
      + (0.55 - Math.abs(fbm(x * 0.0125 + 21, z * 0.0125 + 5, 4)) * 2.4) * 46 * smooth(70, 230, d) + (0.5 - Math.abs(fbm(x * 0.034, z * 0.034 + 80, 3)) * 2.2) * 15 * smooth(50, 170, d);
    let h = track.inside(x, z) ? y + rough * 0.65 + clamp((d - 30) * 0.32, 0, 34) * smooth(14, 110, d)
      : y + rough + Math.pow(Math.max(0, d - 22), 1.08) * lerp(0.28, 0.62, clamp(ridge, 0, 1)) * smooth(20, 260, d);
    return h;
  };
  // 林間ルートの縦断を決め、周囲の斜面を「ルートから外へ緩く上り下りする」範囲に収める
  const LO = new Float32Array(V * V).fill(-1e4), UP = new Float32Array(V * V).fill(1e4), TE = new Float32Array(V * V).fill(999), trails = [], STEP = 8, HWT = 9;
  const rise = (e) => (e < 45 ? e * 0.4 : 18 + (e - 45) * 0.95 + Math.max(0, e - 95) ** 2 * 0.07); // 遠くは元の山へ戻す
  for (const P of TRAILS) {
    const pt = [], pins = []; const pinAt = (x, z) => { if (lake(x, z) < 22) return 0.7; const q = track.distAll(x, z); if (q.d < 14) return q.q.y - 0.3; for (const t of trails) for (const o of t) if (Math.hypot(o.x - x, o.z - z) < 6) return o.y; return null; };
    P.forEach((b, k) => {
      const y = pinAt(b[0], b[1]); if (y !== null) pins.push([pt.length, y]); if (k === P.length - 1) { pt.push({ x: b[0], z: b[1] }); return; }
      const a = P[Math.max(0, k - 1)], c = P[k + 1], d = P[Math.min(P.length - 1, k + 2)], n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP));
      for (let m = 0; m < n; m++) { const t = m / n, f = (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t); pt.push({ x: f(0), z: f(1) }); }
    });
    const n = pt.length, raw = pt.map((o) => natural(o.x, o.z)); let g = 0.17;
    for (const a of pins) for (const b of pins) if (a !== b) g = Math.max(g, Math.abs(a[1] - b[1]) / (Math.abs(a[0] - b[0]) * STEP) * 1.15);
    let y = raw.map((_, i) => { let s = 0, w = 0; for (let k = -9; k <= 9; k++) if (raw[i + k] !== undefined) { s += raw[i + k]; w++; } let v = s / w * 0.85; for (const [k, h] of pins) v = clamp(v, h - g * STEP * Math.abs(i - k), h + g * STEP * Math.abs(i - k)); return v; });
    for (let i = 1; i < n; i++) y[i] = clamp(y[i], y[i - 1] - g * STEP, y[i - 1] + g * STEP); for (let i = n - 2; i >= 0; i--) y[i] = clamp(y[i], y[i + 1] - g * STEP, y[i + 1] + g * STEP);
    for (let r = 0; r < 6; r++) y = y.map((v, i) => (i && i < n - 1 ? (y[i - 1] + v * 2 + y[i + 1]) / 4 : v));
    pt.forEach((o, i) => { o.y = y[i] + (n > 40 && i > 12 && i < n - 12 && i % 34 === 20 ? 1.5 : 0); const e = pt[Math.min(n - 1, i + 1)], s = pt[Math.max(0, i - 1)], l = Math.hypot(e.x - s.x, e.z - s.z); o.tx = (e.x - s.x) / l; o.tz = (e.z - s.z) / l; }); // ところどころに飛べるこぶ
    trails.push(pt);
    const R = Math.ceil(170 / CELL); for (const o of pt) { const ci = Math.round((o.x + HALF) / CELL), cj = Math.round((o.z + HALF) / CELL);
      for (let j = Math.max(0, cj - R); j <= Math.min(V - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(V - 1, ci + R); i++) {
        const e = Math.max(0, Math.hypot(i * CELL - HALF - o.x, j * CELL - HALF - o.z) - HWT), id = j * V + i, k = rise(e); if (o.y - k > LO[id]) LO[id] = o.y - k; if (o.y + k < UP[id]) UP[id] = o.y + k; if (e < TE[id]) TE[id] = e; } }
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF, id = j * V + i, { d } = track.distAll(x, z); let h = natural(x, z);
    h = LO[id] > UP[id] ? (LO[id] + UP[id]) / 2 : clamp(h, LO[id], UP[id]);
    const l = lake(x, z); h = lerp(h, ICE_Y - 2.5, smooth(26, -14, l)); if (l > -6) h = Math.max(h, lerp(-2.5, 0.9, smooth(-6, 10, l)));
    const r = d < 60 ? track.nearest(x, z, -1, near) : null;
    if (r) {
      const e = (E[id] = Math.abs(r.d) - r.hw);
      if (track.at(r.i).type === 'bridge') h = Math.min(h, lerp(r.y - 1.6, h, smooth(3, 24, e)));
      else h = e < 5.5 ? r.y - 0.45 : lerp(r.y - 0.45, h, smooth(5.5, 34, e));
    }
    const rim = Math.hypot(x, z) - EDGE; if (rim > 0) h = Math.max(h, rim * 1.5); // 地図の外へは出られない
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
        if (wall) { h = Math.max(h, r.y + bankH(r.s, r.d > 0 ? 1 : -1) * height.bank * smooth(0.4, 2.2, e) * smooth(6, 3.4, e)); height.surf = SURF.BANK; }
        else h = lerp(r.y, h, smooth(0.4, 6, e));
      }
    }
    if (h < ICE_Y) { height.surf = SURF.ICE; return ICE_Y; }
    return h;
  }

  height.bank = 1; // 雪壁の効き。フリー走行では下げて、突き破れるようにする
  const trailE = (x, z) => TE[Math.round(clamp((z + HALF) / CELL, 0, CELLS)) * V + Math.round(clamp((x + HALF) / CELL, 0, CELLS))];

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
    const l = lake(x, z), sl = slope(x, z), te = trailE(x, z); if (l < 9 || sl > 1.15 || h > 235 || e < 6.2 || te < 3 || (te < 40 && ((c * 97) % 1) < 0.62 - te * 0.012)) continue;
    const zone = r ? track.at(r.i).type : 'wild', dens = 0.62 + fbm(x * 0.011, z * 0.011 + 200, 3) * 0.95; let t = null;
    if (zone === 'meadow' && e < 34) t = a < 0.03 ? 'fir' : null;
    else if (zone === 'summit' && e < 30) t = a < 0.09 ? 'fir' : null;
    else if (zone === 'birch' && e < 38) t = a < (e < 14 ? 0.72 : 0.5) ? (b < 0.86 ? 'birch' : 'fir') : null;
    else if (a < clamp(dens, 0.16, 0.97) * (e < 16 ? 0.95 : 1) * smooth(235, 150, h)) t = 'fir';
    if (!t || !free(x, z, 2)) continue;
    const s = (0.62 + b * b * 0.95) * (e < 9 ? 0.85 : 1); const tree = { t, x, z, y: h - 0.3, s, rot: a * 40, tint: c, e }; trees.push(tree);
    addCollider({ x, z, r: 0.36 * s, y0: h - 2, y1: h + 6, tree });
  }
  // 道沿いの岩
  for (const q of S) for (const sd of [1, -1]) {
    if (q.type === 'bridge' || q.type === 'shed' || !(sd > 0 ? q.wallL : q.wallR) || R() > (q.type === 'pass' ? 0.2 : 0.085)) continue;
    const o = (q.hw + 3.6 + R() * 3.5) * sd, x = q.x + q.lx * o, z = q.z + q.lz * o, s = 0.6 + R() * R() * 2.1; if (!free(x, z, s)) continue;
    rocks.push({ x, z, y: height(x, z, 1e3, q.i) - s * 0.22, s, rot: R() * 6.3, v: R() }); addCollider({ x, z, r: s * 0.8, y0: q.y - 3, y1: q.y + s * 1.2 });
  }
  return { H, E, V, grid, height, trails, trees, rocks, cabins, bankH, colliders, collidersNear, addCollider, box, slope };
}
