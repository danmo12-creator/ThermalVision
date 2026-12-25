import {
  canvas,
  text,
  path,
  dot,
  tag,
  heat,
  cool,
  ink,
  grid,
  teal,
  amber,
  base,
  colors,
  fmt,
  label,
} from './draw.mjs';
export { colors, fmt, label } from './draw.mjs';
import { scene } from './scene.mjs';
function bar(c, x, y, w, low, high, unit, pal) {
  const grad = c.createLinearGradient(x, 0, x + w, 0);
  for (let i = 0; i < 256; i += 5) grad.addColorStop(i / 255, 'rgb(' + pal[i] + ')');
  c.fillStyle = grad;
  c.fillRect(x, y - 3, w, 6);
  text(c, fmt(low), x - 9, y, ink, 'right');
  text(c, fmt(high) + ' ' + unit, x + w + 9, y);
}
function raster(w, h, vals, max, min, pal, mask) {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const c = out.getContext('2d'),
    img = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const u = Math.min(255, Math.max(0, Math.round((255 * (vals[i] - min)) / (max - min))));
    const [r, g, b] = pal[u];
    const a = mask && !mask[i] ? 0 : 255;
    img.data.set([r, g, b, a], 4 * i);
  }
  c.putImageData(img, 0, 0);
  return out;
}
function contours(c, s, x, y, k) {
  const {
    data: { w, h },
    result: { results, mask },
    id,
  } = s;
  for (const g of results) {
    const col = g.label === id ? '#f3fffe' : '#dfebffbc';
    c.strokeStyle = col;
    c.lineWidth = g.label === id ? 1.55 : 1;
    c.beginPath();
    for (const i of g.ids) {
      const u = x + (i % w) * k,
        v = y + Math.floor(i / w) * k;
      if (!(i % w) || mask[i - 1] !== g.label) {
        c.moveTo(u, v);
        c.lineTo(u, v + k);
      }
      if (i % w === w - 1 || mask[i + 1] !== g.label) {
        c.moveTo(u + k, v);
        c.lineTo(u + k, v + k);
      }
      if (i < w || mask[i - w] !== g.label) {
        c.moveTo(u, v);
        c.lineTo(u + k, v);
      }
      if (i >= w * (h - 1) || mask[i + w] !== g.label) {
        c.moveTo(u, v + k);
        c.lineTo(u + k, v + k);
      }
    }
    c.stroke();
  }
}
export function map(s, side = 'frame') {
  if (side === 'depth' && s.mode === '3d') return block(s);
  const box = canvas(side);
  if (!box) return;
  const { el, c, W, H } = box,
    {
      data: { w, h, frames, pitch },
      result: r,
    } = s;
  const raw = side === 'frame',
    depth = s.mode === 'depth';
  const values = raw ? frames[s.t] : depth ? r.depths : r.error;
  const pal = raw || !depth ? heat : cool;
  const k = Math.min((W - 64) / w, (H - 74) / h);
  const ww = w * k,
    hh = h * k,
    x = (W - ww) / 2 + 9,
    y = (H - hh - 46) / 2;
  const low = raw ? s.floor : depth ? s.p.min : 0,
    high = raw ? r.maximum : depth ? s.p.max : s.maxError;
  const img = raster(w, h, values, high, low, pal, raw ? null : r.mask);
  c.fillStyle = base;
  c.fillRect(x, y, ww, hh);
  c.imageSmoothingEnabled = raw;
  c.drawImage(img, x, y, ww, hh);
  const axis = (v) => Number(v.toPrecision(3));
  for (let i = 0; i <= 4; i++) {
    const a = x + (ww * i) / 4,
      b = y + (hh * i) / 4;
    path(
      c,
      [
        [a, y + hh],
        [a, y + hh + 4],
      ],
      ink,
    );
    path(
      c,
      [
        [x - 4, b],
        [x, b],
      ],
      ink,
    );
    if (i % 2 === 0 || ww > 180) text(c, axis((w * pitch * i) / 4), a, y + hh + 15, ink, 'center');
    if (i % 2 === 0 || hh > 110) text(c, axis((h * pitch * i) / 4), x - 7, b, ink, 'right');
  }
  if (x + ww + 35 < W) text(c, 'mm', x + ww + 19, y + hh + 15);
  else text(c, 'mm', x - 10, y + hh + 15, ink, 'right');
  c.strokeStyle = '#7f91b44c';
  c.lineWidth = 1;
  c.strokeRect(x, y, ww, hh);
  const tags = [];
  if (s.mark) {
    contours(c, s, x, y, k);
    for (const g of r.results) {
      const u = x + (g.x / pitch) * k,
        v = y + (g.cy / pitch) * k;
      const color = colors[(g.label - 1) % colors.length];
      dot(c, u, v, 4, '#0a131c');
      dot(c, u, v, 2.6, color);
      const tx = Math.max(
        20,
        Math.min(W - 24, u + (g.x / pitch > w * 0.68 ? -1 : 1) * ((g.D * 0.4 * k) / pitch + 16)),
      );
      const ty = Math.max(y + 10, v - (g.D * 0.36 * k) / pitch - 12);
      path(
        c,
        [
          [u, v],
          [tx, ty],
        ],
        '#e0ecf6bb',
      );
      tags.push({ tx, ty, id: g.label });
      tag(c, tx, ty, label(g.label), color, g.label === s.id);
    }
  }
  if (!raw && !r.results.length) text(c, '未检出满足条件的区域', W / 2, H / 2 - 20, ink, 'center', 13);
  const bw = Math.max(80, Math.min(W - 180, ww * 0.7));
  bar(c, (W - bw) / 2 - 10, H - 15, bw, low, high, raw || !depth ? 'K' : 'mm', pal);
  el.hit = (u, v) => {
    for (const t of tags)
      if (Math.abs(u - t.tx) < 15 && Math.abs(v - t.ty) < 10) return { id: t.id, tip: '区域 ' + label(t.id) };
    const i = Math.floor((u - x) / k),
      j = Math.floor((v - y) / k);
    if (i < 0 || i >= w || j < 0 || j >= h) return;
    const z = i + j * w,
      m = r.mask[z],
      value = raw || m ? fmt(values[z], 3) + (raw || !depth ? ' K' : ' mm') : '未分区';
    return {
      id: m,
      tip:
        'x ' +
        fmt((i + 0.5) * pitch) +
        '   y ' +
        fmt((j + 0.5) * pitch) +
        ' mm\n' +
        (raw ? 'ΔT ' : depth ? 'z ' : 'RMSE ') +
        value,
    };
  };
}
function block(s) {
  scene(s, s.cam, 'depth');
}
export function graph(s) {
  const box = canvas('curve');
  if (!box) return;
  const { c, el, W, H } = box,
    g = s.result.results[s.id - 1],
    { times } = s.data;
  const left = 56,
    right = W - 17,
    top = 15,
    bottom = H - 28;
  if (!g) {
    text(c, '未检出异常，无法拟合响应曲线', W / 2, H / 2, ink, 'center', 13);
    el.hit = () => null;
    return;
  }
  const maxT = times.at(-1),
    maxY = Math.max(...g.y, ...g.pred, 1e-7) * 1.12,
    minY = Math.min(0, ...g.y, -maxY * 0.045);
  const X = (t) => left + ((right - left) * t) / maxT,
    Y = (v) => bottom - ((bottom - top) * (v - minY)) / (maxY - minY);
  const point = (v, i) => [X(times[i]), Y(v)],
    edge = X(times[g.last]);
  c.fillStyle = '#51d5cc08';
  c.fillRect(left, top, edge - left, bottom - top);
  for (let j = 0; j <= 3; j++) {
    const val = minY + ((maxY - minY) * j) / 3,
      y = Y(val);
    path(
      c,
      [
        [left, y],
        [right, y],
      ],
      grid,
    );
    text(c, fmt(val), left - 8, y, ink, 'right');
  }
  const n = W < 420 ? 4 : 6;
  for (let j = 0; j <= n; j++) {
    const t = (j * maxT) / n,
      x = X(t);
    path(
      c,
      [
        [x, top],
        [x, bottom],
      ],
      grid,
      0.7,
      [3, 3],
    );
    text(c, j === n ? 't / s' : +t.toPrecision(2), x, bottom + 15, ink, j === n ? 'right' : 'center');
  }
  text(c, 'ΔT / K', left - 8, bottom + 15, ink, 'right');
  const xs = g.pred.map(point);
  path(c, xs.slice(0, g.last + 1), amber, 2.2);
  path(c, xs.slice(g.last), amber, 1.9, [5, 4]);
  for (let i = 0; i < times.length; i++) {
    const [x, y] = point(g.y[i], i);
    dot(c, x, y, 2.6, teal);
    dot(c, x, y, 1.2, base);
  }
  const [tx, ty] = point(g.y[s.t], s.t);
  path(
    c,
    [
      [tx, top],
      [tx, bottom],
    ],
    '#c1d0e6ad',
    1,
    [3, 3],
  );
  dot(c, tx, ty, 5, teal);
  dot(c, tx, ty, 2.3, base);
  el.hit = (x) => {
    let t = 0;
    for (let j = 1; j < times.length; j++) if (Math.abs(X(times[j]) - x) < Math.abs(X(times[t]) - x)) t = j;
    return {
      t,
      tip:
        fmt(times[t], 3) +
        ' s · ' +
        (t <= g.last ? '拟合段' : '外推段') +
        '\n观测 ' +
        fmt(g.y[t], 4) +
        ' K\n模型 ' +
        fmt(g.pred[t], 4) +
        ' K',
    };
  };
}
