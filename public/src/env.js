// 空・光・霧・海。時間帯プリセットをまとめて切り替える。
import * as THREE from 'three';
import { SIZE } from './terrain.js';

const c = (h) => new THREE.Color(h);
export const TIMES = {
  asa: { label: '朝', az: 0.7, el: 0.62, top: '#2f7fd0', mid: '#8fc6ea', hor: '#dcebee', sun: '#fff1d6', sunI: 3.1, hemiS: '#bfe0ff', hemiG: '#7f8f5c', hemiI: 1.35, fog: '#c3dbe6', dens: 0.00062, glow: 3, seaD: '#0f5f86', seaS: '#4fc0b8', cloud: '#ffffff', cloudAmt: 0.55, exp: 1.0, night: 0, bloom: 0.12 },
  yunagi: { label: '夕凪', az: 0.28, el: 0.17, top: '#3c5fa8', mid: '#f0a487', hor: '#ffd9a0', sun: '#ffb56b', sunI: 3.6, hemiS: '#a9b6e6', hemiG: '#a07a5c', hemiI: 1.25, fog: '#e2b3a0', dens: 0.00078, glow: 9, seaD: '#22567f', seaS: '#5fa9a4', cloud: '#ffb193', cloudAmt: 0.75, exp: 1.02, night: 0.12, bloom: 0.26 },
  yoru: { label: '夜', az: 0.45, el: 0.55, top: '#070d26', mid: '#142a55', hor: '#34548a', sun: '#a9c4ff', sunI: 0.75, hemiS: '#5470b0', hemiG: '#27304a', hemiI: 0.75, fog: '#1b2f55', dens: 0.00095, glow: 1, seaD: '#0a2242', seaS: '#1c5a70', cloud: '#2c4478', cloudAmt: 0.45, exp: 1.12, night: 1, bloom: 0.55 },
};

// 太陽方向でにじむ霧。three の Fog の near/far を「濃度」「方位＋にじみ量」として使う。
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
 varying vec3 vFogV;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
 vFogV = mvPosition.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying vec3 vFogV; uniform float fogNear; uniform float fogFar;
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 { float fd = length(vFogV); float fg = floor(fogFar / 10.0), fa = fogFar - fg * 10.0;
   vec3 fs = (viewMatrix * vec4(normalize(vec3(sin(fa), 0.12, cos(fa))), 0.0)).xyz;
   float g = pow(max(dot(vFogV / max(fd, .001), fs), 0.0), 5.0) * fg * 0.1;
   vec3 fc = mix(fogColor, vec3(1.25, .74, .38), g * .62);
   float ff = 1.0 - exp(-pow(fd * fogNear, 1.25)); gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, clamp(ff, 0.0, 1.0)); }
#endif`;

export const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
 return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.1)*.25 + vn(p*4.1+3.7)*.125 + vn(p*8.3)*.0625; }`;
const SKY = `uniform vec3 uTop, uMid, uHor, uSun, uCloud; uniform vec3 uDir; uniform float uNight, uCloudAmt, uTime;
${NOISE}
vec3 skyBase(vec3 d){ float h = max(d.y, 0.0); vec3 k = mix(uHor, uMid, smoothstep(0.0, 0.16, h)); k = mix(k, uTop, smoothstep(0.08, 0.62, h));
 float s = max(dot(d, uDir), 0.0); return k + uSun * (pow(s, 6.0) * .16 + pow(s, 60.0) * .3) * (1.0 - uNight * .8); }`;

export function createEnv(scene, renderer, world) {
  const U = { uTop: { value: c('#fff') }, uMid: { value: c('#fff') }, uHor: { value: c('#fff') }, uSun: { value: c('#fff') }, uCloud: { value: c('#fff') }, uDir: { value: new THREE.Vector3() },
    uNight: { value: 0 }, uCloudAmt: { value: 0.5 }, uTime: { value: 0 }, uSeaD: { value: c('#fff') }, uSeaS: { value: c('#fff') } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${SKY}
    void main(){ vec3 d = normalize(vD); vec3 k = skyBase(d); float s = dot(d, uDir);
      if (d.y > 0.0) {
        vec2 q = d.xz / (d.y + .13); float w = uTime * .004;
        float n = fb(q * vec2(.9, 1.7) + w) + .5 * fb(q * vec2(2.4, 5.0) - w * 1.5 + 9.);
        float m = smoothstep(1.02 - uCloudAmt * .55, 1.18 - uCloudAmt * .3, n + .12) * smoothstep(0.015, .16, d.y);
        vec3 cl = mix(uCloud, uSun, clamp(pow(max(s, 0.), 4.) * .9, 0., 1.)) * (.82 + .35 * vn(q * 3.));
        k = mix(k, cl, m * .82);
        vec2 g = floor(vec2(atan(d.x, d.z) * 170., d.y * 210.)); float st = step(.9965, h21(g)) * uNight * (1. - m) * smoothstep(.05, .3, d.y);
        k += st * (.6 + .6 * sin(uTime * 2. + h21(g + 3.) * 40.));
      }
      float disc = smoothstep(.99935, .9996, s); k = mix(k, uSun * mix(5.0, 1.6, uNight), disc * step(0., d.y));
      gl_FragColor = vec4(k, 1.); }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = 10; scene.add(sky); // 不透明物の後に描いて塗りを節約

  const { H, V } = world.terrain, enc = new Uint8Array(V * V);
  for (let i = 0; i < H.length; i++) enc[i] = Math.max(0, Math.min(255, (H[i] + 12) / 18 * 255));
  const depth = new THREE.DataTexture(enc, V, V, THREE.RedFormat); depth.minFilter = depth.magFilter = THREE.LinearFilter; depth.unpackAlignment = 1; depth.needsUpdate = true;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6400, 6400, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    fog: true, uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), U, { uH: { value: depth } }),
    vertexShader: `varying vec3 vW; #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; #include <fog_vertex> }`.replace(/; #include/g, ';\n#include').replace('<fog_vertex> }', '<fog_vertex>\n}'),
    fragmentShader: `varying vec3 vW; uniform sampler2D uH; uniform vec3 uSeaD, uSeaS;
      #include <fog_pars_fragment>
      ${SKY}
      vec2 gr(vec2 p, float t){ float e = .12; float a = fb(p + t), b = fb(p + vec2(e, 0) + t), d = fb(p + vec2(0, e) + t); return vec2(a - b, a - d) / e; }
      void main(){
        vec3 v = normalize(vW - cameraPosition); float dist = length(vW - cameraPosition), far = exp(-dist * .0022);
        vec2 n2 = gr(vW.xz * .11, uTime * .11) * .22 + gr(vW.zx * .45, -uTime * .3) * .11 * far; n2 *= .28 + .72 * far;
        vec3 n = normalize(vec3(n2.x, 1., n2.y)); vec3 r = reflect(v, n); r.y = abs(r.y) + .01;
        float fr = .03 + .97 * pow(1. - max(dot(-v, n), 0.), 4.2);
        vec2 uv = (vW.xz + ${(SIZE / 2).toFixed(1)}) / ${SIZE.toFixed(1)}; float h = -12.;
        if (uv.x > .001 && uv.x < .999 && uv.y > .001 && uv.y < .999) h = texture2D(uH, uv).r * 18. - 12.;
        float sh = smoothstep(-7., -.2, h);
        vec3 k = mix(uSeaD, uSeaS, sh * .85) * (1. - uNight * .35);
        k = mix(k, skyBase(normalize(r)), fr * .88);
        float g = pow(max(dot(normalize(r), uDir), 0.), 420.) * 7. + pow(max(dot(normalize(r), uDir), 0.), 40.) * .5; k += uSun * g * mix(1., .35, uNight);
        float wv = sin((h * 2.6 + uTime * .9) + fb(vW.xz * .16) * 5.); float fo = smoothstep(.55, .98, wv) * smoothstep(-2.4, -.3, h) + smoothstep(-.55, -.05, h);
        k = mix(k, vec3(1.) * mix(.95, .3, uNight), clamp(fo * (.45 + .7 * vn(vW.xz * 2.4 + uTime * .3)), 0., .85));
        gl_FragColor = vec4(k, 1.);
        #include <fog_fragment>
      }`,
  }));
  sea.position.y = 0; scene.add(sea);

  const sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -75; sc.right = sc.top = 75; sc.near = 1; sc.far = 420; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35; sun.shadow.intensity = 0.86;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#fff', '#888', 1); scene.add(hemi);
  scene.fog = new THREE.Fog('#fff', 0.001, 0);

  // 車体の映り込み用に空だけの環境マップを焼く
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: U,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vD; ${SKY} void main(){ vec3 d = normalize(vD); vec3 k = skyBase(vec3(d.x, abs(d.y), d.z)); float n = fb(vec2(atan(d.x, d.z) * 4., 1.)); float ridge = .05 + n * .2;
      k = mix(k, uMid * vec3(.17,.2,.18), smoothstep(ridge, ridge - .05, d.y)); k *= d.y < -.02 ? .55 : 1.; k += uSun * pow(max(dot(d, uDir), 0.), 200.) * 6.; gl_FragColor = vec4(k, 1.); }` }));
  envScene.add(envSky); let rt = null;
  const env = {
    U, sun, hemi, sea, sky, time: 'yunagi', night: 0, onChange: [],
    set(name) {
      const t = TIMES[name] || TIMES.yunagi; env.time = TIMES[name] ? name : 'yunagi'; env.T = t; env.night = t.night;
      U.uTop.value.set(t.top); U.uMid.value.set(t.mid); U.uHor.value.set(t.hor); U.uSun.value.set(t.sun); U.uCloud.value.set(t.cloud); U.uSeaD.value.set(t.seaD); U.uSeaS.value.set(t.seaS);
      U.uNight.value = t.night >= 1 ? 1 : 0; U.uCloudAmt.value = t.cloudAmt;
      U.uDir.value.set(Math.sin(t.az) * Math.cos(t.el), Math.sin(t.el), Math.cos(t.az) * Math.cos(t.el));
      sun.color.set(t.sun); sun.intensity = t.sunI; hemi.color.set(t.hemiS); hemi.groundColor.set(t.hemiG); hemi.intensity = t.hemiI;
      scene.fog.color.set(t.fog); scene.fog.near = t.dens; scene.fog.far = t.az + 10 * t.glow; renderer.toneMappingExposure = t.exp;
      const old = rt; rt = pm.fromScene(envScene, 0.02); scene.environment = rt.texture; scene.environmentIntensity = t.night >= 1 ? 0.7 : 0.55; old?.dispose();
      env.onChange.forEach((f) => f(t));
    },
    update(dt, focus) {
      U.uTime.value += dt;
      // 影のちらつき防止にテクセル単位で追従
      const g = 150 / sun.shadow.mapSize.x * 4, x = Math.round(focus.x / g) * g, y = Math.round(focus.y / g) * g, z = Math.round(focus.z / g) * g;
      sun.target.position.set(x, y, z); sun.position.copy(U.uDir.value).multiplyScalar(210).add(sun.target.position);
      sea.position.x = Math.round(focus.x / 50) * 50; sea.position.z = Math.round(focus.z / 50) * 50;
    },
  };
  return env;
}
