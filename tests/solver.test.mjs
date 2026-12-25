import test from 'node:test';
import assert from 'node:assert/strict';
import { phantom, standard } from '../src/phantom.mjs';
import { solve, defaults } from '../src/inverse.mjs';
import { compare } from '../src/verify.mjs';
import { parseCSV, exportCSV, openSession, saveSession, validate } from '../src/io.mjs';

for (const [name, settings] of [
  ['standard', standard],
  ['higher noise', { ...standard, seed: 2026, noise: 0.018 }],
]) {
  test('3D forward model to independent disk fit · ' + name, () => {
    const data = phantom(settings);
    assert.equal(data.times.length, 61);
    assert.deepEqual(Object.keys(data).sort(), ['frames', 'h', 'pitch', 'times', 'w']);
    const { results, mask, depths, noise } = solve(data);
    const { n, extra, mae, rows } = compare(settings.targets, results, data.pitch);
    assert.equal(n, 3);
    assert.equal(extra, 0);
    assert.ok(mae < 0.13);
    assert.ok(Math.abs(noise - settings.noise) < 0.001);
    for (const { t, g } of rows) {
      assert.ok(Math.hypot(t.x - g.x, t.y - g.cy) < 0.4);
      assert.ok(Math.abs(g.d - t.z) < 0.2);
      assert.ok(g.r2 > 0.98);
      assert.ok(g.last < 60 && g.last >= 5);
      assert.ok(g.core.every((i) => mask[i] === g.label && depths[i] > 0.3));
    }
    assert.ok(depths.every((d, i) => mask[i] || d === 0));
  });
}
for (const noise of [0, 0.009])
  test('negative control · ' + noise + ' K', () => {
    const data = phantom({ ...standard, targets: [], noise });
    const { results, depths } = solve(data);
    assert.equal(results.length, 0);
    assert.ok(depths.every((d) => d === 0));
  });
test('unknown single region at another diffusivity', () => {
  const targets = [{ x: 19.2, y: 11.2, z: 1.6, d: 8 }],
    alpha = 2.4;
  const data = phantom({ ...standard, alpha, targets });
  const { results } = solve(data, { ...defaults, alpha });
  assert.equal(results.length, 1);
  assert.ok(Math.abs(results[0].d - 1.6) < 0.15);
  const limited = solve(data, { ...defaults, alpha, max: 1.1 }).results[0];
  assert.match(limited.flag, /边界/);
});
test('ground truth matching is one-to-one and never uses depth as a key', () => {
  const targets = [
    { x: 5, y: 5, z: 1, d: 2 },
    { x: 6, y: 5, z: 2, d: 2 },
  ];
  const v = compare(
    targets,
    [
      { x: 5.1, cy: 5, d: 2 },
      { x: 99, cy: 99, d: 1 },
    ],
    0.4,
  );
  assert.equal(v.n, 1);
  assert.equal(v.mae, 1);
  assert.equal(v.extra, 1);
});

const data = {
  w: 4,
  h: 4,
  pitch: 0.4,
  times: Array.from({ length: 10 }, (_, i) => (i + 1) * 0.05),
  frames: Array.from({ length: 10 }, (_, i) => Float32Array.from({ length: 16 }, (_, j) => i + j / 8)),
};
const raw = exportCSV(data);
test('CSV, TSV and saved session round trip', () => {
  assert.deepEqual(parseCSV('\uFEFF' + raw, 0.4), data);
  assert.deepEqual(parseCSV(raw.replaceAll(',', '\t'), 0.4), data);
  const project = openSession(saveSession(data, defaults, null));
  assert.deepEqual(project, { data, p: defaults, truth: null });
});
test('absolute values use a frame-specific reference', () => {
  const absolute = raw
    .split('\n')
    .map((line, i) => {
      if (i === 0) return line.replace('x0', 'ref_K,x0');
      const [time, y, ...v] = line.split(','),
        ref = 300 + Math.floor((i - 1) / 4);
      return [time, y, ref, ...v.map((n) => +n + ref)].join(',');
    })
    .join('\n');
  assert.deepEqual(parseCSV(absolute, 0.4), data);
  assert.throws(() => parseCSV(absolute.replace(',1,300,', ',1,299,'), 0.4), /参考/);
});
test('incomplete and invalid input is rejected', () => {
  for (const s of [
    '',
    raw.replace('x0', 'x9'),
    raw.replace('0.05,0,', '0.05,2,'),
    raw.replace('0.05,0,', '0.05,0,,'),
    raw.replace('0.05,', '-1,'),
    raw.replace('0.125', 'NaN'),
    raw.split('\n').slice(0, -1).join('\n'),
  ])
    assert.throws(() => parseCSV(s, 0.4));
  assert.throws(() => validate({ ...defaults, min: 8 }));
  assert.throws(() => openSession(saveSession(data, defaults, [{ x: 'bad' }])));
  assert.throws(() => openSession(saveSession({ ...data, pitch: 0 }, defaults, null)));
});
import { sensitivity } from '../src/inverse.mjs';
test('sensitivity refits one calibration factor at a time', () => {
  const d = phantom(standard),
    g = solve(d).results[0];
  const rows = sensitivity(d.times, g, defaults, d.pitch, 0.1);
  assert.equal(rows.length, 6);
  assert.ok(rows.every((v) => Number.isFinite(v.depth) && v.rmse > 0));
  assert.ok(rows[0].depth < g.d && rows[1].depth > g.d);
  assert.equal(rows[2].key, 'pitch');
  assert.equal(rows[5].key, 'ratio');
});
