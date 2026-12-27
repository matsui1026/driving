// 島の見た目を組み立てる
import * as THREE from 'three';
import { Mesher, mat4 } from './mesher.js';
import { NOISE } from './env.js';
import { CELL, CELLS, HALF, PLAZA, SIZE } from './terrain.js';
import { clamp, fbm, lerp, noise, rng, smooth } from './util.js';

export const JP = '"Zen Kaku Gothic New","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif';
const col = (h) => new THREE.Color(h);
const patch = (m, vs, fs, uniforms = {}) => {
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms);
    for (const [k, v] of vs) s.vertexShader = s.vertexShader.replace(k, v); for (const [k, v] of fs) s.fragmentShader = s.fragmentShader.replace(k, v); };
  m.customProgramCacheKey = () => JSON.stringify([vs, fs]); return m;
};
export function textTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export async function buildScenery(scene, world, env, progress = async () => {}) {
  const { track, terrain } = world, { S, N } = track, U = env.U, R = rng(77);
  const out = { updates: [], glow: [], lods: [] };
  const windT = U.uTime;
  const vcol = new THREE.MeshLambertMaterial({ vertexColors: true });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });       // 窓・灯り
  env.onChange.push((t) => glowMat.color.setScalar(t.night >= 1 ? 2.1 : t.night > 0 ? 1.25 : 0.55));

  // ---------- 地形 ----------
  await progress(0.2, '山を盛っています');
  {
    const { H, E, V } = terrain, gA = col('#6f9440'), gB = col('#94a94c'), gC = col('#4c7434'), rock = col('#8d8275'), rockD = col('#675f58'), sand = col('#dcc79b'), bed = col('#8f9a80'), pave = col('#9a9a96'), dirt = col('#a08c62'), t = new THREE.Color();
    const cols = new Float32Array(V * V * 3), nor = new Float32Array(V * V * 3);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const id = j * V + i, x = i * CELL - HALF, z = j * CELL - HALF, h = H[id];
      const dx = (H[j * V + Math.min(V - 1, i + 1)] - H[j * V + Math.max(0, i - 1)]) / (2 * CELL), dz = (H[Math.min(V - 1, j + 1) * V + i] - H[Math.max(0, j - 1) * V + i]) / (2 * CELL), l = 1 / Math.hypot(dx, 1, dz);
      nor[id * 3] = -dx * l; nor[id * 3 + 1] = l; nor[id * 3 + 2] = -dz * l;
      const n = noise(x * 0.018, z * 0.018), n2 = noise(x * 0.07 + 9, z * 0.07);
      t.copy(gA).lerp(gB, clamp(0.5 + n * 0.8, 0, 1)).lerp(gC, smooth(30, 90, h) * 0.6 + clamp(n2 * 0.4, 0, 0.3));
      t.lerp(n2 > 0 ? rock : rockD, smooth(0.62, 0.98, Math.hypot(dx, dz) + n2 * 0.12));
      t.lerp(sand, smooth(3.4, 2.0, h + n * 0.7)); t.lerp(bed, smooth(0.2, -2.5, h));
      if (E[id] < 4 && E[id] > -1.9) t.lerp(dirt, 0.4);
      if (E[id] === -2) t.copy(pave);
      t.toArray(cols, id * 3);
    }
    const mat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), [['#include <common>', '#include <common>\nvarying vec3 vWp;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvWp = position;']],
      [['#include <common>', `#include <common>\nvarying vec3 vWp;\n${NOISE}`], ['#include <color_fragment>', `#include <color_fragment>
        { float a = vn(vWp.xz * .55), b = vn(vWp.xz * 3.7 + 5.), c = vn(vec2(vWp.y * 1.3 + a, (vWp.x + vWp.z) * .22)); diffuseColor.rgb *= .8 + .2 * a + .16 * b + .08 * c; }`]]);
    const K = 32;
    for (let cj = 0; cj < CELLS; cj += K) for (let ci = 0; ci < CELLS; ci += K) {
      let mx = -99; for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++) mx = Math.max(mx, H[(cj + j) * V + ci + i]);
      if (mx < -7) continue;
      const n = (K + 1) ** 2, P = new Float32Array(n * 3), NN = new Float32Array(n * 3), C = new Float32Array(n * 3), I = [];
      for (let j = 0, k = 0; j <= K; j++) for (let i = 0; i <= K; i++, k++) {
        const id = (cj + j) * V + ci + i; P.set([(ci + i) * CELL - HALF, H[id], (cj + j) * CELL - HALF], k * 3); for (let a = 0; a < 3; a++) { NN[k * 3 + a] = nor[id * 3 + a]; C[k * 3 + a] = cols[id * 3 + a]; }
        if (i < K && j < K) I.push(k, k + K + 1, k + 1, k + 1, k + K + 1, k + K + 2);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(NN, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(I); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m);
    }
  }

  // ---------- 道路 ----------
  await progress(0.32, '道路を敷いています');
  {
    const P = [], NN = [], D = [], I = [], off = [-1, 0, 1], W = 7;
    for (let i = 0; i <= N; i++) {
      const q = track.at(i), s = i * track.ds, nl = 1 / Math.hypot(q.bank, 1);
      [-(q.hw + 1.9), -(q.hw + 0.55), -q.hw * 0.5, 0, q.hw * 0.5, q.hw + 0.55, q.hw + 1.9].forEach((o, k) => {
        const sk = k === 0 || k === 6, br = q.type === 'bridge';
        P.push(q.x + q.lx * o, q.y + clamp(o, -q.hw - 0.55, q.hw + 0.55) * q.bank + (sk ? (br ? -0.02 : -0.75) : 0), q.z + q.lz * o); NN.push(-q.lx * q.bank * nl, nl, -q.lz * q.bank * nl);
        const T = { town: 0, coast: 1, shed: 2, bridge: 3, field: 4, touge: 5, summit: 6, sakura: 7 }[q.type]; D.push(o, s, q.hw, T + clamp(Math.abs(q.k) * 20, 0, 0.99));
      });
      if (i < N) for (let k = 0; k < W - 1; k++) { const a = i * W + k; I.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(NN, 3)); g.setAttribute('rd', new THREE.Float32BufferAttribute(D, 4)); g.setIndex(I);
    const mat = patch(new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.86, side: THREE.DoubleSide }), [['#include <common>', '#include <common>\nattribute vec4 rd; varying vec4 vR; varying vec3 vWp;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvR = rd; vWp = position;']],
      [['#include <common>', `#include <common>\nvarying vec4 vR; varying vec3 vWp;\n${NOISE}
        float bar(float x, float c, float w){ float a = fwidth(x) * .8; return smoothstep(w * .5 + a, w * .5 - a, abs(x - c)); }`],
      ['#include <color_fragment>', `
        float d = vR.x, s = vR.y, hw = vR.z, ty = floor(vR.w + .001), cv = fract(vR.w), ad = abs(d);
        float g1 = vn(vWp.xz * 9.), g2 = vn(vWp.xz * .35), fine = h21(floor(vWp.xz * 40.));
        vec3 k = vec3(.17, .172, .185) * (.82 + .18 * g1 + .22 * g2) + fine * .012;
        float lane = hw * .5; float tr = exp(-pow((abs(ad - lane) - .78) * 2.6, 2.)); k *= 1. - tr * .16;
        float pt = step(.8, vn(vec2(s * .05, floor(d / 2.6) * 7.))) * step(ad, hw - .5); k *= 1. - pt * .14;
        if (cv > .25 && ty > 4.5) { float red = step(ad, hw - .45) * step(.5, fract(s / 3.2)); k = mix(k, vec3(.36, .11, .08) * (.8 + .4 * g1), red * smoothstep(.25, .34, cv) * .72); }
        float wear = smoothstep(.12, .5, vn(vWp.xz * 2.7) * .6 + vn(vWp.xz * 11.) * .5);
        k = mix(k, vec3(.82), bar(ad, hw - .32, .15) * wear);
        float dash = smoothstep(.0, .03, fract(s / 10.) ) * smoothstep(.52, .49, fract(s / 10.));
        if (ty > 4.5 && ty < 6.5) k = mix(k, vec3(.85, .5, .06), bar(d, 0., .16) * wear); else k = mix(k, vec3(.82), bar(d, 0., .14) * dash * wear);
        if (s < 3.2) { vec2 ck = floor(vec2(d, s) / .8); float c2 = mod(ck.x + ck.y, 2.); k = mix(k, mix(vec3(.03), vec3(.85), c2), step(ad, hw - .5)); }
        if (ty < .5 && s > 246. && s < 250.) k = mix(k, vec3(.8), step(.5, fract(d / .95)) * wear * step(ad, hw - .6));
        k = mix(k, vec3(.44, .43, .41) * (.8 + .3 * g1), smoothstep(hw - .02, hw + .04, ad) * (ty == 3. ? .4 : 1.));
        k = mix(k, vec3(.2, .22, .12), smoothstep(hw + .6, hw + 1.1, ad) * (ty == 3. ? 0. : 1.));
        diffuseColor.rgb = k;`],
      ['#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.92, .7, tr);']]);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
  }

  // 岸壁の舗装と白線
  {
    const w = PLAZA.x1 - PLAZA.x0, d = PLAZA.z1 - PLAZA.z0;
    const tex = textTexture(1536, 512, (g, W, H) => { g.fillStyle = '#7f8184'; g.fillRect(0, 0, W, H); const r = rng(4);
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '20,22,28'},${r() * 0.07})`; g.fillRect(r() * W, r() * H, r() * 5, r() * 5); }
      const k = W / w; g.strokeStyle = '#e9e7de'; g.lineWidth = 1.6; for (let i = 0; i < 26; i++) { g.strokeRect((20 + i * 3.2) * k, 3 * k, 3.2 * k, 6 * k); }
      g.lineWidth = 2; g.setLineDash([10, 8]); for (const [x, y, q] of [[88, 52, 26], [88, 52, 13], [232, 48, 26], [232, 48, 13]]) { g.beginPath(); g.arc(x * k, y * k, q * k, 0, 7); g.stroke(); }
      g.setLineDash([]); g.fillStyle = '#f0c02e'; g.fillRect(0, H - 6, W, 6); g.fillStyle = 'rgba(240,238,230,.85)'; g.font = `900 ${13 * k}px ${JP}`; g.textAlign = 'center'; g.fillText('ゆうなぎ港', W / 2, 60 * k);
      g.strokeStyle = 'rgba(15,16,20,.35)'; g.lineWidth = 1.7; for (let i = 0; i < 34; i++) { g.beginPath(); g.arc((r() > 0.5 ? 88 : 232) * k + r() * 40 - 20, (50 + r() * 6) * k, (9 + r() * 20) * k, r() * 6, r() * 6 + 1.5); g.stroke(); } });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })); m.position.set((PLAZA.x0 + PLAZA.x1) / 2, PLAZA.y + 0.02, (PLAZA.z0 + PLAZA.z1) / 2); m.receiveShadow = true; scene.add(m);
    const b = new Mesher();
    b.box(w, 6, 1.2, m.position.x, PLAZA.y - 3.05, PLAZA.z1 + 0.3, '#8d8c86'); b.box(1.2, 6, d + 14, PLAZA.x0 - 0.3, PLAZA.y - 3.05, m.position.z - 6, '#8d8c86'); b.box(1.2, 6, d + 14, PLAZA.x1 + 0.3, PLAZA.y - 3.05, m.position.z - 6, '#8d8c86');
    for (let x = PLAZA.x0 + 6; x < PLAZA.x1; x += 12) { b.box(3.2, 0.28, 0.35, x, PLAZA.y + 0.14, PLAZA.z1 - 0.3, x % 24 < 12 ? '#e9b52c' : '#33353a'); b.cyl(0.55, 1.3, x + 5, PLAZA.y - 1.4, PLAZA.z1 + 0.95, '#222428', Math.PI / 2); }
    for (const q of terrain.ramps) { b.base = mat4(q.x, q.y, q.z, q.yaw); const h = q.h, l = q.l, a = q.w / 2;
      for (let i = 0; i < 6; i++) { const z0 = l * i / 6, z1 = l * (i + 1) / 6; b.quad([a, h * i / 6 + 0.03, z0], [-a, h * i / 6 + 0.03, z0], [-a, h * (i + 1) / 6 + 0.03, z1], [a, h * (i + 1) / 6 + 0.03, z1], i % 2 ? '#e8482f' : '#f4f1ea'); }
      b.quad([-a, 0, l], [a, 0, l], [a, h, l], [-a, h, l], '#5a5d63'); b.quad([a, 0, 0], [a, h, l], [a, 0, l], [a, 0, l], '#474a50'); b.quad([-a, 0, l], [-a, h, l], [-a, 0, 0], [-a, 0, 0], '#474a50'); b.base = null; }
    scene.add(b.mesh(paint));
  }

  // ---------- ガードレール・橋・洞門 ----------
  await progress(0.42, '橋を架けています');
  {
    const rail = new Mesher(), reds = new Mesher(), con = new Mesher(), lamp = new Mesher(), W = '#eceae4', seg = 2;
    for (const side of [1, -1]) for (let i = 0; i < N; i += seg) {
      const a = track.at(i), b = track.at(i + seg), k = side > 0 ? 'railL' : 'railR'; if (!a[k] || !b[k]) continue;
      const pt = (q, o, h) => [q.x + q.lx * o * side, q.y + o * side * q.bank + h, q.z + q.lz * o * side], oa = a.hw + 0.72, ob = b.hw + 0.72;
      const br = a.type === 'bridge', prof = br ? [[0, 0.95], [0.12, 0.85]] : [[0, 0.78], [0.07, 0.68], [0, 0.6], [0.07, 0.5], [0, 0.42]];
      const M = br ? reds : rail, C = br ? '#d8432c' : W;
      for (let j = 0; j < prof.length - 1; j++) { const [p, h] = prof[j], [p2, h2] = prof[j + 1]; const A = pt(a, oa + p, h), B = pt(b, ob + p, h), E = pt(b, ob + p2, h2), F = pt(a, oa + p2, h2);
        side > 0 ? M.quad(F, E, B, A, C) : M.quad(A, B, E, F, C); side > 0 ? M.quad(A, B, E, F, '#b9b7b0') : M.quad(F, E, B, A, '#b9b7b0'); }
      const y = Math.atan2(a.tx, a.tz), c = pt(a, oa + 0.12, 0.38); M.box(0.1, 0.9, 0.1, ...c, br ? '#b93522' : '#c9c7c0', y);
      if (br) { const A = pt(a, oa, 0.5), B = pt(b, ob, 0.5), E = pt(b, ob, 0.42), F = pt(a, oa, 0.42); M.quad(A, B, E, F, C); M.quad(F, E, B, A, C); }
      if (!br && i % 24 === 0) { const r = pt(a, oa - 0.05, 0.9); rail.box(0.12, 0.12, 0.05, ...r, '#ff8a1e', y); }
    }
    // 夕凪大橋（赤いアーチ橋）
    const B = S.filter((q) => q.type === 'bridge'), n = B.length, i0 = B[0].i, arch = (t) => 40 * Math.pow(Math.max(0, 4 * t * (1 - t)), 0.85), RD = '#d8432c';
    const beam = (m, a, b, w, h, c) => { const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), l = A.distanceTo(Bv), M = new THREE.Matrix4().lookAt(Bv, A, new THREE.Vector3(0, 1, 0)); M.scale(new THREE.Vector3(w, h, l * 1.02)); M.setPosition(A.add(Bv).multiplyScalar(0.5)); m.add(new THREE.BoxGeometry(1, 1, 1), M, c); };
    const at = (j, sd, h) => { const q = track.at(i0 + j), o = (q.hw + 2.3) * sd; return [q.x + q.lx * o, q.y + h, q.z + q.lz * o]; };
    for (const sd of [1, -1]) for (let j = 0; j < n - 1; j += 4) { const e = Math.min(j + 4, n - 1), t = j / (n - 1), t2 = e / (n - 1);
      beam(reds, at(j, sd, arch(t) - 1.2), at(e, sd, arch(t2) - 1.2), 0.9, 1.5, RD); beam(reds, at(j, sd, -0.9), at(e, sd, -0.9), 0.5, 1.5, '#a8321f');
      if (arch(t) > 4) beam(reds, at(j, sd, -0.5), at(j, sd, arch(t) - 1), 0.16, 0.16, '#e8664f'); }
    for (let j = 0; j < n; j += 8) { const t = j / (n - 1), h = arch(t); if (h > 9) { beam(reds, at(j, 1, h - 1), at(j, -1, h - 1), 0.55, 0.7, RD); if (j + 8 < n) beam(reds, at(j, 1, h - 1), at(j + 8, -1, arch((j + 8) / (n - 1)) - 1), 0.3, 0.35, RD); } }
    for (let j = 0; j < n - 1; j += 2) { const a = at(j, 1, -0.12), b = at(j, -1, -0.12), c = at(j + 2, -1, -0.12), d = at(j + 2, 1, -0.12), dn = (p) => [p[0], p[1] - 0.9, p[2]]; con.quad(dn(a), dn(d), dn(c), dn(b), '#8b8a86'); con.quad(b, c, dn(c), dn(b), '#a3a29d'); con.quad(d, a, dn(a), dn(d), '#a3a29d'); }
    for (const j of [1, n - 2]) for (const sd of [1, -1]) { const p = at(j, sd, -14); con.box(4, 28, 4, ...p, '#a9a7a0', 0.2); }
    // 洞門（海側が柱だけの覆道）
    const G = S.filter((q) => q.type === 'shed'), g0 = G[0].i + 14, gn = G.length - 28; out.shed = [g0, g0 + gn];
    const sp = (j, o, h) => { const q = track.at(g0 + j); return [q.x + q.lx * o, q.y + h, q.z + q.lz * o]; };
    for (let j = 0; j < gn; j += 2) { const a = track.at(g0 + j).hw + 1.6, H = 5.6, c1 = '#a5a39c', c2 = '#8b8983', A = [sp(j, a, H), sp(j + 2, a, H), sp(j, -a, H - 0.5), sp(j + 2, -a, H - 0.5)], up = (p, h) => [p[0], p[1] + h, p[2]];
      con.quad(A[0], A[1], A[3], A[2], c2); con.quad(up(A[2], 0.9), up(A[3], 0.9), up(A[1], 1.1), up(A[0], 1.1), '#7c8a58'); con.quad(A[2], A[3], up(A[3], 0.9), up(A[2], 0.9), c1);
      con.quad(sp(j, a, -1), sp(j + 2, a, -1), A[1], A[0], c1); con.quad(up(A[0], 1.1), up(A[1], 1.1), sp(j + 2, a + 7, H - 2), sp(j, a + 7, H - 2), '#7c8a58');
      const q = track.at(g0 + j), y = Math.atan2(q.tx, q.tz); if (j % 6 === 0) { con.box(0.8, H + 0.4, 0.9, ...sp(j, -a + 0.1, H / 2 - 0.4), c1, y); con.box(a * 2, 0.6, 0.6, ...sp(j, 0, H - 0.4), c1, y); }
      if (j % 12 === 2) lamp.box(0.5, 0.12, 1.6, ...sp(j, 0, H - 0.72), '#ffc76e', y); }
    for (const j of [0, gn]) { const q = track.at(g0 + j), a = q.hw + 1.8, y = Math.atan2(q.tx, q.tz); con.box(a * 2 + 1.2, 1.9, 0.9, ...sp(j, 0, 6.1), '#b5b3ab', y); con.box(1, 6.6, 1, ...sp(j, a, 2.8), '#b5b3ab', y); con.box(1, 6.6, 1, ...sp(j, -a, 2.8), '#b5b3ab', y); }
    scene.add(rail.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 }), false), reds.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), con.mesh(vcol), lamp.mesh(glowMat, false));
  }

  // ---------- 町 ----------
  await progress(0.52, '港町に灯りをともしています');
  const glowPts = [];
  {
    const b = new Mesher(), win = new Mesher();
    const roofs = ['#4b5563', '#3f4b57', '#8a4b38', '#5a5a5e', '#3d5a6b'], walls = ['#eee6d6', '#e3d6bd', '#d9c9ae', '#cfd3cf', '#b98f66', '#f3efe6'];
    for (const h of terrain.houses) {
      b.base = win.base = mat4(h.x, h.y, h.z, h.yaw); const w = h.w, d = h.d, H = h.fl * 2.9 + 0.5, wc = walls[(h.hue * walls.length) | 0], rc = roofs[(h.v * roofs.length) | 0];
      b.box(w + 0.3, 3, d + 0.3, 0, -1.2, 0, '#9b978e');
      if (h.kind === 'shop') {
        b.box(w, 3.8, d, 0, 2, 0, '#f1efe8'); b.box(w + 0.6, 0.5, d + 1.6, 0, 4.1, 0.5, '#e7e5de'); win.box(w - 0.8, 2.5, 0.1, 0, 1.6, d / 2 + 0.02, '#fff3cf'); for (let i = -4; i <= 4; i++) b.box(0.09, 2.6, 0.12, i * 1.35, 1.6, d / 2 + 0.06, '#4c5259');
        const t = textTexture(1024, 80, (g, W, Hh) => { g.fillStyle = '#e8482f'; g.fillRect(0, 0, W, Hh); g.fillStyle = '#fff'; g.fillRect(0, 26, W, 54); g.fillStyle = '#1b6fb3'; g.fillRect(0, 66, W, 14); g.fillStyle = '#e8482f'; g.font = `900 42px ${JP}`; g.textAlign = 'center'; g.fillText('ゆうなぎマート', W / 2, 62); });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.4, 1.05), new THREE.MeshBasicMaterial({ map: t })); m.applyMatrix4(b.base.clone().multiply(mat4(0, 3.95, d / 2 + 1.34))); scene.add(m); env.onChange.push((T) => m.material.color.setScalar(T.night >= 1 ? 1.5 : 0.9)); glowPts.push([h, d / 2 + 3, 2.5, '#ffe9bd', 9]);
        continue;
      }
      b.box(w, H, d, 0, H / 2, 0, wc); if (h.hue > 0.4) b.box(w + 0.04, 1.1, d + 0.04, 0, 0.7, 0, h.v > 0.5 ? '#6b4a33' : '#57524a');
      // 切妻屋根
      const o = 0.75, rh = 1.7 + d * 0.09, a = w / 2 + 0.55, z = d / 2 + o, y = H - 0.18, T = 0.22;
      b.quad([-a, y, z], [a, y, z], [a, y + rh, 0], [-a, y + rh, 0], rc); b.quad([a, y, -z], [-a, y, -z], [-a, y + rh, 0], [a, y + rh, 0], rc); b.quad([-a, y - T, z], [a, y - T, z], [a, y, z], [-a, y, z], '#e6e0d2'); b.quad([a, y - T, -z], [-a, y - T, -z], [-a, y, -z], [a, y, -z], '#e6e0d2');
      b.quad([a, y - T, z], [a, y - T, -z], [a, y + rh, 0], [a, y + rh, 0], wc); b.quad([-a, y - T, -z], [-a, y - T, z], [-a, y + rh, 0], [-a, y + rh, 0], wc); b.box(w + 1.3, 0.28, 0.4, 0, y + rh + 0.05, 0, rc);
      for (let f = 0; f < h.fl; f++) for (let i = 0; i < 2; i++) { const x = (i - 0.5) * w * 0.5, lit = ((h.hue * 97 + f * 3 + i * 5) | 0) % 3, C = lit ? '#ffd596' : '#3c4c5c'; (lit ? win : b).box(1.7, 1.2, 0.08, x, 1.75 + f * 2.9, d / 2 + 0.03, C); b.box(1.86, 0.1, 0.18, x, 1.1 + f * 2.9, d / 2 + 0.05, '#7d7468'); b.box(0.07, 1.2, 0.12, x, 1.75 + f * 2.9, d / 2 + 0.04, '#7d7468'); b.box(1.5, 1.1, 0.08, x, 1.75 + f * 2.9, -d / 2 - 0.03, '#46535f'); }
      if (h.fl > 1) { b.quad([-a, 3, d / 2 + 1.1], [a, 3, d / 2 + 1.1], [a, 3.55, d / 2], [-a, 3.55, d / 2], rc); }
      b.box(1, 2, 0.1, w * 0.02, 1.2, d / 2 + 0.04, '#6b4a33');
      if (h.hue > 0.72) { b.box(0.8, 1.8, 0.7, w / 2 - 0.7, 1.1, d / 2 + 0.7, ['#e8482f', '#f4f1ea', '#2467b5'][(h.v * 3) | 0]); win.box(0.66, 0.8, 0.05, w / 2 - 0.7, 1.45, d / 2 + 1.07, '#f2fbff'); glowPts.push([h, d / 2 + 2, 1.2, '#dff1ff', 4]); }
      if (h.v > 0.6) b.box(0.9, 0.7, 0.4, -w / 2 - 0.25, 1, 0, '#dcdad2');
    }
    b.base = win.base = null;
    // 電柱と電線
    const wires = [];
    terrain.poles.forEach((p, i) => { b.cyl(0.17, 9, p.x, p.y + 4.3, p.z, '#8f8b83', 0, 0, 0.12); const c = Math.cos(p.yaw), s = Math.sin(p.yaw); b.box(2, 0.12, 0.12, p.x, p.y + 8.1, p.z, '#6f6b64', p.yaw); b.box(1.6, 0.12, 0.12, p.x, p.y + 7.3, p.z, '#6f6b64', p.yaw); if (i % 3 === 0) b.cyl(0.32, 0.9, p.x + s * 0.4, p.y + 6.6, p.z + c * 0.4, '#a6a49c');
      const lx = p.x - c * 1.9, lz = p.z + s * 1.9; b.box(1.9, 0.07, 0.07, p.x - c * 0.95, p.y + 5.6, p.z + s * 0.95, '#6f6b64', p.yaw); win.box(0.7, 0.1, 0.25, lx, p.y + 5.52, lz, '#ffe2a8', p.yaw); out.glow.push({ x: lx, y: p.y + 5.4, z: lz });
      const q = terrain.poles[i + 1]; if (q && Math.abs(q.i - p.i) < 40) for (const [o, h] of [[-0.9, 8.2], [0, 8.2], [0.9, 8.2], [-0.7, 7.4], [0.7, 7.4]]) for (let k = 0; k < 6; k++) for (const t of [k / 6, (k + 1) / 6]) wires.push(lerp(p.x + c * o, q.x + Math.cos(q.yaw) * o, t), lerp(p.y, q.y, t) + h - 4 * t * (1 - t) * 0.75, lerp(p.z - s * o, q.z - Math.sin(q.yaw) * o, t)); });
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#2b2d33' })));
    // 橋・山頂の街灯
    for (const q of S) if ((q.type === 'bridge' || q.type === 'summit') && q.i % 16 === 0) { const o = -(q.hw + 1.2), x = q.x + q.lx * o, z = q.z + q.lz * o, y = Math.atan2(q.tx, q.tz); b.cyl(0.08, 6, x, q.y + 3, z, '#d6d3cb'); b.box(1.6, 0.08, 0.08, x + q.lx * 0.8, q.y + 6, z + q.lz * 0.8, '#d6d3cb', y); win.box(0.6, 0.1, 0.24, x + q.lx * 1.5, q.y + 5.93, z + q.lz * 1.5, '#ffe2a8', y); out.glow.push({ x: x + q.lx * 1.5, y: q.y + 5.8, z: z + q.lz * 1.5 }); }

    // 海の鳥居・灯台・防波堤・漁船
    const tx = -5, tz = 712, V = '#df3f26'; b.base = mat4(tx, -1, tz); for (const s of [-1, 1]) { b.cyl(0.75, 15, s * 6, 7, 0, V, 0, s * 0.04, 0.6, 14); for (const f of [-1, 1]) { b.cyl(0.4, 8, s * 6.2, 3.4, f * 2.6, V); b.box(0.35, 0.45, 5.2, s * 6.2, 5.6, 0, V); } } b.box(15.5, 0.8, 0.8, 0, 11.4, 0, V); b.box(18.5, 1, 1.2, 0, 14.6, 0, V); b.box(20, 0.55, 1.9, 0, 15.35, 0, '#2d3036'); b.box(1.6, 2.4, 0.5, 0, 13, 0, V); b.box(1.2, 1.8, 0.56, 0, 13, 0, '#e8b93c'); b.base = null;
    { const x = 262, z = 640; for (let i = 0; i < 26; i++) b.box(7, 5, 6.5, x - 34 + i * 2.2, -0.6, z - 40 + i * 2.6, '#9a9890', 0.7); b.cyl(3, 14, x + 24, 8, z + 29, '#f4f1ea', 0, 0, 2.1, 16); b.cyl(2.75, 2.4, x + 24, 7, z + 29, '#e8482f', 0, 0, 2.55, 16); b.cyl(2.8, 0.4, x + 24, 15.2, z + 29, '#e8482f', 0, 0, 2.8, 16); win.cyl(1.3, 1.9, x + 24, 16.3, z + 29, '#fff0b8', 0, 0, 1.3, 12); b.cyl(1.7, 1.2, x + 24, 17.8, z + 29, '#e8482f', 0, 0, 0.1, 12); out.beacon = new THREE.Vector3(x + 24, 16.3, z + 29); }
    out.boats = [];
    for (let i = 0; i < 9; i++) { const m = new Mesher(), L = 6 + R() * 3, c = ['#f4f1ea', '#2f73b8', '#f4f1ea', '#3b9a8c'][i % 4]; m.box(2.1, 1, L, 0, 0.3, 0, c); m.box(1.5, 1, L * 0.24, 0, 0.35, L * 0.56, c, 0, -0.25); m.box(2.16, 0.18, L * 1.01, 0, 0.75, 0, '#e8482f'); m.box(1.4, 1.5, 1.8, 0, 1.6, -L * 0.12, '#e9e6dd'); m.box(1.44, 0.5, 1.84, 0, 1.9, -L * 0.12, '#2d3c4a'); m.cyl(0.05, 3, 0, 3, -L * 0.3, '#55585e');
      const o = m.mesh(vcol), far = i > 5; o.position.set(far ? -300 + i * 90 : PLAZA.x0 + 22 + i * 46, 0, far ? 780 + R() * 120 : PLAZA.z1 + 5.2); o.rotation.y = far ? R() * 6 : Math.PI / 2; scene.add(o); out.boats.push(o); }
    out.updates.push((t) => out.boats.forEach((o, i) => { o.position.y = Math.sin(t * 1.1 + i * 2) * 0.12; o.rotation.z = Math.sin(t * 0.9 + i) * 0.05; o.rotation.x = Math.sin(t * 0.7 + i * 3) * 0.03; }));

    // カーブ警戒標識（矢羽根）とカーブミラー
    for (let i = 0; i < N; i++) { const q = S[i]; if (q.type === 'bridge' || q.type === 'shed' || q.type === 'town') continue; const k = Math.abs(q.k), sd = q.k > 0 ? -1 : 1, o = (q.hw + 1.9) * sd, x = q.x + q.lx * o, z = q.z + q.lz * o, yaw = Math.atan2(q.tx, q.tz);
      if (k > 0.0145 && i % 5 === 0) { const y = terrain.height(x, z), f = Math.atan2(-q.lx * sd, -q.lz * sd) + 0.7 * -sd; b.base = mat4(x, y, z, yaw + Math.PI); b.cyl(0.05, 1.7, 0, 0.85, 0, '#b9b7b0'); b.box(0.95, 0.95, 0.05, 0, 1.75, 0, '#1a1c20'); for (const u of [-0.2, 0.2]) { b.box(0.16, 0.52, 0.07, u, 1.9, 0, '#ffc21f', 0, 0, sd > 0 ? -0.75 : 0.75); b.box(0.16, 0.52, 0.07, u, 1.58, 0, '#ffc21f', 0, 0, sd > 0 ? 0.75 : -0.75); } b.base = null; }
      const pk = Math.abs(track.at(i - 1).k) < k && Math.abs(track.at(i + 1).k) <= k; if (pk && k > 0.017) { const y = terrain.height(x, z) , xx = x + q.lx * sd * 0.8, zz = z + q.lz * sd * 0.8, f = Math.atan2(-q.lx * sd, -q.lz * sd); b.base = mat4(xx, y, zz, f); b.cyl(0.07, 3.6, 0, 1.6, 0, '#ff7a1c'); b.cyl(0.58, 0.12, 0, 3.4, 0.06, '#ff7a1c', Math.PI / 2, 0, 0.58, 18); b.cyl(0.5, 0.14, 0, 3.4, 0.09, '#cfe2ee', Math.PI / 2, 0, 0.5, 18); b.base = null; } }

    // 山頂の風車
    out.rotors = [];
    for (const [x, z] of [[-60, -110], [60, 130], [-170, 95], [-60, 170]]) { const y = terrain.grid(x, z); b.cyl(1.7, 46, x, y + 22, z, '#f1efe9', 0, 0, 0.9, 14); b.box(2, 2, 5.4, x, y + 45.4, z + 0.8, '#f1efe9'); const r = new Mesher(); r.cyl(0.9, 1.4, 0, 0, 0, '#f1efe9', Math.PI / 2, 0, 0.5, 12); for (let i = 0; i < 3; i++) { r.base = new THREE.Matrix4().makeRotationZ(i * Math.PI * 2 / 3); r.box(1.3, 20, 0.22, 0.2, 10.6, 0, '#f6f4ee', 0.25); r.box(1.3, 1.4, 0.24, 0.2, 19.2, 0, '#e8482f', 0.25); r.base = null; } const m = r.mesh(vcol); m.position.set(x, y + 45.4, z + 4.1); scene.add(m); out.rotors.push(m); terrain.addCollider({ x, z, r: 1.8 }); }
    out.updates.push((t) => out.rotors.forEach((m, i) => (m.rotation.z = -t * 0.75 + i)));
    // 展望台の茶屋
    { const q = track.S.filter((s) => s.type === 'summit')[70], p = track.pose(q.s, -(q.hw + 11)), y = terrain.grid(p.x, p.z); b.base = win.base = mat4(p.x, y, p.z, Math.atan2(q.lx, q.lz)); b.box(12, 3, 9, 0, -1.2, 0, '#9b978e'); b.box(10, 3, 6, 0, 1.8, -1, '#8a5f3e'); win.box(7.5, 1.5, 0.1, 0, 1.9, 2.03, '#ffd596'); b.quad([-6, 3, 3.4], [6, 3, 3.4], [6, 5.2, -1], [-6, 5.2, -1], '#3f4b57'); b.quad([6, 3, -5], [-6, 3, -5], [-6, 5.2, -1], [6, 5.2, -1], '#3f4b57'); for (let i = 0; i < 5; i++) b.box(1.1, 0.95, 0.04, -2.4 + i * 1.2, 2.55, 2.3, i % 2 ? '#f4f1ea' : '#1f3f8f'); for (const i of [-1, 1]) { b.box(2.2, 0.1, 0.8, i * 3, 0.75, 4, '#e8482f'); b.cyl(0.05, 2.4, i * 4.6, 1.5, 4, '#8a5f3e'); b.cyl(1.3, 0.5, i * 4.6, 2.8, 4, '#e8482f', 0, 0, 0.05, 14); } b.base = win.base = null; terrain.box(p.x, p.z, 5.2, 4, Math.atan2(q.lx, q.lz), y - 2, y + 5); }
    // スタートゲート
    { const q = track.at(0), y = Math.atan2(q.tx, q.tz); b.base = mat4(q.x, q.y, q.z, y); for (const s of [1, -1]) { b.box(0.5, 7, 0.5, s * (q.hw + 1.5), 3.2, 0, '#1d4f9c'); } b.base = null; terrain.addCollider({ x: q.x + q.lx * (q.hw + 1.5), z: q.z + q.lz * (q.hw + 1.5), r: 0.4 }); terrain.addCollider({ x: q.x - q.lx * (q.hw + 1.5), z: q.z - q.lz * (q.hw + 1.5), r: 0.4 }); }
    scene.add(b.mesh(vcol), win.mesh(glowMat, false));
  }

  // 青い案内標識
  {
    const sign = (s, w, h, draw, over = true, side = 1) => {
      const q = track.at(Math.round(s / track.ds)), t = textTexture(1024, Math.round(1024 * h / w), draw), y = Math.atan2(q.tx, q.tz), g = new THREE.Group(), z = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), [0, 0, 0, 0, 1, 0].map((f) => (f ? new THREE.MeshLambertMaterial({ map: t, emissive: '#fff', emissiveMap: t, emissiveIntensity: 0.22 }) : signBack)));
      g.position.set(q.x, q.y, q.z); g.rotation.y = y + Math.PI; const o = q.hw + 1.7; z.castShadow = true;
      if (over === 'gate') { z.position.set(0, 6.1, 0); } else { // 片持ち式。進行方向から見て左側に立つ
        const px = -o * side; z.position.set(px + side * (w / 2 + 0.4), 5.6, 0.12); const m = new Mesher(); m.cyl(0.14, 7, px, 3.2, 0, '#c9c7c0'); m.box(w * 0.9, 0.1, 0.1, px + side * w * 0.45, 6.2, 0, '#c9c7c0'); m.box(w * 0.9, 0.1, 0.1, px + side * w * 0.45, 5.1, 0, '#c9c7c0'); g.add(m.mesh(vcol)); terrain.addCollider({ x: q.x + q.lx * o * side, z: q.z + q.lz * o * side, r: 0.25 }); }
      g.add(z); scene.add(g);
    };
    const signBack = new THREE.MeshLambertMaterial({ color: '#a7a9ab' });
    const base = (g, W, H, c = '#0b4ea2') => { g.fillStyle = c; g.fillRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.roundRect(14, 14, W - 28, H - 28, 34); g.stroke(); g.fillStyle = '#fff'; g.textAlign = 'center'; };
    const guide = (a, b, km) => (g, W, H) => { base(g, W, H); g.font = `900 118px ${JP}`; g.fillText(a, W * 0.44, H * 0.5); g.font = `700 54px Overpass, ${JP}`; g.fillText(b, W * 0.44, H * 0.78); g.font = `800 92px Overpass, sans-serif`; g.fillText(km, W * 0.86, H * 0.62); };
    const at = (ty, d = 0) => S.find((q) => q.type === ty).s + d;
    sign(0, 13.6, 2.1, (g, W, H) => { base(g, W, H, '#1d4f9c'); g.font = `900 92px ${JP}`; g.fillText('夕凪ドライブ  START / GOAL', W / 2, H * 0.72); }, 'gate');
    sign(at('coast', -60), 5.4, 2.4, guide('海岸通り', 'Kaigan-dori', '0.1')); sign(at('bridge', -110), 5.4, 2.4, guide('夕凪大橋', 'Yunagi Bridge', '0.1')); sign(at('field', -40), 5.4, 2.4, guide('ひまわり台', 'Himawari Hill', '0.1')); sign(at('touge', -70), 5.4, 2.4, guide('天狗峠', 'Tengu Pass', '0.1')); sign(at('summit', -90), 5.4, 2.4, guide('山頂茶屋', 'Tengu Summit', '0.1')); sign(at('sakura', -80), 5.4, 2.4, guide('桜坂', 'Sakura-zaka', '0.1')); sign(track.length - 380, 5.4, 2.4, guide('ゆうなぎ港', 'Yunagi Port', '0.4'));
  }

  // ---------- 植生 ----------
  await progress(0.68, '木を植えています');
  {
    const blob = (m, x, y, z, r, sy, c, d) => m.add(new THREE.IcosahedronGeometry(1, d), mat4(x, y, z, x * 3, 0.3, 0, [r, r * sy, r]), c, (X, Y) => 0.62 + 0.38 * smooth(-0.9, 0.8, Y));
    const make = { cedar: (d) => { const m = new Mesher(), n = d ? 9 : 5; if (d) m.cyl(0.2, 2.6, 0, 1, 0, '#6a4c36', 0, 0, 0.16, 5); for (const [y, r, h, c] of d ? [[2.8, 2.1, 3.6, '#3a6236'], [4.8, 1.7, 3.4, '#437040'], [6.8, 1.2, 3.4, '#4f7d47']] : [[3, 2, 4.4, '#3a6236'], [5.9, 1.4, 5, '#4a7843']]) m.add(new THREE.ConeGeometry(r, h, n, 1, true), mat4(0, y, 0, y), c, (X, Y) => 0.7 + 0.42 * (Y / h + 0.5)); return m; },
      broad: (d) => { const m = new Mesher(), q = d ? 1 : 0; if (d) m.cyl(0.24, 3, 0, 1.1, 0, '#6e543f', 0, 0, 0.16, 5); blob(m, 0, 3.9, 0, 2.1, 0.86, '#5d8a3c', q); blob(m, 1.3, 3.2, 0.5, 1.4, 0.8, '#6b9641', q); if (d) blob(m, -1.1, 3.3, -0.7, 1.5, 0.8, '#517c37', q); return m; },
      pine: (d) => { const m = new Mesher(), q = d ? 1 : 0; m.cyl(0.22, 4.6, 0.3, 2, 0, '#7a5238', 0, -0.16, 0.13, 5); blob(m, 0.7, 4.7, 0, 1.9, 0.38, '#3f6a3a', q); blob(m, -0.7, 3.7, 0.6, 1.3, 0.36, '#355c34', q); if (d) blob(m, 1.7, 3.5, -0.7, 1.2, 0.36, '#355c34', q); return m; },
      sakura: (d) => { const m = new Mesher(), q = d ? 1 : 0; m.cyl(0.28, 3, 0, 1.2, 0, '#5a4038', 0, 0, 0.2, 6); if (d) { m.cyl(0.13, 2.6, 0.8, 3, 0.2, '#5a4038', 0, -0.8, 0.08, 5); m.cyl(0.13, 2.6, -0.8, 3, -0.2, '#5a4038', 0, 0.8, 0.08, 5); } for (const [x, y, z, r, c] of [[0, 4.8, 0, 2.2, '#f6bccb'], [1.8, 4.1, 0.6, 1.7, '#fbd3dc'], [-1.8, 4.2, -0.5, 1.8, '#f3aebf'], [0.3, 4.2, -1.7, 1.5, '#fbd3dc'], [-0.4, 4.1, 1.7, 1.5, '#f6bccb']].slice(0, d ? 5 : 3)) blob(m, x, y, z, r, 0.72, c, q); return m; } };
    const sway = (amp) => [['#include <common>', '#include <common>\nuniform float uTime;'], ['#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { vec3 o = instanceMatrix[3].xyz; float b = max(position.y - 1., 0.); transformed.x += sin(uTime * 1.3 + o.x * .11 + o.z * .07 + position.y * .6) * b * ${amp}; transformed.z += cos(uTime * 1.05 + o.z * .1) * b * ${amp} * .7; }
      #endif`]];
    const leaf = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), sway('.012'), [], { uTime: windT });
    const soft = (g, cy) => { const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.set(p.getX(i), (p.getY(i) - cy) * 1.2, p.getZ(i)).normalize().multiplyScalar(1.1).add(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); } return g; };
    const G = {}; for (const k in make) { const cy = { cedar: 3.5, broad: 2.6, pine: 3.2, sakura: 3.2 }[k]; G[k] = [soft(make[k](1).geometry(), cy), soft(make[k](0).geometry(), cy)]; }
    const CH = 190, map = new Map(); for (const t of terrain.trees) { const k = `${t.t}|${Math.floor(t.x / CH)}|${Math.floor(t.z / CH)}`; if (!map.has(k)) map.set(k, []); map.get(k).push(t); }
    const tc = new THREE.Color();
    for (const [k, list] of map) { const kind = k.split('|')[0], ms = G[kind].map((g) => new THREE.InstancedMesh(g, leaf, list.length));
      list.forEach((t, i) => { const m = mat4(t.x, t.y, t.z, t.rot, 0, 0, [t.s, t.s * (0.85 + t.tint * 0.4), t.s]); tc.setRGB(0.82 + t.tint * 0.3, 0.86 + ((t.tint * 7) % 1) * 0.24, 0.8 + ((t.tint * 13) % 1) * 0.2); if (kind === 'sakura') tc.setScalar(0.95 + t.tint * 0.1); ms.forEach((x) => { x.setMatrixAt(i, m); x.setColorAt(i, tc); }); });
      ms.forEach((x, i) => { x.computeBoundingSphere(); x.castShadow = i === 0; x.receiveShadow = i === 0; x.visible = i === 1; scene.add(x); }); out.lods.push({ near: ms[0], far: ms[1], c: ms[0].boundingSphere.center, r: ms[0].boundingSphere.radius }); }
    // ひまわり
    const sun = new Mesher(); sun.cyl(0.03, 1.5, 0, 0.75, 0, '#5d8a3c', 0, 0, 0.03, 4); sun.box(0.4, 0.02, 0.22, 0.18, 0.7, 0, '#5d8a3c', 0, 0, 0.4); sun.box(0.4, 0.02, 0.22, -0.18, 0.95, 0, '#5d8a3c', 0, 0, -0.4); sun.cyl(0.36, 0.05, 0, 1.55, 0.05, '#ffc21f', 1.2, 0, 0.3, 9); sun.cyl(0.16, 0.07, 0, 1.56, 0.08, '#6b4423', 1.2, 0, 0.16, 8);
    const pts = []; for (const q of S) if (q.type === 'field' || (q.type === 'coast' && q.z < -330)) for (const sd of [1, -1]) for (let k = 0; k < 13; k++) { const o = (q.hw + 4.5 + k * 1.7 + R()) * sd, x = q.x + q.lx * o + R(), z = q.z + q.lz * o + R(); if (terrain.slope(x, z) < 0.62 && terrain.grid(x, z) > 4) pts.push([x, z]); }
    const sf = new Map(); for (const p of pts) { const k = `${Math.floor(p[0] / 70)}|${Math.floor(p[1] / 70)}`; if (!sf.has(k)) sf.set(k, []); sf.get(k).push(p); }
    const sg = sun.geometry(), sm = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), sway('.06').map(([a, b]) => [a, b.replace('position.y - 1.', 'position.y - .2')]), [], { uTime: windT });
    for (const l of sf.values()) { const m = new THREE.InstancedMesh(sg, sm, l.length); l.forEach(([x, z], i) => { const h = R(); m.setMatrixAt(i, mat4(x, terrain.grid(x, z) - 0.1, z, 0.3 + h * 0.6, 0, 0, 0.8 + h * 0.45)); }); m.computeBoundingSphere(); m.receiveShadow = true; scene.add(m); out.lods.push({ near: m, far: null, c: m.boundingSphere.center, r: m.boundingSphere.radius, max: 420 }); }
  }

  // ---------- 草（カメラ周辺だけを GPU で生やす） ----------
  await progress(0.85, '草をなびかせています');
  {
    const { H, E, V } = terrain, data = new Float32Array(V * V * 2); for (let i = 0; i < V * V; i++) { data[i * 2] = H[i]; data[i * 2 + 1] = E[i]; }
    const tex = new THREE.DataTexture(data, V, V, THREE.RGFormat, THREE.FloatType); tex.needsUpdate = true;
    const n = 26000, A = 92, g = new THREE.InstancedBufferGeometry(), pos = [], yy = [];
    for (let b = 0; b < 3; b++) { const a = b * 2.1, c = Math.cos(a), s = Math.sin(a), w = 0.055, lean = 0.12 + b * 0.05, h = 1 - b * 0.18; pos.push(-c * w + s * 0.1, 0, -s * w + c * 0.1, c * w + s * 0.1, 0, s * w + c * 0.1, s * lean + s * 0.1, h, c * lean + c * 0.1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); const o = new Float32Array(n * 3), r = rng(5); for (let i = 0; i < n; i++) { o[i * 3] = r() * A; o[i * 3 + 1] = r() * A; o[i * 3 + 2] = r(); } g.setAttribute('off', new THREE.InstancedBufferAttribute(o, 3)); g.instanceCount = n;
    const UG = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uTime: windT, uH: { value: tex }, uC: { value: new THREE.Vector3() }, uA: { value: col('#6f9440') }, uB: { value: col('#b9c766') }, uL: { value: new THREE.Color() }, uCar: { value: new THREE.Vector4() } });
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: UG, fog: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 off; uniform sampler2D uH; uniform vec3 uC; uniform float uTime; uniform vec4 uCar; varying float vY; varying float vT;
        #include <fog_pars_vertex>
        ${NOISE}
        vec2 hh(vec2 w){ vec2 f = (w + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)}; ivec2 i = ivec2(floor(f)); vec2 u = f - vec2(i);
          vec2 a = texelFetch(uH, i, 0).rg, b = texelFetch(uH, i + ivec2(1,0), 0).rg, c = texelFetch(uH, i + ivec2(0,1), 0).rg, d = texelFetch(uH, i + ivec2(1,1), 0).rg;
          return u.x + u.y < 1. ? a + (b - a) * u.x + (c - a) * u.y : d + (c - d) * (1. - u.x) + (b - d) * (1. - u.y); }
        void main(){ vec2 w = uC.xz + mod(off.xy - uC.xz, ${A.toFixed(1)}) - ${(A / 2).toFixed(1)}; vec2 q = hh(w);
          float d = distance(w, uC.xz), k = smoothstep(${(A / 2).toFixed(1)}, ${(A / 3).toFixed(1)}, d) * smoothstep(1.3, 2.6, q.y) * smoothstep(3.0, 4.0, q.x) * step(.28, vn(w * .21)); 
          float s = (.3 + off.z * .55) * k; vec3 p = position * vec3(1., 1., 1.) * s; p.xz += position.xz * (1. - s) * step(.01, k) * .6; float y = position.y;
          float wd = sin(uTime * 2.1 + w.x * .35 + w.y * .2) + .5 * sin(uTime * 4.3 + w.x * 1.3); p.x += wd * .09 * y * s * 2.; p.z += wd * .05 * y * s * 2.;
          vec2 cd = w - uCar.xz; float cr = length(cd); float push = smoothstep(2.6, .6, cr) * y; p.xz += cd / max(cr, .1) * push * .5; p.y *= 1. - push * .7;
          vec4 mvPosition = viewMatrix * vec4(w.x + p.x, q.x + p.y - .03, w.y + p.z, 1.); vY = y; vT = off.z; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 uA, uB, uL; varying float vY; varying float vT;
        #include <fog_pars_fragment>
        void main(){ vec3 k = mix(uA * .62, mix(uB, uA * 1.25, vT), vY) * uL; gl_FragColor = vec4(k, 1.);
        #include <fog_fragment>
        }` }));
    m.frustumCulled = false; scene.add(m); out.grass = m; out.grassMax = n;
    env.onChange.push((t) => UG.uL.value.set(t.sun).multiplyScalar(t.sunI * 0.17).add(col(t.hemiS).multiplyScalar(t.hemiI * 0.33)));
    out.updateGrass = (cam, car) => { UG.uC.value.copy(cam); UG.uCar.value.set(car.x, car.y, car.z, 0); };
  }

  // 遠くの島影
  {
    const m = new Mesher(), r = rng(12); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28 + r() * 0.3, d = 1750 + r() * 700, h = 60 + r() * 150, w = 170 + r() * 260; const g = new THREE.SphereGeometry(1, 18, 8, 0, 6.29, 0, 1.6); m.add(g, mat4(Math.sin(a) * d, -12, Math.cos(a) * d, r() * 6, 0, 0, [w, h, w * 0.55]), '#4d6b57', (X, Y, Z) => 0.8 + 0.3 * Math.abs(fbm(X * 4 + i, Z * 4 + Y * 3, 2))); }
    const o = m.mesh(vcol, false); o.receiveShadow = false; scene.add(o);
  }
  // 灯台の光
  {
    const g = new THREE.ConeGeometry(26, 260, 20, 1, true).translate(0, -130, 0).rotateX(-Math.PI / 2), mt = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying float a; void main(){ a = 1. - position.z / 260.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(vec3(1., .92, .7) * a * a * .16, 1.); }' });
    const m = new THREE.Mesh(g, mt); m.position.copy(out.beacon); scene.add(m); env.onChange.push((t) => (m.visible = t.night >= 1)); out.updates.push((t) => (m.rotation.y = t * 0.6));
  }
  // カモメ
  {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, 0, 0, -0.3, 1.5, 0.1, -0.15, 0, 0, -0.3, 0, 0, 0.3, -1.5, 0.1, -0.15], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3));
    const birds = []; const mt = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }); for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(g, mt); birds.push(m); scene.add(m); }
    env.onChange.push((t) => { birds.forEach((b) => (b.visible = t.night < 1)); });
    out.updates.push((t) => birds.forEach((b, i) => { const a = t * (0.13 + i * 0.007) + i * 1.7, r = 30 + (i % 5) * 16, c = i < 9 ? [0, 690] : [800, -160]; b.position.set(c[0] + Math.cos(a) * r * 1.6, 17 + (i % 4) * 5 + Math.sin(t * 0.5 + i) * 2, c[1] + Math.sin(a) * r); b.rotation.set(0, -a, 0.35); b.scale.set(1, 1 + Math.sin(t * 7 + i) * 7, 1); }));
  }
  out.lod = (cam, range) => { for (const l of out.lods) { const d = Math.hypot(l.c.x - cam.x, l.c.z - cam.z) - l.r; if (l.far) { const n = d < range * 0.2; l.near.visible = n; l.far.visible = !n && d < range * 1.9; } else l.near.visible = d < l.max; } };
  await progress(1, '準備ができました');
  return out;
}
