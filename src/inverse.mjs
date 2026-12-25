// Inverse solver: finite diameter pulse echoes, using variable projection
// (the non-negative amplitude has a closed-form minimizer).
export const defaults = { alpha: 1.2, ratio: 1, min: 0.3, max: 4, sigma: 6, area: 9, adaptive: 1 };
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const clamp = (v, l, h) => Math.max(l, Math.min(v, h));
function noiseLevel({ w, h, frames }) {
  const a = [],
    n = w * h;
  for (let k = 0; k < frames.length; k += Math.max(1, Math.ceil(frames.length / 12))) {
    const f = frames[k];
    for (let i = w + 1; i < n; i += Math.max(1, Math.floor(n / 4096))) {
      if (i % w) a.push(Math.abs(f[i] - f[i - 1] - f[i - w] + f[i - w - 1]));
    }
  }
  return Math.max(1e-8, median(a) / 1.34898);
}
function basis(times, d, rho, D, p) {
  const y = new Float64Array(times.length);
  for (let i = 0; i < times.length; i++) {
    const at = p.alpha * times[i],
      q = (d * d) / at;
    let f = 0;
    for (let k = 1; k <= 10; k++) {
      const t = rho ** (k - 1) * Math.exp(-k * k * q);
      f += t;
      if (t < 1e-12) break;
    }
    y[i] = (f * -Math.expm1((-D * D) / (16 * p.ratio * at))) / Math.sqrt(times[i]);
  }
  return y;
}
function amplitude(y, k, last) {
  let dot = 0,
    power = 0;
  for (let i = 0; i <= last; i++) {
    dot += k[i] * y[i];
    power += k[i] * k[i];
  }
  return power < 1e-24 ? 0 : Math.max(0, dot / power);
}
function fit(times, y, D, p) {
  const peak = y.indexOf(Math.max(...y));
  // Stop at the observed peak; later frames test diffusion model mismatch.
  const last = Math.min(times.length - 2, Math.max(5, peak));
  let best = { sse: Infinity };
  function check(d, r) {
    const k = basis(times, d, r, D, p),
      a = amplitude(y, k, last);
    let sse = 0;
    for (let i = 0; i <= last; i++) sse += (a * k[i] - y[i]) ** 2;
    if (sse < best.sse) best = { sse, d, r, a, k };
  }
  let step = Math.log(p.max / p.min) / 64,
    dr = 0.1;
  for (let i = 0; i <= 64; i++) for (let j = 0; j <= 10; j++) check(p.min * Math.exp(i * step), j * dr);
  for (let l = 0; l < 3; l++) {
    const { d, r } = best;
    step /= 4;
    dr /= 4;
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++)
        check(clamp(d * Math.exp(i * step), p.min, p.max), clamp(r + j * dr, 0, 1));
  }
  const { sse, d, r, a, k } = best,
    pred = Array.from(k, (v) => v * a);
  const mean = y.slice(0, last + 1).reduce((a, b) => a + b, 0) / (last + 1);
  let tss = 0,
    late = 0;
  for (let i = 0; i < y.length; i++) {
    if (i <= last) tss += (y[i] - mean) ** 2;
    else late += (y[i] - pred[i]) ** 2;
  }
  const r2 = tss > 1e-18 ? 1 - sse / tss : 0;
  let flag = '';
  if (peak < 5 || peak >= times.length - 2) flag = '峰值靠近时间边界';
  else if (d <= p.min * 1.01 || d >= p.max * 0.99) flag = '深度触及搜索边界';
  else if (r2 < 0.9) flag = '拟合偏差较大';
  else if (Math.sqrt(late / (y.length - last - 1)) > 0.3 * y[peak]) flag = '峰后偏差较大';
  return {
    d,
    r,
    a,
    peak,
    last,
    r2,
    rmse: Math.sqrt(sse / (last + 1)),
    late: Math.sqrt(late / (y.length - last - 1)),
    flag,
    pred,
  };
}
// The half-height contour is an apparent area, not a known lateral
// length in the echo model. Profile that nuisance scale on the rising
// segment. Keep the fixed model unless adding one parameter improves BIC.
function profile(times, y, D, p) {
  const fixed = fit(times, y, D, p);
  const n = fixed.last + 1;
  let best = fixed,
    factor = 1;
  if (p.adaptive && n >= 10 && fixed.rmse > 1e-12) {
    for (let i = 1; i <= 10; i++) {
      const k = 1 + i / 10,
        next = fit(times, y, D * k, p);
      if (next.rmse < best.rmse) {
        best = next;
        factor = k;
      }
    }
    if (2 * n * Math.log(fixed.rmse / Math.max(1e-15, best.rmse)) <= Math.log(n)) {
      best = fixed;
      factor = 1;
    }
  }
  return { ...best, factor, fixedDepth: fixed.d, fixedLate: fixed.late };
}
function detect(data, p, noise) {
  const { w, h, frames, times, pitch } = data,
    n = w * h;
  const peaks = new Float32Array(n),
    smooth = peaks.slice(),
    mask = new Int16Array(n);
  for (let k = 1; k < times.length - 1; k++) {
    const a = frames[k - 1],
      b = frames[k],
      c = frames[k + 1];
    for (let i = 0; i < n; i++) peaks[i] = Math.max(peaks[i], (a[i] + 2 * b[i] + c[i]) * 0.25);
  }
  for (let i = 0; i < n; i++) {
    let s = 0,
      count = 0;
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const pos = i + j * w + k;
        if (pos < 0 || pos >= n || (i % w) + k < 0 || (i % w) + k >= w) continue;
        const m = (j ? 1 : 2) * (k ? 1 : 2);
        s += m * peaks[pos];
        count += m;
      }
    smooth[i] = s / count;
  }
  const candidates = [];
  for (let i = 0; i < n; i++) if (smooth[i] >= noise * p.sigma) candidates.push(i);
  candidates.sort((i, j) => smooth[j] - smooth[i]);
  const groups = [],
    visited = new Uint8Array(n),
    queue = new Int32Array(n);
  for (const seed of candidates) {
    if (visited[seed]) continue;
    const cutoff = Math.max(noise * p.sigma, smooth[seed] * 0.5);
    let head = 0,
      tail = 1,
      sx = 0,
      sy = 0,
      mass = 0,
      edge = false;
    queue[0] = seed;
    visited[seed] = 1;
    function visit(j) {
      if (!visited[j] && smooth[j] >= cutoff) {
        visited[j] = 1;
        queue[tail++] = j;
      }
    }
    while (head < tail) {
      const i = queue[head++],
        x = i % w,
        y = (i / w) | 0,
        v = smooth[i];
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
      mass += v;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) edge = true;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (tail < p.area) continue;
    // Suppress shoulder detections beyond the half-height contour.
    const cx = sx / mass,
      cy = sy / mass,
      rad = Math.sqrt(tail / Math.PI);
    if (groups.some((g) => Math.hypot(g.cx - cx, g.cy - cy) < g.rad * 1.55 + rad)) continue;
    const ids = Array.from(queue.subarray(0, tail));
    groups.push({ cx, cy, rad, ids, edge, seed });
    if (groups.length === 32) break;
  }
  groups.sort((a, b) => a.cx - b.cx);
  const results = [];
  for (const g of groups) {
    const { cx, cy, rad, ids, edge, seed } = g;
    const core = ids.filter(
      (i) => Math.hypot((i % w) + 0.5 - cx, Math.floor(i / w) + 0.5 - cy) <= Math.max(1.1, rad * 0.25),
    );
    if (!core.length) core.push(seed);
    const y = frames.map((f) => core.reduce((s, i) => s + f[i], 0) / core.length);
    const D = rad * 2 * pitch,
      result = profile(times, y, D, p);
    if (edge) result.flag = '区域触及图像边缘';
    if (ids.length > 0.7 * n) result.flag = '疑似整体基线偏移';
    const label = results.length + 1;
    for (const i of ids) mask[i] = label;
    results.push({ ...result, y, ids, core, D, x: cx * pitch, cy: cy * pitch, label });
  }
  return { results, peaks, mask };
}

export function solve(data, p = defaults) {
  const { times, w, h, frames } = data;
  const noise = noiseLevel(data),
    { results, mask, peaks } = detect(data, p, noise);
  // Each pixel in a segmented anomaly gets a separate projected fit.
  const depths = new Float32Array(w * h),
    error = depths.slice(),
    scale = depths.slice();
  let maximum = 0,
    peakFrame = 0,
    power = 0;
  for (let t = 0; t < times.length; t++) {
    let sum = 0;
    for (let i = 0; i < w * h; i++) {
      const val = frames[t][i];
      maximum = Math.max(maximum, Math.abs(val));
      sum += val * val;
    }
    if (sum > power) {
      power = sum;
      peakFrame = t;
    }
  }
  for (const g of results) {
    const templates = Array.from({ length: 72 }, (_, j) => {
      const d = p.min * (p.max / p.min) ** (j / 71),
        k = basis(times, d, g.r, g.D * g.factor, p);
      let norm = 0;
      for (let t = 0; t <= g.last; t++) norm += k[t] * k[t];
      return { d, k, inv: norm > 1e-24 ? 1 / norm : 0 };
    });
    const sig = new Float64Array(times.length);
    const score = new Float64Array(templates.length);
    for (const i of g.ids) {
      let e = 0,
        best = 0;
      for (let t = 0; t <= g.last; t++) {
        sig[t] = frames[t][i];
        e += sig[t] ** 2;
      }
      let j = 0,
        winner = -1;
      for (const { d, k, inv } of templates) {
        let dot = 0;
        for (let t = 0; t <= g.last; t++) dot += sig[t] * k[t];
        score[j++] = dot > 0 ? dot * dot * inv : 0;
        if (score[j - 1] > best) {
          winner = j - 1;
          best = dot * dot * inv;
          depths[i] = d;
          scale[i] = dot * inv;
        }
      }
      // Interpolate the projected score in log depth, then re-evaluate
      // the exact waveform. Never accept an increased squared error.
      if (winner > 0 && winner < score.length - 1) {
        const left = score[winner - 1],
          right = score[winner + 1],
          curv = 2 * best - left - right;
        if (curv > 0) {
          const shift = clamp((right - left) / (2 * curv), -0.5, 0.5);
          const d = templates[winner].d * (p.max / p.min) ** (shift / 71);
          const k = basis(times, d, g.r, g.D * g.factor, p);
          const a = amplitude(sig, k, g.last);
          let loss = 0;
          for (let t = 0; t <= g.last; t++) loss += (sig[t] - a * k[t]) ** 2;
          if (loss < e - best) {
            depths[i] = d;
            scale[i] = a;
            best = e - loss;
          }
        }
      }
      error[i] = Math.sqrt(Math.max(0, e - best) / (g.last + 1));
    }
  }
  return { results, depths, error, mask, peaks, scale, maximum: maximum || 1, peakFrame, noise };
}

// One-factor sensitivity at a fixed ROI. Refit both echo weight and amplitude
// after each perturbation. The results are scenarios, not confidence limits.
export function sensitivity(times, g, p, pitch, fraction) {
  const variants = [
    ['alpha', -fraction],
    ['alpha', fraction],
    ['pitch', -fraction],
    ['pitch', fraction],
    ['ratio', -fraction],
    ['ratio', fraction],
  ];
  return variants.map(([key, change]) => {
    const value = (key === 'pitch' ? pitch : p[key]) * (1 + change);
    const D = key === 'pitch' ? g.D * (1 + change) : g.D;
    const next = fit(times, g.y, D * g.factor, key === 'pitch' ? p : { ...p, [key]: value });
    return { key, change, value, depth: next.d, delta: next.d - g.d, rmse: next.rmse, flag: next.flag };
  });
}
