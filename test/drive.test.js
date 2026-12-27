import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld } from '../public/src/world.js';
import { Vehicle, Autopilot, CARS, DT } from '../public/src/vehicle.js';

const world = buildWorld(), { track, terrain } = world;
const flat = { track: { nearest: () => null, at: () => null, length: 5000 }, terrain: { collidersNear: () => [], height: Object.assign(() => 0, { surf: 0 }) } };
const run = (car, sec, f) => { for (let t = 0; t < sec; t += DT) { f?.(t); car.step(); } };
const finite = (c) => [...c.p, ...c.q, ...c.v, ...c.w].every(Number.isFinite);

test('道路は地形に埋もれず、勾配と曲率が走行可能な範囲にある', () => {
  for (const q of track.S) {
    for (const o of [-1, 0, 1]) { const x = q.x + q.lx * o * q.hw, z = q.z + q.lz * o * q.hw; assert.ok(terrain.grid(x, z) < terrain.height(x, z, q.y + 1, q.i)); }
    assert.ok(Math.abs(1 / q.k) > 25);
    assert.ok(Math.abs(track.at(q.i + 1).y - q.y) / track.ds < 0.22);
  }
});
test('同じシードから常に同じ島ができる（通信対戦の前提）', () => {
  const b = buildWorld(); assert.deepEqual(b.terrain.trees.length, terrain.trees.length);
  assert.deepEqual(b.terrain.H.slice(50000, 60000), terrain.H.slice(50000, 60000));
});
for (const spec of CARS) {
  test(`${spec.name}: 停車が安定し、自動運転で1周できる`, () => {
    const car = new Vehicle(spec, world); car.placeOnTrack(20); run(car, 3);
    assert.ok(car.speed < 0.05, 'rest');
    const ap = new Autopilot(car, { skill: 0.93 }); let t = 0, last = car.s, done = false, off = 0;
    while (t < 200 && !done) { ap.update(DT); car.step(); t += DT; done = last > 4500 && car.s < 500; last = car.s; if (Math.abs(car.roadD) > car.roadHW + 1.5) off += DT; }
    assert.ok(done && t < 160, `lap ${t}`); assert.ok(off < 1, `off ${off}`); assert.ok(finite(car));
  });
  test(`${spec.name}: ドリフトは角度が保たれ、ハンドルを戻すと収束する`, () => {
    const car = new Vehicle(spec, flat); car.place(0, 0, 0, 0); car.v = [0, 0, 28];
    run(car, 4, (t) => { car.input = { steer: 1, gas: 1, brake: 0, hand: t < 0.5 ? 1 : 0, boost: 0 }; });
    const deg = Math.abs(car.beta) * 57.3; assert.ok(deg > 25 && deg < 60, `β ${deg}`); assert.ok(car.speed > 15);
    run(car, 2, () => { car.input.steer = 0; }); assert.ok(Math.abs(car.beta) < 0.05); assert.ok(finite(car));
  });
}
test('乱暴な入力でも破綻しない', () => {
  for (const spec of CARS) {
    const car = new Vehicle(spec, world); car.placeOnTrack(1500); let r = 7;
    run(car, 60, (t) => { if (Math.round(t / DT) % 40 === 0) { const f = () => (r = (r * 16807) % 2147483647) / 2147483647; car.input = { steer: f() * 2 - 1, gas: f() > 0.2 ? 1 : 0, brake: f() > 0.8 ? 1 : 0, hand: f() > 0.7 ? 1 : 0, boost: 1 }; car.boost = 1; } });
    assert.ok(finite(car)); assert.ok(car.speed < 110); assert.ok(car.p[1] > -40);
  }
});
test('雪壁にもたれても止まらず、道の近くに留まる', () => {
  for (const spec of CARS) {
    const car = new Vehicle(spec, world); car.placeOnTrack(700); const o = track.pose(700); car.v = [Math.sin(o.yaw) * 30, 0, Math.cos(o.yaw) * 30]; let far = 0;
    run(car, 3, () => { car.input = { steer: 0.35, gas: 1, brake: 0, hand: 0, boost: 0 }; far = Math.max(far, Math.abs(car.roadD) - car.roadHW); });
    assert.ok(car.speed > 5, `${spec.id} speed ${car.speed}`); assert.ok(far < 6, `${spec.id} far ${far}`);
  }
});
test('クレストで車が浮き、車輪から着地する', () => {
  const car = new Vehicle(CARS[0], world), ap = new Autopilot(car); car.placeOnTrack(1700); const o = track.pose(1700); car.v = [Math.sin(o.yaw) * 45, 0, Math.cos(o.yaw) * 45]; let air = 0;
  run(car, 7, () => { ap.update(DT); air = Math.max(air, car.air); }); assert.ok(air > 0.35, `air ${air}`); assert.ok(car.Y[1] > 0.7);
});
test('湖の氷上へ出られて、道より滑る', () => {
  const o = track.S.find((q) => q.type === 'shore' && q.x > 0), x = o.x - o.lx * 60, z = o.z - o.lz * 60; terrain.height(x, z); assert.equal(terrain.height.surf, 2); assert.equal(o.wallR, 0);
});
