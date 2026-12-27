// 雪・岩・樹氷・氷のマテリアル。MeshStandardMaterial に差し込み、12技術のスイッチを反映する。
import * as THREE from 'three';
import { FX } from './effects.js';
import { NOISE } from './env.js';
import { fbm } from './util.js';

/** ノイズから継ぎ目のない法線マップを焼く（RG=傾き） */
let nmap; export function normalTexture() {
  if (nmap) return nmap; const n = 256, h = new Float32Array(n * n), d = new Uint8Array(n * n * 4), f = (x, y, s) => { const u = x / n, v = y / n, a = (p, q) => fbm(p * s, q * s, 5); return a(u, v) * (1 - u) * (1 - v) + a(u - 1, v) * u * (1 - v) + a(u, v - 1) * (1 - u) * v + a(u - 1, v - 1) * u * v; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = f(x, y, 9) * 1.2 + Math.abs(f(x, y, 21)) * 0.45;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const g = (a, b) => h[((y + b + n) % n) * n + ((x + a + n) % n)], i = (y * n + x) * 4; d[i] = Math.max(0, Math.min(255, 128 + (g(1, 0) - g(-1, 0)) * 620)); d[i + 1] = Math.max(0, Math.min(255, 128 + (g(0, 1) - g(0, -1)) * 620)); d[i + 2] = Math.max(0, Math.min(255, 128 + g(0, 0) * 150)); d[i + 3] = 255; }
  nmap = new THREE.DataTexture(d, n, n); nmap.wrapS = nmap.wrapT = THREE.RepeatWrapping; nmap.minFilter = THREE.LinearMipmapLinearFilter; nmap.magFilter = THREE.LinearFilter; nmap.generateMipmaps = true; nmap.anisotropy = 8; nmap.needsUpdate = true; return nmap;
}
const uni = (env) => ({ fxNoise: FX.noise, fxNormal: FX.normal, fxRough: FX.rough, fxSss: FX.sss, fxRefl: FX.reflect, uNm: { value: normalTexture() }, uDir: env.U.uDir, uSunC: env.U.uSun, uTime: env.U.uTime, uNight: env.U.uNight });
const HEAD = `uniform float fxNoise, fxNormal, fxRough, fxSss, fxRefl, uTime, uNight; uniform sampler2D uNm; uniform vec3 uDir, uSunC; varying vec3 vWp; varying vec3 vWn; ${NOISE}
 float snowA, wetA; vec2 bumpA;`;
export function patch(m, env, { vHead = '', vMain = '', color = '', rough = '', normal = '', light = '', extra = {}, instanced = false } = {}) {
  const key = [vHead, vMain, color, rough, normal, light, instanced].join('§');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni(env), extra);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; varying vec3 vWn; uniform float uTime, fxNoise; ${vHead}`)
      .replace('#include <project_vertex>', `${vMain}
        { vec4 wq = vec4(transformed, 1.); vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq; wn = mat3(instanceMatrix) * wn;
        #endif
        vWp = (modelMatrix * wq).xyz; vWn = normalize(mat3(modelMatrix) * wn); }
        #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}\n${m.userData.head || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n snowA = 1.; wetA = 0.; bumpA = vec2(0.);\n{ ${color} }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness; { ${rough} }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${normal} }`)
      .replace('#include <opaque_fragment>', `{ ${light} }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => key; return m;
}
const BUMP = `vec2 t1 = texture2D(uNm, vWp.xz * .031).rg - .5, t2 = texture2D(uNm, vWp.zx * .17 + .3).rg - .5, t3 = texture2D(uNm, vWp.xz * .71).rg - .5; float fd = exp(-length(vViewPosition) * .012);
 vec2 g = t1 * .9 * snowA + (t2 * .75 + t3 * .55 * fd) * (1. - wetA * .8) + bumpA;
 normal = normalize(normal - (viewMatrix * vec4(g.x, 0., g.y, 0.)).xyz * fxNormal);`;
// 雪の透過: 回り込む拡散光（青み）と、逆光で縁が暖かく透ける成分。きらめきは roughness 側で足す
const SSS = `vec3 L = (viewMatrix * vec4(uDir, 0.)).xyz, Vv = normalize(vViewPosition); float nl = dot(normal, L), wrap = max((nl + .55) / 1.55, 0.) - max(nl, 0.);
 float back = pow(max(dot(-Vv, L), 0.), 2.5) * (.25 + .75 * pow(1. - max(dot(normal, Vv), 0.), 2.)); float lum = mix(1., .16, uNight);
 outgoingLight += snowA * fxSss * lum * (vec3(.36, .55, .95) * wrap * .34 + uSunC * (back * .95 + wrap * .2)) * diffuseColor.rgb;
 vec2 gc = floor(vWp.xz * 26.); float gl = smoothstep(.992, .998, fract(h21(gc) + dot(Vv, vec3(3., 5., 7.)) * (1.5 + 3. * h21(gc + 91.)))) * smoothstep(.5, .15, length(fract(vWp.xz * 26.) - .5)) * 1.6 * exp(-length(vViewPosition) * .05);
 outgoingLight += snowA * fxRough * fxNoise * gl * uSunC * 1.6 * lum * max(nl + .15, 0.);`;
const SNOWCOL = `float a = fb(vWp.xz * .045), b = fb(vWp.xz * .5 + 3.), f = vn(vWp.xz * 6.5); vec3 s = mix(vec3(.74, .81, .92), vec3(.965, .965, .97), smoothstep(.18, .72, a * .6 + b * .5)); s *= .93 + .07 * f + .05 * b;`;

export function snowMaterials(env) {
  // 斜面: 急な所は岩肌が出る
  const ground = patch(new THREE.MeshStandardMaterial({ color: '#e9edf0', roughness: 1 }), env, {
    color: `${SNOWCOL} float st = 1. - vWn.y, rk = smoothstep(.27, .42, st + (fb(vWp.xz * .09) - .45) * .28 + (vn(vec2(vWp.x + vWp.z, vWp.y * 2.2) * .4) - .5) * .12);
      vec3 rc = mix(vec3(.085, .088, .1), vec3(.235, .222, .22), fb(vec2(vWp.x + vWp.z * .6, vWp.y * 1.6) * .22) * .55 + fb(vec2(vWp.x - vWp.z * .5, vWp.y * 3.1 + vWp.x * .3) * .035) * .7 - .08); rc = mix(rc, vec3(.33, .315, .31), smoothstep(.56, .7, fb(vec2((vWp.x + vWp.z) * .018, vWp.y * .11 + vWp.x * .01))) * .6); rk *= 1. - .75 * smoothstep(.56, .66, fb(vec2(vWp.x * .02 + 3., vWp.z * .02 + vWp.y * .07))); rk *= fxNoise; snowA = 1. - rk; diffuseColor.rgb = mix(diffuseColor.rgb, mix(s, rc, rk), fxNoise);`,
    rough: 'roughnessFactor = mix(1., mix(.72, .84 - .14 * vn(vWp.xz * .8), snowA), fxRough);', normal: `${BUMP}
 { vec2 r1 = texture2D(uNm, vec2(vWp.x + vWp.z, vWp.y * 1.3) * .0065).rg - .5, r2 = texture2D(uNm, vec2(vWp.x - vWp.z, vWp.y * 1.7) * .023 + .4).rg - .5; vec2 r = (r1 * 1.7 + r2 * 1.1) * (1. - snowA * .72); normal = normalize(normal - (viewMatrix * vec4(r.x, r.y * .8, r.x * .4 - r.y, 0.)).xyz * fxNormal); }`, light: SSS });
  // 道: 轍・圧雪・泥・氷
  const road = new THREE.MeshStandardMaterial({ color: '#e4e8ec', roughness: 1 }); road.userData.head = 'varying vec4 vR; float rutH(float d, float s, float w){ float m = (vn(vec2(s * .035, w)) - .5) * 1.7; float a = exp(-pow((abs(d - m) - .82) * 3.1, 2.)), q = (vn(vec2(s * .027, w + 9.)) - .5) * 2.4, b = exp(-pow((abs(d - q + 2.) - .82) * 3.6, 2.)) * .6, c = exp(-pow((abs(d - q - 2.2) - .82) * 3.6, 2.)) * .55; return clamp(a + b + c, 0., 1.); }';
  patch(road, env, { vHead: 'attribute vec4 rd; varying vec4 vR;', vMain: 'vR = rd;',
    color: `float d = vR.x, sl = vR.y, hw = vR.z, ad = abs(d); ${SNOWCOL} float r = rutH(d, sl, 1.), n = fb(vWp.xz * .32 + 11.), n2 = vn(vWp.xz * 3.1);
      float pack = smoothstep(hw + .1, hw - 1.7, ad + n * .9); vec3 k = mix(s, vec3(.69, .725, .78) * (.88 + .2 * n2), pack * .72);
      float dirt = r * smoothstep(.28, .62, n + n2 * .18); k = mix(k, vec3(.41, .385, .37) * (.75 + .5 * n2), dirt * .66); k *= 1. - r * .22;
      float ice = r * smoothstep(.45, .6, fb(vec2(sl * .045, d * .22) + 31.)); wetA = ice; k = mix(k, vec3(.27, .33, .4), ice * .62); snowA = 1. - max(dirt * .7, ice);
      k *= .9 + .1 * h21(floor(vWp.xz * 22.)); diffuseColor.rgb = mix(diffuseColor.rgb, k, fxNoise);
      float e = .05, dr = (rutH(d + e, sl, 1.) - rutH(d - e, sl, 1.)) / (2. * e); vec3 lt = normalize(cross(vec3(0., 1., 0.), vec3(dFdx(vWp.x), 0., dFdx(vWp.z)))); vec2 gd = vec2(dFdx(d), dFdy(d)); vec2 px = vec2(dFdx(vWp.x), dFdy(vWp.x)), pz = vec2(dFdx(vWp.z), dFdy(vWp.z)); float dt = px.x * pz.y - px.y * pz.x; vec2 lat = abs(dt) > 1e-9 ? vec2(gd.x * pz.y - gd.y * pz.x, px.x * gd.y - px.y * gd.x) / dt : vec2(0.);
      bumpA = -lat * dr * .17 * exp(-length(vViewPosition) * .008) + lat * sin(sl * 5.2 + n * 9.) * .03 * pack; diffuseColor.rgb *= 1. - .0 * lt.x;`,
    rough: 'float r = rutH(vR.x, vR.y, 1.); roughnessFactor = mix(1., mix(mix(.86, .5, r), .13, wetA), fxRough);', normal: BUMP, light: SSS });
  const rock = patch(new THREE.MeshStandardMaterial({ color: '#7d7a78', roughness: 1 }), env, {
    color: `float n = fb(vWp.xz * .9 + vWp.y), m = vn(vec2(vWp.x - vWp.z, vWp.y * 3.) * 1.7); vec3 rc = mix(vec3(.12, .115, .12), vec3(.36, .33, .31), n * .9 + m * .3); float sn = smoothstep(.38, .62, vWn.y + (n - .45) * .5); snowA = sn * fxNoise; diffuseColor.rgb = mix(diffuseColor.rgb, mix(rc, vec3(.9, .93, .97), sn), fxNoise);`,
    rough: 'roughnessFactor = mix(1., mix(.55, .85, snowA), fxRough);', normal: `vec2 g = texture2D(uNm, vec2(vWp.x + vWp.y * .7, vWp.z - vWp.y) * .33).rg - .5; normal = normalize(normal + (viewMatrix * vec4(g.x, g.x * g.y, g.y, 0.)).xyz * 1.1 * fxNormal);`, light: SSS });
  // 針葉樹: 属性 snow が雪の乗りやすさ
  const tree = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), env, {
    vHead: 'attribute float snow; varying float vSn;', vMain: `vSn = snow;
      #ifdef USE_INSTANCING
      { vec3 o = instanceMatrix[3].xyz; float b = max(position.y - 1.5, 0.); transformed.x += sin(uTime * 1.2 + o.x * .13 + o.z * .09) * b * .006; transformed.z += cos(uTime * .9 + o.z * .12) * b * .005; }
      #endif`,
    color: `vec2 tp = vec2(vWp.x + vWp.z * .37, vWp.z - vWp.x * .37); float n = vn(tp * 2.6 + vWp.y * 1.9) * .4 + vn(tp * 8.3 - vWp.y * 3.3) * .35 + vn(tp * 15. + vWp.y * 5.) * .25, q = vn(vWp.xz * .11 + 40.); float sn = smoothstep(.36, .74, vSn * (.72 + q * .5) + (n - .5) * 1.05) * step(.001, vSn); snowA = sn * fxNoise * .8; diffuseColor.rgb *= mix(1., .72 + .5 * n, fxNoise); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .96), sn * fxNoise);`,
    rough: 'roughnessFactor = mix(1., .82, fxRough);', light: `vec3 L = (viewMatrix * vec4(uDir, 0.)).xyz, Vv = normalize(vViewPosition); float bk = pow(max(dot(-Vv, L), 0.), 4.); outgoingLight += fxSss * bk * uSunC * (diffuseColor.rgb * .9) * mix(1., .1, uNight);` }); tree.userData.head = 'varying float vSn;';
  // 湖の氷: 平面反射 + 雪の吹きだまり + ひび
  const refl = { value: null }, reflM = { value: new THREE.Matrix4() }, reflOn = { value: 0 };
  const ice = new THREE.MeshStandardMaterial({ color: '#b9ccd6', roughness: 1 }); ice.userData.head = 'uniform sampler2D uRefl; uniform mat4 uReflM; uniform float uReflOn; float crack(vec2 p){ float a = abs(vn(p) - .5), b = abs(vn(p * 2.3 + 8.) - .5); return smoothstep(.022, .0, a) + smoothstep(.016, .0, b) * .6; }';
  patch(ice, env, { extra: { uRefl: refl, uReflM: reflM, uReflOn: reflOn },
    color: `float n = fb(vWp.xz * .035 + 4.), m = fb(vWp.xz * .3); float sn = smoothstep(.5, .66, n + (m - .45) * .5); snowA = mix(1., sn, fxNoise); wetA = 1. - sn; vec3 k = mix(vec3(.055, .115, .15), vec3(.14, .25, .3), m) + crack(vWp.xz * .11 + n * 2.) * vec3(.3, .4, .45) * .6; diffuseColor.rgb = mix(diffuseColor.rgb, mix(k, vec3(.84, .88, .94), sn), fxNoise);`,
    rough: 'roughnessFactor = mix(1., mix(.12, .85, snowA), fxRough);', normal: BUMP.replace('t1 * .9 * snowA', 't1 * (.05 + .8 * snowA)').replace('(1. - wetA * .8)', '(1. - wetA * .93)'),
    light: `${SSS} { vec4 c = uReflM * vec4(vWp, 1.); vec2 u = c.xy / c.w; vec2 w = (texture2D(uNm, vWp.xz * .09).rg - .5) * .035 + (texture2D(uNm, vWp.zx * .5).rg - .5) * .012; u += w; vec3 q = vec3(0.); float bl = .0016 + .004 * m0; for (int i = 0; i < 5; i++) { float fi = float(i) - 2.; q += texture2D(uRefl, u + vec2(fi * bl * .5, fi * bl * 1.6)).rgb; } q *= .2;
      float fr = .16 + .84 * pow(1. - max(dot(normalize(vViewPosition), normal), 0.), 2.6); outgoingLight = mix(outgoingLight, q, clamp(fr * 1.15, 0., .93) * (1. - snowA * .94) * fxRefl * uReflOn); }`.replace('m0', 'vn(vWp.xz * .4)') });
  return { ground, road, rock, tree, ice, refl, reflM, reflOn };
}
