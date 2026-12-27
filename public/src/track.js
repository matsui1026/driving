// コース（中心線・幅・バンク・ガードレール）。描画ライブラリに依存しない純粋なデータ。
import { clamp, lerp, noise, smooth } from './util.js';

// [x, z, 標高, 種別]  種別は次の点までの区間に適用
//   shore=湖畔 forest=針葉樹林 shed=スノーシェッド bridge=鉄橋 meadow=雪原 pass=峠 summit=山頂 birch=白樺林
const P = [
  [-250, 520, 2.2, 'shore'], [-120, 536, 1.9, 'shore'], [20, 540, 1.9, 'shore'], [200, 522, 2.4, 'shore'],
  [350, 480, 5, 'forest'], [470, 410, 10, 'forest'], [530, 300, 16, 'shed'], [600, 190, 19, 'shed'],
  [640, 70, 22, 'forest'], [700, -30, 22, 'bridge'], [745, -160, 23, 'bridge'], [730, -290, 21, 'forest'],
  [640, -400, 21, 'meadow'], [500, -440, 25, 'meadow'], [370, -400, 34, 'pass'],
  [310, -300, 45, 'pass'], [370, -200, 56, 'pass'], [360, -100, 67, 'pass'], [270, -75, 76, 'pass'],
  [215, -160, 85, 'pass'], [190, -270, 95, 'pass'], [120, -345, 104, 'pass'], [35, -300, 112, 'pass'],
  [30, -190, 120, 'pass'], [60, -80, 128, 'summit'], [20, 20, 133, 'summit'], [-90, 40, 134, 'summit'],
  [-170, -40, 129, 'pass'], [-190, -160, 119, 'pass'], [-250, -270, 108, 'pass'], [-370, -300, 96, 'pass'],
  [-460, -230, 84, 'pass'], [-450, -120, 73, 'pass'], [-360, -50, 62, 'pass'], [-340, 50, 51, 'birch'],
  [-420, 130, 41, 'birch'], [-530, 180, 31, 'birch'], [-590, 280, 21, 'birch'], [-550, 400, 11, 'forest'],
  [-410, 485, 5, 'forest'],
];
export const STEP = 2;

function catmull(p0, p1, p2, p3, t) {
  // centripetal Catmull-Rom（ヘアピンで膨らみすぎない）
  const d = (a, b) => Math.pow(Math.hypot(a[0] - b[0], a[1] - b[1]), 0.5);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = lerp(t1, t2, t), out = [];
  for (let i = 0; i < 3; i++) {
    const A1 = (t1 - u) / (t1 - t0) * p0[i] + (u - t0) / (t1 - t0) * p1[i];
    const A2 = (t2 - u) / (t2 - t1) * p1[i] + (u - t1) / (t2 - t1) * p2[i];
    const A3 = (t3 - u) / (t3 - t2) * p2[i] + (u - t2) / (t3 - t2) * p3[i];
    const B1 = (t2 - u) / (t2 - t0) * A1 + (u - t0) / (t2 - t0) * A2;
    const B2 = (t3 - u) / (t3 - t1) * A2 + (u - t1) / (t3 - t1) * A3;
    out.push((t2 - u) / (t2 - t1) * B1 + (u - t1) / (t2 - t1) * B2);
  }
  return out;
}

export function buildTrack() {
  const n = P.length, raw = [];
  for (let i = 0; i < n; i++) {
    const g = (k) => P[(i + k + n) % n];
    for (let j = 0; j < 80; j++) raw.push([...catmull(g(-1), g(0), g(1), g(2), j / 80), P[i][3]]);
  }
  // 等間隔に取り直す
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[raw.length], N = Math.round(length / STEP), ds = length / N;
  const S = [];
  for (let i = 0, k = 0; i < N; i++) {
    const s = i * ds;
    while (cum[k + 1] < s) k++;
    const t = (s - cum[k]) / (cum[k + 1] - cum[k]), a = raw[k], b = raw[(k + 1) % raw.length];
    S.push({ i, s, x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), type: a[3] });
  }
  const at = (i) => S[((i % N) + N) % N];
  // 標高をならして縦断勾配のカクつきを取る
  for (let p = 0; p < 3; p++) {
    const y = S.map((_, i) => { let v = 0; for (let k = -12; k <= 12; k++) v += at(i + k).y; return v / 25; });
    S.forEach((q, i) => (q.y = y[i]));
  }
  // 圧雪路の細かなうねりと、踏めば飛べるクレスト
  const crest = [[330, 1.25], [1840, 1.6], [1965, 1.35], [4080, 1.3], [4330, 1.5], [4760, 1.1]];
  for (const q of S) { q.y += 0.05 * noise(q.s * 0.17, 3); for (const [c, h] of crest) q.y += h * Math.exp(-(((q.s - c) / 13.5) ** 2)); }
  S.forEach((q, i) => {
    const a = at(i - 1), b = at(i + 1), l = Math.hypot(b.x - a.x, b.z - a.z);
    q.tx = (b.x - a.x) / l; q.tz = (b.z - a.z) / l;   // 進行方向
    q.lx = q.tz; q.lz = -q.tx;                          // 進行方向の左
  });
  S.forEach((q, i) => {
    const a = at(i - 4), b = at(i + 4);
    q.k = Math.atan2(a.tz * b.tx - a.tx * b.tz, a.tx * b.tx + a.tz * b.tz) / (8 * ds); // 曲率（左が正）
  });
  const sm = (f, r) => S.map((_, i) => { let v = 0; for (let k = -r; k <= r; k++) v += f(at(i + k)); return v / (2 * r + 1); });
  const k2 = sm((q) => q.k, 6);
  S.forEach((q, i) => { q.k = k2[i]; });
  const bank = sm((q) => clamp(-q.k * 5.5, -0.085, 0.085) * (q.type === 'shore' ? 0.3 : 1), 10);
  const hw = sm((q) => (q.type === 'shore' ? 6 : q.type === 'pass' ? 5 : 5.4) + clamp((Math.abs(q.k) - 0.012) * 55, 0, 1.3), 14);
  S.forEach((q, i) => { q.bank = bank[i]; q.hw = hw[i]; });   // bank: 左へ1m行くごとの上昇量

  // 近傍検索用グリッド
  const CELL = 24, grid = new Map(), key = (a, b) => a * 10007 + b;
  for (const q of S) {
    const cx = Math.floor(q.x / CELL), cz = Math.floor(q.z / CELL);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const k = key(cx + a, cz + b); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(q.i);
    }
  }
  const project = (i, x, z, out) => {
    const q = at(i), r = at(i + 1);
    const ex = r.x - q.x, ez = r.z - q.z, t = clamp(((x - q.x) * ex + (z - q.z) * ez) / (ex * ex + ez * ez), 0, 1);
    const px = x - q.x - ex * t, pz = z - q.z - ez * t, d2 = px * px + pz * pz;
    if (d2 < out.d2) {
      out.d2 = d2; out.i = q.i; out.t = t; out.s = q.s + t * ds;
      const lx = lerp(q.lx, r.lx, t), lz = lerp(q.lz, r.lz, t);
      out.d = Math.sqrt(d2) * (px * lx + pz * lz >= 0 ? 1 : -1);
      out.hw = lerp(q.hw, r.hw, t);
      out.y = lerp(q.y, r.y, t) + clamp(out.d, -out.hw - 1.5, out.hw + 1.5) * lerp(q.bank, r.bank, t);
    }
    return out;
  };
  /** 最寄りの道路位置。hint があれば周辺だけを調べる。40m以上離れていれば null */
  function nearest(x, z, hint = -1, out = {}) {
    out.d2 = Infinity;
    let best = -1, bd = Infinity;
    if (hint >= 0) {
      for (let k = -7; k <= 7; k++) { const q = at(hint + k), d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; best = q.i; } }
      if (bd > 400) { best = -1; bd = Infinity; }
    }
    if (best < 0) {
      const l = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!l) return null;
      for (const i of l) { const q = S[i], d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    project(best - 1, x, z, out); project(best, x, z, out);
    return out;
  }
  const poly = S.filter((_, i) => i % 5 === 0);
  function inside(x, z) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
    }
    return c;
  }
  /** 全点からの距離（地形生成用、遅い） */
  function distAll(x, z) {
    let bd = Infinity, bi = 0;
    for (let i = 0; i < N; i += 4) { const q = S[i], d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    return { d: Math.sqrt(bd), q: S[bi] };
  }
  /** s（m）地点の姿勢。off は左方向のずれ */
  function pose(s, off = 0) {
    const f = ((s / ds) % N + N) % N, i = Math.floor(f), t = f - i, a = at(i), b = at(i + 1);
    const lx = lerp(a.lx, b.lx, t), lz = lerp(a.lz, b.lz, t);
    return { x: lerp(a.x, b.x, t) + lx * off, z: lerp(a.z, b.z, t) + lz * off, y: lerp(a.y, b.y, t) + off * lerp(a.bank, b.bank, t),
      yaw: Math.atan2(lerp(a.tx, b.tx, t), lerp(a.tz, b.tz, t)), pitch: (b.y - a.y) / ds, i, q: a };
  }
  // 区間ラベル
  const zones = { shore: '湖畔', forest: '針葉樹の森', shed: 'スノーシェッド', bridge: '鉄橋', meadow: '雪原', pass: '峠', summit: '山頂', birch: '白樺の森' };
  return { S, N, ds, length, at, nearest, inside, distAll, pose, zones, raw: P, startS: 0, smooth };
}
