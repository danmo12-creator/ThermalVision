import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseVolume, volumeSlice } from '../src/fieldview.mjs';
const sample = readFileSync(new URL('../examples/volume.csv', import.meta.url), 'utf8');
test('COMSOL regular synthetic volume identifies units and timing', () => {
  const v = parseVolume(sample, 'mm');
  assert.deepEqual(v.shape, [4, 3, 2]);
  assert.deepEqual(v.timestamps, [0, 0.5, 1]);
  assert.equal(v.min, 300);
  assert.equal(v.max, 315);
  assert.equal(v.coordinateUnit, 'mm');
  assert.equal(v.unit, 'K');
});
test('orthogonal slices use correct axes, orientation and time', () => {
  const v = parseVolume(sample, 'mm');
  const xy = volumeSlice(v, 'XY', 0, 1);
  assert.deepEqual([...xy.values], [305, 306, 307, 308, 303, 304, 305, 306, 301, 302, 303, 304]);
  const xz = volumeSlice(v, 'XZ', 1, 2);
  assert.deepEqual([...xz.values], [310, 311, 312, 313, 304, 305, 306, 307]);
  const yz = volumeSlice(v, 'YZ', 3, 0);
  assert.deepEqual([...yz.values], [309, 311, 313, 303, 305, 307]);
  assert.equal(xz.fixed, 1);
  assert.equal(yz.fixedAxis, 'X');
});
test('confirmation and units: missing or conflicting are rejected, Kelvin and Celsius convert', () => {
  assert.throws(() => parseVolume(sample), /Confirm/);
  assert.throws(() => parseVolume(sample, 'm'), /conflicts/);
  const csv = sample
    .split(/\r?\n/)
    .map((line) => {
      if (line.startsWith('% Length unit')) return '% Length unit,m';
      if (line.startsWith('% X'))
        return '% X,Y,Z,Temperature (degC) @ t=0,Temperature (degC) @ t=0.5,Temperature (degC) @ t=1';
      if (!line || line.startsWith('%')) return line;
      const r = line.split(',').map(Number);
      return r.map((v, i) => (i < 3 ? v / 1000 : v - 273.15)).join(',');
    })
    .join('\n');
  const v = parseVolume(csv, 'm');
  assert.deepEqual(v.coords, [
    [0, 1, 2, 3],
    [0, 1, 2],
    [0, 2],
  ]);
  assert.deepEqual(v.frames[0], parseVolume(sample, 'mm').frames[0]);
});
test('raw times and field labels must be explicit', () => {
  assert.throws(() => parseVolume(sample.replace(/T \(K\)/g, 'Tmax (K)'), 'mm'), /Only T/);
  assert.throws(() => parseVolume(sample.replace(/T \(K\)/g, 'T'), 'mm'), /Only T/);
  assert.throws(() => parseVolume(sample.replace('@ t=0.5', '@ t=0'), 'mm'), /strictly/);
  assert.throws(() => parseVolume(sample.replace('@ t=0.5', ''), 'mm'), /time columns/);
});
test('reject incomplete grids, duplicate coordinates, irregular axis, missing data, negative temperatures', () => {
  let lines = sample.trim().split(/\r?\n/);
  assert.throws(() => parseVolume(lines.slice(0, -1).join('\n'), 'mm'), /Incomplete/);
  assert.throws(
    () => parseVolume([...lines.slice(0, -1), lines[4]].join('\n'), 'mm'),
    /Duplicated|Incomplete/,
  );
  const irregular = sample.replace(/^2,(.*)$/gm, '2.2,$1');
  assert.throws(() => parseVolume(irregular, 'mm'), /regular Cartesian/);
  assert.throws(() => parseVolume(sample.replace('300,301,302', 'NaN,301,302'), 'mm'), /Missing/);
  assert.throws(() => parseVolume(sample.replace('300,301,302', '-1,301,302'), 'mm'), /absolute temperature/);
});
test('quoted CSV metadata and tab-delimited steady grids', () => {
  const lines = sample.trim().split(/\r?\n/);
  const header = lines[3].slice(2).split(',');
  const quoted = [
    ...lines.slice(0, 3),
    '% ' + header.map((h) => JSON.stringify(h)).join(','),
    ...lines.slice(4),
  ].join('\n');
  assert.deepEqual(parseVolume(quoted, 'mm').shape, [4, 3, 2]);
  const steady = [
    ...lines.slice(0, 3).map((l) => l.replace(',', '\t')),
    '% X\tY\tZ\tT (K)',
    ...lines.slice(4).map((l) => l.split(',').slice(0, 4).join('\t')),
  ].join('\n');
  assert.deepEqual(parseVolume(steady, 'mm').timestamps, [null]);
});
