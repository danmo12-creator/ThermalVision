import { t as tr, languageSwitcher } from './i18n.mjs';
import { research } from './research.mjs';
import { openStudio } from './studio.mjs';
import { iso, zoomAt } from './mesh.mjs';
import { compare } from './verify.mjs';
import { defaults, sensitivity } from './inverse.mjs';
import { standard } from './phantom.mjs';
import { map, graph, colors, label, fmt } from './plots.mjs';
import { validate, checkPitch, saveSession } from './io.mjs';
import { source, download, resultsCSV, png, pack } from './outputs.mjs';
import { icon, mountIcons } from './icons.mjs';
const $ = (id) => document.getElementById(id),
  on = (id, fn) => ($(id).onclick = fn);
mountIcons();
let state,
  worker,
  toastTimer,
  playing,
  speed = 1;
const workerURL = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
const dialog = $('dialog');
const say = (msg) => {
  $('toast').textContent = tr(msg);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
};
function show(title, content) {
  pause();
  $('dtitle').textContent = tr(title);
  $('content').innerHTML = tr(content);
  dialog.showModal();
  dialog.scrollTop = 0;
}
on('research', () => research(state, show));
on('close', () => dialog.close());
dialog.onclick = (e) => {
  if (e.target === dialog) {
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.close();
  }
};
const fields = Object.keys(defaults);
function values() {
  return Object.fromEntries(fields.map((k) => [k, Number($(k).value)]));
}
function setFields(p, pitch) {
  fields.forEach((k) => ($(k).value = p[k]));
  $('pitch').value = pitch;
}
const dirty = () => {
  $('dirty').hidden =
    !state || (!fields.some((k) => +$(k).value !== state.p[k]) && +$('pitch').value === state.data.pitch);
};
[...fields, 'pitch'].forEach((k) => ($(k).oninput = dirty));
on('reset', () => {
  setFields(defaults, state?.data.pitch ?? 0.4);
  dirty();
});
function cancel() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  $('busy').hidden = true;
}
on('cancel', cancel);
function start({ simulation, file, name, params, spacing } = {}) {
  pause();
  const p = params ?? values(),
    pitch = spacing ?? +$('pitch').value;
  try {
    validate(p);
    checkPitch(pitch);
    if (file?.size > 100 * 1024 ** 2) throw Error('文件超过 100 MiB，请裁剪或降采样');
  } catch (e) {
    say(e.message);
    return;
  }
  cancel();
  dialog.close();
  $('busy').hidden = false;
  $('task').textContent = tr(simulation ? '正在计算三维热扩散' : file ? '正在读取数据' : '正在拟合热响应');
  $('busy').querySelector('progress').value = 0.03;
  $('cancel').hidden = !state;
  const fail = (msg) => {
    cancel();
    say(msg);
    if (!state) $('filename').textContent = tr('未加载 · 请重新模拟');
  };
  try {
    worker = new Worker(workerURL);
    worker.onerror = (e) => fail('计算中断：' + e.message);
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(data.error);
      if (data.progress != null) {
        $('busy').querySelector('progress').value = data.progress;
        if (data.progress >= 0.8) $('task').textContent = tr('正在拟合热响应');
        return;
      }
      cancel();
      const { result: r, truth } = data;
      let floor = 0,
        maxError = 0;
      for (const f of data.data.frames) for (const v of f) floor = Math.min(floor, v);
      for (const v of r.error) maxError = Math.max(maxError, v);
      const keep = !simulation && !file && state;
      state = {
        ...data,
        simulated: simulation ? true : keep ? state.simulated : false,
        mode: state?.mode || '3d',
        mark: state?.mark ?? true,
        cam: keep ? { ...state.cam } : { ...iso },
        id: r.results.length ? 1 : 0,
        t: keep ? state.t : r.peakFrame,
        floor,
        maxError: maxError || 1,
        name: name || file?.name || state?.name || '模拟试样',
      };
      setFields(data.p, data.data.pitch);
      dirty();
      updateDataset();
      if (r.results.length === 32) say('仅保留信号最强的 32 个候选区');
      render();
      if (!keep && simulation === standard && location.hash === '#3d') openStudio(state, select);
      if (file && !file.name.endsWith('.json')) say('已导入，请确认热扩散率和像素间距符合当前试样');
    };
    worker.postMessage({
      data: simulation || file ? null : state?.data,
      truth: state?.truth,
      file,
      simulation,
      p,
      pitch,
    });
  } catch (e) {
    fail(e.message);
  }
}
on('run', () => (state ? start() : loadDemo()));
function updateDataset() {
  const { data, truth, result: r } = state;
  const { w, h, pitch, times } = data;

  $('filename').textContent = state.simulated ? tr(state.name) : state.name;
  $('filename').title = state.simulated ? tr(state.name) : state.name;
  $('shape').textContent = tr(
    w + ' × ' + h + ' px  ·  ' + times.length + ' 帧  ·  ' + fmt(times.at(-1)) + ' s',
  );
  $('type').textContent = tr(truth ? '模拟' : '导入');
  $('verify').hidden = !truth;
  $('example').lastChild.textContent = tr(truth ? '下载示例 CSV' : '下载温差 CSV');
  $('timeline').max = times.length - 1;
  $('count').textContent = r.results.length;
  $('info').innerHTML = [
    ['拟合模型', state.p.adaptive ? '圆盘 · 自适应尺度' : '圆盘 · 固定尺度'],
    ['估计噪声', fmt(r.noise * 1000, 2) + ' mK'],
    ['视场 / mm', fmt(w * pitch, 1) + ' × ' + fmt(h * pitch, 1)],
  ]
    .map(([k, v]) => '<div class="stat">' + tr(k) + '<b class="mono">' + tr(v) + '</b></div>')
    .join('');
}
function render() {
  if (!state) return;
  const { result: r, id } = state,
    g = r.results[id - 1];
  $('rows').innerHTML = tr(
    r.results.length
      ? '<table><thead><tr><th>编号</th><th>深度 / mm</th><th>表观直径 / mm</th><th>拟合 R²</th></tr></thead><tbody>' +
          r.results
            .map(
              (o, i) =>
                '<tr tabindex="0" data-id="' +
                o.label +
                '" class="' +
                (o === g ? 'chosen' : '') +
                '"><td><i class="badge" style="background:' +
                colors[i % colors.length] +
                '"></i>' +
                label(o.label) +
                (o.flag ? ' *' : '') +
                '</td><td>' +
                fmt(o.d) +
                '</td><td>' +
                fmt(o.D) +
                '</td><td>' +
                fmt(o.r2, 4) +
                '</td></tr>',
            )
            .join('') +
          '</tbody></table>'
      : '<div class="empty">当前阈值下未检出正温差异常。<br>检查参考温度、采样窗口或最小面积设置。</div>',
  );
  $('rows')
    .querySelectorAll('[data-id]')
    .forEach((tr) => {
      tr.onclick = () => select(+tr.dataset.id);
      tr.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tr.click();
          $('rows').querySelector('.chosen')?.focus();
        }
      };
    });
  $('sensitivity').hidden = !g;
  $('selected').textContent = g ? label(id) : '—';
  $('metrics').innerHTML = tr(
    g
      ? '拟合误差 <b>' + fmt(g.rmse * 1000, 1) + ' mK</b> 峰后误差 <b>' + fmt(g.late * 1000, 1) + ' mK</b>'
      : '无可拟合曲线',
  );
  $('message').className = g?.flag ? 'warn' : '';
  $('message').textContent = tr(
    g
      ? (g.flag ? '⚠ ' + g.flag + ' · ' : '') +
          '中心 (' +
          fmt(g.x) +
          ', ' +
          fmt(g.cy) +
          ') mm　峰值 ' +
          fmt(g.y[g.peak], 3) +
          ' K'
      : '未检出不代表试样不存在缺陷',
  );
  refresh();
  map(state, 'depth');
}
function select(id) {
  if (!id || !state?.result.results[id - 1]) return;
  state.id = id;
  render();
  const tr = $('rows').querySelector('.chosen');
  if (tr) $('rows').scrollTop = Math.max(0, tr.offsetTop - tr.parentNode.parentNode.offsetTop - 50);
}
function refresh() {
  const {
    data: { times, frames },
    t,
  } = state;
  $('time').textContent = fmt(times[t], 3) + ' s';
  $('counter').textContent = tr(t + 1 + ' / ' + times.length + ' 帧');
  $('timeline').value = t;
  let high = -Infinity;
  for (const v of frames[t]) high = Math.max(v, high);
  $('temp').textContent = tr('本帧最高 ' + fmt(high, 3) + ' K');
  map(state);
  graph(state);
}
function pause() {
  clearInterval(playing);
  playing = 0;
  $('play').innerHTML = icon('play');
}
function play() {
  if (!state) return;
  if (playing) {
    pause();
    return;
  }
  $('play').innerHTML = icon('pause');
  playing = setInterval(() => {
    state.t = (state.t + 1) % state.data.times.length;
    refresh();
  }, 120 / speed);
}
on('play', play);
on('speed', () => {
  speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
  $('speed').textContent = speed + '×';
  if (playing) {
    pause();
    play();
  }
});
function skip(t) {
  if (!state) return;
  pause();
  state.t = Math.max(0, Math.min(state.data.times.length - 1, t));
  refresh();
}
on('back', () => skip(state.t - 1));
on('next', () => skip(state.t + 1));
$('timeline').oninput = (e) => skip(+e.target.value);
document.addEventListener('keydown', (e) => {
  if (!state || dialog.open || !$('busy').hidden || e.target !== document.body) return;
  if (e.code === 'Space') {
    e.preventDefault();
    play();
  } else if (e.key === 'ArrowLeft') skip(state.t - 1);
  else if (e.key === 'ArrowRight') skip(state.t + 1);
});
on('mark', () => {
  if (state) {
    state.mark = !state.mark;
    $('mark').classList.toggle('active', state.mark);
    map(state);
    map(state, 'depth');
  }
});
$('modes').onclick = (e) => {
  if (!e.target.dataset.mode || !state) return;
  state.mode = e.target.dataset.mode;
  $('depth').style.cursor = state.mode === '3d' ? 'grab' : 'crosshair';
  $('modes')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b === e.target));
  map(state, 'depth');
};
on('inspect', () => {
  if (state) {
    pause();
    openStudio(state, select);
  }
});
$('depth').oncontextmenu = (e) => {
  if (state?.mode === '3d') e.preventDefault();
};
$('depth').onwheel = (e) => {
  if (state?.mode !== '3d' || !$('depth').view) return;
  e.preventDefault();
  zoomAt(
    state.cam,
    $('depth').view,
    e.offsetX,
    e.offsetY,
    Math.exp(-Math.max(-500, Math.min(500, e.deltaY)) * 0.0014),
  );
  $('tip').hidden = true;
  map(state, 'depth');
};
let pointer;
for (const id of ['frame', 'depth', 'curve']) {
  const c = $(id);
  c.onpointerdown = (e) => {
    if (!state) return;
    pointer = { x: e.clientX, y: e.clientY, ...state.cam, pan: e.button !== 0 || e.shiftKey, moved: false };
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!state) return;
    const tip = $('tip');
    if (pointer && id === 'depth' && state.mode === '3d') {
      const dx = e.clientX - pointer.x,
        dy = e.clientY - pointer.y;
      if (Math.hypot(dx, dy) > 3) pointer.moved = true;
      if (pointer.moved) {
        if (pointer.pan) {
          state.cam.px = pointer.px + dx;
          state.cam.py = pointer.py + dy;
        } else {
          state.cam.yaw = pointer.yaw + dx * 0.009;
          state.cam.tilt = Math.max(0, Math.min(Math.PI / 2, pointer.tilt + dy * 0.008));
        }
        map(state, 'depth');
      }
      tip.hidden = true;
      return;
    }
    const h = c.hit?.(e.offsetX, e.offsetY);
    tip.hidden = !h;
    if (h) {
      tip.textContent = tr(h.tip);
      tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + 'px';
      tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 15) + 'px';
    }
  };
  c.onpointerup = (e) => {
    if (pointer && !pointer.moved && !pointer.pan) {
      const h = c.hit?.(e.offsetX, e.offsetY);
      if (h?.id) select(h.id);
      if (h?.t != null) skip(h.t);
    }
    pointer = null;
    $('tip').hidden = true;
  };
  c.onpointercancel = () => {
    pointer = null;
  };
  c.onpointerleave = () => ($('tip').hidden = true);
}
$('depth').ondblclick = () => {
  if (state) {
    state.cam = { ...iso };
    map(state, 'depth');
  }
};
const redraw = new ResizeObserver(() => {
  if (state) {
    refresh();
    map(state, 'depth');
  }
});
['frame', 'depth', 'curve'].forEach((id) => redraw.observe($(id)));
document.querySelectorAll('[data-png]').forEach(
  (btn) =>
    (btn.onclick = async () => {
      const id = btn.dataset.png;
      download('ThermalVision-' + id + '.png', await png(id), 'image/png');
    }),
);
on('example', () => state && source(state));
function loadDemo() {
  start({ simulation: standard, params: defaults, spacing: 0.4, name: '三缺陷标准试样' });
}
on('sim', () => {
  show(
    '三维热传导模拟',
    `<p>独立的有限体积模型计算脉冲加热后的温差序列。反演只读取温差帧，不读取隔热区的位置和深度。</p>
 <label>试样类型<select id="kind"><option value="three">三缺陷标准试样</option><option value="one">自定义单个隔热圆盘</option><option value="none">无缺陷对照样品</option></select></label>
 <div id="single" hidden><div class="range"><label>埋深 / mm<input type="number" id="z" min=".4" max="4" step=".2" value="1.6"></label>
 <label>圆盘直径 / mm<input id="diameter" type="number" min="1" max="15" step=".2" value="8"></label></div>
 <p>圆盘位于试样中心。深度按 0.2 mm 网格离散。</p></div>
 <div class="range"><label>热扩散率 / mm²·s⁻¹<input id="simAlpha" type="number" value="1.2"></label><label>噪声标准差 / mK<input id="noise" type="number" value="9"></label><label>随机种子<input id="seed" type="number" value="19"></label></div>
 <p>网格 96 × 56 × 34，试样 38.4 × 22.4 × 6.8 mm。新模拟会替换当前数据，未导出的项目不会保留。</p>
 <p id="simError" style="color:#ffad80"></p><button class="primary" id="generate">生成序列并反演</button>`,
  );
  $('kind').onchange = () => ($('single').hidden = $('kind').value !== 'one');
  on('generate', () => {
    const n = +$('noise').value,
      alpha = +$('simAlpha').value,
      seed = +$('seed').value,
      z = +$('z').value,
      d = +$('diameter').value;
    const err = (v) => ($('simError').textContent = tr(v));
    if (alpha < 0.01 || alpha > 500) return err('热扩散率应在 0.01–500 之间');
    if (n < 0 || n > 500 || !$('noise').value) return err('噪声应在 0–500 mK 之间');
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295 || !$('seed').value)
      return err('种子应为 0 至 4294967295 的整数');
    if (
      $('kind').value === 'one' &&
      (z < 0.4 || z > 4 || Math.abs(z * 5 - Math.round(z * 5)) > 1e-6 || d < 1 || d > 15)
    )
      return err('埋深应为 0.4–4.0 mm 之间的 0.2 mm 倍数，直径应为 1–15 mm');
    const targets =
      $('kind').value === 'one'
        ? [{ x: 19.2, y: 11.2, z, d }]
        : $('kind').value === 'none'
          ? []
          : standard.targets;
    start({
      simulation: { alpha, noise: n / 1000, targets, seed },
      spacing: 0.4,
      params: { ...defaults, alpha },
      name: { one: '自定义单个隔热圆盘', none: '无缺陷对照样品', three: '三缺陷标准试样' }[$('kind').value],
    });
  });
});
on('import', () => {
  show(
    '导入热成像序列',
    `<p>读取 CSV、TSV 或已保存的 <code>.tv.json</code>。使用摄像机导出的数值矩阵，彩色截图不含温度标定。</p>
 <h3>每行对应一帧中的一行像素</h3><code>time_s,y_px,x0,x1,x2,x3,…<br>0.05,0,0.08,0.07,0.09,0.10,…<br>0.05,1,0.09,0.06,0.08,0.07,…</code>
 <p>以秒计，脉冲结束后时间为正，按帧递增。y_px 每帧从 0 开始。像素为试样相对健康区的温差（K），也可在 y_px 后增加 ref_K 列，按帧自动扣除统一的参考温度。请用同一温标。</p>
 <p>10–512 帧，宽高各 4–512 px，共不超过 400 万个数值。新数据导入成功后会替换当前项目。</p>
 <div class="range"><label>像素间距 / mm<input id="inPitch" type="number" value="0.4"></label><label>厚向热扩散率 / mm²·s⁻¹<input id="inAlpha" type="number" value="1.2"></label></div>
 <p>其余设置沿用左侧参数。JSON 项目会恢复文件中的参数。</p>
 <button class="primary" id="choose">选择本地文件</button>`,
  );
  $('inPitch').value = $('pitch').value;
  $('inAlpha').value = $('alpha').value;
  on('choose', () => $('file').click());
});
$('file').onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const p = { ...values(), alpha: +$('inAlpha').value },
    pitch = +$('inPitch').value;
  e.target.value = '';
  dialog.close();
  start({
    file: f,
    params: /\.json$/i.test(f.name) ? defaults : p,
    spacing: /\.json$/i.test(f.name) ? 0.4 : pitch,
  });
};
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  if (!$('busy').hidden || dialog.open) return;
  const f = e.dataTransfer.files[0];
  if (f)
    start({
      file: f,
      params: /\.json$/i.test(f.name) ? defaults : values(),
      spacing: /\.json$/i.test(f.name) ? 0.4 : +$('pitch').value,
    });
});

on('sensitivity', () => {
  if (!state?.id) return;
  const {
    result: { results },
    id,
    data: { times, pitch },
    p,
  } = state;
  const g = results[id - 1];
  show(
    '参数敏感性分析',
    `
 <p class="highlight">区域 ${label(id)}　基准埋深 ${fmt(g.d, 3)} mm</p>
 <label>单项参数扰动<select id="perturb"><option value="5">± 5%</option><option value="10" selected>± 10%</option><option value="20">± 20%</option></select></label>
 <div id="study" style="overflow:auto"></div>
 <p>固定当前中心像素和观测曲线，每次只改变一项标定参数，再拟合深度、振幅和回波系数。改变像素间距会同步改变表观直径。星号表示需要复核。</p>
 <p>偏移量反映局部参数敏感性，不能用作统计置信区间。</p>
 <button id="sweepCSV">下载敏感性表 CSV</button>`,
  );
  function compute() {
    const rows = sensitivity(times, g, p, pitch, +$('perturb').value / 100);
    const names = { alpha: '厚向热扩散率 α', ratio: '扩散率比', pitch: '像素间距' };
    $('study').innerHTML = tr(
      '<table><thead><tr><th>参数</th><th>变动</th><th>埋深 / mm</th><th>偏移 / mm</th></tr></thead><tbody>' +
        rows
          .map(
            (v) =>
              '<tr><td>' +
              names[v.key] +
              '</td><td>' +
              (v.change > 0 ? '+' : '') +
              Math.round(v.change * 100) +
              '%</td><td>' +
              fmt(v.depth, 3) +
              (v.flag ? ' *' : '') +
              '</td><td class="' +
              (v.delta > 0 ? 'up' : 'down') +
              '">' +
              (v.delta > 0 ? '+' : '') +
              fmt(v.delta, 3) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table>',
    );
    on('sweepCSV', () =>
      download(
        'sensitivity-' + label(id) + '.csv',
        '\uFEFFid,parameter,fraction,value,baseline_mm,depth_mm,delta_mm,fit_RMSE_K,warning\n' +
          rows
            .map((v) => [id, v.key, v.change, v.value, g.d, v.depth, v.delta, v.rmse, v.flag].join(','))
            .join('\n'),
        'text/csv;charset=utf-8',
      ),
    );
  }
  $('perturb').onchange = compute;
  compute();
});
on('verify', () => {
  if (!state?.truth) return;
  const {
    truth,
    result: { results },
    data: { pitch },
  } = state;
  const { rows, n, extra, mae } = compare(truth, results, pitch);
  show(
    '模拟试样 · 对照真值',
    `
 <p>检出匹配 <code>${n} / ${truth.length}</code>　漏检 <code>${truth.length - n}</code>　未匹配检出 <code>${extra}</code></p>
 ${pitch !== 0.4 ? '<p class="warn">当前间距与模拟网格 0.4 mm/px 不同，匹配坐标可能有误。</p>' : ''}
 ${
   truth.length
     ? `<div style="overflow:auto"><table><thead><tr><th>编号</th><th>中心 x, y</th><th>真实埋深</th><th>反演埋深</th><th>偏差</th></tr></thead>
 <tbody>${rows.map(({ t, g }) => '<tr><td>' + (g ? label(g.label) : '漏检') + '</td><td>' + fmt(t.x, 1) + ', ' + fmt(t.y, 1) + '</td><td>' + fmt(t.z) + '</td><td>' + (g ? fmt(g.d) : '—') + '</td><td>' + (g ? (g.d >= t.z ? '+' : '') + fmt(g.d - t.z) : '—') + '</td></tr>').join('')}</tbody></table></div>
 <p>单位为 mm。匹配区域的平均绝对误差 <code>${(mae === null ? '—' : fmt(mae, 3))} mm</code>。正偏差表示估计偏深。</p>
 <p>只按平面位置由近到远一一匹配，容许距离取真值半径和像素间距中的较大值。漏检和多余检出不参与误差均值。</p>`
     : '<p>此试样没有设置缺陷，所有检出均为误检。</p>'
 }
 <h3>为什么估计值和真值不同？</h3>
 <p>模拟器在三维网格上计算热流，反演器只读取表面温差，使用有限直径圆盘的近似响应。空间离散、边缘扩散、材料参数、噪声和模型简化都会引入偏差。此结果只验证模拟试样。</p>`,
  );
});
on('help', () =>
  show(
    '使用指南',
    `
 <p class="highlight"><strong>从表面温度，洞察内部结构。</strong></p>
 <h3>01　从一个已知试样开始</h3>
 <p>左图是脉冲加热后试样表面相对健康区的温差。单击轮廓内的像素、右图标记或表格行切换分析区域。点击曲线可跳到对应帧。空格播放或暂停，左右键逐帧查看。播放按帧等间隔，曲线使用实际时间。</p>
 <p>拖动三维图旋转，双击复位。盒子高度表示深度搜索上限，彩色面片表示逐像素估计的深度，颜色对应区域内相对峰值强度。编号旁为区域中心的拟合深度。二维残差图显示拟合段均方根误差。</p>
 <p>打开“三维精查”查看网格。滚轮缩放，右键或按住 Shift 拖动平移。点击编号标签捕捉中心拟合点，点击曲面捕捉像素顶点。测量使用未拉伸的毫米坐标。剖面坐标吸附到最近像素中心，空白表示没有有效估计。OBJ 使用毫米，坐标为 (X, −Y, −Z)。</p>
 <h3>02　导入实验</h3>
 <p>请使用前表面短脉冲加热、同侧观测、已配准的温差帧。用“导入数据”查看格式，或下载示例 CSV。拖放 CSV 使用当前参数。左上角为原点，x 向右、y 向下，坐标取像素中心。请核对厚向热扩散率和像素间距，再运行反演。</p>
 <h3>03　阅读结果</h3>
 <p>阈值是估计噪声标准差的倍数。表观直径根据温差轮廓的面积换算，不能直接作为真实尺寸。模型实线对应拟合段，虚线对应外推段。通常在峰值处分段，拟合至少取前六帧并保留一帧外推。全序列参与定位和选峰。</p>
 <p>两项误差均为均方根误差。星号提示需复核。较高的 R² 只说明曲线在拟合段内吻合，深度仍可能偏离真值。未分区处不估计深度。</p>
 <p>默认在上升段拟合横向有效尺度，按信息准则选择是否放宽。自适应模式可能增大峰后误差。在高级参数中可切回固定尺度。敏感性分析保持已选尺度系数不变。</p>
 <h3>04　适用范围与数据保存</h3>
 <p>适用于近似均匀介质内、平行于表面且产生正温差的薄层隔热异常。重叠、加热不均、边界反射、长脉冲和负温差可能导致误判。只用于研究，未经实物标定。</p>
 <p>计算在本机完成。刷新或关闭会清空当前会话，请用“导出结果”保存。项目文件包含全部温差帧，分享前请核对数据权限。</p>
 <p>模型参考 Moskovchenko 等，Materials 14, 1886 (2021)，式 (4)。<br><code>https://doi.org/10.3390/ma14081886</code></p>`,
  ),
);
on('export', () => {
  if (!state) return;
  show(
    '导出结果',
    `
 ${!$('dirty').hidden ? '<p class="warn">参数尚未应用，导出使用上次求解的参数。</p>' : ''}
 <h3>完整分析包</h3>
 <p>包括区域表、观测与模型曲线、逐像素深度和残差、求解设置、当前三张图以及可重算的项目文件。含全部温差数据。</p>
 <button class="primary" id="pack">${icon('download')}下载分析包 ZIP</button>
 <h3>单独保存</h3>
 <p>区域表可以用电子表格打开。项目文件可通过“导入数据”重新载入。各图右上角的相机按钮可以保存 PNG。</p>
 <div class="btns"><button id="csv">区域表 CSV</button><button id="save">项目文件 JSON</button></div><p id="packError" class="warn"></p>`,
  );
  on('csv', () => download('ThermalVision-regions.csv', resultsCSV(state), 'text/csv;charset=utf-8'));
  on('save', () =>
    download('session.tv.json', saveSession(state.data, state.p, state.truth), 'application/json'),
  );
  on('pack', async () => {
    const b = $('pack'),
      original = b.innerHTML;
    b.disabled = true;
    b.textContent = tr('正在压缩…');
    try {
      await pack(state);
      dialog.close();
    } catch (e) {
      $('packError').textContent = e.message;
    } finally {
      b.innerHTML = original;
      b.disabled = false;
    }
  });
});
languageSwitcher(() => {
  $('toast').hidden = true;
  if (state) {
    updateDataset();
    render();
  }
});
loadDemo();
