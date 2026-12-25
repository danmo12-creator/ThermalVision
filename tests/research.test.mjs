import test from 'node:test';
import assert from 'node:assert/strict';
import { spectrum, phaseCSV } from '../src/phase.mjs';
import { parseCSV } from '../src/io.mjs';
import { compare, parseReference, validationCSV } from '../src/verify.mjs';
const close = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const cube = (times, synth) => ({
  w: 4,
  h: 4,
  pitch: 1,
  times,
  frames: times.map((t, k) => Float32Array.from({ length: 16 }, (_, i) => synth(t, k, i))),
});
test('known temporal cosine: amplitude, signed phase, Hz and thermal length; DC has no phase', () => {
  const times = Array.from({ length: 32 }, (_, i) => (i + 1) * 0.125);
  const d = cube(times, (t, i, j) =>
    j === 0 ? 11 : 5 + 3 * Math.cos((2 * Math.PI * 4 * i) / 32 + Math.PI / 3),
  );
  const s = spectrum(d, 4, 1.2);
  close(s.hz, 1);
  close(s.mu, Math.sqrt(1.2 / Math.PI));
  close(s.amplitude[1], 3);
  close(s.phase[1], 60);
  assert.equal(s.irregular, false);
  assert.equal(s.amplitude[0], 0);
  assert.ok(Number.isNaN(s.phase[0]));
  assert.equal(phaseCSV(d, s).split('\n')[1], '0,0,1,0,');
});
test('irregular samples: interpolation agrees with independent uniform-grid DFT', () => {
  const times = [0.11, 0.19, 0.34, 0.43, 0.62, 0.7, 0.75, 0.93, 1.08, 1.19];
  const d = cube(times, (t) => 2 + 2 * Math.sin(2 * Math.PI * t));
  const s = spectrum(d, 1, 0.7);
  const n = times.length;
  let re = 0,
    im = 0;
  for (let i = 0; i < n; i++) {
    const t = times[0] + (i * (times.at(-1) - times[0])) / (n - 1);
    let j = 0;
    while (j < n - 2 && times[j + 1] < t) j++;
    const frac = (t - times[j]) / (times[j + 1] - times[j]);
    const a = d.frames[j][0] + frac * (d.frames[j + 1][0] - d.frames[j][0]);
    re += (2 / n) * a * Math.cos((-2 * Math.PI * i) / n);
    im += (2 / n) * a * Math.sin((-2 * Math.PI * i) / n);
  }
  assert.equal(s.irregular, true);
  close(s.amplitude[0], Math.hypot(re, im));
  close(s.phase[0], (Math.atan2(im, re) * 180) / Math.PI);
  close(s.maxGap, 0.19);
  for (const b of [0, -1, NaN, 0.2, 5]) assert.throws(() => spectrum(d, b, 1.1));
  assert.throws(() => spectrum(d, 1, Infinity));
  assert.throws(() => spectrum({ ...d, times: [0.11, 0.19, 0.19, ...times.slice(3)] }, 1, 1));
});
test('external reference: one-to-one missed and extra counts; errors only on matched pairs', () => {
  const h = 'x_mm,y_mm,z_mm,diameter_mm\n';
  const d = { w: 8, h: 8, pitch: 1 };
  const ref = parseReference('\uFEFF' + h + '1,2,3,1\n7,7,4,1', d);
  const detections = [
    { x: 1, cy: 2.1, d: 2.5, label: 1 },
    { x: 3, cy: 4, d: 1, label: 2 },
  ];
  const rpt = compare(ref, detections, d.pitch);
  assert.equal(rpt.n, 1);
  assert.equal(rpt.extra, 1);
  close(rpt.mae, 0.5);
  assert.equal(rpt.rows.filter((x) => !x.g).length, 1);
  assert.equal(compare(ref, [], 1).mae, null);
  assert.deepEqual(
    validationCSV(rpt)
      .split('\n')
      .slice(1)
      .map((s) => s.split(',')[0]),
    ['matched', 'missed', 'extra'],
  );
  for (const s of ['NaN,2,2,2', '9,0,1,1', '1,1,0,1', '1,1,1,0', '1,,1,1'])
    assert.throws(() => parseReference(h + s, d));
});
test('converter metadata preserves pitch in the imported dataset; invalid/conflicting values are rejected', () => {
  const rows = ['time_s,y_px,ref_K,x0,x1,x2,x3'];
  for (let i = 1; i <= 10; i++)
    for (let y = 0; y < 4; y++) rows.push([i, y, 300, 301, 302, 300, 298].join(','));
  const input = rows.join('\n');
  assert.deepEqual([...parseCSV(input, 1).frames[0].slice(0, 4)], [1, 2, 0, -2]);
  for (const hint of ['% ThermalVision pixel_pitch_mm,0.25', '# pixel_pitch_mm=0.25'])
    assert.equal(parseCSV(hint + '\n' + input, 0.4).pitch, 0.25);
  assert.throws(() => parseCSV('# pixel_pitch_mm=0.25\n% ThermalVision pixel_pitch_mm,0.1\n' + input, 0.4));
  assert.throws(() => parseCSV('# pixel_pitch_mm=not-a-number\n' + input, 0.4));
});
