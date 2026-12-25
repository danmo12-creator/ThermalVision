import { canvas, text, path, dot, tag, palette, ink, teal, colors, fmt, label } from './draw.mjs';
import { camera, mesh, section, measure } from './mesh.mjs';

const thermal = palette('464aa3 7953d1 b84bba f45878 ff853c ffc34e fff8a2');
const color = (id) => colors[(id - 1) % colors.length];
function plane(c, vertices, style) {
  c.beginPath();
  for (const [x, y] of vertices) c.lineTo(x, y);
  c.closePath();
  c.fillStyle = style;
  c.fill();
}
// Orthographic software rasterizer. The nearest triangle wins per fragment.
// Vertex picking uses the same depth buffer as the rendered image.
function surfaces(box, model, groups, view, cam) {
  const { c, W, H } = box,
    { project: P, scale } = view;
  const { intensity, point, valid } = model;
  const projected = new Array(valid.length);
  let x0 = W,
    y0 = H,
    x1 = 0,
    y1 = 0;
  for (const g of groups)
    for (const i of g.ids) {
      const v = (projected[i] = P(...point(i)));
      x0 = Math.min(x0, v[0]);
      x1 = Math.max(x1, v[0]);
      y0 = Math.min(y0, v[1]);
      y1 = Math.max(y1, v[1]);
    }
  x0 = Math.max(0, Math.floor(x0 - 2));
  y0 = Math.max(0, Math.floor(y0 - 2));
  const w = Math.min(W, Math.ceil(x1 + 2)) - x0,
    h = Math.min(H, Math.ceil(y1 + 2)) - y0;
  if (w <= 0 || h <= 0) return () => -1;
  const res = Math.min(2, Math.sqrt(3600000 / (w * h)));
  const nx = Math.ceil(res * w),
    ny = Math.ceil(res * h),
    n = nx * ny;
  const zbuf = new Float32Array(n).fill(Infinity),
    picks = new Int32Array(n).fill(-1);
  const tile = document.createElement('canvas');
  tile.width = nx;
  tile.height = ny;
  const ctx = tile.getContext('2d'),
    image = ctx.createImageData(nx, ny),
    pixels = image.data;
  const v = projected.map((p) => [(p[0] - x0) * res, (p[1] - y0) * res, p[2] * res]);
  for (const { faces, ids } of groups) {
    for (let j = 0; j < faces.length; j += 3) {
      const a = faces[j],
        b = faces[j + 1],
        d = faces[j + 2];
      const [ax, ay, az] = v[a],
        [bx, by, bz] = v[b],
        [dx, dy, dz] = v[d];
      const ux = bx - ax,
        uy = by - ay,
        uz = bz - az,
        vx = dx - ax,
        vy = dy - ay,
        vz = dz - az;
      const nz = ux * vy - uy * vx;
      if (Math.abs(nz) < 1e-8) continue;
      const normalX = uy * vz - uz * vy,
        normalY = uz * vx - ux * vz;
      const light =
        0.66 +
        (0.45 * Math.abs(0.32 * normalX + 0.44 * normalY + 0.84 * nz)) / Math.hypot(normalX, normalY, nz);
      const l = Math.max(0, Math.floor(Math.min(ax, bx, dx))),
        r = Math.min(nx - 1, Math.ceil(Math.max(ax, bx, dx)));
      const top = Math.max(0, Math.floor(Math.min(ay, by, dy))),
        bottom = Math.min(ny - 1, Math.ceil(Math.max(ay, by, dy)));
      const edgeA = Math.hypot(bx - dx, by - dy) / Math.abs(nz),
        edgeB = Math.hypot(vx, vy) / Math.abs(nz),
        edgeD = Math.hypot(ux, uy) / Math.abs(nz);
      for (let y = top; y <= bottom; y++)
        for (let x = l; x <= r; x++) {
          const sx = x + 0.5 - ax,
            sy = y + 0.5 - ay;
          const wb = (sx * vy - sy * vx) / nz,
            wd = (ux * sy - uy * sx) / nz,
            wa = 1 - wb - wd;
          if (Math.min(wa, wb, wd) < -1e-7) continue;
          const z = az + wb * uz + wd * vz,
            k = x + y * nx;
          if (z >= zbuf[k]) continue;
          zbuf[k] = z;
          const da = sx * sx + sy * sy,
            db = (sx - ux) ** 2 + (sy - uy) ** 2,
            dd = (sx - vx) ** 2 + (sy - vy) ** 2;
          picks[k] = da <= db && da <= dd ? a : db <= dd ? b : d;
          const intensityAt = wa * intensity[a] + wb * intensity[b] + wd * intensity[d];
          const col = thermal[Math.min(255, Math.max(0, Math.round((intensityAt - 0.48) * 490)))];
          const wire = cam.wire && (wa < edgeA * 0.62 || wb < edgeB * 0.62 || wd < edgeD * 0.62);
          const lum = wire ? light * 0.51 : light;
          pixels[4 * k] = lum * col[0];
          pixels[4 * k + 1] = lum * col[1];
          pixels[4 * k + 2] = lum * col[2] + (wire ? 24 : 0);
          pixels[4 * k + 3] = 255;
        }
    }
    // Singletons and edge-on projections remain selectable too.
    for (const i of ids) {
      const [u, y, z] = v[i],
        col = thermal[Math.max(0, Math.min(255, Math.round((intensity[i] - 0.48) * 490)))];
      const sz = faces.length ? 1 : 3;
      for (let a = Math.floor(u) - sz; a <= u + sz; a++)
        for (let b = Math.floor(y) - sz; b <= y + sz; b++) {
          if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
          const k = b * nx + a;
          if (zbuf[k] !== Infinity && (faces.length || z > zbuf[k])) continue;
          zbuf[k] = z;
          picks[k] = i;
          pixels.set([...col, 255], 4 * k);
        }
    }
  }
  ctx.putImageData(image, 0, 0);
  c.drawImage(tile, x0, y0, nx / res, ny / res);
  return (x, y) => {
    const u = Math.floor((x - x0) * res),
      v = Math.floor((y - y0) * res);
    let best = Infinity,
      chosen = -1;
    for (let b = Math.max(0, v - 9); b <= Math.min(ny - 1, v + 9); b++)
      for (let a = Math.max(0, u - 9); a <= Math.min(nx - 1, u + 9); a++) {
        const i = picks[b * nx + a];
        if (i < 0) continue;
        const dist = (a - u) ** 2 + (b - v) ** 2;
        if (dist < best) {
          best = dist;
          chosen = i;
        }
      }
    return chosen;
  };
}
function compass(c, view, x, y, len) {
  const p = view.project,
    o = p(0, 0),
    arr = [p(1, 0), p(0, 1), p(0, 0, 1 / view.z)];
  arr.forEach(([a, b], i) => {
    const dx = ((a - o[0]) * len) / view.scale,
      dy = ((b - o[1]) * len) / view.scale;
    const col = ['#ff8289', '#70e5af', '#69adff'][i];
    if (Math.hypot(dx, dy) < 4) return;
    path(
      c,
      [
        [x, y],
        [x + dx, y + dy],
      ],
      col,
      1.6,
    );
    dot(c, x + dx, y + dy, 2.5, col);
    text(c, 'XYZ'[i], x + dx * 1.4, y + dy * 1.4, col, 'center', 12);
  });
  dot(c, x, y, 3, '#dceaf5');
}
export function scene(s, cam, id) {
  const box = canvas(id);
  if (!box) return;
  const { el, c, W, H } = box,
    large = id === 'cad',
    rich = large && W > 610 && H > 340;
  const m = mesh(s),
    groups = m.groups.filter(({ g }) => !cam.solo || g.label === s.id);
  const v = camera(s, W, H, cam, large);
  const { project: P, L, B, D, ca, sa, cb, sb, scale } = v;
  el.view = v;
  const rect = (d) => [P(0, 0, d), P(L, 0, d), P(L, B, d), P(0, B, d), P(0, 0, d)];
  const nearX = sa >= 0 ? L : 0,
    nearY = ca >= 0 ? B : 0;
  if (large) {
    const grad = c.createRadialGradient(W * 0.48, H * 0.55, 0, W * 0.48, H * 0.55, Math.hypot(W, H) * 0.56);
    grad.addColorStop(0, '#1b3042');
    grad.addColorStop(1, '#0a111b');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#8fbed41f';
    for (let x = 10; x < W; x += 24) for (let y = 10; y < H; y += 24) c.fillRect(x, y, 1, 1);
  }
  const glass = '#9dcaea80';
  plane(c, rect(D), large ? '#11293dce' : '#112b40');
  const ticks = (len) => Math.max(1, Math.min(60, Math.round((len / Math.max(L, B)) * 12)));
  const nx = ticks(L),
    ny = ticks(B);
  for (let k = 0; k <= nx; k++) path(c, [P((k * L) / nx, 0, D), P((k * L) / nx, B, D)], '#79b5d443', 0.72);
  for (let k = 0; k <= ny; k++) path(c, [P(0, (k * B) / ny, D), P(L, (k * B) / ny, D)], '#79b5d443', 0.72);
  path(c, rect(D), glass);
  for (const [x, y] of [
    [0, 0],
    [L, 0],
    [0, B],
    [L, B],
  ])
    path(c, [P(x, y), P(x, y, D)], glass);
  for (let i = 1; i < 4; i++) {
    const d = (D * i) / 4;
    path(
      c,
      [P(nearX, B - nearY, d), P(L - nearX, B - nearY, d), P(L - nearX, nearY, d)],
      '#99c1d73f',
      0.7,
      [3, 4],
    );
  }
  const lx = ca >= 0 ? 0 : L,
    ly = sa >= 0 ? B : 0;
  if (cb * scale * v.z * D > 26) {
    const steps = cb * scale * v.z * D > 103 ? 4 : cb * scale * v.z * D > 48 ? 2 : 1;
    for (let i = 0; i <= steps; i++) {
      const [x, y] = P(lx, ly, (i * D) / steps);
      path(
        c,
        [
          [x - 5, y],
          [x, y],
        ],
        ink,
      );
      text(c, +((D * i) / steps).toPrecision(4), x - 8, y, ink, 'right');
    }
    const [x, y] = P(lx, ly);
    text(c, 'Z / mm', x - 3, y - 17, ink, 'right');
  }
  if (rich) {
    for (let axis = 0; axis < 2; axis++) {
      const len = axis ? B : L;
      const project = (t) => (axis ? P(nearX, t, D) : P(t, nearY, D));
      const [x, y] = project(0),
        [u, q] = project(len);
      const dist = Math.hypot(x - u, y - q);
      if (dist < 130 || Math.abs(q - y) > dist * 0.94) continue;
      const tx = ((y - q) / dist) * Math.sign(u - x),
        ty = Math.abs(u - x) / dist;
      const steps = dist > 350 ? 4 : 2;
      for (let i = 0; i <= steps * 5; i++) {
        const t = (len * i) / (5 * steps),
          [a, b] = project(t);
        path(
          c,
          [
            [a, b],
            [a + tx * (i % 5 ? 3 : 7), b + ty * (i % 5 ? 3 : 7)],
          ],
          '#8ab4c6aa',
          0.9,
        );
        if (i % 5 === 0 && !(axis && t === nearY))
          text(
            c,
            (axis ? 'Y ' : 'X ') + +t.toPrecision(4),
            a + tx * 24,
            b + ty * 20 + 3,
            '#a2bacb',
            'center',
            11,
          );
      }
    }
  }
  // A highlighted acquisition row/column. No interpolation across gaps.
  const slice = large && cam.cut;
  const t = (cam.row + 0.5) * s.data.pitch;
  const ends =
    cam.axis === 'X'
      ? [
          [0, t],
          [L, t],
        ]
      : [
          [t, 0],
          [t, B],
        ];
  if (slice) {
    const [a, b] = ends;
    const planePts = [P(...a), P(...b), P(...b, D), P(...a, D), P(...a)];
    plane(c, planePts, '#5adeca15');
    path(c, planePts, '#67ead586', 1, [5, 4]);
  }
  const pick = surfaces(box, m, groups, v, cam);
  if (slice) {
    let prev;
    for (const sample of section(s, cam.axis, cam.row, cam.solo)) {
      if (sample.id) {
        if (prev?.id === sample.id) {
          const line = [P(...prev.xyz), P(...sample.xyz)];
          path(c, line, '#043344', 4);
          path(c, line, '#86fff1', 1.9);
        } else dot(c, ...P(...sample.xyz).slice(0, 2), 2, teal);
      }
      prev = sample;
    }
  }
  if (sb > 0.1) plane(c, rect(0), '#9aceff08');
  path(c, rect(0), '#a1d5ebbc', 1.1);
  if (large && sb > 0.2) {
    for (let i = 1; i < nx; i++) path(c, [P((i * L) / nx, 0), P((i * L) / nx, B)], '#baedff19', 0.55);
    for (let i = 1; i < ny; i++) path(c, [P(0, (i * B) / ny), P(L, (i * B) / ny)], '#baedff19', 0.55);
  }
  const tags = [];
  for (const { g } of groups.slice().sort((a, b) => (b.g.label === s.id) - (a.g.label === s.id))) {
    const pt = [g.x, g.cy, g.d],
      [u, y] = P(...pt),
      [sx, sy] = P(g.x, g.cy),
      col = color(g.label);
    if (u < -5 || u > W + 5 || y < -5 || y > H + 5) continue;
    if (cam.labels === false) continue;
    path(
      c,
      [
        [u, y],
        [sx, sy],
      ],
      col,
      1.2,
      [3, 3],
    );
    dot(c, sx, sy, 2.8, col);
    dot(c, u, y, 4.2, '#0f1e2d');
    dot(c, u, y, 2.5, '#fff');
    let x = Math.min(W - 57, Math.max(57, sx + (sx > W / 2 ? 1 : -1) * (rich ? 56 : 28))),
      top = Math.max(17, Math.min(sy - (rich ? 29 : 19), y - 17));
    if (sb > 0.97) top = Math.max(17, y - g.D * scale * 0.5 - 16);
    while (tags.some((o) => Math.abs(o.x - x) < 105 && Math.abs(o.top - top) < 23)) top += 24;
    if (top > H - 26 || tags.length >= 10) continue;
    tags.push({ x, top, pt, id: g.label, u, y });
    path(
      c,
      [
        [sx, sy],
        [x, top],
      ],
      col + 'cc',
    );
    tag(c, x, top, label(g.label) + '  ' + fmt(g.d, rich ? 3 : 2) + ' mm', col, g.label === s.id);
  }
  if (!groups.length) text(c, '未检出满足条件的区域', W / 2, H / 2, ink, 'center', 13);
  const points = cam.points || [];
  if (points.length === 2) {
    const [a, b] = points.map((q) => P(...q.xyz));
    path(c, [a, b], '#051923', 4);
    path(c, [a, b], '#ffe185', 1.75, [6, 3]);
    tag(
      c,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2 - 13,
      fmt(measure(points[0].xyz, points[1].xyz).length, 3) + ' mm',
      '#ffe185',
    );
  }
  points.forEach((q, i) => {
    const [x, y] = P(...q.xyz);
    dot(c, x, y, 6, '#091729');
    dot(c, x, y, 3.8, '#ffdf84');
    tag(c, x + 15, y + 14, 'AB'[i], '#ffe185');
  });
  if (rich) compass(c, v, 62, H - 65, 29);
  if (large) {
    const step = 10 ** Math.floor(Math.log10(90 / scale)),
      len = [5, 2, 1].find((k) => k * step * scale <= 96) * step;
    const x = W - 28,
      y = H - 28;
    path(
      c,
      [
        [x - len * scale, y - 5],
        [x - len * scale, y],
        [x, y],
        [x, y - 5],
      ],
      '#ced9e5',
      1.4,
    );
    text(c, +len.toPrecision(3) + ' mm', x - (len * scale) / 2, y - 13, '#d7e5ec', 'center');
    text(c, 'Z ×' + +v.z.toPrecision(3), 15, 17, ink);
  } else {
    text(c, W < 350 ? '拖动旋转' : '拖动旋转 · 滚轮缩放', 14, H - 15, ink);
    text(c, 'Z ×' + +v.z.toPrecision(3), W - 14, H - 15, ink, 'right');
  }
  el.hit = (x, y) => {
    const tag = tags.find((o) => Math.abs(x - o.x) < 50 && Math.abs(y - o.top) < 11);
    const i = tag ? -1 : pick(x, y);
    const ref = tag || (i < 0 ? tags.find((o) => Math.hypot(x - o.u, y - o.y) < 7) : null);
    if (!ref && i < 0) return;
    const id = ref ? ref.id : m.valid[i],
      xyz = ref ? ref.pt : m.point(i);
    return {
      id,
      xyz,
      i,
      tip:
        (ref ? '区域中心 ' : '网格顶点 ') +
        label(id) +
        '\nX ' +
        fmt(xyz[0], 3) +
        '   Y ' +
        fmt(xyz[1], 3) +
        '   Z ' +
        fmt(xyz[2], 3) +
        ' mm',
    };
  };
}
