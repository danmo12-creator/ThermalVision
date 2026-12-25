import { obj } from './mesh.mjs';
import { zipSync, strToU8 } from 'fflate';
import { exportCSV, saveSession } from './io.mjs';
export function download(name, content, type = 'application/octet-stream') {
  const a = document.createElement('a');
  const link = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  a.href = link;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(link), 60000);
}
export function png(id) {
  return new Promise((resolve, reject) =>
    document
      .getElementById(id)
      .toBlob(async (b) =>
        b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(Error('图像保存失败')),
      ),
  );
}
export function resultsCSV(s) {
  const rows = [
    'id,x_mm,y_mm,estimated_depth_mm,apparent_diameter_mm,rho,amplitude_K_sqrt_s,peak_s,fit_end_s,R2,fit_RMSE_K,extrapolation_RMSE_K,n_pixels,n_center_pixels,lateral_factor,fixed_depth_mm,fixed_extrapolation_RMSE_K,warning',
  ];
  for (const g of s.result.results)
    rows.push(
      [
        g.label,
        g.x,
        g.cy,
        g.d,
        g.D,
        g.r,
        g.a,
        s.data.times[g.peak],
        s.data.times[g.last],
        g.r2,
        g.rmse,
        g.late,
        g.ids.length,
        g.core.length,
        g.factor,
        g.fixedDepth,
        g.fixedLate,
        g.flag,
      ].join(','),
    );
  return '\uFEFF' + rows.join('\n');
}
export async function pack(s) {
  const {
    data: { times, pitch, w, h },
    result: r,
  } = s;
  const curves = ['id,time_s,observed_K,model_K,residual_K,segment'];
  for (const g of r.results)
    times.forEach((v, i) =>
      curves.push(
        [g.label, v, g.y[i], g.pred[i], g.y[i] - g.pred[i], i <= g.last ? 'fit' : 'extrapolation'].join(','),
      ),
    );
  const pixels = ['x_mm,y_mm,id,depth_mm,fit_RMSE_K,peak_K,center_roi'];
  const center = new Set(r.results.flatMap((g) => g.core));
  for (let i = 0; i < w * h; i++)
    pixels.push(
      [
        ((i % w) + 0.5) * pitch,
        (Math.floor(i / w) + 0.5) * pitch,
        r.mask[i] || '',
        r.depths[i] || '',
        r.mask[i] ? r.error[i] : '',
        r.peaks[i],
        +center.has(i),
      ].join(','),
    );
  const files = {
    'regions.csv': strToU8(resultsCSV(s)),
    'curves.csv': strToU8(curves.join('\n')),
    'pixels.csv': strToU8(pixels.join('\n')),
    'session.tv.json': strToU8(saveSession(s.data, s.p, s.truth)),
    'settings.json': strToU8(
      JSON.stringify(
        {
          version: '1.1.0',
          model: 'finite disk, 10 echoes',
          ...s.p,
          pitch,
          noise_K: r.noise,
          frame: s.t + 1,
          time_s: times[s.t],
          mode: s.mode,
          selected: s.id,
          truth: s.truth,
        },
        null,
        2,
      ),
    ),
    'README.txt': strToU8(
      'ThermalVision 1.1 · 反演分析包\r\n' +
        '用 ThermalVision 导入 session.tv.json 重算，内含扣除参考后的所有温差帧和参数。\r\n' +
        'regions.csv 是中心区域拟合。curves.csv 末段为峰后外推，残差 = 观测 − 模型。\r\n' +
        'pixels.csv 中无分区的估计留空。坐标为像素中心，左上为原点，右及下为正。\r\n' +
        '存在有效顶点时附带 surfaces.obj。单位为毫米，坐标为 (X, −Y, −Z)，仅为开放曲面。\r\n' +
        'settings.json 中 alpha 的单位为 mm²/s，ratio 为面内与厚向扩散率比，pitch 为 mm/px。\r\n' +
        '估计只用于研究。检测和选峰使用全序列，峰后数据并非完全独立的盲测。\r\n' +
        '参考模型 https://doi.org/10.3390/ma14081886 Eq. (4)。\r\n' +
        '图片为当前选区与帧的快照，图中深度方向可能已放大。\r\n',
    ),
  };
  const model = obj(s);
  if (model) files['surfaces.obj'] = strToU8(model);
  for (const id of ['frame', 'depth', 'curve']) files[id + '.png'] = await png(id);
  download('ThermalVision-analysis.zip', zipSync(files, { level: 4 }), 'application/zip');
}
export function source(s) {
  download('temperature-difference.csv', exportCSV(s.data), 'text/csv;charset=utf-8');
}
