import * as THREE from 'three';
import { Sound } from './audio.js';
import { CarModel } from './carmodel.js';
import { EFFECTS, FX, PRESETS, countOn, setEffects, snapEffects, tickEffects, want } from './effects.js';
import { TIMES, createEnv } from './env.js';
import { Effects } from './fx.js';
import { Input } from './input.js';
import { Net, cleanName, cleanRoom } from './net.js';
import { Post } from './post.js';
import { buildScenery } from './scenery.js';
import { clamp, damp, fmtTime, lerp, smooth } from './util.js';
import { Autopilot, CARS, DT, Vehicle } from './vehicle.js';
import { buildWorld } from './world.js';

const $ = (id) => document.getElementById(id), body = document.body, qs = new URLSearchParams(location.search);
const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('setsurei.' + k)); return v ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('setsurei.' + k, JSON.stringify(v)); } catch { /* 保存できない環境でも遊べる */ } } };
const touch = matchMedia('(pointer:coarse)').matches; if (touch) body.classList.add('touch');
const cfg = Object.assign({ car: 0, color: 0, time: 'dusk', q: touch ? 'medium' : 'high', auto: true, unit: 'mph', name: '', room: '', fx: 0.8, music: 0.3 }, store.get('cfg', {}));
if (PRESETS[qs.get('q')]) { cfg.q = qs.get('q'); cfg.auto = false; } if (TIMES[qs.get('time')]) cfg.time = qs.get('time');
cfg.car = clamp(cfg.car | 0, 0, CARS.length - 1); const save = () => store.set('cfg', cfg);

// ---------- 起動 ----------
const course = $('course'), courseLen = course.getTotalLength(); let ran = 0;
const drawLoad = (p) => { $('lrev').setAttribute('stroke-dasharray', `${p} 2`); const a = course.getPointAtLength(p * courseLen), b = course.getPointAtLength(Math.min(courseLen, p * courseLen + 3)), c = course.getPointAtLength(Math.max(0, p * courseLen - 3)); $('lcar').setAttribute('transform', `translate(${a.x} ${a.y}) rotate(${Math.atan2(b.y - c.y, b.x - c.x) * 57.296 + 90}) scale(1.25)`); }; drawLoad(0.004);
const progress = async (p, text) => { if (text) $('lt').textContent = text; const from = ran, t0 = performance.now(), T = 120 + (p - from) * 900; for (let k = 0; k < 1;) { await new Promise((r) => { const id = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(id); r(); }); }); k = Math.min(1, (performance.now() - t0) / T); drawLoad(lerp(from, p, 1 - (1 - k) ** 2)); } ran = p; };
const canvas = $('c'); let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); } catch (e) { $('lt').textContent = 'WebGL 2 を使えないため起動できません。ブラウザのハードウェアアクセラレーションを有効にしてください。'; throw e; }
renderer.setClearColor('#b9c6cf', 1); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
await progress(0.08, '山をつくっています');
const world = buildWorld(), { track, terrain } = world, scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.25, 5200);
const env = createEnv(scene, renderer), scenery = await buildScenery(scene, world, env, progress), fx = new Effects(scene, env), post = new Post(renderer, env), sound = new Sound(), input = new Input($, touch); sound.vol = { fx: cfg.fx, music: cfg.music };
const spot = new THREE.SpotLight('#ffe9c4', 0, 130, 0.5, 0.6, 1.1); scene.add(spot, spot.target);
const L = track.length, L2 = L / 2, wrap = (d) => (d > L2 ? d - L : d < -L2 ? d + L : d);

// ---------- 状態 ----------
const G = { mode: 'title', paused: false, t: 0, cam: 0, race: null, demo: null, lapStart: 0, prog: 0, lapValid: false, best: store.get('best', {}), score: { chain: 0, time: 0, mult: 1, idle: 9 }, hit: 0, shake: 0, r: 0, hints: 0 };
let me = null, bots = []; const uid = Math.random().toString(36).slice(2, 12), remotes = new Map(), emote = [0, 0];
class Racer { // 自車とCPU車に共通の「物理＋見た目」
  constructor(spec, color, mine, no) { this.v = new Vehicle(spec, world); this.m = new CarModel(spec, color, { mine, no }); this.spec = spec; this.color = color; this.key = Math.random().toString(36).slice(2); this.rest = 0.075 / spec.spring; this.prog = 0; this.ls = 0; this.roll = 0; this.pitch = 0; this.lv = [0, 0, 0]; scene.add(this.m.group); }
  start(s, off) { this.v.placeOnTrack(s, off); this.ls = this.v.s; this.prog = wrap(this.v.s); this.v.boost = 0.4; for (let i = 0; i < 30; i++) this.v.step(); }
  step() { this.v.step(); if (this.v.road >= 0) { this.prog += wrap(this.v.s - this.ls); this.ls = this.v.s; } }
  draw(a, dt) {
    const { v, m } = this, p = v.prev, g = m.group; qa.fromArray(p.q); qb.fromArray(v.q); g.quaternion.slerpQuaternions(qa, qb, a); up.set(0, 1, 0).applyQuaternion(g.quaternion); g.position.set(lerp(p.p[0], v.p[0], a), lerp(p.p[1], v.p[1], a), lerp(p.p[2], v.p[2], a)).addScaledVector(up, -this.spec.h);
    if (dt > 0) { const ax = (v.v[0] - this.lv[0]) / dt, az = (v.v[2] - this.lv[2]) / dt, lat = ax * v.X[0] + az * v.X[2], lon = ax * v.Z[0] + az * v.Z[2]; this.roll = damp(this.roll, clamp(lat * 0.0042, -0.06, 0.06), 7, dt); this.pitch = damp(this.pitch, clamp(-lon * 0.0035, -0.045, 0.045), 7, dt); this.lv = [...v.v]; } m.body.rotation.set(this.pitch, 0, this.roll);
    v.wheels.forEach((w, i) => { const k = m.wheels[i]; k.position.y = this.spec.r + clamp(w.comp - this.rest, -0.14, 0.16); k.rotation.y = w.front ? v.steerAngle : 0; k.m.rotation.x = (i % 2 ? -1 : 1) * w.rot; }); m.ao.visible = v.air < 0.15; m.flame.visible = v.boosting; if (v.boosting) m.flame.scale.setScalar(0.7 + Math.random() * 0.6); m.lights(env.T.night, v.input.brake > 0.1 || v.reverse, env.time !== 'day');
  }
  fx(dt, detail) { const v = this.v, dx = v.Z[0], dz = v.Z[2]; v.wheels.forEach((w, i) => fx.wheelFx(this.key + i, w, v.v[0], v.v[2], dx, dz, v.speed, detail * dt * 60, !w.front, v.input.gas)); }
  dispose() { this.m.dispose(); }
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), up = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function makeMe() { const s = CARS[cfg.car], col = s.colors[cfg.color % s.colors.length]; me?.dispose(); me = new Racer(s, col, true, 26); me.ap = new Autopilot(me.v, { skill: 1.0 }); }
function clearBots() { bots.forEach((b) => b.dispose()); bots = []; }
const BOT = [[1, 3, 7], [0, 2, 14], [3, 4, 3]];
function makeBots() { clearBots(); BOT.forEach(([c, k, no], i) => { const spec = CARS[c], b = new Racer(spec, spec.colors[k], false, no); b.ap = new Autopilot(b.v, { skill: 0.9, lane: (i - 1) * 0.9 }); b.base = [0.84, 0.87, 0.9][i]; bots.push(b); }); }

// ---------- モード ----------
function resetScore() { Object.assign(G.score, { chain: 0, time: 0, mult: 1, idle: 9 }); }
// 1人のフリー走行だけは、雪壁・深雪・自動復帰の制限を外して山じゅうを走れるようにする
const felled = [], ZERO = new THREE.Vector3(), fallQ = new THREE.Quaternion(), fallM = new THREE.Matrix4(), fallAx = new THREE.Vector3();
const treeAt = (t, m) => { for (const x of t.ms) { x.setMatrixAt(t.i, m); x.instanceMatrix.needsUpdate = true; } };
function setRoam(on) { me.v.roam = on; terrain.height.bank = on ? 0.3 : 1; body.classList.toggle('roam', on); for (const f of felled) { f.c.down = false; treeAt(f.c.tree, f.c.tree.m); } felled.length = 0; }
function fell(e) { const t = e.c.tree, v = me.v, sd = (t.x - v.p[0]) * v.X[0] + (t.z - v.p[2]) * v.X[2] >= 0 ? 1 : -1; felled.push({ c: e.c, a: 0, w: 2 + v.speed * 0.08, ax: v.X[2] * sd, az: -v.X[0] * sd }); /* 進路の脇へ倒す */ sound.burst({ f: 420, t: 0.35, v: 0.5 }); G.shake = Math.min(0.6, G.shake + 0.14); for (let i = 0; i < 3; i++) fx.bank(t.x, t.y + 1 + i * 1.3 * t.s, t.z, v.v[0] * 0.5, v.v[2] * 0.5, 1); }
function treesFall(dt) { for (const f of felled) { if (f.a >= 1.5) continue; f.w += dt * 7; f.a = Math.min(1.5, f.a + f.w * dt); const t = f.c.tree; fallM.copy(t.m); fallM.setPosition(ZERO); fallM.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(fallQ.setFromAxisAngle(fallAx.set(f.ax, 0, f.az), f.a))); fallM.setPosition(t.x, t.y + 0.25 - f.a * 0.75 * t.s, t.z); treeAt(t, fallM); } }
{ // 地図
  const line = (l) => l.map((q, i) => `${i ? 'L' : 'M'}${q.x | 0} ${q.z | 0}`).join(''); $('map').innerHTML = `<ellipse class="ice" cx="20" cy="735" rx="420" ry="172"/><ellipse class="ice" cx="860" cy="-160" rx="215" ry="104"/><path class="trl" d="${terrain.trails.map(line).join('')}"/><path class="crs" d="${line(track.S.filter((_, i) => i % 12 === 0))}Z"/><path class="me" d="M0 150L-98 -108L0 -50L98 -108Z"/>`;
}
const mapMe = $('map').querySelector('.me');
function begin(mode) { sound.start(CARS[cfg.car].id); body.classList.remove('title', 'paused'); $('pause').hidden = true; $('menu').scrollTop = 0; G.mode = mode; G.paused = false; G.race = null; G.demo = null; G.t = 0; resetScore(); post.first = true; camInit = true; document.activeElement?.blur?.(); if (!touch && G.hints++ < 1 && mode !== 'demo') setTimeout(() => toast('WASD で運転　Space でドリフト　Shift でブースト　T で描画技術', 6), mode === 'race' ? 5200 : 900); }
function startRace(demo = false) {
  begin(demo ? 'demo' : 'race'); setRoam(false); makeBots(); me.start(L - 52, -1.9); bots.forEach((b, i) => { b.start(L - 38 + i * 13, i % 2 ? -2 : 2); }); [me, ...bots].forEach((r) => (r.prog = r.v.s > L2 ? r.v.s - L : r.v.s));
  G.race = { state: 'count', at: 0, len: demo ? 1.4 : 3.6, laps: 1, start: 0, pos: 4 }; if (demo) { G.demo = { i: -1, t: 0 }; setEffects([]); snapEffects(); caption('Three.js', '白い地面と、緑のコーン', 3); syncFx(); }
}
function startFree(room) { begin('free'); setRoam(room !== true); clearBots(); if (me.v.roam && !store.get('roam', 0)) { store.set('roam', 1); setTimeout(() => toast('雪壁は突き破れます。青い旗は山への道', 6), touch ? 900 : 7200); } me.start(L - 26 - (parseInt(uid, 36) % 5) * 7, parseInt(uid.slice(-3), 36) % 2 ? 2 : -2); G.prog = me.prog; G.lapValid = false; }
function toTitle() { setRoam(false); G.mode = 'title'; G.race = null; G.demo = null; body.classList.add('title'); body.classList.remove('paused'); $('pause').hidden = true; clearBots(); net.close(); $('fx').hidden = true; if (!sameAs(PRESETS[cfg.q].on)) { setEffects(PRESETS[cfg.q].on); syncFx(); } showTitleCar(); }
const sameAs = (l) => EFFECTS.every((e) => want[e.id] === l.includes(e.id));
function showTitleCar() { makeMe(); me.start(1545, 0.6); me.v.input = { steer: 0, gas: 0, brake: 1, hand: 1, boost: 0 }; post.first = true; }
function restart() { if (G.mode === 'race') startRace(); else if (G.mode === 'demo') startRace(true); else if (G.race) return; else startFree(); }
function respawn() { const v = me.v, s = v.road >= 0 ? v.s : nearestS(v.p); v.placeOnTrack(s, 0); me.ls = v.s; for (let i = 0; i < 20; i++) v.step(); v.boost = Math.max(v.boost, 0.25); resetScore(); post.first = true; camInit = true; G.safe = 2; }
function nearestS(p) { let b = 0, d = Infinity; for (const q of track.S) { const e = (q.x - p[0]) ** 2 + (q.z - p[2]) ** 2; if (e < d) { d = e; b = q.s; } } return b; }
function pause(on = !G.paused) { if (G.mode === 'title') return; G.paused = on; body.classList.toggle('paused', on); $('pause').hidden = !on; $('pRaceNet').hidden = !(net.peers.size > 0); $('pRe').hidden = !!net.t; $('pRoad').hidden = G.mode !== 'free'; if (!net.t) sound.pause(on); if (on) $('pGo').focus(); }

// ---------- 通信 ----------
class Ghost { // ネットワーク越しの車
  constructor(r) { this.r = r; this.key = 'n' + r.id; this.el = document.createElement('span'); $('labels').append(this.el); this.em = 0; this.last = [0, 0]; this.w = [0, 0, 0, 0].map((_, i) => ({ front: i < 2, on: true, surf: 0, slip: 0, cx: 0, cy: 0, cz: 0 })); this.hint = -1; this.set(r.state); }
  set(s) { const spec = CARS[s.c % CARS.length], k = s.k % spec.colors.length; if (this.spec !== spec || this.k !== k) { this.m?.dispose(); this.spec = spec; this.k = k; this.m = new CarModel(spec, spec.colors[k], { no: 1 + (parseInt(s.u, 36) || 0) % 98 }); scene.add(this.m.group); this.rot = 0; } if (this.name !== s.n) { this.name = s.n; this.el.textContent = s.n; } if (s.e[0] !== this.last[0]) { if (this.last[0] || s.e[0] > 1) { this.em = 2.4; this.emo = s.e[1]; } this.last = s.e; } if (s.f & 8 && !this.horn) sound.horn(s.c); this.horn = s.f & 8; }
  dispose() { this.m.dispose(); this.el.remove(); }
}
const net = new Net({
  onJoin: (r) => { const g = new Ghost(r); remotes.set(r.id, g); toast(`${g.name} が合流しました`); sound.chime(); }, onLeave: (r) => { const g = remotes.get(r.id); if (g) { toast(`${g.name} が離れました`); g.dispose(); remotes.delete(r.id); } },
  onState: (r, s) => { remotes.get(r.id)?.set(s); if (s.r?.i && s.r.i !== G.seenRace) { const at = r.toLocal(s.r.a); if (at > Date.now() - 1500 && G.mode === 'free') joinNetRace(s.r.i, at, s.r.l); } },
  onStatus: (s, n) => { const t = { on: 'つながりました', wait: 'つないでいます…', off: '', full: 'この部屋は満員です' }[s] ?? ''; $('nst').textContent = t; if (G.mode === 'free' && G.netWas !== s && (s === 'wait' ? G.netWas === 'on' : s === 'full')) toast(s === 'wait' ? '接続が切れました。つなぎ直しています' : t); G.netWas = s; void n; },
});
function joinNetRace(id, at, laps) {
  G.seenRace = id; const all = [uid, ...[...remotes.values()].map((g) => g.r.state.u)].sort(), k = all.indexOf(uid); me.start(L - 14 - k * 8, k % 2 ? 2 : -2); me.prog = me.v.s - L; G.race = { state: 'count', net: id, atMs: at, laps, start: 0, pos: k + 1, mine: false }; resetScore(); camInit = true; post.first = true; pause(false); sound.chime(1);
}
function proposeRace() { const id = uid.slice(0, 5) + Date.now().toString(36), at = Date.now() + 5200; joinNetRace(id, at, 1); G.sendRace = { i: id, a: at, l: 1 }; }
const r2 = (x, k = 1000) => Math.round(x * k) / k;
const netState = () => { const v = me.v, i = v.input, R = G.race; return { t: Date.now(), u: uid, n: cfg.name, c: cfg.car, k: cfg.color, p: v.p.map((x) => r2(x, 100)), q: v.q.map((x) => r2(x, 10000)), v: v.v.map((x) => r2(x, 100)), w: r2(v.w[1], 100), s: r2(clamp(v.steerAngle / 0.66, -1, 1), 100), f: (i.brake > 0.1 ? 1 : 0) | (v.boosting ? 2 : 0) | (input.horn ? 8 : 0) | (R?.state === 'done' ? 32 : 0), rp: r2(v.rpm, 100), sl: r2(Math.max(...v.wheels.map((w) => w.slip)), 100), d: 0, g: r2(me.prog, 10), e: emote, r: R?.net ? { i: R.net, a: G.sendRace?.i === R.net ? G.sendRace.a : R.atMs, l: R.laps, e: R.time || 0 } : null }; };

// ---------- HUD ----------
let toastT = 0, capT = 0; const toast = (t, s = 2.6) => { $('toast').textContent = t; $('toast').classList.add('on'); toastT = s; };
const caption = (a, b, s = 2.8) => { $('cap').children[0].textContent = a; $('cap').children[1].textContent = b; $('cap').classList.add('on'); capT = s; };
const count = (t) => { const e = $('count'); if (e.textContent !== t) e.textContent = t; e.classList.toggle('on', !!t); };
function standings() { const l = [{ me: true, g: me.prog, f: G.race?.time }, ...bots.map((b) => ({ g: b.prog, f: b.time }))]; for (const g of remotes.values()) if (!G.race?.net || g.r.state.r?.i === G.race.net) l.push({ g: g.r.state.g, f: g.r.state.r?.e || undefined }); return l.sort((a, b) => (a.f || b.f ? (a.f || 9e9) - (b.f || 9e9) : b.g - a.g)); }
function hud(dt) {
  const v = me.v, R = G.race, k = cfg.unit === 'mph' ? 2.23694 : 3.6; $('kmh').textContent = Math.round(v.speed * k); $('unit').textContent = cfg.unit; $('boost').style.transform = `scaleX(${v.boost.toFixed(3)})`;
  if (R) { const st = standings(), p = st.findIndex((x) => x.me) + 1; if (R.state === 'run' && p < R.pos && G.t > 1) { sound.chime(p === 1 ? 2 : 0); if (p === 1 && G.mode !== 'demo') toast('先頭に立ちました'); } R.pos = p; $('pos').className = ''; $('pos').textContent = 'P' + p; const len = L * R.laps, x = (g) => clamp((g + 60) / (len + 60), 0, 1); $('prog').style.transform = `scaleX(${x(me.prog).toFixed(4)})`; const h = st.map((q) => `<u class="${q.me ? 'me' : ''}" style="left:${(x(q.g) * 100).toFixed(1)}%"></u>`).join(''); if (h !== G.dots) $('dots').innerHTML = G.dots = h; $('lap').textContent = R.state === 'count' ? '' : fmtTime(R.time || (performance.now() - R.start)); }
  else { $('pos').className = 'jp'; $('pos').textContent = net.t ? `${remotes.size + 1}台` : 'フリー'; $('prog').style.transform = `scaleX(${(v.s / L).toFixed(4)})`; $('dots').innerHTML = G.dots = ''; if (v.roam) mapMe.setAttribute('transform', `translate(${v.p[0] | 0} ${v.p[2] | 0}) rotate(${(-Math.atan2(v.Z[0], v.Z[2]) * 57.3) | 0})`); const b = G.best[CARS[cfg.car].id]; $('lap').textContent = v.roam && (v.road < 0 || Math.abs(v.roadD) > v.roadHW + 8) ? `標高 ${Math.max(0, Math.round(v.p[1]))} m` : G.lapValid ? fmtTime(performance.now() - G.lapStart) + (b ? ` / ${fmtTime(b)}` : '') : b ? `ベスト ${fmtTime(b)}` : ''; }
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('on'); if (capT > 0 && (capT -= dt) <= 0) $('cap').classList.remove('on');
  const s = G.score, el = $('drift'); if (G.mode !== 'demo' && s.chain > 60 && s.idle < 1.1) { el.className = 'on'; el.children[0].textContent = Math.round(s.chain * s.mult).toLocaleString('ja-JP'); el.children[1].textContent = s.mult > 1 ? `ドリフト ×${s.mult}` : 'ドリフト'; } else if (el.className === 'on') el.className = '';
}

// ---------- 描画技術パネル ----------
function syncFx() { for (const e of EFFECTS) { const i = $('fx_' + e.id); if (i) i.checked = want[e.id]; } $('fxn').textContent = `${countOn()} / 12`; }
$('fxl').innerHTML = EFFECTS.map((e) => `<label for="fx_${e.id}"><input type="checkbox" id="fx_${e.id}"><span>${e.name}<small>${e.where}</small></span><kbd>${e.key}</kbd></label>`).join('');
function toggle(id, on = !want[id]) { want[id] = on; const e = EFFECTS.find((x) => x.id === id); syncFx(); if (G.mode !== 'title') caption(e.name, on ? e.sub : `${e.jp}：OFF`, 2); }
EFFECTS.forEach((e) => $('fx_' + e.id).addEventListener('change', (ev) => { toggle(e.id, ev.target.checked); ev.target.blur(); })); $('fxAll').onclick = () => { setEffects(EFFECTS.map((e) => e.id)); syncFx(); }; $('fxNone').onclick = () => { setEffects([]); syncFx(); }; $('fxX').onclick = () => { $('fx').hidden = true; };

// ---------- 画質 ----------
let P = PRESETS.high;
function setQuality(q, fxToo = true) { cfg.q = q; P = PRESETS[q]; if (fxToo) { setEffects(P.on); syncFx(); } post.msaa = P.msaa; if (env.sun.shadow.mapSize.x !== P.shadow) { env.sun.shadow.mapSize.set(P.shadow, P.shadow); env.sun.shadow.map?.depthTexture?.dispose(); env.sun.shadow.map?.dispose(); env.sun.shadow.map = null; } fx.setSnow(P.snow); resize(); cycle('sQ', ICON.q, '画質 ', PRESETS, q, (k) => { cfg.auto = false; setQuality(k); save(); }); }
function resize() { const s = $('stage'), w = Math.max(2, s.clientWidth), h = Math.max(2, s.clientHeight); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, P.px) * (G.scale || 1)); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); post.setSize(); post.first = true; }
new ResizeObserver(resize).observe($('stage'));
const ICON = { t: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="4"/><path d="M10 1v2M10 17v2M1 10h2M17 10h2M3.6 3.6L5 5M15 15l1.4 1.4M3.6 16.4L5 15M15 5l1.4-1.4"/></svg>', q: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15l5-8 4 5 2-3 5 6z"/></svg>' };
function cycle(id, icon, head, set, cur, f) { const ks = Object.keys(set), e = $(id); e.innerHTML = `${icon}<span>${head}${set[cur].label}</span>`; e.onclick = () => f(ks[(ks.indexOf(cur) + 1) % ks.length]); }
const setTime = (t) => { cfg.time = t; env.set(t); cycle('sTime', ICON.t, '', TIMES, t, (k) => { setTime(k); save(); }); };

// ---------- メニュー ----------
function garage() { const s = CARS[cfg.car]; $('cName').textContent = s.name; $('cKind').textContent = s.kind; $('cCol').innerHTML = s.colors.map((c, i) => `<button aria-label="色 ${i + 1}" aria-pressed="${i === cfg.color}"><i style="background:${c}"></i></button>`).join(''); [...$('cCol').children].forEach((b, i) => (b.onclick = () => { cfg.color = i; me.m.setColor(s.colors[i]); me.color = s.colors[i]; garage(); save(); })); }
const pick = (d) => { cfg.car = (cfg.car + d + CARS.length) % CARS.length; cfg.color = 0; garage(); showTitleCar(); save(); };
$('cPrev').onclick = () => pick(-1); $('cNext').onclick = () => pick(1); $('bRace').onclick = () => startRace(); $('bFree').onclick = startFree; $('bDemo').onclick = () => startRace(true); const netForm = (on) => { $('netp').hidden = !on; $('nav').hidden = on; $('nst').textContent = ''; }; $('bNet').onclick = () => { netForm(true); if (!touch) $('nm').focus(); }; $('bBack').onclick = () => { netForm(false); $('bNet').focus(); };
$('nm').value = cfg.name; $('rm').value = cleanRoom(location.hash.startsWith('#r-') ? location.hash.slice(3) : cfg.room); if (location.hash.startsWith('#r-')) netForm(true);
const roomIn = () => { cfg.name = cleanName($('nm').value); cfg.room = cleanRoom($('rm').value) || Math.random().toString(36).slice(2, 7); $('nm').value = cfg.name; $('rm').value = cfg.room; try { history.replaceState(null, '', '#r-' + cfg.room); } catch { /* 埋め込み先によっては不可 */ } save(); };
$('bJoin').onclick = async () => { roomIn(); startFree(true); toast('部屋につないでいます…'); const ok = await net.connect(cfg.room); if (!ok && G.mode === 'free' && !net.t) toast('通信できない環境です。ひとりで走れます', 5); else if (ok) toast(`部屋「${cfg.room}」に入りました。仲間が来たら${touch ? '一時停止画面から' : ' Enter で'}レース`, 5); };
$('bCopy').onclick = async () => { roomIn(); const inClaude = !!globalThis.claude?.use, t = inClaude ? `雪嶺ラリーで走ろう。合言葉は「${cfg.room}」` : location.href; try { await navigator.clipboard.writeText(t); $('nst').textContent = 'コピーしました'; } catch { $('nst').textContent = t; } };
$('pGo').onclick = () => pause(false); $('pRoad').onclick = () => { pause(false); respawn(); }; $('pRe').onclick = () => { pause(false); restart(); }; $('pTitle').onclick = () => { sound.pause(false); toTitle(); }; $('pFx').onclick = () => { pause(false); $('fx').hidden = false; }; $('pRaceNet').onclick = () => { pause(false); proposeRace(); }; $('bMenu').onclick = () => pause(true);
$('vFx').value = cfg.fx; $('vMu').value = cfg.music; for (const i of ['vFx', 'vMu']) $(i).oninput = () => { cfg.fx = +$('vFx').value; cfg.music = +$('vMu').value; sound.setVol(cfg.fx, cfg.music); save(); }; $('spd').onclick = () => { cfg.unit = cfg.unit === 'mph' ? 'km/h' : 'mph'; save(); };
input.on = (k) => {
  if (k === 'pause') return pause(); if (G.mode === 'title' || G.paused) return;
  if (G.mode === 'demo' && ['ArrowUp', 'KeyW', 'Enter', 'tap'].includes(k)) { if (G.race?.state === 'done') { setEffects(P.on); syncFx(); return startRace(); } if (G.demo) { G.demo = null; G.mode = 'race'; setEffects(P.on); syncFx(); toast('運転を代わりました'); } return; }
  if (k === 'KeyT') $('fx').hidden = !$('fx').hidden; else if (k === 'KeyC') { G.cam = (G.cam + 1) % 3; camInit = true; } else if (k === 'KeyH') body.classList.toggle('clean'); else if (k === 'KeyV') body.classList.toggle('tall'); else if (k === 'KeyM') { const m = sound.vol.fx + sound.vol.music > 0; m ? sound.setVol(0, 0) : sound.setVol(cfg.fx || 0.8, cfg.music); toast(m ? '消音' : '音を出します'); }
  else if (k === 'Enter' && net.peers.size && (!G.race || G.race.state === 'done')) proposeRace(); else if (k === 'Enter' && G.race?.state === 'done') restart(); else if (k === 'KeyG') { emote[0]++; emote[1] = (emote[1] + 1) % EMO.length; toast(EMO[emote[1]]); } else if (k === 'KeyF') sound.horn(cfg.car);
  const e = EFFECTS[['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'].indexOf(k)]; if (e) toggle(e.id);
};
canvas.addEventListener('pointerdown', () => { if (G.mode === 'demo') input.on('tap'); else if (touch && G.race?.state === 'done') input.on('Enter'); });
const EMO = ['お先に', 'ナイスラン', 'ごめん', 'もう一本']; document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode !== 'title' && !net.t) pause(true); });

// ---------- 走行 ----------
function drive(dt) {
  const v = me.v, i = v.input, R = G.race;
  if (G.mode === 'title') return; const locked = R?.state === 'count';
  if (G.demo || G.auto || R?.state === 'done') { me.ap.skill = 0.95; if (R?.state === 'done' && !G.demo) me.ap.skill = 0.7; me.ap.update(dt, bots.map((b) => b.v)); if (G.demo) { const h = bots.find((b, n) => G.demo.t < [13, 27, 42][n] && b.prog > me.prog && b.prog - me.prog < 9); if (h && v.speed > h.v.speed - 1) { i.gas = 0.1; v.boost = Math.min(v.boost, 0.19); } i.boost = v.boost > 0.2 && Math.abs(track.at(v.road + 25).k) < 0.008 ? 1 : 0; } if (me.ap.stuck > 2.5) { respawn(); me.ap.stuck = 0; } }
  else { input.read(dt, v.speed); i.steer = input.steer; i.gas = input.gas; i.brake = input.brake; i.hand = input.hand; i.boost = input.boost; }
  v.frozen = !!locked; if (locked) { i.hand = 1; i.boost = 0; }
  bots.forEach((b, n) => { const gap = b.prog - me.prog; b.ap.skill = clamp(b.base - clamp(gap / 420, -0.05, 0.13) + (G.demo ? -0.07 : 0), 0.62, 1.0); b.ap.update(dt, [me.v, ...bots.filter((x) => x !== b).map((x) => x.v)]); b.v.input.boost = 0; let cap = (gap > 25 ? 42 : gap > 0 ? 47 : 52) + n * 1.2;
    if (G.demo) { const held = G.demo.t < [13, 27, 42][n], want = 9 + n * 9; b.ap.skill = held ? 1.03 : 0.72; cap = held ? me.v.speed + clamp((want - gap) * 0.7, -5, 14) : Math.max(17, me.v.speed * 0.8); if (held && gap < want && b.v.input.brake < 0.3) b.v.input.boost = b.v.boost > 0.05 ? 1 : 0; } // デモは P4 から順に抜く
    if (b.v.speed > cap) { b.v.input.gas = 0; b.v.input.boost = 0; } b.v.frozen = !!locked; if (b.ap.stuck > 2.5) { b.v.placeOnTrack(b.v.s, 0); b.ls = b.v.s; b.ap.stuck = 0; } });
}
function carCollide(a, b) { // 円3つずつの当たり。相手が通信車なら自分だけが避ける
  const va = a.v; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const la = a.spec.wb * 0.52, lb = b.spec.wb * 0.52, ax = va.p[0] + va.Z[0] * la * i, az = va.p[2] + va.Z[2] * la * i, bx = b.p[0] + b.Z[0] * lb * j, bz = b.p[2] + b.Z[2] * lb * j, dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), R = 0.86; if (d > R * 2 || d < 1e-3 || Math.abs(va.p[1] - b.p[1]) > 1.4) continue; const nx = dx / d, nz = dz / d, pen = R * 2 - d, o = b.vel; if (b.v2) { const [x, z] = [b.v2.v[0], b.v2.v[2]]; va.bump(nx, nz, pen, ax - nx * R, az - nz * R, 0.15, 0.12, x, z, 0.5); b.v2.bump(-nx, -nz, pen, bx + nx * R, bz + nz * R, 0.15, 0.12, o[0], o[2], 0.5); } else va.bump(nx, nz, pen, ax - nx * R, az - nz * R, 0.15, 0.12, o[0], o[2], 0.6); return; }
}
const asBody = (r) => ({ spec: r.spec, p: r.v.p, Z: r.v.Z, vel: me === r ? r.v.v : [...r.v.v], v2: r.v });
function step() {
  me.step(); bots.forEach((b) => b.step()); const all = [me, ...bots]; for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j]; if (Math.abs(a.v.p[0] - b.v.p[0]) < 6 && Math.abs(a.v.p[2] - b.v.p[2]) < 6) carCollide(a, { ...asBody(b), vel: [...a.v.v] }); }
  if (!(G.safe > 0)) for (const g of remotes.values()) if (g.pose && Math.abs(g.pose.p[0] - me.v.p[0]) < 6 && Math.abs(g.pose.p[2] - me.v.p[2]) < 6) carCollide(me, g.pose);
}
function events(dt) {
  const v = me.v; for (const e of v.events) { if (e.t === 'shift') sound.shift(); else if (e.t === 'tree') fell(e); else if (e.t === 'land') { sound.hit(1 + e.air * 2); G.shake = Math.min(1, G.shake + e.air * 0.5); if (e.air > 0.55 && G.mode !== 'demo') { toast(`ジャンプ ${(e.air).toFixed(1)}秒`); v.boost = Math.min(1, v.boost + e.air * 0.12); } } else if (e.t === 'bank') { if (e.imp > 1.2) sound.burst({ f: 700, t: 0.3, v: Math.min(0.6, e.imp * 0.06) }); G.shake = Math.min(0.6, G.shake + e.imp * 0.02); } else { if (e.imp > 1) sound.hit(e.imp); G.shake = Math.min(1, G.shake + e.imp * 0.07); if (e.imp > 1.5 || e.slide > 9) fx.hit(e.x, e.y, e.z, v.v[0], v.v[2], Math.min(16, 3 + e.imp * 2)); if (e.imp > 5) { G.score.chain = 0; } } } v.events.length = 0; bots.forEach((b) => (b.v.events.length = 0));
  for (const r of [me, ...bots]) if (r.v.bank > 0.05 && r.v.speed > 4) { const sd = Math.sign(r.v.roadD), q = track.at(r.v.road); fx.bank(r.v.p[0] + q.lx * sd * 0.9 + r.v.Z[0], r.v.p[1] - 0.2, r.v.p[2] + q.lz * sd * 0.9 + r.v.Z[2], r.v.v[0], r.v.v[2], r.v.bank * Math.min(1, r.v.speed / 25) * dt * 60 * (r === me ? 1 : 0.5)); }
  // ドリフト得点 → ブースト
  const s = G.score, b = Math.abs(v.beta); if (v.drift > 0.5 && b > 0.18 && v.speed > 8) { s.idle = 0; s.time += dt; s.chain += b * v.speed * dt * 16; s.mult = Math.min(5, 1 + Math.floor(s.time / 2.5)); v.boost = Math.min(1, v.boost + dt * 0.17 * Math.min(1, b * 2)); } else { s.idle += dt; if (s.idle > 1.1 && s.chain) { const t = Math.round(s.chain * s.mult); if (t > store.get('drift', 0)) { store.set('drift', t); if (t > 1500) toast(`ドリフト自己ベスト ${t.toLocaleString('ja-JP')}`); } resetScore(); } }
  // スリップストリーム
  let dr = 0; const near = (p, f) => { const dx = p[0] - v.p[0], dz = p[2] - v.p[2], z = dx * v.Z[0] + dz * v.Z[2], x = Math.abs(dx * v.X[0] + dz * v.X[2]); if (z > 3 && z < 26 && x < 1.7 && f > 18 && v.speed > 18) dr = Math.max(dr, smooth(26, 6, z)); }; bots.forEach((o) => near(o.v.p, o.v.speed)); remotes.forEach((g) => g.pose && near(g.pose.p, Math.hypot(...g.pose.vel))); v.draft = damp(v.draft, dr, 3, dt); if (dr > 0.3) v.boost = Math.min(1, v.boost + dt * 0.05); v.boost = Math.min(1, v.boost + dt * 0.012);
  treesFall(dt); if (v.roam) {
    if (v.road < 0 || Math.abs(v.roadD) > v.roadHW + 8) G.lapValid = false; // コースを外れた周回は記録にしない
    if (v.upright()) { v.boost = Math.max(v.boost, 0.25); G.shake = 0.3; }
    G.stuck = v.p[1] < -20 ? 99 : 0;
  } else G.stuck = v.upside > 1.6 || v.p[1] < -20 ? 99 : v.road < 0 && lakeFar(v) ? (G.stuck || 0) + dt : 0; if (G.stuck > 6) { respawn(); toast('コースへ戻しました'); }
}
const lakeFar = (v) => v.wheels.every((w) => w.surf !== 2) && v.speed < 6;
function rules(dt) {
  const R = G.race, now = performance.now();
  if (R?.state === 'count') { const left = R.net ? (R.atMs - Date.now()) / 1000 : R.len - (R.at += dt), n = Math.ceil(left); if (left > 0) { if (n <= 3 && G.mode !== 'demo') { if (R.n !== n) { R.n = n; sound.tone(440, 0.18, 0.2); } count(String(n)); } } else { R.state = 'run'; R.start = now; count('GO'); sound.tone(880, 0.5, 0.22); setTimeout(() => count(''), 900); if (G.mode === 'demo') count(''); } }
  if (R?.state === 'run') { for (const b of bots) if (!b.time && b.prog >= L * R.laps) b.time = now - R.start; if (me.prog >= L * R.laps) { R.time = Math.round(now - R.start); R.state = 'done'; const p = standings().findIndex((x) => x.me) + 1; caption(p === 1 ? 'FINISH' : `FINISH  P${p}`, `${fmtTime(R.time)}　${!R.net && p === 1 ? '優勝。' : ''}${touch ? '画面にふれて' : 'Enter で'}もう一度`, 9); sound.chime(2); const id = CARS[cfg.car].id; if (!G.best[id] || R.time < G.best[id]) { G.best[id] = R.time; store.set('best', G.best); } } }
  if (R?.net && R.state === 'done' && (R.after = (R.after || 0) + dt) > 12) { G.race = null; G.prog = me.prog; }
  if (!R && G.mode === 'free') { const lap = Math.floor(me.prog / L), was = Math.floor(G.prog / L); if (lap > was) { if (G.lapValid) { const t = now - G.lapStart, id = CARS[cfg.car].id, b = G.best[id]; caption(fmtTime(t), !b || t < b ? '自己ベスト' : `ベストまで +${((t - b) / 1000).toFixed(2)}秒`, 3.5); sound.chime(!b || t < b ? 2 : 0); if (!b || t < b) { G.best[id] = t; store.set('best', G.best); } } G.lapValid = true; G.lapStart = now; } else if (lap < was) G.lapValid = false; G.prog = Math.max(me.prog, lap < was ? -1e9 : G.prog); if (lap < was) G.prog = me.prog; }
  if (G.demo && R?.state === 'run') { const D = G.demo; D.t += dt; const n = Math.floor((D.t - 2.6) / 3.7); if (n > D.i && n < 12) { D.i = n; const e = EFFECTS[n]; want[e.id] = true; syncFx(); caption(e.name, e.sub, 2.9); sound.tone(660 + n * 30, 0.2, 0.05, 'triangle'); } else if (n >= 13 && !D.end) { D.end = true; caption('12 / 12', touch ? '画面にふれると運転を代わる' : 'Enter で運転を代わる', 7); } }
  if (G.r > 0 && input.down('KeyR')) { G.r += dt; if (G.r > 0.8) { G.r = -1; restart(); } } else if (G.r > 0) { G.r = 0; if (G.race?.state !== 'count') respawn(); } else G.r = input.down('KeyR') ? (G.r < 0 ? -1 : 0.001) : 0;
  if (G.safe > 0) G.safe -= dt;
}
function updateRemotes(dt) {
  const now = Date.now(), W = $('stage').clientWidth, H = $('stage').clientHeight; const snd = [];
  for (const g of remotes.values()) {
    const s = g.r.sample(now), st = g.r.state; if (!s) continue; const gr = g.m.group; qa.fromArray(s.q); gr.quaternion.copy(qa); up.set(0, 1, 0).applyQuaternion(qa); const Z = tmp.set(0, 0, 1).applyQuaternion(qa).toArray(), X = tmp.set(1, 0, 0).applyQuaternion(qa).toArray(); gr.position.fromArray(s.p).addScaledVector(up, -g.spec.h); const v = Math.hypot(...s.v), lead = 0.08; g.pose = { spec: g.spec, p: s.p.map((x, k) => x + s.v[k] * lead), Z, vel: [...s.v] };
    const sp = s.v[0] * Z[0] + s.v[2] * Z[2]; g.rot = (g.rot || 0) + sp / g.spec.r * dt; g.m.lights(env.T.night, st.f & 1, env.time !== 'day'); g.m.flame.visible = !!(st.f & 2); const hs = terrain.height(s.p[0], s.p[2], s.p[1], g.hint); g.hint = terrain.height.road?.i ?? -1; const air = s.p[1] - hs > g.spec.h + 0.35; g.m.ao.visible = !air;
    g.w.forEach((w, i) => { const k = g.m.wheels[i]; k.rotation.y = w.front ? st.s * 0.66 : 0; k.m.rotation.x = (i % 2 ? -1 : 1) * g.rot; const x = (i % 2 ? -1 : 1) * g.spec.tw / 2, z = (i < 2 ? 1 : -1) * g.spec.wb / 2; w.cx = s.p[0] + X[0] * x + Z[0] * z; w.cz = s.p[2] + X[2] * x + Z[2] * z; w.cy = terrain.height(w.cx, w.cz, s.p[1], g.hint); w.surf = terrain.height.surf; w.on = !air; w.slip = st.sl; const d2 = (s.p[0] - cam.position.x) ** 2 + (s.p[2] - cam.position.z) ** 2; if (d2 < 22500) fx.wheelFx(g.key + i, w, s.v[0], s.v[2], Z[0], Z[2], v, dt * 60 * 0.7, !w.front); });
    const dx = s.p[0] - me.v.p[0], dz = s.p[2] - me.v.p[2], d = Math.hypot(dx, dz); snd.push({ key: g.key, id: g.spec.id, d, dx, dz, rpm: st.rp, doppler: clamp(1 - ((s.v[0] - me.v.v[0]) * dx + (s.v[2] - me.v.v[2]) * dz) / Math.max(d, 1) / 340, 0.8, 1.2) });
    tmp.fromArray(s.p); tmp.y += 1.75; const dist = tmp.distanceTo(cam.position); tmp.project(cam); const vis = tmp.z < 1 && dist < 260 && Math.abs(tmp.x) < 1.1; g.el.style.opacity = vis ? clamp(1.3 - dist / 220, 0.25, 1) : 0; if (vis) g.el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * W).toFixed(1)}px,${((-tmp.y * 0.5 + 0.5) * H).toFixed(1)}px) translate(-50%,-100%)`; g.em -= dt; const label = g.em > 0 ? `「${EMO[g.emo % EMO.length]}」` : g.name; if (g.el.textContent !== label) g.el.textContent = label;
  }
  for (const b of bots) { const dx = b.v.p[0] - me.v.p[0], dz = b.v.p[2] - me.v.p[2], d = Math.hypot(dx, dz); snd.push({ key: b.key, id: b.spec.id, d, dx, dz, rpm: b.v.rpm, doppler: 1 }); } sound.remote(G.paused && !net.t ? [] : snd, me.v.X);
}

// ---------- カメラ ----------
let camInit = true, cy = 0, cd = 6, fov = 60, cyaw = 0; const cp = new THREE.Vector3(), look = new THREE.Vector3(), cv = new THREE.Vector3();
function camera(dt) {
  const v = me.v, g = me.m.group, f = tmp.set(0, 0, 1).applyQuaternion(g.quaternion), tall = cam.aspect < 0.8;
  if (G.mode === 'title') { const a = env.T.az + 0.72 + Math.sin(G.t * 0.11) * 0.28, r = tall ? 10.6 : 8.4, side = tall ? 0 : -1.25; cp.set(g.position.x + Math.sin(a) * r, g.position.y + 1.25 + Math.sin(G.t * 0.13) * 0.25, g.position.z + Math.cos(a) * r); cp.y = Math.max(cp.y, terrain.height(cp.x, cp.z, g.position.y + 2, v.road) + 0.7); look.set(g.position.x + Math.cos(a) * side, g.position.y + (tall ? -0.95 : 0.1), g.position.z - Math.sin(a) * side); cam.position.copy(cp); cam.up.set(0, 1, 0); cam.lookAt(look); cam.fov = tall ? 52 : 44; cam.updateProjectionMatrix(); return; }
  if (G.look) { cam.position.set(...G.look).applyQuaternion(g.quaternion).add(g.position); cam.up.set(0, 1, 0); look.copy(g.position).y += 0.7; cam.lookAt(look); cam.fov = 42; cam.updateProjectionMatrix(); return; }
  const yaw = Math.atan2(f.x, f.z), sp = v.speed, back = input.look; let ty = yaw + clamp(v.beta, -0.9, 0.9) * 0.62; if (v.reverse && sp > 3) ty = yaw; if (camInit) { cyaw = ty; cy = g.position.y; } let dy = ty - cyaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); cyaw += dy * (1 - Math.exp(-(4.6 + sp * 0.045) * dt)); cy = camInit ? g.position.y : damp(cy, g.position.y, 11, dt);
  G.shake = damp(G.shake, 0, 5, dt); const sh = G.shake * 0.16 + smooth(25, 62, sp) * 0.012 + (v.boosting ? 0.014 : 0), n = (k) => (Math.sin(G.t * 47 * k) + Math.sin(G.t * 31 * k + 2)) * 0.5 * sh, far = G.cam === 1; const tf = (tall ? 70 : 57) + smooth(8, 64, sp) * 15 + (v.boosting ? 7 : 0); fov = camInit ? tf : damp(fov, tf, 4, dt);
  if (G.cam === 2) { cam.position.copy(g.position).addScaledVector(up.set(0, 1, 0).applyQuaternion(g.quaternion), me.spec.id === 'mame' ? 1.45 : 1.18).addScaledVector(f, me.spec.id === 'mame' ? 1.15 : 0.55); cam.position.x += n(1) * 0.4; cam.position.y += n(1.3) * 0.4; look.copy(cam.position).addScaledVector(f, back ? -10 : 10); cam.up.copy(up); cam.lookAt(look); cam.fov = fov + 8; }
  else { const td = (far ? 8.4 : 6.1) + (tall ? 0.7 : 0) - clamp((v.fwd - (G.pf ?? v.fwd)) / Math.max(dt, 0.001) * 0.02, -0.5, 0.35); cd = camInit ? td : damp(cd, td, 3, dt); const a = cyaw + (back ? Math.PI : 0), h = far ? 3.2 : 2.35; cp.set(g.position.x - Math.sin(a) * cd, cy + h, g.position.z - Math.cos(a) * cd); const gh = terrain.height(cp.x, cp.z, cp.y, v.road) + 0.75; if (cp.y < gh) cp.y = gh; cam.position.copy(cp); cam.position.x += n(1); cam.position.y += n(1.27); cam.up.set(Math.cos(cyaw) * dy * 0.05, 1, -Math.sin(cyaw) * dy * 0.05).normalize(); look.set(g.position.x + Math.sin(a) * 5.5, cy + (tall ? 0.75 : 1.02), g.position.z + Math.cos(a) * 5.5); cam.lookAt(look); cam.fov = fov; }
  G.pf = v.fwd; camInit = false; cam.updateProjectionMatrix();
}

// ---------- ループ ----------
let last = performance.now(), acc = 0, fpsA = 60, fpsT = 0, slow = 0; const camPrev = new THREE.Vector3(), focus = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; let dt = clamp(raw, 0.0005, 0.1); if (G.fixed) dt = G.fixed; fpsA = lerp(fpsA, 1 / Math.max(raw, 0.001), 0.06); const run = !G.paused || !!net.t; G.t += run ? dt : 0; input.poll();
  tickEffects(dt); if (run) { if (G.paused) Object.assign(me.v.input, { gas: 0, brake: 0, steer: 0, hand: 0, boost: 0 }); else drive(dt); if (G.mode !== 'title') { acc += dt; let n = 0; while (acc >= DT && n++ < 14) { step(); acc -= DT; } if (n >= 14) acc = 0; events(dt); rules(dt); } else acc = 0; }
  const a = clamp(acc / DT, 0, 1); me.draw(a, run ? dt : 0); bots.forEach((b) => b.draw(a, run ? dt : 0)); camera(run ? dt : 0); updateRemotes(run ? dt : 0);
  if (run && G.mode !== 'title') { me.fx(dt, 1); bots.forEach((b) => { if (Math.hypot(b.v.p[0] - cam.position.x, b.v.p[2] - cam.position.z) < 170) b.fx(dt, 0.6); }); } fx.chimney(scenery.smoke, cam.position, dt); if (camPrev.distanceTo(cam.position) > 20) camPrev.copy(cam.position); cv.subVectors(cam.position, camPrev).divideScalar(dt); camPrev.copy(cam.position); fx.setScale(renderer.domElement.height, cam.fov, cam.aspect); fx.update(run ? dt : 0, cam.position, cv);
  cam.getWorldDirection(focus); focus.y = 0; focus.normalize().multiplyScalar(42).add(cam.position); focus.y = me.m.group.position.y; env.update(dt, focus); for (const f of scenery.updates) f(G.t); scenery.lod(cam.position, P.tree);
  const nt = env.T.night, g = me.m.group; spot.intensity = nt ? 420 : 0; if (nt) { tmp.set(0, 0, 1).applyQuaternion(g.quaternion); spot.position.copy(g.position).addScaledVector(tmp, 2.1); spot.position.y += 1.0; spot.target.position.copy(g.position).addScaledVector(tmp, 24); }
  const shed = me.v.road >= scenery.shed[0] && me.v.road <= scenery.shed[1]; sound.update(me.v, shed, G.mode !== 'title' && !(G.paused && !net.t)); if (net.t && G.mode === 'free') net.tick(raw, netState); if (G.mode !== 'title') hud(dt);
  renderer.info.reset(); scenery.renderReflection(renderer, cam, fx.hideInReflection); cam.getWorldDirection(tmp); G.eye = damp(G.eye ?? 0, Math.max(0, tmp.dot(env.U.uDir.value)) ** 5 * (env.T.night ? 0 : 1), 2.2, dt); post.render(scene, cam, dt, { exposure: lerp(0.62, env.T.exp * (1 - 0.3 * G.eye), FX.sky.value) }); // 逆光では目が慣れるように絞る
  if ((fpsT += raw) > 0.4) { fpsT = 0; $('fps').textContent = `${Math.round(fpsA)} FPS　${countOn()}/12　${P.label}`; } // 重ければ自動で軽くする
  if (cfg.auto && !G.fixed && !document.hidden && G.t > 4 && raw < 0.5) { slow = fpsA < 36 ? slow + raw : 0; if (slow > 3) { slow = 0; if ((G.scale || 1) > 0.75) { G.scale = 0.72; resize(); } else if (cfg.q !== 'low' && G.mode !== 'demo') { G.scale = 1; setQuality(cfg.q === 'high' ? 'medium' : 'low'); toast(`画質を ${P.label} に切り替えました`); } } }
}

setTime(cfg.time); garage(); showTitleCar(); setQuality(cfg.q); snapEffects(); syncFx();
await progress(1, '走行の準備ができました'); if (document.fonts?.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
const skip = (sec) => { // 検証用：描画せずに時間だけ進める
  for (let t = 0; t < sec; t += 1 / 60) { const d = 1 / 60; G.t += d; tickEffects(d); drive(d); if (G.mode !== 'title') { step(); step(); events(d); rules(d); if (G.race?.state === 'run' && !G.race.net) G.race.start -= 1000 / 60; } me.draw(1, d); bots.forEach((b) => b.draw(1, d)); camera(d); }
};
globalThis.__rally = { skip, put(x, z, yaw) { const v = me.v; v.place(x, terrain.height(x, z), z, yaw); v.v = [Math.sin(yaw) * 22, 0, Math.cos(yaw) * 22]; camInit = true; post.first = true; }, at(s, off = 0, sec = 3) { if (G.mode !== 'free') startFree(); G.auto = true; me.start(s, off); me.v.v = me.v.Z.map((x) => x * 30); camInit = true; skip(sec); post.first = true; }, all: EFFECTS.map((e) => e.id), G, get me() { return me; }, get bots() { return bots; }, net, remotes, cam, world, env, startRace, startFree, want, setEffects, snapEffects, setTime, setQuality, renderer, respawn, proposeRace };
requestAnimationFrame((t) => { last = t; frame(t); $('load').classList.add('off'); setTimeout(() => $('load').remove(), 900); });
