const MAX_BYTES = 40 * 1024 * 1024;
const MAX_VALUES = 4_000_000;
const MAX_AXIS = 256;
const MAX_VOXELS = 262144;
const MAX_FRAMES = 512;
const UNIT_MM = Object.freeze({ m: 1000, cm: 10, mm: 1, um: 0.001 });
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
const tempHead =
  /^(?:T|ht\.T|Temperature)\s*\((K|degC|°C)\)(?:\s*@\s*t\s*=\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?)(?:\s*\[?s\]?)?)?$/i;
const unitKey = (s) => s.trim().replace(/[µμ]/g, 'u').toLowerCase();

function fail(message, messageEn) {
  const e = new Error(messageEn);
  e.zh = message;
  throw e;
}
function limited(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_BYTES)
    fail('数据为空或超过 40 MiB 上限。', 'Empty data or exceeds the 40 MiB limit.');
}
// COMSOL uses commented metadata and header lines. Quoting of CSV cells is optional.
function cells(line, delimiter) {
  const out = [];
  let field = '',
    quoted = false,
    finished = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          finished = true;
        }
      } else field += c;
    } else if (c === delimiter) {
      out.push(field.trim());
      field = '';
      finished = false;
    } else if (c === '"' && !field.trim() && !finished) {
      quoted = true;
      field = '';
    } else {
      if (finished && !/\s/.test(c)) fail('CSV 引号格式错误。', 'Invalid CSV quotes.');
      field += c;
    }
  }
  if (quoted) fail('CSV 引号未闭合。', 'Unterminated CSV quote.');
  out.push(field.trim());
  return out;
}
export function parseVolume(text, coordinateUnit) {
  limited(text);
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let metadataUnit,
    header,
    delimiter,
    offset = -1;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    const comment = line.startsWith('%') || line.startsWith('#');
    if (comment) line = line.slice(1).trim();
    const m = line.match(/^Length unit\s*[,;\t]\s*"?([^",;\t]+)"?\s*$/i);
    if (m) {
      const u = unitKey(m[1]);
      if (metadataUnit && metadataUnit !== u)
        fail('坐标单位元数据发生冲突。', 'Conflicting coordinate units.');
      metadataUnit = u;
      continue;
    }
    for (const d of [',', '\t', ';']) {
      const c = cells(line, d);
      if (
        c.length >= 4 &&
        c
          .slice(0, 3)
          .map((x) => x.toLowerCase())
          .join(',') === 'x,y,z'
      ) {
        header = c;
        delimiter = d;
        offset = i + 1;
        break;
      }
    }
    if (header) break;
    if (!comment)
      fail(
        '需要 X,Y,Z,T (K) @ t=… 格式的三维坐标温度场；无法读取仅含峰值的曲线。',
        'Expected a 3D X,Y,Z,T (K) @ t=… header; peak-only curves cannot be loaded.',
      );
  }
  if (!header) fail('缺少 X,Y,Z 与温度列标题。', 'Missing X,Y,Z and temperature columns.');
  if (!coordinateUnit)
    fail('请先确认 COMSOL 导出的坐标单位。', 'Confirm the exported coordinate unit before loading.');
  const u = unitKey(coordinateUnit);
  if (!Object.hasOwn(UNIT_MM, u))
    fail('仅支持 m、cm、mm、μm 坐标单位。', 'Only m, cm, mm and μm coordinate units are supported.');
  if (metadataUnit !== undefined && metadataUnit !== u)
    fail(
      '选择的坐标单位与文件 Length unit 不一致，不能换算。',
      'Selected coordinate unit conflicts with the file Length unit.',
    );
  const heads = header.slice(3).map((h) => h.match(tempHead));
  if (heads.length > MAX_FRAMES || heads.some((h) => !h))
    fail(
      '只接受 T、ht.T、Temperature，且标题必须显式标记 K 或 degC；禁止 Tmax 等聚合量。',
      'Only T, ht.T or Temperature explicitly labelled K or degC are supported; aggregates such as Tmax are rejected.',
    );
  const timed = heads[0][2] !== undefined;
  if (heads.some((h) => (h[2] !== undefined) !== timed) || (!timed && heads.length !== 1))
    fail(
      '时间列必须全部带数字 t（单位秒），或者唯一的稳态温度列。',
      'All time columns must have numeric t in seconds, or provide one untimed steady temperature.',
    );
  const timestamps = heads.map((h) => (timed ? Number(h[2]) : null));
  if (
    timed &&
    (timestamps.some((t) => !Number.isFinite(t)) ||
      timestamps.some((t, i) => i > 0 && t <= timestamps[i - 1]))
  )
    fail(
      '时间必须有限且严格递增，不允许重复时间。',
      'Times must be finite and strictly increasing; duplicates are not allowed.',
    );
  const scales = heads.map((h) => (h[1].toLowerCase() === 'k' ? 0 : 273.15));
  const axes = [new Set(), new Set(), new Set()];
  const rows = [];
  const count = heads.length;
  for (let i = offset; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('%') || line.startsWith('#')) continue;
    if ((rows.length + 1) * count > MAX_VALUES || rows.length >= MAX_VOXELS)
      fail(
        '三维温度采样超过 400 万个值或 262144 个空间点。',
        'The volume exceeds four million temperature values or 262144 spatial points.',
      );
    const c = cells(line, delimiter);
    if (c.length !== header.length || c.some((x) => !number.test(x)))
      fail(
        '数据有空值、NaN、未定义坐标或列数不一致（不能补插缺失点）。',
        'Missing, NaN, undefined or misaligned data; gaps cannot be interpolated.',
      );
    const r = c.map(Number);
    for (let axis = 0; axis < 3; axis++) {
      r[axis] *= UNIT_MM[u];
      if (!Number.isFinite(r[axis])) fail('坐标无效。', 'Invalid coordinates.');
      axes[axis].add(r[axis]);
      if (axes[axis].size > MAX_AXIS)
        fail('每个空间轴最多 256 个网格点。', 'Maximum 256 grid points per spatial axis.');
    }
    for (let j = 0; j < count; j++) {
      r[j + 3] += scales[j];
      if (!Number.isFinite(r[j + 3]) || r[j + 3] < 0 || r[j + 3] > 1e7)
        fail('非法绝对温度（须在 0–10⁷ K 范围）。', 'Invalid absolute temperature (must be 0–10⁷ K).');
    }
    rows.push(r);
  }
  const coords = axes.map((a) => [...a].sort((a, b) => a - b));
  const shape = coords.map((a) => a.length);
  if (shape.some((n) => n < 2))
    fail(
      '每个空间轴至少需要两个坐标；二维截面不可当作完整体场。',
      'At least two coordinates per axis are required; a 2D plane is not a complete volume.',
    );
  for (const axis of coords) {
    const step = (axis.at(-1) - axis[0]) / (axis.length - 1);
    if (
      !Number.isFinite(step) ||
      step <= 0 ||
      axis.some((v, i) => i > 0 && Math.abs((v - axis[i - 1]) / step - 1) > 1e-5)
    )
      fail(
        '需要规则直角网格，轴内等间距；非规则网格不能当作等距热图。',
        'A regular Cartesian grid (uniform within each axis) is required; irregular meshes cannot be rendered as uniform maps.',
      );
  }
  const voxels = shape.reduce((a, b) => a * b, 1);
  if (voxels * count > MAX_VALUES || rows.length !== voxels)
    fail(
      '数据未覆盖完整 X×Y×Z 网格，或包含重复点、或超出上限。',
      'Incomplete or duplicated X×Y×Z grid, or volume limit exceeded.',
    );
  const [nx, ny, nz] = shape,
    maps = coords.map((axis) => new Map(axis.map((c, i) => [c, i])));
  const occupied = new Uint8Array(voxels),
    frames = Array.from({ length: count }, () => new Float64Array(voxels));
  let min = Infinity,
    max = -Infinity;
  for (const row of rows) {
    const [x, y, z] = row.slice(0, 3).map((v, i) => maps[i].get(v));
    const v = z * nx * ny + y * nx + x;
    if (occupied[v])
      fail(
        '同一网格坐标出现重复数据，不能确定真实温度。',
        'Duplicated grid coordinates; source temperature is ambiguous.',
      );
    occupied[v] = 1;
    for (let t = 0; t < count; t++) {
      let T = row[t + 3];
      frames[t][v] = T;
      min = Math.min(min, T);
      max = Math.max(max, T);
    }
  }
  return {
    coords,
    shape,
    frames,
    timestamps,
    min,
    max,
    unit: 'K',
    coordinateUnit: 'mm',
    metadataUnit: metadataUnit ?? null,
  };
}

// Matrix rows ordered top-to-bottom high-to-low coordinate; horizontal positions increase.
export function volumeSlice(volume, plane, index, timeIndex = 0) {
  const {
    shape: [nx, ny, nz],
    coords,
    frames,
  } = volume;
  const format = { XY: [0, 1, 2], XZ: [0, 2, 1], YZ: [1, 2, 0] }[plane];
  if (
    !format ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= volume.shape[format[2]] ||
    !frames[timeIndex]
  )
    throw new RangeError('Invalid slice / time');
  const [h, v, f] = format,
    width = volume.shape[h],
    height = volume.shape[v];
  const values = new Float64Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const xyz = [];
      xyz[f] = index;
      xyz[h] = x;
      xyz[v] = height - 1 - y;
      const [i, j, k] = xyz;
      values[y * width + x] = frames[timeIndex][i + j * nx + k * nx * ny];
    }
  return {
    width,
    height,
    values,
    horizontal: coords[h],
    vertical: coords[v],
    fixed: coords[f][index],
    fixedAxis: 'XYZ'[f],
  };
}

export function mountField(host) {
  const en = document.documentElement.lang === 'en';
  const tr = (zh, eng) => (en ? eng : zh);
  const add = (tag, parent, txt) => {
    const n = document.createElement(tag);
    if (txt !== undefined) n.textContent = txt;
    parent.append(n);
    return n;
  };
  host.replaceChildren();
  add(
    'p',
    host,
    tr(
      '从 COMSOL 导出规则三维网格温度场，确认实际坐标单位，再读取。三个正交截面来自同一时刻的原始网格；不参与缺陷反演。',
      'Load a regular COMSOL 3D temperature grid after confirming exported coordinate units. Three orthogonal sections show original grid values at the same time; they are not defect inversion.',
    ),
  );
  const label = add('label', host, tr('选择 COMSOL 坐标单位：', 'Confirm COMSOL coordinate unit: '));
  const select = add('select', label);
  select.id = 'tvVolumeUnit';
  for (const [val, labelText] of [
    ['', tr('请选择', 'Select…')],
    ['m', 'm'],
    ['cm', 'cm'],
    ['mm', 'mm'],
    ['um', 'μm'],
  ]) {
    const option = add('option', select, labelText);
    option.value = val;
  }
  const input = add('input', host);
  input.id = 'tvVolumeFile';
  input.type = 'file';
  input.accept = '.csv,.txt,.tsv';
  input.disabled = true;
  select.addEventListener('change', () => {
    input.disabled = !select.value;
    input.value = '';
    chart.replaceChildren();
    status.textContent = '';
  });
  const status = add('p', host);
  status.id = 'tvVolumeStatus';
  status.setAttribute('role', 'status');
  const chart = add('div', host);
  chart.id = 'tvVolumeChart';
  let token = 0;
  select.addEventListener('change', () => token++);
  input.addEventListener('change', async () => {
    const file = input.files[0],
      myToken = ++token,
      coordinateUnit = select.value;
    chart.replaceChildren();
    status.textContent = '';
    if (!file) return;
    try {
      if (file.size > MAX_BYTES) fail('数据超过 40 MiB 上限。', 'File exceeds 40 MiB limit.');
      status.textContent = tr('正在读取网格…', 'Reading grid…');
      const text = await file.text();
      if (myToken !== token) return;
      const volume = parseVolume(text, coordinateUnit);
      status.textContent =
        tr('已识别绝对温度：', 'Absolute temperature recognized: ') +
        volume.shape.join(' × ') +
        ' | ' +
        volume.timestamps.length +
        ' ' +
        tr('时刻', 'frame(s)') +
        ' | ' +
        tr('坐标统一为 mm', 'coordinates in mm');
      show(volume);
    } catch (e) {
      if (myToken === token) status.textContent = en ? e.message : (e.zh ?? e.message);
    }
  });
  function show(volume) {
    const format = (n) => Number(n.toPrecision(6)).toString();
    const timeLabel = add('label', chart, tr('时刻：', 'Time: '));
    const timeSelect = add('select', timeLabel);
    timeSelect.id = 'tvVolumeTime';
    volume.timestamps.forEach((t, i) => {
      const o = add(
        'option',
        timeSelect,
        t === null ? tr('未提供时间（稳态）', 'Untimed (steady)') : format(t) + ' s',
      );
      o.value = i;
    });
    const legend = add(
      'p',
      chart,
      tr('全时间统一色标（K）：深蓝 ', 'Fixed temperature scale across all times (K): dark blue ') +
        format(volume.min) +
        tr(' → 红 ', ' → red ') +
        format(volume.max),
    );
    const bar = add('div', chart);
    bar.style.cssText =
      'height:8px;background:linear-gradient(90deg,#101b7f,#0077ff,#38d1b4,#fff080,#de251d);border-radius:3px';
    const layout = add('div', chart);
    layout.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr));gap:8px;margin-top:8px';
    const specs = [
      ['XY', 2],
      ['XZ', 1],
      ['YZ', 0],
    ];
    const renders = [];
    const RGB = [
      [16, 27, 127],
      [0, 119, 255],
      [56, 209, 180],
      [255, 240, 128],
      [222, 37, 29],
    ];
    function color(T) {
      const ratio = volume.max === volume.min ? 0.5 : (T - volume.min) / (volume.max - volume.min);
      const n = Math.max(0, Math.min(4, ratio * 4)),
        l = Math.min(3, Math.floor(n)),
        a = n - l;
      return RGB[l].map((v, i) => Math.round(v + (RGB[l + 1][i] - v) * a));
    }
    for (const [plane, axis] of specs) {
      const card = add('div', layout);
      const cap = add('p', card);
      cap.style.cssText = 'margin:4px 0;font-variant-numeric:tabular-nums';
      const slider = add('input', card);
      slider.type = 'range';
      slider.min = 0;
      slider.max = volume.shape[axis] - 1;
      slider.step = 1;
      slider.value = Math.floor(volume.shape[axis] / 2);
      slider.id = 'tvVolumeSlider' + plane;
      slider.setAttribute('aria-label', plane);
      const canvas = add('canvas', card);
      canvas.id = 'tvVolume' + plane;
      canvas.setAttribute('aria-label', plane + ' temperature slice');
      canvas.style.cssText =
        'display:block;max-width:100%;max-height:180px;image-rendering:pixelated;outline:1px solid #385064;margin:4px auto';
      const bounds = add('p', card);
      bounds.style.cssText = 'font-size:.8rem;overflow-wrap:anywhere';
      const readout = add(
        'p',
        card,
        tr('点击网格读取坐标及温度。', 'Click a cell for coordinates and temperature.'),
      );
      readout.style.cssText = 'font-size:.8rem;min-height:2.5em;overflow-wrap:anywhere';
      let actual;
      function render() {
        const s = volumeSlice(volume, plane, Number(slider.value), Number(timeSelect.value));
        actual = s;
        cap.textContent = plane + ' | ' + s.fixedAxis + ' = ' + format(s.fixed) + ' mm';
        canvas.width = s.width;
        canvas.height = s.height;
        // Preserve physical cell pitch ratio; each cell is rendered at its sample value.
        const dx = (s.horizontal.at(-1) - s.horizontal[0]) / (s.width - 1),
          dy = (s.vertical.at(-1) - s.vertical[0]) / (s.height - 1);
        const aspect = (dx * s.width) / (dy * s.height);
        const cssW = Math.max(1, Math.min(320, 180 * aspect));
        canvas.style.width = 'min(100%, ' + cssW + 'px)';
        canvas.style.height = 'auto';
        canvas.style.aspectRatio = String(aspect);
        const ctx = canvas.getContext('2d'),
          image = ctx.createImageData(s.width, s.height);
        s.values.forEach((T, i) => image.data.set([...color(T), 255], i * 4));
        ctx.putImageData(image, 0, 0);
        bounds.textContent =
          plane[0] +
          ': ' +
          format(s.horizontal[0]) +
          ' → ' +
          format(s.horizontal.at(-1)) +
          ' mm; ' +
          plane[1] +
          ': ' +
          format(s.vertical[0]) +
          ' ↑ ' +
          format(s.vertical.at(-1)) +
          ' mm';
        readout.textContent = tr('点击网格读取坐标及温度。', 'Click a cell for coordinates and temperature.');
      }
      canvas.addEventListener('click', (e) => {
        if (!actual) return;
        const { left, top, width, height } = canvas.getBoundingClientRect(),
          s = actual;
        const x = Math.max(0, Math.min(s.width - 1, Math.floor(((e.clientX - left) * s.width) / width))),
          y = Math.max(0, Math.min(s.height - 1, Math.floor(((e.clientY - top) * s.height) / height)));
        readout.textContent =
          plane[0] +
          '=' +
          format(s.horizontal[x]) +
          ' mm; ' +
          plane[1] +
          '=' +
          format(s.vertical[s.height - 1 - y]) +
          ' mm; ' +
          s.fixedAxis +
          '=' +
          format(s.fixed) +
          ' mm | ' +
          format(s.values[y * s.width + x]) +
          ' K';
      });
      slider.addEventListener('input', render);
      renders.push(render);
      render();
    }
    timeSelect.addEventListener('change', () => renders.forEach((f) => f()));
  }
}
