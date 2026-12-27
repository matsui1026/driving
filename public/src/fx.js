// タイヤスモーク・土煙・火花・水しぶき・花びら・タイヤ痕
import * as THREE from 'three';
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
    const puff = tex((g, s) => { for (let i = 0; i < 26; i++) { const a = i * 2.4, r = Math.sqrt(i / 26) * s * 0.26, x = s / 2 + Math.cos(a) * r, y = s / 2 + Math.sin(a) * r, q = g.createRadialGradient(x, y, 0, x, y, s * 0.2); q.addColorStop(0, 'rgba(255,255,255,.2)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); } }, 128);
    const spark = tex((g, s) => { const q = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); q.addColorStop(0, '#fff'); q.addColorStop(0.25, 'rgba(255,220,150,.9)'); q.addColorStop(1, 'rgba(255,120,20,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); });
    const petal = tex((g, s) => { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(s / 2, s / 2, s * 0.2, s * 0.4, 0.4, 0, 7); g.fill(); });
    this.smoke = new Particles(scene, 420, puff, THREE.NormalBlending); this.sparks = new Particles(scene, 200, spark, THREE.AdditiveBlending); this.petals = new Particles(scene, 220, petal, THREE.NormalBlending);
    env.onChange.push((t) => { const k = new THREE.Color(t.sun).lerp(new THREE.Color(t.hemiS), 0.45).multiplyScalar(t.night >= 1 ? 0.3 : 0.98); this.smoke.m.material.uniforms.tint.value.copy(k); this.petals.m.material.uniforms.tint.value.copy(k); });
    // タイヤ痕: リングバッファの帯
    const N = (this.N = 3600), g = (this.sg = new THREE.BufferGeometry()); this.sp = new Float32Array(N * 12); this.sa = new Float32Array(N * 4); const I = []; for (let i = 0; i < N; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('a', new THREE.BufferAttribute(this.sa, 1).setUsage(THREE.DynamicDrawUsage)); g.setIndex(I);
    this.sm = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(.015, .015, .02, vA); }' }));
    this.sm.frustumCulled = false; this.sm.renderOrder = 5; scene.add(this.sm); this.si = 0; this.last = new Map();
  }
  setScale(h, fov) { const k = h / (2 * Math.tan(fov * Math.PI / 360)); for (const p of [this.smoke, this.sparks, this.petals]) p.m.material.uniforms.k.value = k; }
  skid(key, x, y, z, nx, nz, w, a) { // nx,nz: 進行方向に直交する水平ベクトル
    const l = this.last.get(key);
    if (a <= 0.02) { if (l) this.last.delete(key); return; }
    const cur = [x + nx * w, y + 0.025, z + nz * w, x - nx * w, y + 0.025, z - nz * w, a, x, z];
    if (l) { const d = Math.hypot(x - l[7], z - l[8]); if (d < 0.22) return; if (d < 4) { const i = this.si; this.si = (i + 1) % this.N; this.sp.set(l.slice(0, 6), i * 12); this.sp.set(cur.slice(0, 6), i * 12 + 6); this.sa.set([l[6], l[6], a, a], i * 4); this.dirty = true; } }
    this.last.set(key, cur);
  }
  wheelFx(key, o, vx, vz, dirx, dirz, speed, detail = 1) {
    const paved = o.surf === 0 || o.surf === 4;
    this.skid(key, o.cx, o.cy, o.cz, dirz, -dirx, 0.1, o.on && paved && o.slip > 0.12 ? Math.min(0.62, o.slip * 0.75) : o.on && !paved && speed > 3 ? 0.13 : 0);
    if (!o.on) return; const r = Math.random;
    if (paved && o.slip > 0.22 && r() < o.slip * 0.85 * detail) this.smoke.add(o.cx, o.cy + 0.15, o.cz, vx * 0.25 + (r() - 0.5) * 2, 0.7 + r() * 1.1, vz * 0.25 + (r() - 0.5) * 2, { life: 0.9 + r() * 0.9, s0: 0.7, s1: 3.6 + o.slip * 2.2, a: 0.2 + o.slip * 0.3, dr: 1.3 });
    else if (!paved && speed > 6 && r() < Math.min(0.55, speed / 50) * detail) { const s = o.surf === 2 ? [0.93, 0.83, 0.62] : o.surf === 3 ? [0.66, 0.54, 0.38] : [0.55, 0.55, 0.34]; this.smoke.add(o.cx, o.cy + 0.1, o.cz, vx * 0.35 + (r() - 0.5) * 2, 1 + r() * 1.6, vz * 0.35 + (r() - 0.5) * 2, { life: 0.8 + r() * 0.7, s0: 0.5, s1: 3, a: 0.32, c: s, g: 0.6 }); }
  }
  hit(x, y, z, vx, vz, n) { for (let i = 0; i < n; i++) { const r = Math.random; this.sparks.add(x, y, z, vx * 0.6 + (r() - 0.5) * 7, 1 + r() * 4.5, vz * 0.6 + (r() - 0.5) * 7, { life: 0.3 + r() * 0.45, s0: 0.16, s1: 0.04, a: 1, g: 11, dr: 0.6 }); this.sparks.data[(this.sparks.i + this.sparks.n - 1) % this.sparks.n].floor = y - 0.5; } }
  splash(x, z) { for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, r = Math.random(); this.smoke.add(x, 0.2, z, Math.cos(a) * r * 6, 4 + Math.random() * 7, Math.sin(a) * r * 6, { life: 1.4, s0: 0.8, s1: 3.2, a: 0.6, g: 9, dr: 0.4, c: [0.9, 0.97, 1] }); } }
  update(dt, zone, cam, vel) {
    if (zone === 'sakura') for (let i = 0; i < 2; i++) if (Math.random() < dt * 60) { const r = Math.random; this.petals.add(cam.x + vel[0] * 0.8 + (r() - 0.5) * 34, cam.y + r() * 7, cam.z + vel[2] * 0.8 + (r() - 0.5) * 34, 1.2 + r(), -0.8, r(), { life: 3.5, s0: 0.2, s1: 0.2, a: 0.95, c: [1, 0.78, 0.85], g: 0.25, dr: 0.3 }); }
    this.smoke.update(dt); this.sparks.update(dt, true); this.petals.update(dt);
    if (this.dirty) { this.sg.attributes.position.needsUpdate = this.sg.attributes.a.needsUpdate = true; this.dirty = false; }
  }
}
