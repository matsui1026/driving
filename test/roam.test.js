import assert from 'node:assert/strict';
import test from 'node:test';
import { EDGE, SURF } from '../public/src/terrain.js';
import { CARS, DT, Vehicle } from '../public/src/vehicle.js';
import { buildWorld } from '../public/src/world.js';
const world = buildWorld(), { terrain, track } = world;
const car = (spec, x, z, yaw, roam = true) => { const v = new Vehicle(spec, world); v.roam = roam; terrain.height.bank = roam ? 0.3 : 1; v.place(x, terrain.height(x, z), z, yaw); return v; };
/** 点列を追って走る簡単な運転手。詰まったら false */
function follow(v, path, limit) {
  let i = 0, slow = 0;
  for (let t = 0; t < limit; t += DT) {
    while (i < path.length - 1 && Math.hypot(path[i].x - v.p[0], path[i].z - v.p[2]) < 14) i++;
    if (i >= path.length - 1) return { ok: true, t }; const o = path[i], a = Math.atan2(o.x - v.p[0], o.z - v.p[2]) - Math.atan2(v.Z[0], v.Z[2]);
    v.input.steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a)) * 1.8)); v.input.gas = v.speed < 17 ? 1 : 0; v.step(); v.upright(); v.events.length = 0;
    slow = v.speed < 1 ? slow + DT : 0; if (slow > 5) return { ok: false, at: v.p.map((q) => q | 0), i, n: path.length };
  }
  return { ok: false, at: v.p.map((q) => q | 0), i, n: path.length, t: limit };
}
test('全車種が、すべての林間ルートを往復とも走り切れる', () => {
  for (const [k, t] of terrain.trails.entries()) for (const [n, path] of [['行き', t], ['帰り', [...t].reverse()]]) {
    const spec = CARS[(k + (n === '帰り' ? 2 : 0)) % 4], extra = k < 2 ? CARS : [spec, CARS[1]];
    for (const c of new Set(extra)) { const v = car(c, path[1].x, path[1].z, Math.atan2(path[2].x - path[1].x, path[2].z - path[1].z)), r = follow(v, path, 200); assert.ok(r.ok, `${c.name} ルート${k} ${n} ${JSON.stringify(r)}`); }
  }
});
test('フリー走行では雪壁を突き破れ、レース中は押し戻される', () => {
  const s = 4300, p = track.pose(s), side = p.q.wallL === 1 ? 1 : -1, yaw = p.yaw + side * 0.9;
  const run = (roam) => { const v = car(CARS[0], p.x, p.z, yaw, roam); v.v = [Math.sin(yaw) * 16, 0, Math.cos(yaw) * 16]; let far = 0; for (let t = 0; t < 2.5; t += DT) { v.input.gas = 1; v.step(); far = Math.max(far, v.road < 0 ? 40 : Math.abs(v.roadD)); } return far; };
  assert.ok(run(true) > 14, `突破 ${run(true)}`); assert.ok(run(false) < 11, `壁 ${run(false)}`); terrain.height.bank = 1;
});
test('地図の外周は登れない斜面で囲われている', () => {
  for (let a = 0; a < 6.28; a += 0.05) assert.ok(terrain.grid(Math.sin(a) * (EDGE + 60), Math.cos(a) * (EDGE + 60)) > 70);
  const v = car(CARS[3], 960, -160, Math.PI / 2); for (let t = 0; t < 25; t += DT) { v.input.gas = 1; v.input.boost = 1; v.boost = 1; v.step(); } assert.ok(Math.hypot(v.p[0], v.p[2]) < EDGE + 60, String(v.p)); assert.ok(SURF); terrain.height.bank = 1;
});
