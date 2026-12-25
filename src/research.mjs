import { t } from './i18n.mjs';
import { mountField } from './fieldview.mjs';
import { spectrum, phaseCSV } from './phase.mjs';
import { compare, parseReference, validationCSV } from './verify.mjs';
import { download } from './outputs.mjs';

const q = (id) => document.getElementById(id);
const tr = (zh, en) => (document.documentElement.lang === 'en' ? en : zh);
function raster(canvas, values, w, h, peak, phase) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  values.forEach((v, i) => {
    const j = i * 4,
      k = Number.isFinite(v) ? v : NaN;
    if (!Number.isFinite(k)) img.data.set([54, 54, 54, 255], j);
    else if (phase) {
      const a = ((k + 180) * Math.PI) / 180;
      img.data.set(
        [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]
          .map((b) => Math.round(127.5 + 127.5 * Math.cos(a - b)))
          .concat(255),
        j,
      );
    } else {
      const c = Math.round(255 * Math.min(1, Math.max(0, peak > 0 ? k / peak : 0)));
      img.data.set([c, c, c, 255], j);
    }
  });
  ctx.putImageData(img, 0, 0);
}
export function research(state, show) {
  if (!state) return;
  const { data, p, result } = state;
  const max = Math.floor((data.times.length - 1) / 2);
  show(
    tr('科研分析', 'Research tools'),
    `
    <h3>${tr('脉冲相位分析', 'Pulsed phase analysis')}</h3>
    <p>${tr('选择频点，观察本次记录中该频率的温差信号。相位以首帧为时间原点；μ 是热扩散长度，不是缺陷埋深。', 'Select a frequency bin of the temperature contrast. Phase is relative to the first frame; μ is thermal diffusion length, not defect depth.')}</p>
    <div class="ppt-controls"><label for="pptBin">${tr('频点编号', 'Frequency bin')} (1–${max})</label>
    <input id="pptBin" type="number" min="1" max="${max}" step="1" value="1" required>
    <button id="pptRun">${tr('计算幅值 / 相位', 'Compute amplitude / phase')}</button>
    <button id="pptCSV" disabled>${tr('导出频点 CSV', 'Export frequency-bin CSV')}</button></div>
    <div id="pptSummary" role="status"></div>
    <div id="pptPlots" class="research-maps" hidden>
      <figure><figcaption id="pptLegend"></figcaption><canvas id="pptAmp" aria-label="Amplitude map"></canvas></figure>
      <figure><figcaption>${tr('相位：红 −180°/+180°，青 0°；灰色为无定义', 'Phase: red −180°/+180°, cyan 0°; gray = undefined')}</figcaption><canvas id="pptPhase" aria-label="Phase map"></canvas></figure>
    </div><div id="pptReadout" class="mono" hidden></div>
    <h3>${tr('独立参考试块对照', 'Independent reference comparison')}</h3>
    <p>${tr('导入另行测得的参考位置和埋深（毫米），表头如下。坐标原点在图像左上角，y 向下。仅按位置匹配，漏检和多检分别计数。', 'Load independently measured positions and depths in mm. Origin: top-left image edge, y downward. Match by position; missed and extra detections are counted separately.')}</p>
    <code>x_mm,y_mm,z_mm,diameter_mm</code><input id="refFile" aria-label="Reference CSV" type="file" accept=".csv">
    <div id="refSummary" role="status"></div><button id="refCSV" disabled>${tr('导出对照 CSV', 'Export validation CSV')}</button>
    <h3>${tr('仪器和仿真输入', 'Instrument and simulation input')}</h3>
    <p>${tr('便携包内 tools 提供离线转换工具：FLIR 辐射 JPEG 序列、COMSOL 瞬态温度面。转换后从“导入数据”打开 CSV，并核对像素间距。彩色照片和峰值曲线不能当作热序列。', 'The portable package includes offline converters for supported FLIR radiometric JPEG sequences and COMSOL transient temperature planes. Import the converted CSV and check pixel pitch. Color photos and peak-only curves are not thermal sequences.')}</p>`,
  );
  const volumeHost = document.createElement('section');
  q('content').appendChild(volumeHost);
  mountField(volumeHost);
  let s,
    rpt,
    refVersion = 0;
  const bin = q('pptBin'),
    readout = q('pptReadout');
  function resetPhase(message) {
    s = null;
    q('pptSummary').textContent = message;
    q('pptPlots').hidden = readout.hidden = true;
    q('pptCSV').disabled = true;
  }
  bin.oninput = () =>
    resetPhase(tr('频点已更改，请重新计算。', 'Frequency changed. Recalculate to update the maps.'));
  for (const canvas of [q('pptAmp'), q('pptPhase')]) {
    canvas.onpointermove = canvas.onpointerdown = (event) => {
      if (!s) return;
      const x = Math.min(data.w - 1, Math.max(0, Math.floor((event.offsetX * data.w) / canvas.clientWidth)));
      const y = Math.min(data.h - 1, Math.max(0, Math.floor((event.offsetY * data.h) / canvas.clientHeight)));
      const i = y * data.w + x;
      const angle = Number.isFinite(s.phase[i]) ? s.phase[i].toFixed(2) + '°' : '—';
      readout.textContent =
        '(x, y) = (' + x + ', ' + y + ') px  ·  A = ' + s.amplitude[i].toPrecision(5) + ' K  ·  φ = ' + angle;
    };
  }
  q('pptRun').onclick = () => {
    try {
      if (!bin.validity.valid)
        return resetPhase(
          tr('请输入 1 至 ' + max + ' 的整数频点。', 'Enter an integer bin from 1 to ' + max + '.'),
        );
      s = spectrum(data, bin.valueAsNumber, p.alpha);
      raster(q('pptAmp'), s.amplitude, data.w, data.h, s.peak, false);
      raster(q('pptPhase'), s.phase, data.w, data.h, s.peak, true);
      q('pptSummary').textContent =
        'f = ' +
        s.hz.toPrecision(5) +
        ' Hz; μ = ' +
        s.mu.toPrecision(5) +
        ' mm. ' +
        (s.irregular ? tr('时间点不均匀，已线性重采样。', 'Uneven sample times: linearly resampled. ') : '') +
        (2 * s.hz * s.maxGap >= 1
          ? tr(
              '最长采样间隔不支持可靠解析该频率。',
              'The largest sampling gap makes this frequency unreliable.',
            )
          : '');
      q('pptLegend').textContent =
        tr('幅值：黑 0，白 ', 'Amplitude: black 0, white ') + s.peak.toPrecision(4) + ' K';
      readout.textContent = tr(
        '移动指针或轻触任一图，查看像素坐标、幅值和相位。',
        'Hover or tap either map to inspect pixel coordinates, amplitude and phase.',
      );
      q('pptPlots').hidden = readout.hidden = false;
      q('pptCSV').disabled = false;
    } catch (e) {
      resetPhase(t(e.message));
    }
  };
  q('pptCSV').onclick = () =>
    s && download('ThermalVision-phase.csv', phaseCSV(data, s), 'text/csv;charset=utf-8');
  q('refFile').onchange = async () => {
    const input = q('refFile');
    const file = input.files[0],
      version = ++refVersion;
    q('refSummary').textContent = '';
    rpt = null;
    q('refCSV').disabled = true;
    if (!file) return;
    try {
      if (file.size > 65536)
        throw Error(tr('参考表过大（最多 32 行）。', 'Reference file too large (maximum 32 entries).'));
      const text = await file.text();
      if (!input.isConnected || version !== refVersion) return;
      const ref = parseReference(text, data);
      rpt = compare(ref, result.results, data.pitch);
      q('refSummary').textContent =
        tr('匹配 ', 'Matched ') +
        rpt.n +
        '/' +
        ref.length +
        tr('，漏检 ', '; missed ') +
        (ref.length - rpt.n) +
        tr('，多检 ', '; extra ') +
        rpt.extra +
        '; MAE ' +
        (rpt.mae === null ? '—' : rpt.mae.toFixed(3) + ' mm');
      q('refCSV').disabled = false;
    } catch (e) {
      if (input.isConnected && version === refVersion) q('refSummary').textContent = t(e.message);
    }
  };
  q('refCSV').onclick = () =>
    rpt && download('ThermalVision-validation.csv', validationCSV(rpt), 'text/csv;charset=utf-8');
}
