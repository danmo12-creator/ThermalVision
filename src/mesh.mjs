// Model coordinates in mm. Pixel index is the vertex key. Unsampled
// space and disconnected labels never receive interpolated surfaces.
const cache = new WeakMap();
export function mesh(s) {
  const {
    data: { w, h, pitch },
    result: r,
  } = s;
  if (cache.has(r)) return cache.get(r);
  const count = w * h,
    valid = new Uint8Array(count),
    intensity = new Float32Array(count);
  const point = (i) => [((i % w) + 0.5) * pitch, (Math.floor(i / w) + 0.5) * pitch, r.depths[i]];
  const groups = r.results.map((g) => {
    const ids = [],
      faces = [];
    let peak = 1e-12,
      lo = Infinity,
      hi = 0;
    for (const i of g.ids)
      if (r.depths[i] > 0 && Number.isFinite(r.depths[i])) {
        valid[i] = g.label;
        ids.push(i);
        peak = Math.max(peak, r.peaks[i]);
        lo = Math.min(lo, r.depths[i]);
        hi = Math.max(hi, r.depths[i]);
      }
    for (const i of ids) intensity[i] = r.peaks[i] / peak;
    return { g, ids, faces, lo, hi };
  });
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const a = y * w + x,
        b = a + 1,
        c = a + w,
        d = c + 1;
      // Diagonal with the smaller depth discontinuity in a complete cell.
      if (
        valid[a] &&
        valid[a] === valid[d] &&
        (valid[b] !== valid[a] ||
          valid[c] !== valid[a] ||
          Math.abs(r.depths[a] - r.depths[d]) <= Math.abs(r.depths[b] - r.depths[c]))
      ) {
        const f = groups[valid[a] - 1].faces;
        if (valid[b] === valid[a]) f.push(a, d, b);
        if (valid[c] === valid[a]) f.push(a, c, d);
      } else if (valid[b] && valid[b] === valid[c]) {
        const f = groups[valid[b] - 1].faces;
        if (valid[a] === valid[b]) f.push(a, c, b);
        if (valid[d] === valid[b]) f.push(b, c, d);
      }
    }
  const model = { point, valid, groups, intensity };
  cache.set(r, model);
  return model;
}
export function measure(a, b) {
  const delta = b.map((v, k) => v - a[k]);
  return { delta, length: Math.hypot(...delta) };
}
export function section(s, axis, row, solo = false) {
  const { w, h } = s.data,
    m = mesh(s),
    x = axis === 'X';
  const samples = [];
  for (let t = 0; t < (x ? w : h); t++) {
    const i = x ? row * w + t : t * w + row;
    const id = m.valid[i];
    samples.push({ id: solo && id !== s.id ? 0 : id, i, xyz: m.point(i) });
  }
  return samples;
}
export function sectionCSV(samples) {
  return (
    'x_mm,y_mm,id,estimated_depth_mm\n' +
    samples.map(({ id, xyz: [x, y, z] }) => [x, y, id || '', id ? z : ''].join(',')).join('\n')
  );
}
export function obj(s, solo = false) {
  const { groups, point, valid } = mesh(s),
    idx = new Int32Array(valid.length);
  const out = [
    '# ThermalVision | mm | x right, y up, z toward viewer',
    '# v = (x, -y, -depth) | unscaled estimated open surfaces | no inferred thickness',
  ];
  let n = 0;
  for (const { g, ids, faces } of groups) {
    if (!ids.length || (solo && g.label !== s.id)) continue;
    out.push('o ROI_' + String(g.label).padStart(2, '0'));
    for (const i of ids) {
      const [x, y, z] = point(i);
      idx[i] = ++n;
      out.push('v ' + x + ' ' + -y + ' ' + -z);
    }
    for (let k = 0; k < faces.length; k += 3)
      out.push('f ' + idx[faces[k]] + ' ' + idx[faces[k + 1]] + ' ' + idx[faces[k + 2]]);
    if (!faces.length) for (const i of ids) out.push('p ' + idx[i]);
  }
  return n ? out.join('\n') + '\n' : '';
}
export const iso = { yaw: 0.5, tilt: 0.57, zoom: 1, px: 0, py: 0 };
export function camera(s, W, H, cam, large = false) {
  const { w, h, pitch } = s.data;
  const L = w * pitch,
    B = h * pitch,
    D = s.p.max,
    { yaw: a, tilt: b } = cam;
  const z = cam.z || (0.39 * Math.min(L, B)) / D,
    sa = Math.sin(a),
    ca = Math.cos(a),
    sb = Math.sin(b),
    cb = Math.cos(b);
  const spanX = L * Math.abs(ca) + B * Math.abs(sa),
    spanY = sb * (L * Math.abs(sa) + B * Math.abs(ca)) + z * D * cb;
  const padding = large && W > 700 ? 172 : Math.min(84, W * 0.22);
  const base = Math.min((W - padding) / spanX, Math.max(40, H - (large ? 123 : 78)) / spanY);
  const scale = base * cam.zoom,
    cx = W / 2 + cam.px + 5,
    cy = H / 2 + cam.py + (large ? 6 : -4);
  const project = (x, y, d = 0) => {
    const dx = x - L / 2,
      dy = y - B / 2,
      v = sa * dx + ca * dy,
      zv = (d - D / 2) * z;
    return [cx + scale * (ca * dx - sa * dy), cy + scale * (sb * v + cb * zv), scale * (sb * zv - cb * v)];
  };
  return { project, cx, cy, L, B, D, scale, z, ca, sa, sb, cb };
}
export function zoomAt(cam, view, x, y, amount) {
  const next = Math.max(0.35, Math.min(24, cam.zoom * amount));
  cam.px += (x - view.cx) * (1 - next / cam.zoom);
  cam.py += (y - view.cy) * (1 - next / cam.zoom);
  cam.zoom = next;
}
