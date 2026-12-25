import { defaults } from './inverse.mjs';
const number = (v) =>
  typeof v === 'number'
    ? Number.isFinite(v)
    : typeof v === 'string' &&
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim()) &&
      Number.isFinite(+v);
const fail = (msg) => {
  throw Error(msg);
};
export function validate(p) {
  for (const [key, low, high, label] of [
    ['alpha', 0.0001, 10000, '热扩散率'],
    ['ratio', 0.01, 100, '扩散率比'],
    ['min', 0.001, 999, '最小深度'],
    ['max', 0.002, 1000, '最大深度'],
    ['area', 1, 65536, '最小面积'],
    ['sigma', 3, 1000, '检出阈值'],
  ]) {
    if (!number(p[key]) || p[key] < low || p[key] > high)
      fail(label + ' 应在 ' + low + ' 到 ' + high + ' 之间');
  }
  if (![0, 1].includes(p.adaptive)) fail('无效的拟合模式');
  if (!Number.isInteger(p.area)) fail('最小面积需要是整数');
  if (p.max <= p.min) fail('最大深度应大于最小深度');
}
export function checkPitch(pitch) {
  if (!number(pitch) || pitch < 0.0001 || pitch > 1000) fail('像素间距应在 0.0001 到 1000 mm 之间');
}
function dimensions(w, h, count) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || Math.min(w, h) < 4 || Math.max(w, h) > 512)
    fail('每帧宽和高需在 4 到 512 像素之间');
  if (count < 10 || count > 512) fail('需要 10 到 512 个不同的时间点');
  if (w * h * count > 4000000) fail('数据超过 400 万个采样点，请先裁剪或降采样');
}
export function parseCSV(raw, pitch) {
  checkPitch(pitch);
  // Both research converters record the calibrated pitch. Re-solving from
  // the interface still allows an explicit manual calibration override.
  const hints = Array.from(
    raw.matchAll(/^[#%]\s*(?:ThermalVision\s+)?pixel_pitch_mm\s*[=,]\s*([^\r\n]+)\s*$/gim),
    (m) => m[1].trim(),
  );
  if (hints.length) {
    for (const v of hints) checkPitch(v);
    if (hints.some((v) => Number(v) !== Number(hints[0]))) fail('Conflicting pixel_pitch_mm metadata');
    pitch = Number(hints[0]);
  }
  const lines = raw
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*[#%]/.test(l));
  if (!lines.length) fail('文件为空');
  const split = lines[0].includes('\t') ? '\t' : ',';
  const fields = lines[0]
    .toLowerCase()
    .split(split)
    .map((s) => s.trim());
  const absolute = fields[2] === 'ref_k',
    start = absolute ? 3 : 2,
    w = fields.length - start;
  if (fields[0] !== 'time_s' || fields[1] !== 'y_px' || !fields.slice(start).every((s, i) => s === 'x' + i))
    fail('表头应为 time_s,y_px,x0,x1,… 或 time_s,y_px,ref_K,x0,x1,…，可下载示例核对');
  if (w < 4 || w > 512) fail('宽度应为 4–512 像素');
  let h = 0,
    row = 0,
    t = -1,
    temp = [];
  const frames = [],
    times = [];
  function flush() {
    if (t === -1) return;
    if (!h) h = row;
    if (row !== h) fail('时间 ' + t + ' s 的行数与首帧不同');
    frames.push(Float32Array.from(temp));
    temp = [];
    row = 0;
  }
  let reference;
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(split);
    if (f.length !== fields.length || !f.every(number)) fail('第 ' + (i + 1) + ' 行有空值、非数值或列数错误');
    const next = +f[0];
    if (next <= 0 || next > 1e9 || next < t) fail('时间须为正数（秒），并按帧递增');
    if (t !== next) {
      flush();
      t = next;
      times.push(t);
      if (times.length > 512) fail('超过 512 帧');
      reference = absolute ? +f[2] : 0;
    }
    if (absolute && reference !== +f[2]) fail('同一帧必须使用同一参考温度');
    if (+f[1] !== row++) fail('第 ' + (i + 1) + ' 行的 y_px 应逐帧从 0 连续编号');
    if (row > 512 || w * i > 4000000) fail('帧过高或总采样点超过 400 万');
    for (let k = start; k < f.length; k++) {
      const v = +f[k] - reference;
      if (!Number.isFinite(v) || Math.abs(v) > 1e6) fail('温差超出可处理范围');
      temp.push(v);
    }
  }
  flush();
  dimensions(w, h, times.length);
  return { w, h, times, frames, pitch };
}
export function exportCSV({ w, h, times, frames }) {
  const rows = ['time_s,y_px,' + Array.from({ length: w }, (_, i) => 'x' + i).join(',')];
  frames.forEach((f, t) => {
    for (let y = 0; y < h; y++)
      rows.push(times[t] + ',' + y + ',' + f.subarray(y * w, (y + 1) * w).join(','));
  });
  return rows.join('\n');
}
export function saveSession(data, p, truth) {
  return JSON.stringify({
    format: 'thermalvision-1',
    p,
    truth,
    data: { ...data, frames: data.frames.map((f) => Array.from(f)) },
  });
}
export function openSession(text) {
  const obj = JSON.parse(text);
  if (obj?.format !== 'thermalvision-1') fail('文件不是 ThermalVision 项目');
  const { w, h, pitch, times, frames } = obj.data;
  if (!Array.isArray(times) || !Array.isArray(frames) || frames.length !== times.length) fail('帧数量不匹配');
  dimensions(w, h, times.length);
  checkPitch(pitch);
  if (
    !Number.isFinite(pitch) ||
    times.some((v, i) => !Number.isFinite(v) || v <= 0 || v > 1e9 || (i && times[i - 1] >= v))
  )
    fail('时间或像素间距无效');
  const p = Object.fromEntries(
    Object.keys(defaults).map((k) => [k, Number(k === 'adaptive' && obj.p[k] === undefined ? 0 : obj.p[k])]),
  );
  validate(p);
  if (
    frames.some(
      (f) =>
        !Array.isArray(f) || f.length !== w * h || f.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e6),
    )
  )
    fail('温差数据损坏');
  const truth = obj.truth;
  if (
    truth != null &&
    (!Array.isArray(truth) ||
      truth.length > 32 ||
      truth.some((t) => !['x', 'y', 'z', 'd'].every((k) => Number.isFinite(t[k]) && t[k] > 0 && t[k] < 1e6)))
  )
    fail('真值参数损坏');
  return { data: { w, h, pitch, times, frames: frames.map((f) => Float32Array.from(f)) }, p, truth };
}
