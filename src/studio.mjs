import { canvas, text, path, dot, colors, ink, teal, fmt, label } from './draw.mjs';
import { measure, mesh, section, sectionCSV, iso, zoomAt, obj, camera } from './mesh.mjs';
import { scene } from './scene.mjs';
import { download } from './outputs.mjs';
import { t as tr } from './i18n.mjs';

const $ = (id) => document.getElementById(id);
const studio = $('studio'),
  cad = $('cad'),
  plot = $('profile');
let s, cam, select, drag, needsDraw;
const current = () => s?.result.results[s.id - 1];
const col = (id) => colors[(id - 1) % colors.length];
const clamp = (i, l, h) => Math.max(l, Math.min(h, i));
function assignCamera(view) {
  Object.assign(cam, iso, view);
  markView(view === iso ? 'iso' : view.side);
}
function markView(name) {
  for (const b of $('views').children) b.classList.toggle('on', b.dataset.side === name);
}
function fit() {
  assignCamera(iso);
  redraw();
}
function focus() {
  const g = current();
  if (!g) return;
  const W = cad.clientWidth,
    H = cad.clientHeight;
  Object.assign(cam, { px: 0, py: 0, zoom: 1 });
  const base = camera(s, W, H, cam, true);
  cam.zoom = clamp((Math.min(W, H) * 0.68) / (base.scale * g.D), 1, 24);
  const p = camera(s, W, H, cam, true).project(g.x, g.cy, g.d);
  cam.px = W / 2 - p[0];
  cam.py = H / 2 - p[1];
  redraw();
}
function readout() {
  $('measure').setAttribute('aria-pressed', cam.measuring);
  cad.classList.toggle('measuring', cam.measuring);
  $('navHelp').textContent = tr(
    cam.measuring
      ? '点选网格顶点或编号标签 · 再点一次开始新测量'
      : '拖动旋转 · 滚轮缩放 · 右键平移 · 双击复位',
  );
  $('clear').disabled = !cam.points.length;
  const [a, b] = cam.points;
  let html = '';
  for (const [i, p] of cam.points.entries()) {
    html +=
      '<code>' +
      'AB'[i] +
      ' · ' +
      (p.i < 0 ? '中心' : '顶点') +
      ' ' +
      label(p.id) +
      '<br>' +
      p.xyz.map((v) => fmt(v, 3)).join('　') +
      '</code>';
  }
  if (b) {
    const { delta, length } = measure(a.xyz, b.xyz);
    html +=
      '<code>ΔX, ΔY, ΔZ / mm<br>' +
      delta.map((v) => fmt(v, 3)).join('　') +
      '</code><strong>' +
      fmt(length, 3) +
      ' mm</strong>';
  } else
    html += a
      ? '请点选第二个位置。'
      : cam.measuring
        ? '请选择起点。点击编号标签可捕捉区域中心。'
        : '开启两点测量，在曲面上选取起点与终点。';
  $('readout').innerHTML = tr(html);
}
function stats() {
  const g = current(),
    m = mesh(s);
  $('roiList').innerHTML = s.result.results
    .map(
      ({ label: i }) =>
        '<button style="--c:' +
        col(i) +
        '" data-id="' +
        i +
        '" class="' +
        (i === s.id ? 'on' : '') +
        '"><i class="badge" style="background:var(--c)"></i>' +
        label(i) +
        '</button>',
    )
    .join('');
  $('solo').disabled = $('focusROI').disabled = $('measure').disabled = !g;
  $('obj').disabled = !m.groups.some((r) => (!cam.solo || r.g === g) && r.ids.length);
  $('solo').setAttribute('aria-pressed', cam.solo);
  if (!g) {
    $('details').textContent = tr('未检出满足条件的区域');
    return;
  }
  const model = m.groups[s.id - 1];
  $('details').innerHTML = tr(
    [
      ['中心埋深', '<strong>' + fmt(g.d, 3) + ' mm</strong>'],
      ['中心 X / Y', fmt(g.x, 2) + ' / ' + fmt(g.cy, 2) + ' mm'],
      ['表观直径', fmt(g.D, 3) + ' mm'],
      ['顶点 / 三角面', model.ids.length + ' / ' + model.faces.length / 3],
      ['像素深度范围', fmt(model.lo, 3) + ' – ' + fmt(model.hi, 3)],
      ['横向尺度系数', '× ' + fmt(g.factor, 1)],
      ['固定尺度埋深', fmt(g.fixedDepth, 3) + ' mm'],
    ]
      .map(([k, val]) => '<div class="stat">' + k + '<b class="mono">' + val + '</b></div>')
      .join('') + (g.flag ? '<div class="warn">⚠ ' + g.flag + '</div>' : ''),
  );
}
function moveSlice(val) {
  const { w, h, pitch } = s.data,
    x = cam.axis === 'X',
    max = (x ? h : w) - 1;
  const g = current();
  const pos = g ? (x ? g.cy : g.x) : (max * pitch) / 2;
  cam.row = clamp(Math.round(val ?? pos / pitch - 0.5), 0, max);
  $('row').max = max;
  $('row').value = cam.row;
  $('coord').textContent = x ? 'Y' : 'X';
  const field = $('plane');
  field.min = pitch / 2;
  field.max = (max + 0.5) * pitch;
  field.step = pitch;
  field.value = +((cam.row + 0.5) * pitch).toPrecision(12);
  for (const b of $('axis').children) b.classList.toggle('on', b.dataset.axis === cam.axis);
  redraw();
}
function choose(id) {
  if (!id || id === s.id) return;
  select(id);
  stats();
  moveSlice();
  if (cam.solo || cam.zoom > 2) focus();
}
function snap(q) {
  if (!q?.id) return;
  if (cam.measuring) {
    if (cam.points.length === 2) cam.points = [];
    cam.points.push(q);
    readout();
    redraw();
  } else choose(q.id);
}
function profile() {
  const box = canvas('profile');
  if (!box) return;
  const { c, W, H } = box,
    { w, h, pitch } = s.data,
    x = cam.axis === 'X';
  const samples = section(s, cam.axis, cam.row, cam.solo);
  const span = (x ? w : h) * pitch,
    D = s.p.max,
    left = 56,
    right = W - 22,
    top = 14,
    bottom = H - 27;
  const X = (n) => left + ((right - left) * n) / span,
    Y = (z) => top + ((bottom - top) * z) / D;
  const count = W > 670 ? 8 : 4;
  for (let i = 0; i <= count; i++) {
    const n = (span * i) / count,
      u = X(n);
    path(
      c,
      [
        [u, top],
        [u, bottom],
      ],
      '#2a3c50',
      1,
      [2, 4],
    );
    text(c, +n.toPrecision(4), u, bottom + 14, ink, 'center');
  }
  for (let i = 0; i <= 4; i++) {
    const z = (i * D) / 4,
      v = Y(z);
    path(
      c,
      [
        [left, v],
        [right, v],
      ],
      i ? '#273747' : '#506277',
    );
    if (!(i % 2) || H > 143) text(c, +z.toPrecision(4), left - 9, v, ink, 'right');
  }
  text(c, cam.axis + ' / mm', left - 14, bottom + 14, ink, 'right');
  text(c, 'Z ↓', 8, top, teal);
  let last,
    valid = false;
  for (const sample of samples) {
    if (!sample.id) {
      last = null;
      continue;
    }
    valid = true;
    const { xyz, id } = sample;
    const pt = [X(xyz[x ? 0 : 1]), Y(xyz[2])];
    if (last && last.id === id) path(c, [last.pt, pt], col(id), 1.55);
    dot(c, ...pt, W / samples.length > 6 ? 2.15 : 1, col(id));
    last = { id, pt };
  }
  if (!valid) text(c, '此剖面没有有效顶点', W / 2, H / 2, ink, 'center', 12);
  plot.hit = (u) => {
    const p = samples[Math.floor(((u - left) / (right - left)) * samples.length)];
    if (!p?.id) return;
    return {
      ...p,
      tip: 'X ' + fmt(p.xyz[0], 3) + '   Y ' + fmt(p.xyz[1], 3) + '   Z ' + fmt(p.xyz[2], 3) + ' mm',
    };
  };
}
function draw() {
  if (!studio.open || !s) return;
  scene(s, cam, 'cad');
  $('stZoom').textContent = Math.round(cam.zoom * 100) + '%';
}
function redraw() {
  if (!studio.open || !s) return;
  $('stHover').hidden = true;
  profile();
  draw();
}
function schedule() {
  if (needsDraw) return;
  needsDraw = requestAnimationFrame(() => {
    needsDraw = 0;
    draw();
  });
}
export function openStudio(state, onSelect) {
  s = state;
  select = onSelect;
  cam = s.inspect ??= {
    ...iso,
    labels: true,
    wire: true,
    cut: true,
    z: 0,
    axis: 'X',
    measuring: false,
    points: [],
  };
  if (cam.id !== s.id) {
    cam.id = s.id;
    cam.row = undefined;
    Object.assign(cam, iso);
    markView('iso');
  }
  for (const key of ['cut', 'wire', 'labels']) $(key).checked = cam[key];
  $('zscale').value = cam.z;
  studio.showModal();
  stats();
  readout();
  moveSlice(cam.row);
  $('cadView').parentElement.parentElement.scrollTop = 0;
}
$('stClose').onclick = () => studio.close();
studio.onclose = () => {
  if (cam) cam.id = s.id;
  drag = null;
  s = null;
};
$('roiList').onclick = (e) => choose(+e.target.closest('button')?.dataset.id);
$('views').onclick = (e) => {
  const side = e.target.dataset.side;
  if (!side) return;
  assignCamera(
    {
      iso,
      top: { side, yaw: 0, tilt: Math.PI / 2 },
      front: { side, yaw: 0, tilt: 0 },
      right: { side, yaw: Math.PI / 2, tilt: 0 },
    }[side],
  );
  redraw();
};
$('axis').onclick = (e) => {
  if (!e.target.dataset.axis) return;
  cam.axis = e.target.dataset.axis;
  moveSlice();
};
$('row').oninput = (e) => moveSlice(+e.target.value);
$('plane').onchange = (e) => moveSlice(e.target.value ? +e.target.value / s.data.pitch - 0.5 : cam.row);
$('plane').onkeydown = (e) => {
  if (e.key === 'Enter') e.target.blur();
};
$('saveCut').onclick = () =>
  download(
    'section-' + cam.axis + 'Z-' + cam.row + '.csv',
    sectionCSV(section(s, cam.axis, cam.row, cam.solo)),
    'text/csv',
  );
$('obj').onclick = () =>
  download(
    'ThermalVision' + (cam.solo ? '-ROI-' + label(s.id) : '') + '.obj',
    obj(s, cam.solo),
    'text/plain',
  );
$('fit').onclick = fit;
$('focusROI').onclick = focus;
$('solo').onclick = () => {
  cam.solo = !cam.solo;
  cam.points = [];
  readout();
  stats();
  if (cam.solo) focus();
  else fit();
};
$('zscale').onchange = (e) => {
  cam.z = +e.target.value;
  cam.px = cam.py = 0;
  cam.zoom = 1;
  redraw();
};
for (const key of ['wire', 'cut', 'labels'])
  $(key).onchange = (e) => {
    cam[key] = e.target.checked;
    redraw();
  };
$('measure').onclick = () => {
  cam.measuring = !cam.measuring;
  readout();
};
$('clear').onclick = () => {
  cam.points = [];
  readout();
  redraw();
};
function zoom(f, x = cad.clientWidth / 2, y = cad.clientHeight / 2) {
  if (!cad.view) return;
  zoomAt(cam, cad.view, x, y, f);
  $('stHover').hidden = true;
  draw();
}
$('closer').onclick = () => zoom(1.3);
$('farther').onclick = () => zoom(1 / 1.3);
cad.onwheel = (e) => {
  e.preventDefault();
  zoom(Math.exp(-clamp(e.deltaY, -500, 500) * 0.0014), e.offsetX, e.offsetY);
};
cad.oncontextmenu = (e) => e.preventDefault();
cad.ondblclick = () => {
  if (!cam.measuring) fit();
};
cad.onpointerdown = (e) => {
  drag = { ...cam, x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey, pointer: e.pointerId };
  cad.setPointerCapture(e.pointerId);
  $('stHover').hidden = true;
};
cad.onpointerup = (e) => {
  if (!drag || drag.pointer !== e.pointerId) return;
  if (!drag.moved && !drag.pan) snap(cad.hit?.(e.offsetX, e.offsetY));
  drag = null;
};
cad.onpointercancel = () => (drag = null);
cad.onpointermove = (e) => {
  if (!drag) return hover(e);
  if (drag.pointer !== e.pointerId) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) < 3 && !drag.moved) return;
  drag.moved = true;
  if (drag.pan) {
    cam.px = drag.px + dx;
    cam.py = drag.py + dy;
  } else {
    cam.yaw = drag.yaw + dx * 0.008;
    cam.tilt = clamp(drag.tilt + dy * 0.007, 0, Math.PI / 2);
    markView('');
  }
  schedule();
};
function hover(e) {
  const q = e.target.hit?.(e.offsetX, e.offsetY),
    el = $('stHover');
  el.hidden = !q;
  if (!q) return;
  el.textContent = tr(q.tip);
  const bounds = cad.getBoundingClientRect();
  el.style.left = clamp(e.clientX - bounds.left + 14, 5, bounds.width - el.offsetWidth - 4) + 'px';
  el.style.top = clamp(e.clientY - bounds.top + 16, 5, bounds.height - el.offsetHeight - 4) + 'px';
}
plot.onpointermove = hover;
plot.onclick = (e) => snap(plot.hit?.(e.offsetX));
plot.onpointerleave = cad.onpointerleave = () => ($('stHover').hidden = true);
const watch = new ResizeObserver(redraw);
watch.observe(cad);
watch.observe(plot);
