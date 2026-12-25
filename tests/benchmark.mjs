import { phantom, standard } from '../src/phantom.mjs';
import { solve, defaults } from '../src/inverse.mjs';
import { compare } from '../src/verify.mjs';
import assert from 'node:assert/strict';
const suite = [standard, { ...standard, noise: 0.018, seed: 2026 }];
for (let i = 0; i < 12; i++) {
  const z = [0.8, 1.2, 1.6, 2, 2.2, 2.6][i % 6],
    d = i < 6 ? 6.4 : 10;
  suite.push({
    ...standard,
    targets: [{ x: 17.3 + i * 0.3, y: 10.7, z, d }],
    alpha: i % 2 ? 0.8 : 1.9,
    noise: i % 3 ? 0.012 : 0.006,
    seed: 400 + i,
  });
}
let count = 0,
  total = 0,
  extras = 0,
  better = 0,
  err0 = 0,
  err = 0,
  late0 = 0,
  late = 0;
for (const [i, s] of suite.entries()) {
  const data = phantom(s);
  const { results } = solve(data, { ...defaults, alpha: s.alpha });
  const { rows, mae, extra } = compare(s.targets, results, data.pitch);
  console.log('Case', i, 'MAE', mae?.toFixed(5), 'extra', extra);
  for (const { g, t } of rows) {
    console.log(
      ' z, D, fixed, adaptive, k, postpeak mK',
      t.z,
      t.d,
      g?.fixedDepth.toFixed(5),
      g?.d.toFixed(5),
      g?.factor,
      (g?.late * 1000).toFixed(2),
    );
    if (i < 2) continue;
    total++;
    if (!g) continue;
    count++;
    err0 += Math.abs(g.fixedDepth - t.z);
    err += Math.abs(g.d - t.z);
    better += +(Math.abs(g.fixedDepth - t.z) > Math.abs(g.d - t.z));
    late0 += g.fixedLate;
    late += g.late;
  }
  if (i >= 2) extras += extra;
}
console.log({
  total,
  count,
  extras,
  better,
  MAE_fixed: err0 / count,
  MAE_profile: err / count,
  post_fixed: late0 / count,
  post_profile: late / count,
});
assert.equal(count, 12);
assert.equal(extras, 0);
assert.ok(err < err0);
