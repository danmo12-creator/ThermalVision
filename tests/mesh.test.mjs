import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mesh, obj, section, measure, camera, iso, zoomAt } from '../src/mesh.mjs';
const s = {
  data: { w: 3, h: 2, pitch: 0.5 },
  p: { max: 4 },
  id: 1,
  result: {
    results: [
      { label: 1, ids: [0, 1, 3, 4] },
      { label: 2, ids: [2, 5] },
    ],
    peaks: [1, 1, 1, 1, 1, 1],
    depths: [1, 2, 3, 1, 2, 0],
  },
};
test('No bridging labels or invalid depth, unscaled OBJ in mm', () => {
  const m = mesh(s);
  assert.equal(m.groups[0].faces.length, 6);
  assert.equal(m.groups[1].faces.length, 0);
  assert.deepEqual(
    section(s, 'X', 1).map((p) => p.id),
    [1, 1, 0],
  );
  assert.deepEqual(
    section(s, 'Y', 2).map((p) => p.id),
    [2, 0],
  );
  assert.match(obj(s), /v 0.25 -0.25 -1/);
  assert.doesNotMatch(obj(s, true), /ROI_02/);
  assert.equal(measure([0, 0, 0], [3, 4, 12]).length, 13);
});
test('Cursor-centered zoom preserves the projected point', () => {
  const c = { ...iso, z: 1 };
  const v = camera(s, 800, 500, c);
  const p = [1, 0.25, 2.1],
    [x, y] = v.project(...p);
  zoomAt(c, v, x, y, 2);
  const [u, t] = camera(s, 800, 500, c).project(...p);
  assert.ok(Math.hypot(x - u, y - t) < 1e-8);
});
