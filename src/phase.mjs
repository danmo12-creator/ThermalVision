// DFT at one positive frequency. Fold linear interpolation into the weights
// so the entire resampled cube never needs to be materialized.
export function spectrum({ w, h, times, frames }, bin, alpha) {
  const n = times.length,
    step = (times[n - 1] - times[0]) / (n - 1);
  if (!Number.isInteger(bin) || bin < 1 || bin > Math.floor((n - 1) / 2))
    throw Error('Invalid frequency bin');
  if (!(step > 0 && Number.isFinite(step) && Number.isFinite(alpha) && alpha > 0))
    throw Error('Invalid time or diffusivity');
  const cos = new Float64Array(n),
    sin = new Float64Array(n);
  let k = 0,
    irregular = false,
    maxGap = 0;
  for (let i = 0; i < n; i++) {
    const time = times[0] + i * step;
    if (i) {
      const gap = times[i] - times[i - 1];
      if (!(gap > 0)) throw Error('Invalid frame times');
      maxGap = Math.max(gap, maxGap);
      if (Math.abs(gap - step) > step * 1e-6) irregular = true;
    }
    while (k < n - 2 && times[k + 1] < time) k++;
    const u = Math.min(1, Math.max(0, (time - times[k]) / (times[k + 1] - times[k])));
    const a = (-2 * Math.PI * i * bin) / n;
    for (let j = 0; j < 2; j++) {
      const scale = (2 * (j ? u : 1 - u)) / n;
      cos[k + j] += scale * Math.cos(a);
      sin[k + j] += scale * Math.sin(a);
    }
  }
  const count = w * h,
    re = new Float64Array(count),
    im = new Float64Array(count);
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < count; j++) {
      const delta = frames[i][j] - frames[0][j];
      re[j] += delta * cos[i];
      im[j] += delta * sin[i];
    }
  }
  const amplitude = new Float32Array(count),
    phase = new Float32Array(count);
  let peak = 0;
  for (let j = 0; j < count; j++) {
    const a = Math.hypot(re[j], im[j]);
    peak = Math.max(peak, a);
    amplitude[j] = a;
    phase[j] = a < 1e-12 ? NaN : (Math.atan2(im[j], re[j]) * 180) / Math.PI;
  }
  const hz = bin / (n * step);
  return { hz, mu: Math.sqrt(alpha / (Math.PI * hz)), maxGap, irregular, peak, amplitude, phase };
}
export function phaseCSV({ w, h }, s) {
  const rows = ['x_px,y_px,frequency_Hz,amplitude_K,phase_deg'];
  for (let i = 0; i < w * h; i++)
    rows.push(
      [i % w, Math.floor(i / w), s.hz, s.amplitude[i], Number.isFinite(s.phase[i]) ? s.phase[i] : ''].join(
        ',',
      ),
    );
  return rows.join('\n');
}
