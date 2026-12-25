import { t as tr } from './i18n.mjs';
const ink = '#93a7be',
  grid = '#283647',
  teal = '#57e3d4',
  amber = '#ffb776',
  base = '#0b131f';
export const colors = ['#60e5d4', '#ffb360', '#b99cff', '#ff82ba', '#87bbff'];
export const label = (i) => String(i).padStart(2, '0');
export const fmt = (n, places = 2) =>
  Number.isFinite(n) ? (+n.toFixed(places) === 0 && n !== 0 ? n.toExponential(1) : n.toFixed(places)) : '—';
function palette(hex) {
  const stops = hex.split(' ').map((h) => [0, 2, 4].map((j) => parseInt(h.slice(j, j + 2), 16)));
  return Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * (stops.length - 1),
      a = Math.min(stops.length - 2, Math.floor(t));
    return stops[a].map((v, j) => Math.round(v + (stops[a + 1][j] - v) * (t - a)));
  });
}
const heat = palette('080c29 211553 50127b 822385 b63676 df4857 f86d36 ffae32 ffea67 fffbc8');
const cool = palette('ffdd76 ff9270 f55492 a264da 477bf6 43c8ed 99f5de');
function text(c, v, x, y, color = ink, align = 'left', size = 11) {
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.font = size + 'px Consolas, "Microsoft YaHei UI", monospace';
  c.fillText(tr(v), x, y);
}
function path(c, points, color, width = 1, dash = []) {
  c.beginPath();
  c.setLineDash(dash);
  c.lineWidth = width;
  c.strokeStyle = color;
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
  c.setLineDash([]);
}
function dot(c, x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}
function tag(c, x, y, s, col, chosen = true) {
  const w = s.length * 7 + 15;
  c.fillStyle = '#091621ec';
  c.strokeStyle = chosen ? col : '#536577';
  c.lineWidth = 1;
  c.beginPath();
  if (c.roundRect) c.roundRect(x - w / 2, y - 10, w, 20, 4);
  else c.rect(x - w / 2, y - 10, w, 20);
  c.fill();
  c.stroke();
  text(c, s, x, y + 1, col, 'center', 11);
}
function canvas(id) {
  const el = document.getElementById(id),
    W = el.clientWidth,
    H = el.clientHeight,
    dpr = Math.min(3, Math.max(2, devicePixelRatio));
  if (!W || !H) return;
  el.width = Math.round(W * dpr);
  el.height = Math.round(H * dpr);
  const c = el.getContext('2d');
  c.scale(el.width / W, el.height / H);
  c.fillStyle = '#111923';
  c.fillRect(0, 0, W, H);
  return { el, c, W, H };
}
export { canvas, text, path, dot, tag, palette, heat, cool, ink, grid, teal, amber, base };
