// 雪煙・雪の塊・火花・降雪・小屋の煙・タイヤ痕
import * as THREE from 'three';
import { FX } from './effects.js';
import { SAFE } from './env.js';
const tex = (f, s = 64) => { const c = document.createElement('canvas'); c.width = c.height = s; f(c.getContext('2d'), s); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

class Particles {
  constructor(scene, n, map, blending) {
    this.n = n; this.i = 0; this.life = new Float32Array(n); this.data = Array.from({ length: n }, () => ({ v: [0, 0, 0], g: 0, dr: 0, s0: 1, s1: 1, a: 1, max: 1 }));
    const g = (this.g = new THREE.BufferGeometry()); this.P = new Float32Array(n * 3); this.C = new Float32Array(n * 4); this.S = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('col', new THREE.BufferAttribute(this.C, 4)); g.setAttribute('sz', new THREE.BufferAttribute(this.S, 2)); for (const k in g.attributes) g.attributes[k].setUsage(THREE.DynamicDrawUsage);
    this.m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms: { map: { value: map }, k: { value: 500 }, tint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: 'attribute vec4 col; attribute vec2 sz; varying vec4 vC; varying float vR; uniform float k; void main(){ vC = col; vR = sz.y; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(sz.x * k / max(-p.z, .3), 420.); vC.a *= smoothstep(.6, 2.4, -p.z); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 tint; varying vec4 vC; varying float vR; void main(){ vec2 q = gl_PointCoord - .5; float c = cos(vR), s = sin(vR); q = mat2(c, s, -s, c) * q + .5; vec4 t = texture2D(map, q); gl_FragColor = vec4(t.rgb * vC.rgb * tint, t.a * vC.a); if (gl_FragColor.a < .004) discard; }' }));
    this.m.frustumCulled = false; this.m.renderOrder = 20; scene.add(this.m);
  }
  add(x, y, z, vx, vy, vz, { life = 1, s0 = 1, s1 = 2, a = 0.5, c = [1, 1, 1], g = 0, dr = 1.5 } = {}) {
    const i = this.i; this.i = (i + 1) % this.n; const d = this.data[i]; this.P.set([x, y, z], i * 3); d.v[0] = vx; d.v[1] = vy; d.v[2] = vz; d.g = g; d.dr = dr; d.s0 = s0; d.s1 = s1; d.a = a; d.max = this.life[i] = life; this.C.set([c[0], c[1], c[2], a], i * 4); this.S[i * 2 + 1] = Math.random() * 6.28;
  }
  update(dt, floor) {
    let live = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.C[i * 4 + 3] = 0; continue; } live = true;
      const d = this.data[i], t = 1 - (this.life[i] -= dt) / d.max, k = Math.exp(-d.dr * dt); d.v[0] *= k; d.v[1] = d.v[1] * k - d.g * dt; d.v[2] *= k;
      this.P[i * 3] += d.v[0] * dt; this.P[i * 3 + 1] += d.v[1] * dt; this.P[i * 3 + 2] += d.v[2] * dt; if (floor && d.g > 3 && this.P[i * 3 + 1] < d.floor) { d.v[1] *= -0.4; this.P[i * 3 + 1] = d.floor; }
      this.S[i * 2] = d.s0 + (d.s1 - d.s0) * Math.sqrt(t); this.S[i * 2 + 1] += dt * 0.5; this.C[i * 4 + 3] = d.a * (1 - t) * Math.min(1, t * 9);
    }
    this.m.visible = live; for (const k in this.g.attributes) this.g.attributes[k].needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, env) {
    this.env = env;
    const puff = tex((g, s) => { for (let i = 0; i < 26; i++) { const a = i * 2.4, r = Math.sqrt(i / 26) * s * 0.26, x = s / 2 + Math.cos(a) * r, y = s / 2 + Math.sin(a) * r, q = g.createRadialGradient(x, y, 0, x, y, s * 0.2); q.addColorStop(0, 'rgba(255,255,255,.2)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); } }, 128);
    const spark = tex((g, s) => { const q = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); q.addColorStop(0, '#fff'); q.addColorStop(0.25, 'rgba(255,220,150,.9)'); q.addColorStop(1, 'rgba(255,120,20,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); });
    const chunk = tex((g, s) => { g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, r = s * (0.24 + ((i * 37) % 10) * 0.017); g.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r); } g.fill(); });
    this.smoke = new Particles(scene, 620, puff, THREE.NormalBlending); this.sparks = new Particles(scene, 160, spark, THREE.AdditiveBlending); this.clods = new Particles(scene, 380, chunk, THREE.NormalBlending);
    env.onChange.push((t) => { const k = new THREE.Color(t.sun).lerp(new THREE.Color(t.hemi), 0.5).multiplyScalar(t.night ? 0.22 : t.el < 0.3 ? 1.25 : 1.15); this.smoke.m.material.uniforms.tint.value.copy(k); this.clods.m.material.uniforms.tint.value.copy(k).multiplyScalar(0.85); });
    // タイヤ痕: リングバッファの帯
    const N = (this.N = 4200), g = (this.sg = new THREE.BufferGeometry()); this.sp = new Float32Array(N * 12); this.sa = new Float32Array(N * 4); const I = []; for (let i = 0; i < N; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('a', new THREE.BufferAttribute(this.sa, 1).setUsage(THREE.DynamicDrawUsage)); g.setIndex(I);
    this.sm = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, uniforms: { k: { value: new THREE.Color() } }, vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vA; uniform vec3 k; void main(){ gl_FragColor = vec4(k, vA); }' }));
    env.onChange.push((t) => this.sm.material.uniforms.k.value.set(t.hemi).multiplyScalar(t.night ? 0.05 : 0.2)); this.sm.frustumCulled = false; this.sm.renderOrder = 5; scene.add(this.sm); this.si = 0; this.last = new Map();
    // 降雪: カメラの周りを折り返す箱。相対速度の向きへ伸びて、速いほど筋になる
    const n = 1500, sg = new THREE.InstancedBufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); sg.setIndex([0, 1, 2, 1, 3, 2]); const o = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) o[i] = Math.random(); sg.setAttribute('o', new THREE.InstancedBufferAttribute(o, 4)); this.fallU = { uT: { value: 0 }, uV: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() }, uK: { value: new THREE.Color() }, uA: FX.particles, uAsp: { value: 1 }, uPx: { value: 0.002 } };
    this.fall = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.fallU, vertexShader: `${SAFE} attribute vec4 o; uniform vec3 uV, uC; uniform float uT, uAsp, uPx; varying float vA; varying vec2 vQ;
      void main(){ vec3 B = vec3(38., 20., 38.), w = vec3(sin(uT * .7 + o.w * 40.) * .5 + 1.1, -1.5 - o.w * 1.3, cos(uT * .6 + o.w * 30.) * .5); vec3 p = mod(o.xyz * B + w * uT * vec3(.6, 1., .6) - uC, B) - B * .5; vec3 W = uC + p, tr = (w - uV) * .017; vec4 a = projectionMatrix * viewMatrix * vec4(W, 1.), b = projectionMatrix * viewMatrix * vec4(W + tr, 1.);
        if (a.w < .5 || b.w < .5) { gl_Position = vec4(2., 2., 2., 1.); return; } vec2 s0 = a.xy / a.w, s1 = b.xy / b.w, d = (s1 - s0) * vec2(uAsp, 1.); float l = length(d); vec2 t = l > 1e-5 ? d / l : vec2(0., 1.), nn = vec2(-t.y, t.x); float r = max((.011 + .014 * o.w) / a.w * 2., uPx); vec2 q = mix(-t * r, d + t * r, position.y) + nn * position.x * r;
        gl_Position = vec4((s0 + q / vec2(uAsp, 1.)) * a.w, a.z, a.w); vQ = vec2(position.x, position.y * 2. - 1.); vA = smoothstep(.8, 3., a.w) * rstep(20., 11., length(p)) * mix(1., .4, smoothstep(.02, .2, l)); }`, fragmentShader: SAFE + 'varying float vA; varying vec2 vQ; uniform vec3 uK; uniform float uA; void main(){ float a = rstep(1., .2, abs(vQ.x)) * rstep(1., .55, abs(vQ.y)); gl_FragColor = vec4(uK, a * vA * uA * .85); }' }));
    env.onChange.push((t) => this.fallU.uK.value.set(t.sun).lerp(new THREE.Color('#dfe8ff'), 0.6).multiplyScalar(t.night ? 0.5 : 1.35)); this.fall.frustumCulled = false; this.fall.renderOrder = 21; scene.add(this.fall); this.hideInReflection = [this.fall, this.smoke.m, this.clods.m, this.sparks.m];
  }
  setScale(h, fov, aspect) { const k = h / (2 * Math.tan(fov * Math.PI / 360)); for (const p of [this.smoke, this.sparks, this.clods]) p.m.material.uniforms.k.value = k; this.fallU.uAsp.value = aspect; this.fallU.uPx.value = 1.4 / h; }
  skid(key, x, y, z, nx, nz, w, a) { // nx,nz: 進行方向に直交する水平ベクトル
    const l = this.last.get(key); if (a <= 0.02) { if (l) this.last.delete(key); return; }
    const cur = [x + nx * w, y + 0.03, z + nz * w, x - nx * w, y + 0.03, z - nz * w, a, x, z];
    if (l) { const d = Math.hypot(x - l[7], z - l[8]); if (d < 0.3) return; if (d < 5) { const i = this.si; this.si = (i + 1) % this.N; this.sp.set(l.slice(0, 6), i * 12); this.sp.set(cur.slice(0, 6), i * 12 + 6); this.sa.set([l[6], l[6], a, a], i * 4); this.dirty = true; } }
    this.last.set(key, cur);
  }
  /** 車輪ごとの雪煙。o: {cx,cy,cz,on,surf,slip} 量・速さ・寿命を車速に連動させる */
  wheelFx(key, o, vx, vz, dirx, dirz, speed, detail = 1, rear = true, gas = 0) {
    const r = Math.random, F = FX.particles.value, ice = o.surf === 2; this.skid(key, o.cx, o.cy, o.cz, dirz, -dirx, 0.105, o.on && speed > 0.6 ? (ice ? 0.2 : 0.3) + o.slip * 0.3 : 0); if (!o.on || F < 0.05) return;
    const deep = o.surf === 1 || o.surf === 3, k = (rear ? 1 : 0.42) * detail * F * (ice ? 0.5 : 1), p = Math.min(1, speed / 34) * (0.5 + o.slip * 0.9 + (deep ? 0.6 : 0)) * k, bx = -dirx * (2 + speed * 0.12), bz = -dirz * (2 + speed * 0.12);
    if (speed > 3 && r() < p) this.smoke.add(o.cx + (r() - 0.5) * 0.4, o.cy + 0.2, o.cz + (r() - 0.5) * 0.4, vx * 0.42 + bx * 0.4 + (r() - 0.5) * 2.6, 0.9 + r() * (1.3 + speed * 0.035) + (deep ? 1.5 : 0), vz * 0.42 + bz * 0.4 + (r() - 0.5) * 2.6, { life: 0.75 + r() * 0.8 + speed * 0.008, s0: 0.45, s1: 2 + speed * 0.045 + o.slip * 2.4, a: 0.2 + o.slip * 0.22 + (deep ? 0.15 : 0), dr: 1.7, g: 0.5 });
    if ((rear || deep) && speed > 5 && r() < p * 0.75) this.clods.add(o.cx, o.cy + 0.1, o.cz, vx * 0.55 + bx * 0.5 + (r() - 0.5) * 3, 1.6 + r() * 3.4 + gas, vz * 0.55 + bz * 0.5 + (r() - 0.5) * 3, { life: 0.55 + r() * 0.5, s0: 0.05 + r() * r() * 0.14, s1: 0.06, a: 0.95, g: 9.8, dr: 0.5 });
  }
  /** 雪壁をえぐったときの大きなしぶき */
  bank(x, y, z, vx, vz, k) { const F = FX.particles.value; for (let i = 0; i < 1 + k * 3 * F; i++) { const r = Math.random; if (F < 0.05) return; this.smoke.add(x + (r() - 0.5), y + 0.2 + r() * 0.6, z + (r() - 0.5), vx * 0.5 + (r() - 0.5) * 4, 1.5 + r() * 3.5 * k, vz * 0.5 + (r() - 0.5) * 4, { life: 0.8 + r() * 0.7, s0: 0.7, s1: 3.4 + k * 2, a: 0.42, dr: 1.4, g: 1.6 }); this.clods.add(x, y + 0.4, z, vx * 0.6 + (r() - 0.5) * 6, 2 + r() * 5, vz * 0.6 + (r() - 0.5) * 6, { life: 0.9, s0: 0.1 + r() * 0.22, s1: 0.08, a: 1, g: 9.8, dr: 0.3 }); } }
  hit(x, y, z, vx, vz, n) { for (let i = 0; i < n; i++) { const r = Math.random; this.sparks.data[this.sparks.i].floor = y - 0.5; this.sparks.add(x, y, z, vx * 0.6 + (r() - 0.5) * 7, 1 + r() * 4.5, vz * 0.6 + (r() - 0.5) * 7, { life: 0.3 + r() * 0.45, s0: 0.16, s1: 0.04, a: 1, g: 11, dr: 0.6 }); } }
  chimney(list, cam, dt) { for (const v of list) if (v.distanceToSquared(cam) < 9e4 && Math.random() < dt * 5 * FX.particles.value) this.smoke.add(v.x, v.y, v.z, 0.5, 1.2, 0.2, { life: 5, s0: 0.6, s1: 4, a: 0.2, dr: 0.1, c: [0.7, 0.7, 0.75] }); }
  update(dt, cam, vel) { this.fallU.uT.value += dt; this.fallU.uC.value.copy(cam); this.fallU.uV.value.lerp(vel, 1 - Math.exp(-8 * dt)); this.fall.visible = FX.particles.value > 0.02; this.smoke.update(dt); this.sparks.update(dt, true); this.clods.update(dt); if (this.dirty) { this.sg.attributes.position.needsUpdate = this.sg.attributes.a.needsUpdate = true; this.dirty = false; } }
  setSnow(n) { this.fall.geometry.instanceCount = n; }
}
