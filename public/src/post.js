// 後処理。1) シーンを HDR で描画 → 2) 半解像度で AO と光の筋 → 3) ブラー・滲み・色調をまとめて合成
import * as THREE from 'three';
import { FX } from './effects.js';
import { SAFE } from './env.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const POS = `uniform sampler2D tDepth; uniform mat4 uPI, uVI; vec3 vpos(vec2 u, float z){ vec4 p = uPI * vec4(vec3(u, z) * 2. - 1., 1.); return p.xyz / p.w; }`;
const pass = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `${SAFE}\n${fs}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
const V = (v) => ({ value: v });

export class Post {
  constructor(renderer, env) {
    this.r = renderer; this.env = env; this.msaa = 4; this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)), null); this.quad.frustumCulled = false; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.sc = new THREE.Scene(); this.sc.add(this.quad);
    const cam = (this.cu = { uPI: V(new THREE.Matrix4()), uVI: V(new THREE.Matrix4()), uP: V(new THREE.Matrix4()), uPrev: V(new THREE.Matrix4()), tDepth: V(null) });
    this.mAO = pass(`varying vec2 vUv; ${POS} uniform mat4 uP, uSM; uniform vec2 uRes; uniform float uAo, uVol, uShadowOn, uT; uniform sampler2DShadow uSh; uniform vec3 uDirV, uCamW; uniform float uG;
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      void main(){ float z = texture2D(tDepth, vUv).r; vec3 P = vpos(vUv, z); float n = ign(gl_FragCoord.xy), ao = 1., vol = 0.;
        if (uAo > .01 && z < 1. && -P.z < 130.) { vec2 e = 1. / uRes; float zl = texture2D(tDepth, vUv - vec2(e.x, 0.)).r, zr = texture2D(tDepth, vUv + vec2(e.x, 0.)).r, zd = texture2D(tDepth, vUv - vec2(0., e.y)).r, zu = texture2D(tDepth, vUv + vec2(0., e.y)).r;
          vec3 dx = abs(zl - z) < abs(zr - z) ? P - vpos(vUv - vec2(e.x, 0.), zl) : vpos(vUv + vec2(e.x, 0.), zr) - P, dy = abs(zd - z) < abs(zu - z) ? P - vpos(vUv - vec2(0., e.y), zd) : vpos(vUv + vec2(0., e.y), zu) - P; vec3 N = cross(dx, dy); N /= max(length(N), 1e-9);
          float R = mix(.55, 2.6, smoothstep(4., 45., -P.z)), occ = 0.;
          for (int i = 0; i < 12; i++) { float fi = (float(i) + n) / 12., a = float(i) * 2.399963 + n * 6.2832, h = 1. - 1.75 * fract(fi * 3.7 + n); vec3 s = normalize(vec3(cos(a) * sqrt(max(0., 1. - h * h)), sin(a) * sqrt(max(0., 1. - h * h)), h)); s = normalize(s + N * 1.02) * R * (.15 + .85 * fi * fi);
            vec3 q = P + s; vec4 c = uP * vec4(q, 1.); vec2 u = c.xy / c.w * .5 + .5; if (u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1.) continue; float d = vpos(u, texture2D(tDepth, u).r).z; occ += step(q.z + .03 + .002 * -P.z, d) * rstep(R * 2.2, R * .5, abs(P.z - d)); }
          ao = pw(clamp(1. - occ / 12. * 1.35, 0., 1.), 1.5); ao = mix(ao, 1., smoothstep(80., 130., -P.z)); }
        if (uVol > .01) { float L = min(length(P), 92.); vec3 d = normalize(P), wd = (uVI * vec4(d, 0.)).xyz; float cs = dot(d, uDirV), ph = (1. - uG * uG) / pw(1. + uG * uG - 2. * uG * cs, 1.5) * .25;
          float st = L / 18.; for (int i = 0; i < 18; i++) { vec3 w = uCamW + wd * st * (float(i) + n); float lit = 1.; if (uShadowOn > .5) { vec4 s = uSM * vec4(w, 1.); vec3 q = s.xyz / s.w; if (all(greaterThan(q, vec3(0.))) && all(lessThan(q, vec3(1.)))) lit = texture(uSh, vec3(q.xy, q.z - .0012)); }
            vol += lit * st * ph; } vol *= .034; }
        gl_FragColor = vec4(ao, vol, -P.z, 1.); }`, { ...cam, uSM: V(null), uRes: V(new THREE.Vector2()), uAo: FX.ao, uVol: FX.vol, uShadowOn: V(0), uSh: V(null), uDirV: V(new THREE.Vector3()), uCamW: V(new THREE.Vector3()), uG: V(0.72), uT: V(0) });
    this.mBlur = pass(`varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx; void main(){ vec4 c = texture2D(t, vUv); vec3 a = vec3(0.); float w = 0.; for (int i = -2; i <= 1; i++) for (int j = -2; j <= 1; j++) { vec4 s = texture2D(t, vUv + (vec2(float(i), float(j)) + .5) * uPx); float k = exp(-abs(s.b - c.b) * 1.2 / (1. + c.b * .06)) + 1e-4; a.r += s.r * k; w += k; a.g += s.g / 16.; } gl_FragColor = vec4(a.r / w, a.g, c.b, 1.); }`, { t: V(null), uPx: V(new THREE.Vector2()) });
    this.mDown = pass(`varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx; uniform float uT; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += min(fin(texture2D(t, vUv + (vec2(float(i % 2), float(i / 2)) * 2. - 1.) * uPx).rgb, vec3(0.)), vec3(24.)); c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * mix(1., smoothstep(uT, uT * 2.2, l), step(.01, uT)), 1.); }`, { t: V(null), uPx: V(new THREE.Vector2()), uT: V(0) });
    this.mUp = pass(`varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx; void main(){ vec3 c = texture2D(t, vUv).rgb * 4.; for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i % 2), float(i / 2)) * 2. - 1.; c += texture2D(t, vUv + o * uPx).rgb + texture2D(t, vUv + (i < 2 ? vec2(o.x, 0.) : vec2(0., o.x)) * uPx).rgb * 2.; } gl_FragColor = vec4(c / 16., 1.); }`, { t: V(null), uPx: V(new THREE.Vector2()) }); this.mUp.blending = THREE.AdditiveBlending; this.mUp.transparent = true;
    this.mOut = pass(`varying vec2 vUv; ${POS} uniform sampler2D tC, tA, tB; uniform mat4 uPrev; uniform vec3 uSunC; uniform float uAo, uVol, uBlur, uGrade, uExp, uNight, uT, uHalf, uBlurK, uHit; uniform vec2 uRes;
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      vec3 aces(vec3 v){ v = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081; return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.); }
      void main(){ vec4 c0 = texture2D(tC, vUv); vec3 c = fin(c0.rgb, vec3(.4)); float n = ign(gl_FragCoord.xy + fract(uT) * 60.);
        if (uBlur > .01 && c0.a > .5) { float z = min(texture2D(tDepth, vUv).r, .99999); vec4 w = uVI * vec4(vpos(vUv, z), 1.), p = uPrev * w; vec2 v = (vUv - (p.xy / p.w * .5 + .5)) * uBlurK * uBlur; float l = length(v); v *= min(1., .05 / max(l, 1e-5)); if (l > .0008) { vec3 s = c; float k = 1.; for (int i = 0; i < 9; i++) { vec4 q = texture2D(tC, vUv + v * ((float(i) + n) / 9. - .5)); float a = step(.5, q.a); s += fin(q.rgb, c) * a; k += a; } c = s / k; } }
        if (uHalf > .5) { vec4 a = texture2D(tA, vUv); c *= mix(vec3(1.), mix(vec3(.12, .16, .3), vec3(1.), a.r), uAo * .82); c += uSunC * a.g * uVol * mix(1., .1, uNight); }
        c += texture2D(tB, vUv).rgb * .14 * uGrade; c *= uExp;
        vec3 raw = c / (1. + c * .32), g = aces(c * 1.12); // 切った状態は素のトーンカーブ
        float l = dot(g, vec3(.2126, .7152, .0722)); g = mix(vec3(l), g, 1.05); g += (vec3(-.012, .006, .03) * (1. - smoothstep(0., .5, l)) + vec3(.03, .016, -.036) * smoothstep(.35, .95, l)) * mix(1., .5, uNight); g = mix(g, g * g * (3. - 2. * g), .3);
        vec2 q = vUv - .5; g *= 1. - dot(q, q) * .62; c = mix(clamp(raw, 0., 1.), clamp(g, 0., 1.), uGrade); c += uHit * vec3(.25);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(.003)), vec3(1. / 2.4)) - .055, step(.0031308, c)); c += (n - .5) * (1. / 255. + .018 * uGrade); gl_FragColor = vec4(c, 1.); }`,
    { ...cam, tC: V(null), tA: V(null), tB: V(null), uAo: FX.ao, uVol: FX.vol, uBlur: FX.blur, uGrade: FX.grade, uSunC: env.U.uSun, uExp: V(1), uNight: env.U.uNight, uT: V(0), uHalf: V(0), uBlurK: V(0), uHit: V(0), uRes: V(new THREE.Vector2()) });
    this.prev = new THREE.Matrix4(); this.first = true; this.setSize();
  }
  setSize() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, s.x), h = Math.max(2, s.y); [this.A, this.H1, this.H2, ...(this.B || [])].forEach((t) => { t?.depthTexture?.dispose(); t?.dispose(); }); this.w = w; this.h = h;
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.A = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2); this.H1 = new THREE.WebGLRenderTarget(hw, hh, o); this.H2 = new THREE.WebGLRenderTarget(hw, hh, o); this.B = []; for (let i = 0, a = hw, b = hh; i < 5; i++, a = Math.ceil(a / 2), b = Math.ceil(b / 2)) this.B.push(new THREE.WebGLRenderTarget(a, b, o));
  }
  draw(m, rt) { this.quad.material = m; this.r.setRenderTarget(rt); this.r.render(this.sc, this.cam); }
  render(scene, cam, dt, { exposure = 1, hit = 0 } = {}) {
    const r = this.r, u = this.cu, o = this.mOut.uniforms, half = FX.ao.value > 0.01 || FX.vol.value > 0.01; r.setRenderTarget(this.A); r.clear(); r.render(scene, cam);
    const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; u.tDepth.value = this.A.depthTexture; u.uPI.value.copy(cam.projectionMatrixInverse); u.uVI.value.copy(cam.matrixWorld); u.uP.value.copy(cam.projectionMatrix); u.uPrev.value.copy(this.prev);
    if (half) { const a = this.mAO.uniforms, s = this.env.sun.shadow; a.uSM.value = s.matrix; a.uSh.value = s.map?.depthTexture ?? null; a.uShadowOn.value = s.map && FX.shadow.value > 0.5 ? 1 : 0; a.uRes.value.set(this.H1.width, this.H1.height); a.uDirV.value.copy(this.env.U.uDir.value).transformDirection(cam.matrixWorldInverse); a.uCamW.value.setFromMatrixPosition(cam.matrixWorld); if (s.map) { this.draw(this.mAO, this.H1); this.mBlur.uniforms.t.value = this.H1.texture; this.mBlur.uniforms.uPx.value.set(1 / this.H1.width, 1 / this.H1.height); this.draw(this.mBlur, this.H2); } }
    if (FX.grade.value > 0.01) { let src = this.A.texture, sw = this.w, sh = this.h; const d = this.mDown.uniforms; this.B.forEach((b, i) => { d.t.value = src; d.uPx.value.set(0.5 / sw, 0.5 / sh); d.uT.value = i ? 0 : 1.35; this.draw(this.mDown, b); src = b.texture; sw = b.width; sh = b.height; }); r.autoClear = false; for (let i = this.B.length - 1; i > 0; i--) { const q = this.mUp.uniforms; q.t.value = this.B[i].texture; q.uPx.value.set(1 / this.B[i].width, 1 / this.B[i].height); this.draw(this.mUp, this.B[i - 1]); } r.autoClear = true; }
    o.tC.value = this.A.texture; o.tA.value = this.H2.texture; o.tB.value = this.B[0].texture; o.uExp.value = exposure; o.uHalf.value = half ? 1 : 0; o.uT.value += dt; o.uHit.value = hit; o.uBlurK.value = this.first ? 0 : Math.min(1.6, 0.0085 / Math.max(dt, 0.004)); this.draw(this.mOut, null);
    this.prev.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.first = false; r.shadowMap.autoUpdate = au;
  }
}
