// Match on position only, never on depth. Assign the closest admissible pairs first.
export function compare(truth, results, pitch) {
  const candidates = [];
  for (const target of truth)
    for (const g of results) {
      const distance = Math.hypot(g.x - target.x, g.cy - target.y);
      if (distance <= Math.max(target.d / 2, pitch)) candidates.push({ distance, target, g });
    }
  const used = new Set(),
    matched = new Map();
  for (const { target, g } of candidates.sort((a, b) => a.distance - b.distance)) {
    if (used.has(g) || matched.has(target)) continue;
    used.add(g);
    matched.set(target, g);
  }
  const rows = truth.map((t) => ({ t, g: matched.get(t) }));
  const total = rows.reduce((sum, { t, g }) => sum + (g ? Math.abs(g.d - t.z) : 0), 0);
  return {
    rows,
    unmatched: results.filter((g) => !used.has(g)),
    n: used.size,
    extra: results.length - used.size,
    mae: used.size ? total / used.size : null,
  };
}

export function parseReference(text, { w, h, pitch }) {
  const [head, ...lines] = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/);
  if (head.trim() !== 'x_mm,y_mm,z_mm,diameter_mm' || !lines.length || lines.length > 32)
    throw Error('请按模板提供 1–32 个参考缺陷');
  return lines.map((line) => {
    const v = line.split(',').map((n) => (n.trim() ? Number(n) : NaN));
    const [x, y, z, d] = v;
    if (
      v.length !== 4 ||
      !v.every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      x > w * pitch ||
      y > h * pitch ||
      z <= 0 ||
      d <= 0
    )
      throw Error('请检查坐标范围、深度和直径');
    return { x, y, z, d };
  });
}
export function validationCSV(report) {
  return [
    'status,x_mm,y_mm,z_mm,diameter_mm,id,estimated_x_mm,estimated_y_mm,estimated_z_mm,error_mm',
    ...report.rows.map(({ t, g }) =>
      [g ? 'matched' : 'missed', t.x, t.y, t.z, t.d, g?.label, g?.x, g?.cy, g?.d, g ? g.d - t.z : ''].join(
        ',',
      ),
    ),
    ...report.unmatched.map((g) => ['extra', '', '', '', '', g.label, g.x, g.cy, g.d, ''].join(',')),
  ].join('\n');
}
