// Forward model only. The inverse solver never sees barriers or this grid.
export const standard = {
  alpha: 1.2,
  noise: 0.009,
  seed: 19,
  targets: [
    { x: 10, y: 8, z: 1.4, d: 9 },
    { x: 24, y: 15, z: 2, d: 10.4 },
    { x: 30, y: 5, z: 1, d: 5.2 },
  ],
};

export function phantom({ alpha, noise, seed, targets }, progress = () => {}) {
  const w = 96,
    h = 56,
    n = w * h,
    nz = 34,
    pitch = 0.4,
    dz = 0.2;
  // Insulated cell-centred finite volumes. Reflecting lateral faces are
  // handled explicitly. An adiabatic disk cancels vertical heat exchange.
  const dt = 0.84 / (2 * alpha * (2 / pitch ** 2 + 1 / dz ** 2));
  const a = (alpha * dt) / pitch ** 2,
    b = (alpha * dt) / dz ** 2;
  const mask = [];
  for (const { x, y, z, d } of targets) {
    const level = Math.round(z / dz);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (((i + 0.5) * pitch - x) ** 2 + ((j + 0.5) * pitch - y) ** 2 <= (d / 2) ** 2)
          mask.push((level - 1) * n + j * w + i);
  }
  let u = new Float64Array(n * nz),
    v = u.slice(),
    ref = new Float64Array(nz),
    r = ref.slice();
  u.fill(2.4 / dz, 0, n);
  ref[0] = u[0]; // flash energy / volumetric heat capacity (K mm)
  const frames = [],
    times = [];
  let state = seed | 0;
  const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) + 1) / 4294967297;
  const normal = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(Math.PI * 2 * rand());
  const pattern = Float32Array.from({ length: n }, () => normal() * noise * 0.18);
  const steps = Math.round(10 / alpha / dt);
  const take = new Set(Array.from({ length: 65 }, (_, i) => Math.round(5 * Math.pow(steps / 5, i / 64))));
  for (let s = 1; s <= steps; s++) {
    for (let k = 0; k < nz; k++) {
      const up = k > 0 ? -n : 0,
        dn = k < nz - 1 ? n : 0;
      r[k] = ref[k] + b * (ref[Math.max(k - 1, 0)] + ref[Math.min(k + 1, nz - 1)] - 2 * ref[k]);
      for (let y = 0; y < h; y++) {
        const L = y > 0 ? -w : 0,
          R = y < h - 1 ? w : 0;
        for (let i = k * n + y * w, end = i + w; i < end; i++) {
          const f = u[i];
          v[i] =
            f +
            a * (u[i === end - w ? i : i - 1] + u[i + 1 === end ? i : i + 1] + u[i + L] + u[i + R] - 4 * f) +
            b * (u[i + up] + u[i + dn] - 2 * f);
        }
      }
    }
    for (let i = 0; i < mask.length; i++) {
      const j = mask[i],
        q = b * (u[j] - u[j + n]);
      v[j] += q;
      v[j + n] -= q;
    }
    [u, v] = [v, u];
    [ref, r] = [r, ref];
    if (take.has(s)) {
      times.push(s * dt);
      frames.push(
        Float32Array.from(u.subarray(0, n), (val, i) => val - ref[0] + pattern[i] + noise * normal()),
      );
    }
    if (s % 40 === 0) progress(s / steps);
  }
  return { w, h, pitch, times, frames };
}
