import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// iPhone（Metal）は pow(0,x)・pow(負,2)・逆向き smoothstep で不正値を出し、画面全体が白黒に潰れる
test('シェーダーに iPhone で壊れる計算式が残っていない', () => {
  for (const f of readdirSync(new URL('../public/src/', import.meta.url))) {
    readFileSync(new URL(`../public/src/${f}`, import.meta.url), 'utf8').split('\n').forEach((l, i) => {
      for (const m of l.matchAll(/(?<![\w.])pow\(\s*(?!max\()/g)) assert.fail(`${f}:${i + 1} 生の pow: ${l.slice(m.index, m.index + 50)}`);
      for (const m of l.matchAll(/smoothstep\(\s*(-?[\d.]+),\s*(-?[\d.]+),/g)) assert.ok(+m[1] < +m[2], `${f}:${i + 1} 逆向き: ${m[0]}`);
    });
  }
});
