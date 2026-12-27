import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { Remote, sanitize, cleanName } from '../public/src/net.js';
import { start } from '../server/server.js';
const st = (t, x, vx = 0, o = {}) => ({ t, u: 'a', n: 'A', c: 0, k: 0, p: [x, 1, 0], q: [0, 0, 0, 1], v: [vx, 0, 0], w: 0, s: 0, f: 0, ...o });

test('不正な受信データを通さない', () => {
  for (const b of [null, 1, 'x', {}, st(1, NaN), st(1, 1e9), st(1, 0, 0, { q: [0, 0, 0, 0] }), st(1, 0, 0, { p: [0, 0] }), st('x', 0)]) assert.equal(sanitize(b), null);
  const s = sanitize(st(1, 0, 0, { n: '<b>' + 'あ'.repeat(40) + '\u202e', c: 999, r: { i: 'z', a: 5, l: 99 } })); assert.equal(s.n.length, 12); assert.equal(s.c, 9); assert.equal(s.r.l, 5); assert.equal(cleanName('  \u0000 '), 'ドライバー');
});
test('遅延・ゆらぎ・欠落・時計ずれがあっても滑らかに補間する', () => {
  const r = new Remote('x'); let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, q = [], v = 30, skew = -54321; let worst = 0, prev = null;
  for (let t = 0; t < 6000; t += 5) {
    if (t % 50 === 0 && rnd() > 0.1) q.push({ at: t + 60 + rnd() * 50, s: sanitize(st(t + skew + 1e6, v * t / 1000, v)) });
    for (const m of q.splice(0)) if (m.at <= t) r.push(m.s, t); else q.push(m);
    if (t > 1500) { const x = r.sample(t).p[0]; if (prev !== null) worst = Math.max(worst, Math.abs(x - prev - v * 0.005)); prev = x; assert.ok(Math.abs(v * t / 1000 - x) < 9, 'lag'); }
  }
  assert.ok(worst < 0.25, `jump ${worst}`);
});
test('サーバーが同じ部屋にだけ中継し、退室を知らせ、公開フォルダの外を見せない', async () => {
  const s = await start(0, '127.0.0.1'), url = `ws://127.0.0.1:${s.port}/ws?room=`, open = (r) => new Promise((ok) => { const w = new WebSocket(url + r); w.got = []; w.on('message', (m) => w.got.push(JSON.parse(m))); w.on('open', () => ok(w)); }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = await open('aa'), b = await open('aa'), c = await open('bb'); a.send(JSON.stringify(st(1, 5))); a.send('こわれた'); await wait(80);
  assert.equal(b.got.length, 1); assert.equal(b.got[0].d.p[0], 5); assert.equal(c.got.length, 0); assert.equal(a.got.length, 0);
  const late = await open('aa'); await wait(50); assert.equal(late.got.length, 1, '途中参加にも最新状態が届く'); a.close(); await wait(80); assert.ok(b.got.some((m) => m.x === b.got[0].i));
  const more = await Promise.all(Array.from({ length: 14 }, () => open('full'))); await wait(80); assert.equal(more.filter((w) => w.readyState === 1).length, 12);
  assert.equal((await fetch(`http://127.0.0.1:${s.port}/..%2fpackage.json`)).status, 403);
  s.close();
});
