// 車両物理。6自由度の剛体 + 4輪のレイキャスト・サスペンション + 摩擦円つきタイヤ。
// 座標: +Y=上, 車体ローカルは +Z=前 / +X=左。操舵は左が正。
import { clamp, damp, lerp, smooth } from './util.js';
import { SURF } from './terrain.js';

export const DT = 1 / 120;
const G = 9.81;

/** 車種ごとの性格。power は W、grip は摩擦係数の倍率 */
export const CARS = [
  { id: 'kita', name: '北風', en: 'KITAKAZE', kind: '4WD ラリー', desc: '箱型の車体に大きな翼。雪道の基準になる一台。', mass: 1180, wb: 2.5, tw: 1.54, h: 0.54, r: 0.33,
    power: 265e3, fmax: 11200, top: 61, gripF: 1.02, gripR: 1.0, rear: 0.6, off: 1.12, drift: 0.95, spring: 0.92, travel: 0.2, stats: [4, 4, 4, 5], colors: ['#dd5f1e', '#f1efe8', '#1f56b8', '#1d2026', '#d8a520'] },
  { id: 'shimo', name: '霜', en: 'SHIMO', kind: 'FR クーペ', desc: '後ろから曲げる。流している時間がいちばん長い。', mass: 1140, wb: 2.52, tw: 1.5, h: 0.51, r: 0.32,
    power: 245e3, fmax: 9600, top: 61, gripF: 1.02, gripR: 0.97, rear: 1, off: 0.9, drift: 1.08, spring: 0.98, travel: 0.17, stats: [4, 3, 5, 3], colors: ['#f1efe8', '#b3262a', '#1f56b8', '#2f7d6b', '#1d2026'] },
  { id: 'mame', name: '豆', en: 'MAME', kind: '軽トラック', desc: '荷台は空。だからよく滑る。', mass: 760, wb: 2.0, tw: 1.34, h: 0.56, r: 0.28,
    power: 112e3, fmax: 6300, top: 49, gripF: 1.02, gripR: 0.95, rear: 0.7, off: 1.05, drift: 1.2, spring: 1.05, travel: 0.17, stats: [2, 3, 5, 5], colors: ['#f1efe8', '#7fc4d8', '#d8a520', '#7b9a63', '#dd5f1e'] },
  { id: 'ikazuchi', name: '雷', en: 'IKAZUCHI', kind: 'ミッドシップ', desc: '湖畔の直線で他を置き去りにする。', mass: 1290, wb: 2.6, tw: 1.62, h: 0.48, r: 0.34,
    power: 400e3, fmax: 13000, top: 70, gripF: 1.07, gripR: 1.07, rear: 0.65, off: 0.8, drift: 0.82, spring: 1.12, travel: 0.14, stats: [5, 5, 2, 2], colors: ['#d8a520', '#1d2026', '#b3262a', '#f1efe8', '#5a49c4'] },
];
const GEARS = [0, 0.19, 0.34, 0.5, 0.67, 0.84, 1.08];
const MU = [1.17, 0.82, 0.5, 0.86], DRAG = [0, 1.5, 0, 1.1]; // 圧雪路・深雪・氷・雪壁

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec; this.world = world;
    this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.prev = { p: [0, 0, 0], q: [0, 0, 0, 1] };
    const m = spec.mass, L = spec.wb + 1.4, W = spec.tw + 0.2;
    this.I = [m * (L * L + 1.2) / 12 * 0.95, m * (L * L + W * W) / 12 * 1.0, m * (W * W + 1.4) / 12 * 1.35]; // x:ピッチ y:ヨー z:ロール
    this.wheels = [0, 1, 2, 3].map((i) => ({ front: i < 2, left: i % 2 === 0, x: (i % 2 === 0 ? 1 : -1) * spec.tw / 2, z: (i < 2 ? 1 : -1) * spec.wb / 2,
      comp: 0, last: 0, spin: 0, rot: 0, slip: 0, load: 0, on: false, surf: 0, cx: 0, cy: 0, cz: 0, gy: 0 }));
    this.input = { steer: 0, gas: 0, brake: 0, hand: 0, boost: 0 };
    this.steer = 0; this.steerAngle = 0; this.gear = 1; this.rpm = 0.15; this.shift = 0; this.boost = 0.5; this.boosting = false;
    this.beta = 0; this.drift = 0; this.speed = 0; this.fwd = 0; this.air = 0; this.road = -1; this.roadD = 0; this.s = 0;
    this.events = []; this.lv = [0, 0]; this.path = 0; this.draft = 0; this.reverse = false; this.surf = 0; this.upside = 0; this.frozen = false; this.roam = false; this.axes();
  }
  axes() {
    const [x, y, z, w] = this.q;
    this.X = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    this.Y = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
    this.Z = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  }
  place(x, y, z, yaw, pitch = 0) {
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(-pitch / 2), sp = Math.sin(-pitch / 2);
    this.p = [x, y + this.spec.h + 0.12, z]; this.q = [cy * sp, sy * cp, -sy * sp, cy * cp];
    this.v = [0, 0, 0]; this.w = [0, 0, 0]; this.steer = 0; this.beta = 0; this.drift = 0; this.air = 0; this.upside = 0; this.gear = 1; this.reverse = false; this.road = -1;
    for (const w of this.wheels) { w.comp = w.last = 0.06; }
    this.axes(); this.prev = { p: [...this.p], q: [...this.q] };
  }
  /** 裏返り・横倒しのまま動けなくなったら、その場で起こす */
  upright() { if (this.upside < 1.4) return false; this.place(this.p[0], this.world.terrain.height(this.p[0], this.p[2], this.p[1] + 1, this.road), this.p[2], Math.atan2(this.Z[0], this.Z[2])); return true; }
  placeOnTrack(s, off = 0) {
    const o = this.world.track.pose(s, off);
    this.place(o.x, o.y, o.z, o.yaw, Math.atan(o.pitch)); this.road = o.i; this.roadD = off; this.roadHW = o.q.hw; this.s = o.q.s;
  }
  force(fx, fy, fz, rx, ry, rz) {
    const F = this.F, T = this.T;
    F[0] += fx; F[1] += fy; F[2] += fz;
    T[0] += ry * fz - rz * fy; T[1] += rz * fx - rx * fz; T[2] += rx * fy - ry * fx;
  }
  torqueBody(tx, ty, tz) {
    const { X, Y, Z, T } = this;
    for (let i = 0; i < 3; i++) T[i] += X[i] * tx + Y[i] * ty + Z[i] * tz;
  }

  step(dt = DT) {
    const { spec, world, p, v, w, input } = this, m = spec.mass;
    this.prev.p[0] = p[0]; this.prev.p[1] = p[1]; this.prev.p[2] = p[2];
    for (let i = 0; i < 4; i++) this.prev.q[i] = this.q[i];
    this.F = [0, -m * G, 0]; this.T = [0, 0, 0];
    const { X, Y, Z } = this;
    const vf = v[0] * Z[0] + v[1] * Z[1] + v[2] * Z[2], vl = v[0] * X[0] + v[1] * X[1] + v[2] * X[2];
    const sp = Math.hypot(v[0], v[1], v[2]);
    this.fwd = vf; this.speed = sp;
    const beta = sp > 2.5 ? Math.atan2(vl, Math.max(Math.abs(vf), 0.1)) * (vf < -1 ? 0 : 1) : 0;
    this.beta = beta;
    const grounded = this.wheels.reduce((a, q) => a + (q.on ? 1 : 0), 0);

    // ---- 操舵 ----
    const target = clamp(input.steer, -1, 1), back = Math.sign(target) !== Math.sign(this.steer) || Math.abs(target) < Math.abs(this.steer);
    this.steer = this.steer + clamp(target - this.steer, -dt * (back ? 8.5 : 4.6), dt * (back ? 8.5 : 4.6));
    const latG = 1.2 * G * spec.gripF, vv = Math.max(sp, 4);
    const grip = clamp(Math.atan(spec.wb * latG / (vv * vv)) + 0.075, 0.07, 0.6);
    // ドリフト中は前輪が進行方向を向く（自動カウンター）
    const D = this.drift;
    this.steerAngle = clamp(lerp(this.steer * grip, beta * 0.92 + this.steer * 0.13, D), -0.66, 0.66);

    // ---- 駆動 ----
    let gas = clamp(input.gas, 0, 1), brake = clamp(input.brake, 0, 1);
    if (brake > 0.1 && gas < 0.1 && vf < 0.8) this.reverse = true;
    if (gas > 0.1 && vf > -0.8) this.reverse = false;
    if (this.reverse) { const g = gas; gas = brake; brake = g; }
    this.boosting = input.boost > 0.5 && this.boost > 0.01 && !this.reverse && gas > 0.05;
    if (this.boosting) this.boost = Math.max(0, this.boost - dt * 0.27);
    const top = spec.top * (this.boosting ? 1.2 : 1) * (1 + this.draft * 0.06);
    const av = Math.abs(vf);
    let drive = 0;
    if (this.reverse) drive = -gas * 5200 * (m / 1200) * smooth(13, 9, av);
    else {
      drive = gas * Math.min(spec.fmax, spec.power / Math.max(av, 6)) * smooth(top * 1.02, top * 0.93, av);
      if (this.boosting) drive += m * 5.2 * smooth(top, top * 0.9, av);
      drive *= 1 + this.draft * 0.25;
      if (this.shift > 0) drive *= 0.35;
    }
    this.shift = Math.max(0, this.shift - dt);
    const off = this.roam && this.surf !== SURF.ROAD; // フリー走行のコース外: 深雪でも失速せず、4輪で掻いて登る
    const gf = av / spec.top;
    if (!this.reverse) {
      if (this.gear < 6 && gf > GEARS[this.gear] * 0.98 && this.shift <= 0 && grounded > 1) { this.gear++; this.shift = 0.13; this.events.push({ t: 'shift' }); }
      else if (this.gear > 1 && gf < GEARS[this.gear - 1] * 0.8) this.gear--;
    }
    const lo = GEARS[this.gear - 1] * 0.62, hi = GEARS[this.gear];
    const rt = clamp(0.24 + 0.74 * (gf - lo) / (hi - lo), 0.14, 1) + (grounded ? 0 : gas * 0.3) + D * gas * 0.12;
    this.rpm = damp(this.rpm, clamp(this.reverse ? 0.2 + av / 16 : Math.max(rt, sp < 3 ? 0.15 + gas * 0.35 : 0), 0.13, 1.04), 14, dt);

    // ---- サスペンションとタイヤ ----
    const travel = spec.travel, k = m * G / 4 / 0.075 * spec.spring, c = 2 * 0.42 * Math.sqrt(k * m / 4);
    const hints = this.road, wh = this.wheels; let maxSurf = 0;
    for (const o of wh) {
      const rx = X[0] * o.x + Z[0] * o.z, ry = X[1] * o.x + Z[1] * o.z, rz = X[2] * o.x + Z[2] * o.z;
      const ax = p[0] + rx, ay = p[1] + ry, az = p[2] + rz;
      const h = world.terrain.height(ax, az, ay, hints), surf = world.terrain.height.surf;
      const e = 0.35, n0 = h - world.terrain.height(ax + e, az, ay, hints), n2 = h - world.terrain.height(ax, az + e, ay, hints), nl = 1 / Math.hypot(n0, e, n2);
      let nx = n0 * nl, ny = e * nl, nz = n2 * nl;
      if (ny < 0.55) { nx *= 0.4; nz *= 0.4; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
      const un = Math.max(0.25, Y[0] * nx + Y[1] * ny + Y[2] * nz);
      const dist = (ay - h) * ny / un, rest = spec.h + travel * 0.42;
      o.comp = clamp(rest - dist, 0, travel * 2.4); o.on = rest - dist > 0; o.surf = surf; o.gy = h;
      if (!o.on || un <= 0.26) { o.last = o.comp; o.load = 0; o.slip = damp(o.slip, 0, 6, dt); o.on = false; o.spin = damp(o.spin, vf / spec.r + gas * 25, 2, dt); o.rot += o.spin * dt; continue; }
      maxSurf = Math.max(maxSurf, surf);
      const cr = (o.comp - o.last) / dt; o.last = o.comp;
      let N = k * o.comp + c * clamp(cr, -3.5, 3.5);
      if (o.comp > travel) N += k * 5 * (o.comp - travel);
      const mate = wh[wh.indexOf(o) ^ 1]; N += k * 0.45 * (o.comp - mate.comp);
      N = clamp(N, 0, m * G * 2.4); o.load = N;
      // 接地点
      const qx = rx - Y[0] * dist, qy = ry - Y[1] * dist, qz = rz - Y[2] * dist;
      o.cx = p[0] + qx; o.cy = h; o.cz = p[2] + qz;
      const ux = v[0] + w[1] * qz - w[2] * qy, uy = v[1] + w[2] * qx - w[0] * qz, uz = v[2] + w[0] * qy - w[1] * qx;
      const a = o.front ? this.steerAngle : 0, ca = Math.cos(a), sa = Math.sin(a);
      let fx = Z[0] * ca + X[0] * sa, fy = Z[1] * ca + X[1] * sa, fz = Z[2] * ca + X[2] * sa;
      let dn = fx * nx + fy * ny + fz * nz; fx -= nx * dn; fy -= ny * dn; fz -= nz * dn;
      const fl = 1 / Math.hypot(fx, fy, fz); fx *= fl; fy *= fl; fz *= fl;
      const sx = ny * fz - nz * fy, sy = nz * fx - nx * fz, sz = nx * fy - ny * fx; // 左
      const lon = ux * fx + uy * fy + uz * fz, lat = ux * sx + uy * sy + uz * sz;
      let mu = MU[surf] * (off && surf !== SURF.ICE ? 1.3 / spec.off : 1) * (surf === SURF.ROAD ? 1 : surf === SURF.ICE ? 0.5 + spec.off * 0.5 : spec.off) * (o.front ? spec.gripF : spec.gripR);
      const hand = !o.front && input.hand > 0.3;
      if (hand) mu *= 0.62;
      if (!o.front) mu *= 1 - 0.1 * D;
      const cap = mu * N;
      // 縦力
      const rear = off ? 0.5 : spec.rear, share = o.front ? (1 - rear) / 2 : rear / 2;
      let Fx = drive * share * (hand ? 0.35 : 1);
      const hold = Math.abs(lon) * m / 4 / dt * 0.6;
      const bf = brake * m * 11 * (o.front ? 0.3 : 0.2) + (hand ? m * 2.0 : 0) + DRAG[surf] * (this.roam ? 0.4 : 1) * m * 0.25 / spec.off + (gas < 0.05 ? m * 0.16 : m * 0.02);
      Fx -= Math.sign(lon) * Math.min(bf, hold);
      Fx = clamp(Fx, -cap, cap);
      // 横力（ピークのあと緩やかに落ちる特性）
      const al = Math.atan2(lat, Math.abs(lon) + 1.2), s = Math.sin(1.45 * Math.atan(9.5 * al));
      const room = Math.sqrt(Math.max(cap * cap - Fx * Fx * 0.8, cap * cap * 0.16));
      let Fy = -room * s; const lim = Math.abs(lat) * m / 4 / dt * 0.5; Fy = clamp(Fy, -lim, lim);
      this.force(nx * N + fx * Fx + sx * Fy, ny * N + fy * Fx + sy * Fy, nz * N + fz * Fx + sz * Fy, qx, qy * 0.72, qz); // 低い作用点で横転を防ぐ
      const spinT = hand ? lon / spec.r * 0.15 : lon / spec.r + (Math.abs(drive * share) > cap * 0.86 ? 30 * gas : 0);
      o.spin = damp(o.spin, spinT, 20, dt); o.rot += o.spin * dt;
      o.slip = damp(o.slip, clamp((Math.abs(lat) - 1.6) / 6 + (hand && sp > 4 ? 0.5 : 0) + (spinT - lon / spec.r > 5 && sp < 14 ? 0.55 : 0), 0, 1), 18, dt);
    }
    this.surf = maxSurf;
    const on = grounded / 4;

    // ---- ドリフト制御: β が入力に比例した角度へ落ち着くようヨーを導く ----
    const wantDrift = sp > 7 && grounded >= 2 && !this.reverse && vf > 2 && (Math.abs(beta) > 0.15 || (input.hand > 0.3 && Math.abs(target) > 0.15));
    const keep = Math.abs(beta) > 0.07 && sp > 6 && grounded >= 1 && (gas > 0.05 || input.hand > 0.3 || Math.abs(beta) > 0.2);
    this.drift = clamp(D + (wantDrift ? dt * 7 : keep ? 0 : -dt * 4.5), 0, 1);
    const wy = w[0] * Y[0] + w[1] * Y[1] + w[2] * Y[2];
    if (on > 0) {
      const wp = (v[2] * (v[0] - this.lv[0]) - v[0] * (v[2] - this.lv[1])) / dt / Math.max(sp * sp, 36);  // 軌道の旋回速度
      this.path = damp(this.path, clamp(wp, -1.8, 1.8), 20, dt); const path = this.path;
      const g1 = (input.hand > 0.3 ? 2.5 : 1.55) * spec.drift * smooth(5, 14, sp), kr = 1.75 + (gas < 0.1 ? 1.5 : 0) + smooth(0.75, 1.1, Math.abs(beta)) * 3;
      const want = path + this.steer * g1 + beta * kr;
      this.torqueBody(0, this.I[1] * clamp((want - wy) * 9, -16, 16) * D * on, 0);
      this.torqueBody(0, -this.I[1] * wy * (0.9 + 1.2 * smooth(20, 55, sp)) * (1 - D) * on, 0);
      // 流しているあいだは車体の向く側へ軌道を曲げ、速度は峠向きの帯域に落ち着かせる
      if (D > 0.2 && sp > 6) {
        const amt = Math.min(1, Math.abs(Math.sin(beta)) * 1.9) * D * on, dir = -Math.sign(beta), into = clamp(this.steer * dir, 0, 1);
        const vx = v[0] / sp, vz = v[2] / sp, cf = m * amt * (1.6 + 3.4 * into) * dir;
        this.force(vz * cf, 0, -vx * cf, 0, 0, 0);
        const th = m * amt * ((gas > 0.2 ? 5.2 * gas : 0) * smooth(29, 13, sp) - 6 * smooth(19, 35, sp) - (gas < 0.1 ? 1.5 : 0));
        this.force(vx * th, 0, vz * th, 0, 0, 0);
      }
    } else {
      // 空中では姿勢を水平に戻しつつ、少しだけ操作できる
      const pr = Y[0] * Z[0] * 0 + Z[1], rl = X[1];
      const wx = w[0] * X[0] + w[1] * X[1] + w[2] * X[2], wz = w[0] * Z[0] + w[1] * Z[1] + w[2] * Z[2];
      const vp = clamp(v[1] / Math.max(sp, 8), -0.35, 0.35) * 0.6;
      this.torqueBody(this.I[0] * ((pr - vp) * 9 - wx * 3.2), this.I[1] * (this.steer * 1.4 - wy) * 1.2, this.I[2] * (-rl * 12 - wz * 3.2));
    }
    this.air = grounded ? 0 : this.air + dt;
    if (grounded && this.airLast > 0.45) this.events.push({ t: 'land', air: this.airLast });
    this.airLast = this.air;

    this.lv[0] = v[0]; this.lv[1] = v[2];
    // 空力
    const dr = 0.34 * sp * (1 - this.draft * 0.35); this.force(-v[0] * dr, -v[1] * dr * 0.3, -v[2] * dr, 0, 0, 0);
    if (on > 0) { const df = 0.75 * sp * sp * on * (m / 1200); this.force(-Y[0] * df, -Y[1] * df, -Y[2] * df, 0, 0, 0); }

    // 車体下面・屋根の接地
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? 1 : -1) * spec.tw * 0.52, lz = (i & 2 ? 1 : -1) * (spec.wb / 2 + 0.6), ly = i & 4 ? 0.75 : -spec.h * 0.5;
      const rx = X[0] * lx + Y[0] * ly + Z[0] * lz, ry = X[1] * lx + Y[1] * ly + Z[1] * lz, rz = X[2] * lx + Y[2] * ly + Z[2] * lz;
      const pen = world.terrain.height(p[0] + rx, p[2] + rz, p[1] + ry, hints) - (p[1] + ry);
      if (pen <= 0) continue;
      const ux = v[0] + w[1] * rz - w[2] * ry, uy = v[1] + w[2] * rx - w[0] * rz, uz = v[2] + w[0] * ry - w[1] * rx;
      const N = Math.max(0, Math.min(pen, 0.4) * m * 260 - uy * m * 5), f = Math.min(0.35 * N, m * 6) / Math.max(0.5, Math.hypot(ux, uz));
      this.force(-ux * f, N, -uz * f, rx, ry, rz);
    }

    // ---- 積分 ----
    if (!this.frozen) {
      for (let i = 0; i < 3; i++) v[i] += this.F[i] / m * dt;
      const T = this.T, bx = (T[0] * X[0] + T[1] * X[1] + T[2] * X[2]) / this.I[0], by = (T[0] * Y[0] + T[1] * Y[1] + T[2] * Y[2]) / this.I[1], bz = (T[0] * Z[0] + T[1] * Z[1] + T[2] * Z[2]) / this.I[2];
      for (let i = 0; i < 3; i++) w[i] = clamp((w[i] + (X[i] * bx + Y[i] * by + Z[i] * bz) * dt) * (1 - 0.25 * dt), -9, 9);
    } else { v[0] *= 0.9; v[2] *= 0.9; v[1] += this.F[1] / m * dt; const y = w; y[0] *= 0.95; y[1] *= 0.8; y[2] *= 0.95; const T = this.T; for (let i = 0; i < 3; i += 2) w[i] += T[i] / this.I[0] * dt * 0.5; }
    for (let i = 0; i < 3; i++) p[i] += v[i] * dt;
    this.spin(w[0] * dt, w[1] * dt, w[2] * dt);
    this.collide();
    this.track(dt);
  }
  spin(x, y, z) {
    const [a, b, c, d] = this.q, q = this.q;
    q[0] = a + 0.5 * (x * d + y * c - z * b); q[1] = b + 0.5 * (y * d + z * a - x * c); q[2] = c + 0.5 * (z * d + x * b - y * a); q[3] = d + 0.5 * (-x * a - y * b - z * c);
    const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); for (let i = 0; i < 4; i++) q[i] *= l;
    this.axes();
  }
  /** 水平方向の衝突応答。n は押し戻す向き、(cx,cz) は接触点 */
  bump(nx, nz, pen, cx, cz, rest = 0.22, fric = 0.25, ovx = 0, ovz = 0, share = 1, kind = 'hit') {
    const { p, v, w } = this, m = this.spec.mass;
    p[0] += nx * pen * share; p[2] += nz * pen * share;
    const rx = cx - p[0], rz = cz - p[2];
    const ux = v[0] + w[1] * rz - ovx, uz = v[2] - w[1] * rx - ovz, vn = ux * nx + uz * nz;
    if (vn >= 0) return 0;
    const rn = rz * nx - rx * nz, j = -(1 + rest) * vn / (1 / m + rn * rn / this.I[1] * 0.55) * share;
    const tx = -nz, tz = nx, vt = ux * tx + uz * tz, jt = clamp(-vt * m * 0.35, -fric * j, fric * j);
    const jx = nx * j + tx * jt, jz = nz * j + tz * jt;
    v[0] += jx / m; v[2] += jz / m; w[1] += (rz * jx - rx * jz) / this.I[1] * 0.55;
    const imp = j / m;
    if (imp > 0.5) this.events.push({ t: kind, imp, x: cx, y: p[1], z: cz, slide: Math.abs(vt) });
    return imp;
  }
  collide() {
    this.bank = 0;
    const { p, Z, spec, world } = this, tr = world.track, R = spec.tw / 2 + 0.14, L = spec.wb / 2 + 0.72 - R;
    for (let i = -1; i <= 1; i++) {
      const x = p[0] + Z[0] * L * i, z = p[2] + Z[2] * L * i;
      for (const c of world.terrain.collidersNear(x, z)) {
        if (c.down || p[1] < c.y0 || p[1] - 0.3 > c.y1) continue;
        if (c.r !== undefined) {
          const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), pen = R + c.r - d;
          if (pen > 0 && this.roam && c.tree?.s < 0.95 && this.speed > 6) { c.down = true; this.events.push({ t: 'tree', c, x: c.x, z: c.z, y: p[1] }); this.v[0] *= 0.94; this.v[2] *= 0.94; continue; } // 細い木は倒して進む
          if (pen > 0 && d > 1e-4) this.bump(dx / d, dz / d, pen, x - dx / d * R, z - dz / d * R);
        } else {
          const dx = x - c.x, dz = z - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
          const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz);
          let ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez), pen;
          if (d > R) continue;
          if (d > 1e-4) { ex /= d; ez /= d; pen = R - d; }
          else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) { ex = Math.sign(lx) || 1; ez = 0; pen = c.hx - Math.abs(lx) + R; }
          else { ex = 0; ez = Math.sign(lz) || 1; pen = c.hz - Math.abs(lz) + R; }
          const nx = ex * c.c + ez * c.s, nz = -ex * c.s + ez * c.c;
          this.bump(nx, nz, pen, x - nx * R, z - nz * R);
        }
      }
      // 雪壁（柔らかく押し返す）と橋の欄干（硬い）
      if (this.road >= 0 && Math.abs(this.roadD) < 9) {
        const r = tr.nearest(x, z, this.road, this._r || (this._r = {})); if (!r) continue;
        const q = tr.at(r.i), sd = r.d >= 0 ? 1 : -1, wall = sd > 0 ? q.wallL : q.wallR;
        if (!wall || p[1] > r.y + (wall === 2 ? 2.2 : 2.9) || p[1] < r.y - 1.5) continue;
        const pen = Math.abs(r.d) + R - (r.hw + (wall === 2 ? 0.75 : 0.95)); if (pen <= 0 || pen > 3) continue;
        if (wall === 1 && this.roam) { this.bank = Math.max(this.bank, Math.min(1, pen)); continue; } // 雪壁を突き破る
        const nx = -q.lx * sd, nz = -q.lz * sd;
        if (wall === 2) this.bump(nx, nz, pen, x - nx * R, z - nz * R, 0.08, 0.07, 0, 0, 1, 'rail');
        else { this.bump(nx, nz, pen * 0.35, x - nx * R, z - nz * R, 0, 0.05, 0, 0, clamp(0.1 + pen * 0.55, 0, 1), 'bank'); const k = 1 - Math.min(0.012, pen * 0.006); this.v[0] *= k; this.v[2] *= k; this.bank = Math.max(this.bank || 0, Math.min(1, pen * 1.4)); }
      }
    }
  }
  track(dt) {
    const r = this.world.track.nearest(this.p[0], this.p[2], this.road, this._n || (this._n = {}));
    if (r && r.d2 < 1600) { this.road = r.i; this.roadD = r.d; this.s = r.s; this.roadHW = r.hw; } else { this.road = -1; this.roadD = 99; }
    this.upside = this.Y[1] < 0.35 ? this.upside + dt : 0;
  }
}

/** コースを走る自動運転。CPUカーと走行テストで共用する */
export class Autopilot {
  constructor(car, { skill = 1, lane = 0 } = {}) { this.car = car; this.skill = skill; this.lane = lane; this.stuck = 0; }
  update(dt, others = []) {
    const { car, skill } = this, tr = car.world.track, inp = car.input, v = Math.max(car.speed, 3);
    if (car.road < 0) { this.stuck += dt; return; }
    const look = 6 + v * 0.42, i0 = car.road, st = Math.round(look / tr.ds), kq = tr.at(i0 + st + 6);
    let off = clamp(-kq.k * -90, -1, 1) * (kq.hw - 2.4) * 0.6 + this.lane;   // インに寄せる
    for (const o of others) { let ds = o.s - car.s; if (ds < -tr.length / 2) ds += tr.length; if (ds > 1 && ds < 16 && Math.abs(o.roadD - car.roadD) < 2.2) off += (o.roadD > car.roadD ? -2.6 : 2.6); }
    this.off = damp(this.off ?? car.roadD, clamp(off, -kq.hw + 1.7, kq.hw - 1.7), 2.5, dt);
    const g = tr.pose(car.s + look, this.off), dx = g.x - car.p[0], dz = g.z - car.p[2];
    const lx = dx * car.X[0] + dz * car.X[2], lz = dx * car.Z[0] + dz * car.Z[2];
    inp.steer = clamp(Math.atan2(lx, lz) * (2.1 + 14 / v) - car.beta * 0.6, -1, 1);
    let vmax = 99; const a = 10.2 * skill * (car.spec.gripF + 0.02);
    for (let k = 2; k < 60; k += 3) { const q = tr.at(i0 + k), hump = Math.max(0, 2 * q.y - tr.at(i0 + k - 4).y - tr.at(i0 + k + 4).y) / 64, vc = Math.sqrt(Math.min(a / Math.max(Math.abs(q.k), 0.0012), 17 / Math.max(hump, 0.001))); vmax = Math.min(vmax, Math.sqrt(vc * vc + 2 * 6.2 * k * tr.ds)); }
    inp.gas = car.speed < vmax - 0.5 ? 1 : car.speed < vmax + 0.8 ? 0.35 : 0;
    inp.brake = car.speed > vmax + 1.5 ? clamp((car.speed - vmax) / 5, 0.2, 1) : 0;
    inp.hand = 0; inp.boost = car.boost > 0.35 && vmax > car.spec.top * 0.98 && skill > 0.93 ? 1 : 0;
    this.stuck = car.speed < 1.5 ? this.stuck + dt : 0;
  }
}
