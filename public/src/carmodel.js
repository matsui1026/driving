// 車体モデル。断面を前後に並べて面を張る「ロフト」で4車種と交通車両を生成する。
import * as THREE from 'three';
import { Mesher, mat4 } from './mesher.js';
import { FX } from './effects.js';
import { NOISE } from './env.js';
import { normalTexture } from './materials.js';
import { clamp, lerp, smooth } from './util.js';

const curve = (pts) => (z) => { // [z, 値] を滑らかに補間
  if (z <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]], t = (z - a[0]) / (b[0] - a[0]); return lerp(a[1], b[1], t * t * (3 - 2 * t) * 0.6 + t * 0.4); } return pts[pts.length - 1][1];
};
const DEF = {
  shimo: { L: 4.24, W: 0.86, r: 0.32, floor: 0.17, belt: [[-2.12, 0.8], [-1.5, 0.87], [-0.2, 0.83], [0.9, 0.79], [1.7, 0.68], [2.12, 0.56]], crown: [[-2.12, 0.02], [-0.5, 0.04], [0.8, 0.07], [2.12, 0.02]],
    top: [[-1.72, 0.85], [-1.1, 1.05], [-0.62, 1.2], [-0.2, 1.24], [0.18, 1.2], [0.95, 0.8]], roof: [-0.72, 0.12], bp: [-0.52, -0.4], gw: 0.75, rw: 0.55, head: [0.52, 0.6, 0.36, 0.09], tail: [0.5, 0.7, 0.42, 0.11], wing: 'duck' },
  kita: { L: 4.06, W: 0.86, r: 0.33, floor: 0.24, box: 1, belt: [[-2.03, 0.9], [-1.5, 0.94], [0.7, 0.91], [1.4, 0.87], [2.03, 0.8]], crown: [[-2.03, 0.01], [0.6, 0.02], [1.4, 0.035], [2.03, 0.01]],
    top: [[-1.93, 0.93], [-1.68, 1.4], [-1.45, 1.44], [-0.2, 1.46], [0.2, 1.4], [0.86, 0.92]], roof: [-1.62, 0.12], bp: [-0.42, -0.28], gw: 0.77, rw: 0.655, head: [0.57, 0.71, 0.36, 0.19], tail: [0.63, 0.8, 0.28, 0.17], wing: 'rally', rally: 1 },
  ikazuchi: { L: 4.46, W: 0.96, r: 0.34, floor: 0.12, belt: [[-2.23, 0.84], [-1.4, 0.92], [-0.6, 0.83], [0.8, 0.74], [1.7, 0.62], [2.23, 0.46]], crown: [[-2.23, 0.02], [-1, 0.03], [1, 0.05], [2.23, 0.01]],
    top: [[-1.8, 0.88], [-0.9, 1.02], [-0.3, 1.11], [0.1, 1.1], [0.4, 1.03], [1.32, 0.7]], roof: [-0.7, 0.22], bp: [-0.62, -0.45], gw: 0.78, rw: 0.5, head: [0.66, 0.53, 0.3, 0.06], tail: [0.55, 0.74, 0.7, 0.05], wing: 'gt' },
  mame: { L: 3.3, W: 0.72, r: 0.28, floor: 0.24, belt: [[-1.65, 0.6], [0.34, 0.6], [0.36, 1.0], [1.45, 0.98], [1.65, 0.9]], crown: [[-1.65, 0], [1.65, 0.01]],
    top: [[0.36, 1.02], [0.4, 1.7], [0.7, 1.76], [1.1, 1.73], [1.24, 1.66], [1.58, 1.0]], roof: [0.38, 1.14], bp: [0.34, 0.5], gw: 0.69, rw: 0.6, head: [0.52, 0.72, 0.2, 0.18], tail: [0.62, 0.52, 0.14, 0.16], bed: 1 },
};
// 自車だけは alpha=0 で描き、モーションブラーの対象から外す
const DIRT = `float hy = vL.y, n = fb(vL.xz * 2.6 + vL.y * 3.), m = fb(vec2(vL.z * 7. + vL.x * 6., vL.y * 9. + vL.x * 2.)); float dm = smoothstep(.86, .28, hy + (n - .45) * .62) * .8 + smoothstep(-1.1, -2.1, vL.z + (n - .5) * .8) * smoothstep(1.2, .5, hy) * .32; dm = clamp(dm * (.35 + 1.1 * m), 0., .92) * fxNoise; float up = smoothstep(.7, .95, vLn.y) * smoothstep(.52, .7, n + .12) * .7 * fxNoise; diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.34, .31, .29), vec3(.74, .77, .82), smoothstep(.35, .75, m * .8 + n * .3)), dm); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .95), up); dirtA = max(dm, up);`;
const dress = (m, masked, dirt) => {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { fxNoise: FX.noise, fxNormal: FX.normal, fxRough: FX.rough, uNm: { value: normalTexture() } });
    if (masked) s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.;');
    if (!dirt) return;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL, vLn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vLn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vL, vLn; uniform float fxNoise, fxNormal, fxRough; uniform sampler2D uNm; float dirtA; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>\n dirtA = 0.; { ${DIRT} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.95, mix(roughness, .9, dirtA), fxRough);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec2 g = texture2D(uNm, vL.zy * 1.3 + vL.x).rg - .5; normal = normalize(normal + vec3(g, 0.) * (.05 + dirtA * .45) * fxNormal); }')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= (1. - dirtA) * fxRough;\n#endif');
  };
  m.customProgramCacheKey = () => `car${masked}${dirt}`; return m;
};
const sets = {}; const mats = (k) => (sets[k] ||= {
  black: dress(new THREE.MeshStandardMaterial({ color: '#141519', roughness: 0.75, side: THREE.DoubleSide }), k, false),
  glass: dress(new THREE.MeshStandardMaterial({ color: '#0b1016', roughness: 0.08, metalness: 0.4, envMapIntensity: 1.7, side: THREE.DoubleSide }), k, false),
  trim: dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 }), k, false),
});
const shadowTex = (() => { if (typeof document === 'undefined') return null; const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'); g.filter = 'blur(9px)'; g.fillStyle = '#000'; g.fillRect(20, 26, 24, 76); g.fillRect(20, 26, 24, 76); return new THREE.CanvasTexture(c); })();

class Strip { // 帯状のスムーズ面
  constructor() { this.P = []; this.I = []; }
  add(rows) { const b = this.P.length / 3, m = rows[0].length; for (const r of rows) for (const p of r) this.P.push(...p); for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = b + i * m + j; this.I.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); } }
  sym(rows) { this.add(rows); this.add(rows.map((r) => r.map(([x, y, z]) => [-x, y, z]).reverse())); }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setIndex(this.I); g.computeVertexNormals(); return g; }
}

const shapeCache = {};
function shape(id, wb) {
  if (shapeCache[id]) return shapeCache[id];
  const d = DEF[id], L2 = d.L / 2, belt = curve(d.belt), crown = curve(d.crown), Ra = d.r + 0.065, wy = d.r + 0.01, zs = new Set();
  for (let z = -L2; z <= L2 + 1e-6; z += 0.1) zs.add(+Math.min(z, L2).toFixed(4));
  for (const e of [-L2, L2]) for (const o of [0.02, 0.05, 0.1]) zs.add(+(e - Math.sign(e) * o).toFixed(4));
  for (const c of [wb / 2, -wb / 2]) for (let a = 0; a <= 16; a++) zs.add(+(c - Ra * Math.cos(a / 16 * Math.PI)).toFixed(4));
  if (d.bed) { zs.add(0.34); zs.add(0.36); }
  const Z = [...zs].filter((z) => z >= -L2 && z <= L2).sort((a, b) => a - b);
  const under = [], side = [], sh = [], deck = [];
  for (const z of Z) {
    const e = Math.min(1, (L2 - Math.abs(z)) / (d.box ? 0.075 : 0.16)), rd = Math.sqrt(1 - (1 - e) ** 2), pl = 1 - (d.box ? 0.055 : 0.13) * Math.pow(Math.abs(z) / L2, 3.2); // 角の丸みと絞り込み
    let yb = d.floor + (1 - rd) * 0.1 + smooth(L2 - 0.5, L2, Math.abs(z)) * 0.05, fl = 0;
    for (const c of [wb / 2, -wb / 2]) { const dz = Math.abs(z - c); if (dz < Ra) yb = Math.max(yb, wy + Math.sqrt(Ra * Ra - dz * dz)); fl = Math.max(fl, smooth(Ra + 0.34, Ra - 0.05, dz)); }
    const w = d.W * pl * (0.86 + 0.14 * rd), B = belt(z) - (1 - rd) * 0.09, wf = w + fl * (d.bed ? 0.015 : d.box ? 0.07 : 0.055), top = B - 0.07; yb = Math.min(yb, top - 0.015);
    const S = (t) => [lerp(wf - (1 - fl) * 0.05, w, smooth(0.15, 1, t)) - Math.pow(Math.abs(t - 0.62), 2) * 0.05, lerp(yb, top, t), z];
    under.push([[0, Math.max(yb, d.floor), z], [w * 0.75, yb, z], [S(0)[0] - 0.02, yb, z]]); side.push([0, 0.12, 0.3, 0.5, 0.75, 1].map(S));
    sh.push([S(1), [w - 0.035, B - 0.02, z], [w - 0.1, B, z]]); const cr = crown(z); deck.push([[w - 0.1, B, z], [w * 0.55, B + cr * 0.7, z], [0, B + cr, z]]);
  }
  const body = new Strip(), un = new Strip(), gl = new Strip(); un.sym(under); body.sym(side); body.sym(sh); body.sym(deck);
  for (const [k, f] of [[0, -1], [Z.length - 1, 1]]) { // 前後の蓋
    const c = [...side[k], ...sh[k].slice(1), ...deck[k].slice(1)], r = c.map((p, i) => [f > 0 ? p : [0, p[1], p[2]], f > 0 ? [0, p[1], p[2]] : p]); body.sym(r.map((q) => q));
  }
  // キャビン
  const T = curve(d.top), z0 = d.top[0][0], z1 = d.top[d.top.length - 1][0], gz = []; for (let i = 0; i <= 44; i++) gz.push(lerp(z0, z1, i / 44)); for (const v of [...d.roof, ...d.bp]) gz.push(v); gz.sort((a, b) => a - b);
  const G = gz.map((z) => { const b = belt(z) - 0.03, t = Math.max(T(z), b + 0.01), k = clamp((t - b) / 0.42, 0, 1), end = smooth(0, 0.35, Math.min(z - z0, z1 - z)), wb2 = d.gw * (0.88 + 0.12 * end), wt = lerp(wb2, d.rw * (0.9 + 0.1 * end), k); return { z, b, t, wb: wb2, wt }; });
  const sideG = G.map((q) => [[q.wb + 0.01, q.b, q.z], [lerp(q.wb, q.wt, 0.5) + 0.02, lerp(q.b, q.t, 0.45), q.z], [q.wt + 0.015, q.t - 0.055 * Math.min(1, (q.t - q.b) / 0.2), q.z]]), edge = G.map((q, i) => [sideG[i][2], [q.wt - 0.025, q.t - 0.012, q.z], [q.wt - 0.07, q.t, q.z]]), topS = G.map((q) => [[q.wt - 0.07, q.t, q.z], [q.wt * 0.5, q.t + 0.018, q.z], [0, q.t + 0.024, q.z]]);
  const cut = (rows, a, b) => rows.filter((r) => r[0][2] >= a - 1e-6 && r[0][2] <= b + 1e-6);
  body.sym(edge); body.sym(cut(topS, ...d.roof)); gl.sym(cut(topS, z0, d.roof[0])); gl.sym(cut(topS, d.roof[1], z1));
  gl.sym(cut(sideG, z0, d.bp[0])); gl.sym(cut(sideG, d.bp[1], z1)); body.sym(cut(sideG, ...d.bp));

  const m = new Mesher(), head = new Mesher(), tail = new Mesher(), W = d.W, nz = L2, by = belt(L2), ty = belt(-L2), extra = new Mesher();
  const [hx, hy, hw, hh] = d.head, [tx, tyy, tw, th] = d.tail, slant = d.bed ? 0 : 0.32, hz = nz - 0.05;
  for (const s of [1, -1]) {
    m.box(hw + 0.06, hh + 0.05, 0.12, s * hx, hy - 0.03, hz - 0.03, '#0c0d10', s * slant); head.box(hw, hh, 0.12, s * hx, hy - 0.03, hz - 0.012, '#fff6df', s * slant);
    m.box(tw + 0.05, th + 0.05, 0.08, s * tx, tyy - 0.04, -nz + 0.02, '#0c0d10'); tail.box(tw, th, 0.09, s * tx, tyy - 0.04, -nz + 0.005, '#ff2a1c');
    m.box(0.05, 0.05, 0.12, s * (d.gw + 0.06), belt(z1 - 0.2) + 0.05, z1 - 0.34, '#141519'); extra.box(0.2, 0.13, 0.1, s * (d.gw + 0.19), belt(z1 - 0.2) + 0.1, z1 - 0.36, '#ffffff', s * -0.12);
    if (!d.bed) { m.cyl(0.05, 0.16, s * 0.46, 0.28, -nz, '#b9bcc2', Math.PI / 2, 0, 0.05, 12); m.cyl(0.037, 0.17, s * 0.46, 0.28, -nz - 0.002, '#08090a', Math.PI / 2, 0, 0.037, 12); }
    for (const z of d.bed ? [0.52, 1.2] : [d.bp[1] - 0.1, wb / 2 - Ra - 0.1]) m.box(0.02, 0.42, 0.012, s * (W - 0.004), belt(z) - 0.32, z, '#101114');
    m.box(0.02, 0.025, 0.16, s * (W + 0.008), belt(d.bp[1]) - 0.15, d.bp[1] + 0.1, '#26282e'); m.box(0.05, 0.07, wb - Ra * 2 - 0.06, s * (W - 0.03), d.floor + 0.04, 0, '#101114');
    if (d.stripe) extra.box(0.015, 0.09, wb - Ra * 2 - 0.1, s * (W + 0.008), 0.5, 0, d.stripe);
  }
  m.box(W * 1.15, 0.17, 0.08, 0, d.floor + 0.16, nz - 0.01, '#0c0d10'); m.box(W * 1.6, 0.035, 0.22, 0, d.floor + 0.02, nz - 0.03, '#141519'); m.box(W * 1.3, 0.13, 0.08, 0, d.floor + 0.12, -nz + 0.005, '#141519');
  m.box(0.34, 0.17, 0.02, 0, d.floor + 0.17, nz + 0.04, d.bed ? '#f7d23a' : '#f5f5f0'); m.box(0.34, 0.17, 0.02, 0, d.bed ? 0.4 : d.rally ? 0.51 : tyy - 0.2, -nz - 0.012, d.bed ? '#f7d23a' : '#f5f5f0');
  if (d.wing === 'duck') extra.box(W * 1.62, 0.035, 0.24, 0, ty + 0.045, -nz + 0.12, '#ffffff', 0, 0.22);
  if (d.wing === 'rally') { extra.box(1.5, 0.045, 0.4, 0, 1.6, -nz + 0.06, '#ffffff', 0, 0.16); extra.box(1.36, 0.035, 0.26, 0, 1.4, -nz + 0.1, '#ffffff', 0, 0.2); for (const s of [1, -1]) { extra.box(0.04, 0.5, 0.5, s * 0.75, 1.46, -nz + 0.1, '#ffffff'); m.box(0.05, 0.56, 0.16, s * 0.5, 1.2, -nz + 0.16, '#141519', 0, -0.25); } }
  if (d.wing === 'gt') { m.box(1.78, 0.03, 0.34, 0, 1.12, -nz + 0.16, '#141519', 0, 0.14); for (const s of [1, -1]) { m.box(0.03, 0.26, 0.2, s * 0.55, 0.98, -nz + 0.2, '#141519'); m.box(0.025, 0.16, 0.38, s * 0.89, 1.12, -nz + 0.16, '#141519'); m.box(0.06, 0.2, 0.55, s * (W - 0.03), 0.62, -0.78, '#0c0d10'); } }
  if (d.rally) {
    m.box(1.02, 0.16, 0.1, 0, 0.98, nz - 0.2, '#141519'); for (const x of [-0.42, -0.14, 0.14, 0.42]) { m.cyl(0.128, 0.13, x, 1.0, nz - 0.12, '#141519', Math.PI / 2, 0, 0.128, 14); head.cyl(0.108, 0.14, x, 1.0, nz - 0.112, '#fff0c8', Math.PI / 2, 0, 0.108, 14); }
    m.box(0.5, 0.11, 0.42, 0, 1.52, -0.35, '#141519', 0, -0.12); m.box(0.7, 0.02, 0.5, 0, belt(1.2) + 0.03, 1.15, '#1a1c21'); m.cyl(0.012, 0.8, -0.35, 1.85, -1.1, '#141519', -0.35, 0, 0.006, 5);
    for (const s of [1, -1]) for (const z of [wb / 2 - Ra - 0.05, -wb / 2 - Ra - 0.05]) m.box(0.26, 0.34, 0.018, s * (W - 0.1), 0.26, z, '#1a1c21', 0, 0.12);
    for (const s of [1, -1]) { extra.box(0.012, 0.17, wb - Ra * 2 - 0.12, s * (W + 0.012), 0.42, 0, '#f1efe8'); extra.box(0.014, 0.05, wb - Ra * 2 - 0.12, s * (W + 0.013), 0.54, 0, '#1b1d22'); }
    m.box(W * 1.5, 0.05, 0.02, 0, 0.5, nz + 0.012, '#f1efe8'); m.box(1.2, 0.2, 0.05, 0, 0.72, nz - 0.01, '#101114'); m.box(1.34, 0.035, 0.02, 0, 0.62, -nz - 0.01, '#141519');
  }
  if (d.bed) { m.box(W * 1.86, 0.03, 1.94, 0, 0.625, -0.66, '#5d6167'); for (const s of [1, -1]) { extra.box(0.035, 0.28, 1.96, s * (W - 0.02), 0.76, -0.66, '#ffffff'); for (let i = 0; i < 4; i++) extra.box(0.02, 0.24, 0.04, s * (W + 0.005), 0.76, -1.4 + i * 0.48, '#dfe0dc'); }
    extra.box(W * 1.98, 0.28, 0.035, 0, 0.76, -1.64, '#ffffff'); for (const s of [1, -1]) m.box(0.04, 0.72, 0.04, s * 0.6, 1.3, 0.28, '#3a3d43'); m.box(1.24, 0.04, 0.04, 0, 1.64, 0.28, '#3a3d43'); m.box(0.5, 0.36, 0.42, 0.32, 0.82, -0.05, '#c79a5b'); m.box(0.46, 0.3, 0.4, -0.24, 0.79, -0.02, '#2f73b8', 0.2); }
  return (shapeCache[id] = { d, wb, body: body.geo(), under: un.geo(), glass: gl.geo(), trim: m.geometry(), extra: extra.geometry(), head: head.geometry(), tail: tail.geometry() });
}

const wheelCache = {};
function wheelGeo(r, w, style) {
  const k = r + '|' + w + style; if (wheelCache[k]) return wheelCache[k];
  const t = new Mesher(), RZ = Math.PI / 2, rim = style ? '#d9dadd' : '#c9a24a';
  const pr = [[r * 0.66, -w / 2], [r * 0.93, -w / 2], [r, -w * 0.36], [r, w * 0.36], [r * 0.93, w / 2], [r * 0.66, w / 2], [r * 0.64, w * 0.2]].map(([a, b]) => new THREE.Vector2(a, b)), tyre = new THREE.LatheGeometry(pr, 28);
  t.add(tyre, mat4(0, 0, 0, 0, 0, -RZ), '#17181b'); t.cyl(r * 0.66, 0.02, -w * 0.02, 0, 0, '#0e0f11', 0, RZ, r * 0.66, 24); t.cyl(r * 0.42, 0.03, w * 0.06, 0, 0, '#7d8087', 0, RZ, r * 0.42, 20);
  for (let i = 0; i < 6; i++) { t.base = new THREE.Matrix4().makeRotationX(i / 6 * Math.PI * 2); t.box(0.035, r * 0.56, r * 0.15, w * 0.36, r * 0.36, 0, rim); t.base = null; }
  t.add(new THREE.TorusGeometry(r * 0.64, r * 0.045, 6, 28), mat4(w * 0.4, 0, 0, RZ), rim); t.cyl(r * 0.14, 0.05, w * 0.4, 0, 0, rim, 0, RZ, r * 0.14, 12);
  return (wheelCache[k] = t.geometry());
}

export class CarModel {
  constructor(spec, color, { shadow = true, mine = false, no = 0 } = {}) {
    mine = true; const { black, glass, trim } = mats(mine); // 全車をブラー対象外に（並走車までブレると追い越しが見づらい）
    this.spec = spec; const s = shape(spec.id, spec.wb), g = (this.group = new THREE.Group()), b = (this.body = new THREE.Group()); g.add(b); this.L = s.d.L;
    this.paint = dress(new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0.06, clearcoat: 0.9, clearcoatRoughness: 0.1, side: THREE.DoubleSide }), mine, true);
    this.paint2 = dress(new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.4, metalness: 0.05 }), mine, true);
    this.head = dress(new THREE.MeshBasicMaterial({ vertexColors: true }), mine, false); this.tail = dress(new THREE.MeshBasicMaterial({ vertexColors: true }), mine, false);
    const add = (geo, mat, cast = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast && shadow; b.add(m); return m; };
    add(s.body, this.paint, true); add(s.under, black, true); add(s.glass, glass, true); add(s.trim, trim); add(s.extra, this.paint2, true); add(s.head, this.head); add(s.tail, this.tail);
    const wg = wheelGeo(spec.r, spec.id === 'mame' ? 0.17 : 0.23, spec.id === 'mame' || spec.id === 'ikazuchi');
    this.wheels = [0, 1, 2, 3].map((i) => { const p = new THREE.Group(), m = new THREE.Mesh(wg, trim); m.castShadow = shadow; if (i % 2) m.rotation.y = Math.PI; p.add(m); p.position.set((i % 2 ? -1 : 1) * (s.d.W - 0.1), spec.r, (i < 2 ? 1 : -1) * spec.wb / 2); g.add(p); p.m = m; return p; });
    this.ao = new THREE.Mesh(new THREE.PlaneGeometry(s.d.W * 4.6, s.d.L * 1.75).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })); this.ao.position.y = 0.03; g.add(this.ao);
    this.flame = new THREE.Group(); for (const x of s.d.bed ? [0.3] : [0.46, -0.46]) { const f = new THREE.Mesh(flameGeo, flameMat); f.position.set(x, 0.28, -s.d.L / 2 - 0.03); this.flame.add(f); } b.add(this.flame); this.flame.visible = false;
    if (no) { const t = plate(no); this.plate = dress(new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }), mine, false); const Q = (w, h, x, y, z, ry, rx = 0) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.plate); q.position.set(x, y, z); q.rotation.set(rx, ry, 0, 'YXZ'); b.add(q); }; for (const x of [1, -1]) if (!s.d.bed) Q(0.46, 0.46, x * (s.d.W + 0.02), s.d.belt[2][1] - 0.2, -0.02, x * Math.PI / 2); Q(0.3, 0.3, s.d.rally ? 0.02 : -0.2, s.d.bed ? 0.76 : s.d.rally ? 0.81 : 0.79, -s.d.L / 2 - (s.d.bed ? 0.02 : 0.035), Math.PI); }
    this.setColor(color); this.lights(0, false, false);
  }
  setColor(c) { this.paint.color.set(c); this.paint2.color.set(c); }
  lights(night, brake, on) { this.head.color.setScalar(on ? (night ? 3.2 : 1.7) : 0.62); this.tail.color.setScalar(brake ? 3.4 : on ? 1.15 : 0.42); }
  dispose() { this.group.removeFromParent(); this.paint.dispose(); this.paint2.dispose(); this.head.dispose(); this.tail.dispose(); }
}
const plates = {}; const plate = (n) => (plates[n] ||= (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#f3f1ea'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.fillStyle = '#16181c'; g.font = 'italic 900 78px "Arial Black", Arial, sans-serif'; g.textAlign = 'center'; g.fillText(n, 61, 93); g.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(110,100,92,${Math.random() * 0.4})`; g.beginPath(); g.arc(Math.random() * 128, 40 + Math.random() * 90, Math.random() * 9, 0, 7); g.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })());
const flameGeo = new THREE.ConeGeometry(0.06, 0.55, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.275);
const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.6, 3.2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });

