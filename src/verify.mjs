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
  return { rows, n: used.size, extra: results.length - used.size, mae: used.size ? total / used.size : null };
}
