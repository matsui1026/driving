// 雪山の見た目を組み立てる（地形・道・雪壁・森・岩・湖・鉄橋・スノーシェッド・山小屋）
import * as THREE from 'three';
import { Mesher, mat4 } from './mesher.js';
import { snowMaterials } from './materials.js';
import { FX } from './effects.js';
import { CELL, CELLS, HALF, ICE_Y, lake } from './terrain.js';
import { clamp, fbm, lerp, noise, rng, smooth } from './util.js';

export const JP = '"Zen Kaku Gothic New","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif';
export function textTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

/** 枝の先が垂れてギザギザになった段々の針葉樹 */
function firGeometry(layers, seg, seed) {
  const r = rng(seed), P = [], C = [], S = [], col = new THREE.Color(), H = 9.6, tri = (a, b, c, ca, cb, cc, sa, sb, sc) => { P.push(...a, ...b, ...c); C.push(...ca, ...cb, ...cc); S.push(sa, sb, sc); }, sh = (h, k) => { col.set(h).multiplyScalar(k); return [col.r, col.g, col.b]; };
  const tk = 5, tw = '#4a3527'; for (let i = 0; i < tk; i++) { const a = i / tk * 6.283, b = (i + 1) / tk * 6.283, w = 0.2; tri([Math.cos(a) * w, 0, Math.sin(a) * w], [0, H * 0.6, 0], [Math.cos(b) * w, 0, Math.sin(b) * w], sh(tw, 0.6), sh(tw, 1), sh(tw, 0.6), 0, 0, 0); }
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1), y = lerp(1.7, H - 1.55, Math.pow(t, 0.92)), R = lerp(2.15, 0.42, Math.pow(t, 0.86)) * (0.92 + r() * 0.16), h = lerp(2.3, 1.7, t), o = r() * 6, top = [(r() - 0.5) * 0.08, y + h, (r() - 0.5) * 0.08], rim = [], n = seg * 2;
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + o, k = i % 2 ? 0.66 + r() * 0.12 : 0.92 + r() * 0.2; rim.push([Math.cos(a) * R * k, y - (i % 2 ? -0.16 : 0.18 + r() * 0.22) * (1 - t * 0.5), Math.sin(a) * R * k]); }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, g = lerp(0.8, 1.15, t); tri(top, rim[j], rim[i], sh('#1e3a2b', g * 0.7), sh('#2f5a3d', g * (j % 2 ? 0.75 : 1.15)), sh('#2f5a3d', g * (i % 2 ? 0.75 : 1.15)), 0.55, j % 2 ? 0.5 : 0.98, i % 2 ? 0.5 : 0.98); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('snow', new THREE.Float32BufferAttribute(S, 1)); g.computeVertexNormals();
  const n = g.attributes.normal, p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < n.count; i++) { v.set(p.getX(i), 0.9, p.getZ(i)).normalize().multiplyScalar(0.75).add(new THREE.Vector3().fromBufferAttribute(n, i).multiplyScalar(0.5)).normalize(); n.setXYZ(i, v.x, v.y, v.z); } return g;
}
function birchGeometry(full, seed) {
  const m = new Mesher(), r = rng(seed); m.cyl(0.13, 7.4, 0, 3.4, 0, '#d9d6cf', 0, 0.02, 0.06, 5); for (let i = 0; i < (full ? 7 : 0); i++) m.box(0.2, 0.09, 0.2, 0, 0.7 + i * 0.85 + r() * 0.4, 0, '#25262a', r() * 3);
  for (let i = 0; i < (full ? 13 : 4); i++) { const a = r() * 6.28, y = 2.7 + r() * 4, l = 1.1 + r() * 1.3; m.base = mat4(0, y, 0, a); m.cyl(0.035, l, 0, l * 0.36, l * 0.36, '#8f867e', 0.8, 0, 0.01, 3); m.base = null; }
  const g = m.geometry(); g.setAttribute('snow', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(0.46), 1)); return g;
}
function rockGeometry(d, seed) { const g = new THREE.IcosahedronGeometry(1, d), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.78 + 0.4 * fbm(x * 1.3 + seed, z * 1.3 + y * 1.7, 3) + 0.16 * Math.round(noise(x * 2 + seed, y * 2 - z) * 2) / 2; p.setXYZ(i, x * k * 1.15, y * k * 0.85, z * k); } g.computeVertexNormals(); return g; }

export async function buildScenery(scene, world, env, progress = async () => {}) {
  const { track, terrain } = world, { S, N } = track, M = snowMaterials(env), out = { updates: [], lods: [], M };
  const vcol = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  env.onChange.push((t) => glow.color.setScalar(t.night ? 3 : t.el < 0.3 ? 2.2 : 0.7));

  // ---------- 地形 ----------
  await progress(0.25, '山に雪を積もらせています');
  {
    const { H, V } = terrain, K = 32;
    for (let cj = 0; cj < CELLS; cj += K) for (let ci = 0; ci < CELLS; ci += K) {
      const n = (K + 1) ** 2, P = new Float32Array(n * 3), NN = new Float32Array(n * 3), I = []; let mx = -99;
      for (let j = 0, k = 0; j <= K; j++) for (let i = 0; i <= K; i++, k++) {
        const x = ci + i, z = cj + j, id = z * V + x, h = H[id]; mx = Math.max(mx, h);
        const dx = (H[z * V + Math.min(V - 1, x + 1)] - H[z * V + Math.max(0, x - 1)]) / (2 * CELL), dz = (H[Math.min(V - 1, z + 1) * V + x] - H[Math.max(0, z - 1) * V + x]) / (2 * CELL), l = 1 / Math.hypot(dx, 1, dz);
        P.set([x * CELL - HALF, h, z * CELL - HALF], k * 3); NN.set([-dx * l, l, -dz * l], k * 3); if (i < K && j < K) I.push(k, k + K + 1, k + 1, k + 1, k + K + 1, k + K + 2);
      }
      if (mx < -2.4) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(NN, 3)); g.setIndex(I); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, M.ground); m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m);
    }
    // 遠景の山並み（同じ雪・岩シェーダー）
    const A = 420, B = 34, P = [], I = []; for (let b = 0; b <= B; b++) for (let a = 0; a <= A; a++) { const an = a / A * Math.PI * 2, r = 1080 + b * 62 + b * b * 1.6, x = Math.cos(an) * r, z = Math.sin(an) * r, t = b / B, rd = 1 - Math.abs(fbm(x * 0.0017 + 9, z * 0.0017, 4)) * 1.75 - Math.abs(fbm(x * 0.0075, z * 0.0075 + 4, 3)) * 0.13; P.push(x, lerp(40, 330, smooth(0, 0.5, t)) + Math.max(0, rd) ** 1.5 * 700 * smooth(0.05, 0.55, t) - smooth(0.86, 1, t) * 420, z); if (a < A && b < B) { const k = b * (A + 1) + a; I.push(k, k + 1, k + A + 1, k + 1, k + A + 2, k + A + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const nn = g.attributes.normal; for (let b = 0; b <= B; b++) { const i = b * (A + 1), j = i + A; for (const k of ['X', 'Y', 'Z']) { const v = (nn['get' + k](i) + nn['get' + k](j)) / 2; nn['set' + k](i, v); nn['set' + k](j, v); } }
    scene.add(new THREE.Mesh(g, M.ground));
  }

  // ---------- 道と雪壁 ----------
  await progress(0.4, '雪道に轍をつけています');
  {
    const P = [], D = [], I = [], NN = [], W = 7;
    for (let i = 0; i <= N; i++) {
      const q = track.at(i), nl = 1 / Math.hypot(q.bank, 1), br = q.type === 'bridge';
      [-(q.hw + 1.7), -(q.hw + 0.5), -q.hw * 0.5, 0, q.hw * 0.5, q.hw + 0.5, q.hw + 1.7].forEach((o, k) => { const sk = k === 0 || k === 6; P.push(q.x + q.lx * o, q.y + clamp(o, -q.hw - 0.5, q.hw + 0.5) * q.bank + (sk && !br ? -0.6 : 0), q.z + q.lz * o); NN.push(-q.lx * q.bank * nl, nl, -q.lz * q.bank * nl); D.push(o, i * track.ds, q.hw, br ? 1 : 0); });
      if (i < N) for (let k = 0; k < W - 1; k++) { const a = i * W + k; I.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(NN, 3)); g.setAttribute('rd', new THREE.Float32BufferAttribute(D, 4)); g.setIndex(I);
    const m = new THREE.Mesh(g, M.road); m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
    // 雪壁: 当たり判定と同じ高さ関数から面を張る
    const E = [0.42, 0.8, 1.2, 1.65, 2.15, 2.8, 3.6, 4.6, 6.0, 7.4], w = E.length, CH = 90;
    for (const sd of [1, -1]) for (let c = 0; c < N; c += CH) {
      const P2 = [], J = []; let on = 0, n = 0; for (let i = c; i <= Math.min(c + CH, N); i++, n++) { const q = track.at(i), ok = (sd > 0 ? q.wallL : q.wallR) === 1 || (i < N && (sd > 0 ? track.at(i + 1).wallL : track.at(i + 1).wallR) === 1); E.forEach((e, k) => { const o = (q.hw + e) * sd, x = q.x + q.lx * o, z = q.z + q.lz * o, lump = smooth(0.6, 1.8, e) * smooth(7, 4, e) * (0.34 * noise(x * 0.9, z * 0.9) + 0.16 * noise(x * 2.3, z * 2.3)); let y = terrain.height(x, z, q.y + 1, q.i) + lump * 0.55; if (k === 0) y = q.y + o * q.bank - 0.04; if (k === w - 1) y = terrain.grid(x, z) - 0.5; P2.push(x, y, z); });
        if (ok && i < Math.min(c + CH, N)) { on++; for (let k = 0; k < w - 1; k++) { const a = n * w + k; sd > 0 ? J.push(a, a + w, a + 1, a + 1, a + w, a + w + 1) : J.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); } } }
      if (!on) continue; const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3)); g2.setIndex(J); g2.computeVertexNormals(); const b = new THREE.Mesh(g2, M.ground); b.receiveShadow = b.castShadow = true; scene.add(b);
    }
  }

  // ---------- 鉄橋・スノーシェッド・小屋・標識 ----------
  await progress(0.55, '鉄橋を架けています');
  {
    const reds = new Mesher(), con = new Mesher(), lamp = new Mesher(), RD = '#a8321f';
    const beam = (m, a, b, w, h, c) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), l = A.distanceTo(B), X = new THREE.Matrix4().lookAt(B, A, new THREE.Vector3(0, 1, 0)); X.scale(new THREE.Vector3(w, h, l * 1.02)); X.setPosition(A.add(B).multiplyScalar(0.5)); m.add(new THREE.BoxGeometry(1, 1, 1), X, c); };
    const B = S.filter((q) => q.type === 'bridge'), n = B.length, i0 = B[0].i, arch = (t) => 34 * Math.pow(Math.max(0, 4 * t * (1 - t)), 0.85), at = (j, sd, h, ex = 2) => { const q = track.at(i0 + j), o = (q.hw + ex) * sd; return [q.x + q.lx * o, q.y + h, q.z + q.lz * o]; };
    for (const sd of [1, -1]) for (let j = 0; j < n - 1; j += 4) { const e = Math.min(j + 4, n - 1), t = j / (n - 1), t2 = e / (n - 1); beam(reds, at(j, sd, arch(t) - 1.2), at(e, sd, arch(t2) - 1.2), 0.85, 1.4, RD); beam(con, at(j, sd, arch(t) - 0.45), at(e, sd, arch(t2) - 0.45), 0.8, 0.16, '#eef2f6'); beam(reds, at(j, sd, -0.95), at(e, sd, -0.95), 0.45, 1.5, '#7d2417'); if (arch(t) > 4) beam(reds, at(j, sd, -0.5), at(j, sd, arch(t) - 1), 0.14, 0.14, '#c04a33');
      beam(reds, at(j, sd, 0.95, 0.75), at(e, sd, 0.95, 0.75), 0.12, 0.14, RD); beam(reds, at(j, sd, 0.5, 0.75), at(e, sd, 0.5, 0.75), 0.08, 0.1, RD); beam(con, at(j, sd, 0.06, 0.95), at(e, sd, 0.06, 0.95), 0.6, 0.3, '#eef2f6'); beam(reds, at(j, sd, 0, 0.75), at(j, sd, 1, 0.75), 0.12, 0.12, RD); }
    for (let j = 0; j < n; j += 8) { const t = j / (n - 1), h = arch(t); if (h > 9) { beam(reds, at(j, 1, h - 1), at(j, -1, h - 1), 0.5, 0.65, RD); if (j + 8 < n) beam(reds, at(j, 1, h - 1), at(j + 8, -1, arch((j + 8) / (n - 1)) - 1), 0.28, 0.32, RD); } }
    for (let j = 0; j < n - 1; j += 2) { const a = at(j, 1, -0.1), b = at(j, -1, -0.1), c = at(j + 2, -1, -0.1), d = at(j + 2, 1, -0.1), dn = (p) => [p[0], p[1] - 0.9, p[2]]; con.quad(dn(a), dn(b), dn(c), dn(d), '#4c4e54'); con.quad(b, dn(b), dn(c), c, '#6c6e74'); con.quad(d, dn(d), dn(a), a, '#6c6e74'); con.quad(a, d, c, b, '#c9d2dc'); }
    for (const j of [1, n - 2]) for (const sd of [1, -1]) con.box(4, 30, 4, ...at(j, sd, -15), '#77797e', 0.2);
    // スノーシェッド（谷側が柱の雪崩よけ）
    const G = S.filter((q) => q.type === 'shed'), g0 = G[0].i + 14, gn = G.length - 28; out.shed = [g0, g0 + gn];
    const sp = (j, o, h) => { const q = track.at(g0 + j); return [q.x + q.lx * o, q.y + h, q.z + q.lz * o]; }, up = (p, h) => [p[0], p[1] + h, p[2]];
    for (let j = 0; j < gn; j += 2) { const a = track.at(g0 + j).hw + 2.1, H = 6, A = [sp(j, a, H), sp(j + 2, a, H), sp(j, -a, H - 0.5), sp(j + 2, -a, H - 0.5)];
      con.quad(A[0], A[2], A[3], A[1], '#5f6066'); con.quad(up(A[0], 1.5), up(A[1], 1.5), up(A[3], 1.2), up(A[2], 1.2), '#eef2f6'); con.quad(A[2], up(A[2], 1.2), up(A[3], 1.2), A[3], '#dfe6ee'); con.quad(sp(j, a, -1), A[0], A[1], sp(j + 2, a, -1), '#6d6e74'); con.quad(up(A[0], 1.5), sp(j, a + 8, H - 2), sp(j + 2, a + 8, H - 2), up(A[1], 1.5), '#eef2f6');
      const q = track.at(g0 + j), y = Math.atan2(q.tx, q.tz); if (j % 6 === 0) { con.box(0.7, H + 0.6, 0.8, ...sp(j, -a + 0.1, H / 2 - 0.5), '#77797e', y); con.box(a * 2, 0.55, 0.5, ...sp(j, 0, H - 0.45), '#66686d', y); } if (j % 12 === 2) lamp.box(0.45, 0.1, 1.5, ...sp(j, 0, H - 0.75), '#ffb45c', y); }
    for (const j of [0, gn]) { const q = track.at(g0 + j), a = q.hw + 2.3, y = Math.atan2(q.tx, q.tz); con.box(a * 2 + 1.2, 1.9, 0.9, ...sp(j, 0, 6.4), '#85878c', y); con.box(a * 2 + 1.6, 0.5, 1.3, ...sp(j, 0, 7.5), '#eef2f6', y); for (const sd of [1, -1]) con.box(1, 7, 1, ...sp(j, a * sd, 2.8), '#85878c', y); }

    // 山小屋（煙と灯り）
    out.smoke = []; for (const h of terrain.cabins) {
      const b = con, w = 7.4, d = 6, y = 2.9; b.base = lamp.base = mat4(h.x, h.y, h.z, h.yaw); b.box(w + 0.6, 2.4, d + 0.6, 0, -0.9, 0, '#5b5c61'); for (let i = 0; i < 9; i++) b.box(w, 0.36, d, 0, 0.5 + i * 0.35, 0, i % 2 ? '#5a3a26' : '#6b472f');
      b.quad([-w / 2, 3.4, d / 2], [w / 2, 3.4, d / 2], [w / 2, 3.4, d / 2], [0, 3.4, d / 2], '#5a3a26'); const o = 1.1, rh = 3.1, a = w / 2 + 0.7, z = d / 2 + o; for (const s of [1, -1]) { b.quad(...(s > 0 ? [[-a, y, z], [a, y, z], [a, y + rh, 0], [-a, y + rh, 0]] : [[a, y, -z], [-a, y, -z], [-a, y + rh, 0], [a, y + rh, 0]]), '#3a2a20'); b.quad(...(s > 0 ? [[-a, y + 0.55, z + 0.1], [a, y + 0.55, z + 0.1], [a, y + rh + 0.6, 0], [-a, y + rh + 0.6, 0]] : [[a, y + 0.55, -z - 0.1], [-a, y + 0.55, -z - 0.1], [-a, y + rh + 0.6, 0], [a, y + rh + 0.6, 0]]), '#eef2f6'); b.box(a * 2, 0.55, 0.08, 0, y + 0.27, s * (z + 0.08), '#dfe7f0'); b.quad(...(s > 0 ? [[a - 0.7, y, z - o], [a - 0.7, y, -z + o], [a - 0.7, y + rh - 0.2, 0], [a - 0.7, y + rh - 0.2, 0]] : [[-a + 0.7, y, -z + o], [-a + 0.7, y, z - o], [-a + 0.7, y + rh - 0.2, 0], [-a + 0.7, y + rh - 0.2, 0]]), '#6b472f'); }
      for (const x of [-2, 2]) { lamp.box(1.3, 1.1, 0.08, x, 1.9, d / 2 + 0.04, '#ffb256'); b.box(1.5, 0.1, 0.16, x, 1.32, d / 2 + 0.05, '#e9e4da'); b.box(0.08, 1.1, 0.13, x, 1.9, d / 2 + 0.05, '#4a3020'); b.box(1.3, 0.07, 0.13, x, 1.9, d / 2 + 0.05, '#4a3020'); } b.box(1.1, 2.1, 0.12, 0, 1.35, d / 2 + 0.03, '#3b2518'); b.box(0.8, 2.4, 0.8, 2.1, y + 2.6, -0.9, '#6d6a67'); b.box(0.9, 0.25, 0.9, 2.1, y + 3.9, -0.9, '#eef2f6');
      const v = new THREE.Vector3(2.1, y + 4.2, -0.9).applyMatrix4(b.base); out.smoke.push(v); terrain.box(h.x, h.z, w / 2, d / 2, h.yaw, h.y - 3, h.y + 7); b.base = lamp.base = null; }
    // 視線誘導ポールと矢羽根
    for (let i = 0; i < N; i++) { const q = S[i]; if (q.type === 'bridge' || q.type === 'shed') continue; const k = Math.abs(q.k), out_ = q.k > 0 ? -1 : 1, yaw = Math.atan2(q.tx, q.tz);
      if (i % 25 === 0) for (const sd of [1, -1]) { if (!(sd > 0 ? q.wallL : q.wallR)) continue; const o = (q.hw + 1.55) * sd, x = q.x + q.lx * o, z = q.z + q.lz * o, y = terrain.height(x, z, 1e3, i); for (let j = 0; j < 4; j++) con.cyl(0.045, 0.45, x, y + 0.2 + j * 0.45, z, j % 2 ? '#f3f1ec' : '#d5401f', 0, 0, 0.045, 5); }
      if (k > 0.0145 && i % 6 === 0) { const o = (q.hw + 2.5) * out_, x = q.x + q.lx * o, z = q.z + q.lz * o, y = terrain.height(x, z, 1e3, i); con.base = mat4(x, y, z, yaw + Math.PI); con.cyl(0.05, 2, 0, 0.8, 0, '#96989c', 0, 0, 0.05, 5); con.box(1.0, 1.0, 0.05, 0, 2, 0, '#15171b'); con.box(1.04, 0.12, 0.12, 0, 2.55, 0, '#eef2f6'); for (const u of [-0.22, 0.22]) { const s = out_ > 0 ? 1 : -1; con.box(0.17, 0.55, 0.07, u, 2.17, 0, '#ff9d1c', 0, 0, -0.75 * s); con.box(0.17, 0.55, 0.07, u, 1.83, 0, '#ff9d1c', 0, 0, 0.75 * s); } con.base = null; } }
    // スタートゲート
    { const q = track.at(0), y = Math.atan2(q.tx, q.tz), w = (q.hw + 2.4) * 2; con.base = mat4(q.x, q.y, q.z, y + Math.PI); for (const s of [1, -1]) { con.box(0.7, 7.4, 0.7, s * w / 2, 3.2, 0, '#1b1d22'); con.box(0.9, 0.35, 0.9, s * w / 2, 8.35, 0, '#eef2f6'); } con.box(w + 0.7, 0.3, 0.9, 0, 8.4, 0, '#eef2f6'); con.base = null;
      const t = textTexture(2048, 260, (g, W, H) => { g.fillStyle = '#d5401f'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) { g.fillRect(i * 22, j * 130, 22, 130); g.fillRect(W - 352 + i * 22, j * 130, 22, 130); } g.font = `italic 900 150px ${JP}`; g.textAlign = 'center'; g.fillText('雪嶺ラリー', W / 2, 185); }), mt = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, side: THREE.DoubleSide }), b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.8, 0.2), mt); b.position.set(q.x, q.y + 7.3, q.z); b.rotation.y = y + Math.PI; b.castShadow = true; scene.add(b); for (const s of [1, -1]) terrain.addCollider({ x: q.x + q.lx * w / 2 * s, z: q.z + q.lz * w / 2 * s, r: 0.5 }); }
    for (const [m, mt] of [[reds, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 })], [con, vcol]]) scene.add(m.mesh(mt)); scene.add(lamp.mesh(glow, false));
  }

  // ---------- 森と岩 ----------
  await progress(0.72, '針葉樹を植えています');
  {
    const G = { fir: [1, 2, 3].map((s) => [firGeometry(8, 7, s), firGeometry(4, 4, s)]), birch: [1, 2, 3].map((s) => [birchGeometry(1, s), birchGeometry(0, s)]) }, CH = 150, map = new Map(), tc = new THREE.Color();
    for (const t of terrain.trees) { const k = `${t.t}|${(t.tint * 3) | 0}|${Math.floor(t.x / CH)}|${Math.floor(t.z / CH)}`; if (!map.has(k)) map.set(k, []); map.get(k).push(t); }
    for (const [k, list] of map) { const [kind, v] = k.split('|'), ms = G[kind][v].map((g) => new THREE.InstancedMesh(g, M.tree, list.length));
      list.forEach((t, i) => { const h = (t.tint * 17) % 1, m = mat4(t.x, t.y, t.z, t.rot, (h - 0.5) * 0.06, (t.tint - 0.5) * 0.06, [t.s * (0.85 + h * 0.3), t.s * (0.95 + t.tint * 0.45), t.s * (0.85 + h * 0.3)]); t.ms = ms; t.i = i; t.m = m; tc.setRGB(0.8 + t.tint * 0.4, 0.85 + h * 0.3, 0.8 + ((t.tint * 7) % 1) * 0.4); ms.forEach((x) => { x.setMatrixAt(i, m); x.setColorAt(i, tc); }); });
      ms.forEach((x, i) => { x.computeBoundingSphere(); x.castShadow = true; x.receiveShadow = i === 0; x.visible = i === 1; scene.add(x); }); const b = ms[0].boundingSphere; out.lods.push({ near: ms[0], far: ms[1], c: b.center, r: b.radius }); }
    // 林間ルートの目印（青い小旗の竹ざお）
    const fg = new Mesher(); fg.cyl(0.035, 2.3, 0, 1.15, 0, '#c9a96a', 0, 0, 0.02, 5); fg.box(0.62, 0.36, 0.02, 0.33, 2.05, 0, '#2f6fd0'); const spots = [];
    for (const t of terrain.trails) t.forEach((o, i) => { if (i % 4 !== 2 || lake(o.x, o.z) < 14) return; const sd = i % 8 === 2 ? 1 : -1, x = o.x + o.tz * 8.5 * sd, z = o.z - o.tx * 8.5 * sd, r = track.nearest(x, z); if (!r || Math.abs(r.d) > r.hw + 5) spots.push(mat4(x, terrain.grid(x, z) - 0.15, z, Math.atan2(o.tx, o.tz) + 0.3 * sd, 0, 0.05 * sd)); });
    const fm = new THREE.InstancedMesh(fg.geometry(), vcol, spots.length); spots.forEach((m, i) => fm.setMatrixAt(i, m)); fm.computeBoundingSphere(); fm.castShadow = true; scene.add(fm);
    const RG = [1, 2, 3].map((s) => rockGeometry(3, s * 7)), rm = new Map(); for (const r of terrain.rocks) { const k = `${(r.v * 3) | 0}|${Math.floor(r.x / 260)}|${Math.floor(r.z / 260)}`; if (!rm.has(k)) rm.set(k, []); rm.get(k).push(r); }
    for (const [k, l] of rm) { const m = new THREE.InstancedMesh(RG[+k[0]], M.rock, l.length); l.forEach((r, i) => m.setMatrixAt(i, mat4(r.x, r.y, r.z, r.rot, r.v * 0.4, 0, [r.s, r.s * (0.8 + r.v * 0.5), r.s]))); m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; scene.add(m); }
  }

  // ---------- 湖（平面反射） ----------
  await progress(0.88, '湖を凍らせています');
  {
    const g = new THREE.PlaneGeometry(1660, 1260).rotateX(-Math.PI / 2).translate(350, 0, 320), ice = new THREE.Mesh(g, M.ice); ice.position.y = ICE_Y; ice.receiveShadow = true; scene.add(ice);
    const rt = new THREE.WebGLRenderTarget(512, 288, { type: THREE.HalfFloatType, samples: 0 }), vc = new THREE.PerspectiveCamera(), pl = new THREE.Plane(), q = new THREE.Vector4(), cp = new THREE.Vector4(), bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), up = new THREE.Vector3(), tg = new THREE.Vector3(), d = new THREE.Vector3(); M.refl.value = rt.texture;
    out.reflectNear = (p) => smooth(260, 120, lake(p.x, p.z)) * smooth(95, 60, p.y);
    out.renderReflection = (renderer, cam, hide) => {
      const k = out.reflectNear(cam.position); M.reflOn.value = k; if (k <= 0 || FX.reflect.value <= 0.01) return false;
      const w = Math.round(renderer.domElement.width * 0.36), h = Math.round(renderer.domElement.height * 0.36); if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      cam.updateMatrixWorld(); vc.position.set(cam.position.x, 2 * ICE_Y - cam.position.y, cam.position.z); cam.getWorldDirection(d); up.set(0, 1, 0).applyQuaternion(cam.quaternion); tg.copy(vc.position).add(d.set(d.x, -d.y, d.z)); vc.up.set(-up.x, up.y, -up.z); vc.lookAt(tg); vc.updateMatrixWorld(); vc.projectionMatrix.copy(cam.projectionMatrix);
      M.reflM.value.copy(bias).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
      pl.set(new THREE.Vector3(0, 1, 0), -ICE_Y - 0.02).applyMatrix4(vc.matrixWorldInverse); cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); const e = vc.projectionMatrix.elements; q.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cp.multiplyScalar(2 / cp.dot(q)); e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w; // 水面より下を切る
      vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert(); ice.visible = false; hide.forEach((o) => { o.userData.v = o.visible; o.visible = false; }); const au = renderer.shadowMap.autoUpdate, old = renderer.getRenderTarget(); renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, vc); renderer.setRenderTarget(old); renderer.shadowMap.autoUpdate = au; ice.visible = true; hide.forEach((o) => (o.visible = o.userData.v)); return true;
    };
  }
  out.lod = (cam, k) => { for (const l of out.lods) { const d = Math.hypot(l.c.x - cam.x, l.c.z - cam.z) - l.r, n = d < 75 * k; l.near.visible = n; l.far.visible = !n && d < 1150 * k; } };
  await progress(1, '準備ができました'); return out;
}
