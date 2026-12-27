// 空・太陽・霧・環境マップ。時間帯プリセットをまとめて切り替える。
import * as THREE from 'three';
import { FX } from './effects.js';

const c = (h) => new THREE.Color(h);
export const TIMES = {
  dusk: { label: '夕暮れ', az: -0.95, el: 0.2, top: '#2f5590', mid: '#8a9dbd', hor: '#ffc592', sun: '#ffb674', sunI: 4.7, hemi: '#86a9dc', ground: '#8c93a8', hemiI: 0.5, envI: 0.66, fog: '#8f9dba', dens: 0.0010, glow: 8, cloud: '#ffb893', cloudAmt: 0.6, night: 0, exp: 0.92 },
  day: { label: '快晴', az: 0.8, el: 0.5, top: '#2468b8', mid: '#7fb2df', hor: '#d9e8f0', sun: '#fff0d8', sunI: 4.4, hemi: '#a8c8f4', ground: '#b9c3cf', hemiI: 0.55, envI: 0.6, fog: '#bcd0e2', dens: 0.00105, glow: 2, cloud: '#ffffff', cloudAmt: 0.42, night: 0, exp: 0.78 },
  night: { label: 'オーロラ', az: -0.6, el: 0.6, top: '#040a1c', mid: '#0c1c3a', hor: '#25406a', sun: '#b2d2ff', sunI: 0.9, hemi: '#3f74a8', ground: '#28405c', hemiI: 0.4, envI: 0.75, fog: '#16294a', dens: 0.0015, glow: 1, cloud: '#1b2f55', cloudAmt: 0.3, night: 1, exp: 1.35 },
};
const FLAT = { bg: c('#b9c6cf'), sun: c('#ffffff'), sunI: 1.6, hemi: c('#dfe6ea'), ground: c('#b8bfc4'), hemiI: 2.1 };

// 太陽方向でにじむ霧。three の Fog の near/far を「濃度」「方位＋にじみ量」として使う。
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogV;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogV = mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogV; uniform float fogNear; uniform float fogFar;\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 { float fd = length(vFogV), fg = floor(fogFar / 10.0), fa = fogFar - fg * 10.0;
   vec3 fs = (viewMatrix * vec4(normalize(vec3(sin(fa), 0.16, cos(fa))), 0.0)).xyz;
   float g = max(dot(vFogV / max(fd, .001), fs), 0.0); g = g * g * g; g = g * g * fg * 0.1;
   vec3 fc = mix(fogColor, vec3(1.18, .74, .44), g * .7);
   gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, clamp(1.0 - exp(-pow(max(fd * fogNear, 1e-4), 1.3)), 0.0, .9)); }
#endif`;

// iPhone（Metal）では 0 や負の数のべき乗が不正値になるため、必ずこの関数を通す
export const SAFE = `
float sq(float x){ return x * x; }
float rstep(float hi, float lo, float x){ return 1. - smoothstep(lo, hi, x); }
float pw(float x, float y){ return pow(max(x, 1e-4), y); }
vec3 fin(vec3 c, vec3 alt){ uvec3 b = floatBitsToUint(c) & uvec3(0x7f800000u); return any(equal(b, uvec3(0x7f800000u))) ? alt : c; }`;
THREE.ShaderChunk.tonemapping_fragment = `{ uvec3 fb_ = floatBitsToUint(gl_FragColor.rgb) & uvec3(0x7f800000u); if (any(equal(fb_, uvec3(0x7f800000u)))) gl_FragColor.rgb = diffuseColor.rgb * .5; }\n${THREE.ShaderChunk.tonemapping_fragment}`;

export const NOISE = `${SAFE}
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.1)*.25 + vn(p*4.1+3.7)*.125 + vn(p*8.3)*.0625; }`;
const SKY = `uniform vec3 uTop, uMid, uHor, uSun, uCloud, uFlat, uDir; uniform float uNight, uCloudAmt, uTime, uSky;
${NOISE}
vec3 skyBase(vec3 d){ float h = max(d.y, 0.); float s = max(dot(d, uDir), 0.); vec2 a = normalize(d.xz + 1e-4), b = normalize(uDir.xz); float side = dot(a, b) * .5 + .5;
 vec3 hor = mix(mix(uMid, uHor, .25), uHor, pw(side, 1.6)); vec3 k = mix(hor, uMid, smoothstep(0., .2, h)); k = mix(k, uTop, smoothstep(.1, .7, h));
 return k + uSun * (sq(sq(s)) * s * .13 + pw(s, 48.) * .55) * (1. - uNight * .85); }
vec3 aurora(vec3 d){ if (d.y < .06) return vec3(0.); vec3 a = vec3(0.); vec2 q = d.xz / (d.y + .22);
 for (int i = 0; i < 3; i++) { float f = float(i); float w = q.y * (.55 + f * .2) + sin(q.x * .8 + uTime * .1 + f * 2.) * .7 + (fb(q * .8 + uTime * .02 + f * 5.) - .5) * 2.; float b = exp(-sq((fract(w * .35 + f * .33) - .5) * 5.5)); float r = .55 + .45 * vn(vec2(q.x * 9. + w * 2., uTime * .5 + f)); a += mix(vec3(.08, .95, .5), vec3(.45, .2, .9), smoothstep(.2, .85, d.y + f * .12)) * b * r * .42; }
 return a * smoothstep(.06, .28, d.y); }`;

export function createEnv(scene, renderer) {
  const v = (h) => ({ value: c(h) });
  const U = { uTop: v('#fff'), uMid: v('#fff'), uHor: v('#fff'), uSun: v('#fff'), uCloud: v('#fff'), uFlat: { value: FLAT.bg }, uDir: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uCloudAmt: { value: 0.5 }, uTime: { value: 0 }, uSky: FX.sky };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4200, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${SKY}
    void main(){ vec3 d = normalize(vD); vec3 k = skyBase(d); float s = dot(d, uDir);
      if (d.y > 0.) {
        vec2 q = d.xz / (d.y + .16); float w = uTime * .004, n = fb(q * vec2(.8, 1.5) + w) + .5 * fb(q * vec2(2.2, 4.6) - w * 1.5 + 9.);
        float m = smoothstep(1.02 - uCloudAmt * .55, 1.18 - uCloudAmt * .3, n + .12) * smoothstep(.015, .16, d.y);
        vec3 cl = mix(uCloud, uSun * 1.2, clamp(sq(sq(max(s, 0.))), 0., 1.)) * (.75 + .4 * vn(q * 3.)); k = mix(k, cl, m * .8);
        if (uNight > .5) { k += aurora(d); vec2 sp = vec2(atan(d.x, d.z) * 150., d.y * 190.), g = floor(sp), so = fract(sp) - .5 - (vec2(h21(g + 5.), h21(g + 9.)) - .5) * .6; k += step(.985, h21(g)) * rstep(.13, .02, length(so * vec2(sqrt(max(.05, 1. - d.y * d.y)), 1.))) * 2.2 * (1. - m) * smoothstep(.05, .3, d.y) * (.7 + .5 * sin(uTime * 2. + h21(g + 3.) * 40.)); }
      }
      k = mix(k, uSun * mix(16., 2.4, uNight), smoothstep(.99955, .99978, s) * step(0., d.y));
      gl_FragColor = vec4(mix(uFlat, fin(k, uMid), uSky), 1.); }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = 10; scene.add(sky);   // 不透明物の後に描いて塗りを節約

  const sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 2.4;
  const sc = sun.shadow.camera, R = 78; sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 1; sc.far = 520; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.22; scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#fff', '#888', 1); scene.add(hemi); scene.fog = new THREE.Fog('#fff', 0.001, 0);

  // 夕空をそのまま HDR 環境マップへ焼く（外部 HDRI の代わり）
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { ...U, uSky: { value: 1 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vD; ${SKY} void main(){ vec3 d = normalize(vD); vec3 k = skyBase(vec3(d.x, abs(d.y), d.z)); if (uNight > .5) k += aurora(vec3(d.x, abs(d.y), d.z)); float ridge = .04 + fb(vec2(atan(d.x, d.z) * 3., 1.)) * .3;
      k = mix(k, uMid * .32, (1. - smoothstep(ridge - .06, ridge, d.y)) * step(0., d.y)); if (d.y < 0.) k = mix(uMid, vec3(.8, .85, 1.) * uMid, .5) * .75; k += uSun * pw(dot(d, uDir), 160.) * 9. * (1. - uNight * .8); gl_FragColor = vec4(fin(k, uMid), 1.); }` })));
  let rt = null; const T0 = new THREE.Color(), env = {
    U, sun, hemi, time: 'dusk', T: TIMES.dusk, onChange: [], R,
    set(name) {
      const t = (env.T = TIMES[name] || TIMES.dusk); env.time = TIMES[name] ? name : 'dusk';
      U.uTop.value.set(t.top); U.uMid.value.set(t.mid); U.uHor.value.set(t.hor); U.uSun.value.set(t.sun); U.uCloud.value.set(t.cloud); U.uNight.value = t.night; U.uCloudAmt.value = t.cloudAmt;
      U.uDir.value.set(Math.sin(t.az) * Math.cos(t.el), Math.sin(t.el), Math.cos(t.az) * Math.cos(t.el));
      const old = rt; rt = pm.fromScene(es, 0.015); scene.environment = rt.texture; old?.dispose(); env.onChange.forEach((f) => f(t));
    },
    update(dt, focus) {
      U.uTime.value += dt; const t = env.T, k = FX.sky.value;
      sun.color.copy(FLAT.sun).lerp(T0.set(t.sun), k); sun.intensity = FLAT.sunI + (t.sunI - FLAT.sunI) * k; hemi.color.copy(FLAT.hemi).lerp(T0.set(t.hemi), k); hemi.groundColor.copy(FLAT.ground).lerp(T0.set(t.ground), k); hemi.intensity = FLAT.hemiI + (t.hemiI - FLAT.hemiI) * k;
      scene.environmentIntensity = t.envI * k; scene.fog.color.copy(FLAT.bg).lerp(T0.set(t.fog), k); scene.fog.near = 0.0008 + (t.dens - 0.0008) * k; scene.fog.far = ((t.az + 6.2832) % 6.2832) + 10 * Math.round(t.glow * k); sun.shadow.intensity = FX.shadow.value * 0.97;
      // 影のちらつき防止にテクセル単位で追従
      const g = 2 * R / sun.shadow.mapSize.x * 6, r = (a) => Math.round(a / g) * g; sun.target.position.set(r(focus.x), r(focus.y), r(focus.z)); sun.position.copy(U.uDir.value).multiplyScalar(260).add(sun.target.position);
    },
  };
  return env;
}
