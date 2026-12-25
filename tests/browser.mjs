import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import assert from 'node:assert/strict';

const input = resolve(process.argv[2] || 'index.html');
const sample = resolve(process.argv[3] || 'examples/standard.csv');
const bin = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
mkdirSync('tmp', { recursive: true });
const out = mkdtempSync(resolve('tmp/smoke-'));
async function browser() {
  const args = ['--disable-background-networking', '--disable-gpu'];
  if (!/msedge\.exe$/i.test(bin)) return puppeteer.launch({ executablePath: bin, headless: true, args });
  // On Windows the Edge launcher can exit before its child is ready.
  // Use a fresh local test profile so no normal user session is touched.
  const profile = mkdtempSync(join(out, 'test-profile-'));
  const info = join(profile, 'DevToolsActivePort');
  if (!existsSync(bin)) throw Error('Set CHROME_PATH to a Chromium executable.');
  const child = spawn(
    bin,
    [
      ...args,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  child.unref();
  for (let i = 0; i < 120; i++) {
    if (existsSync(info)) {
      const [port, path] = readFileSync(info, 'utf8').trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && path?.startsWith('/devtools/browser/'))
        return puppeteer.connect({ browserWSEndpoint: 'ws://127.0.0.1:' + port + path });
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error('Timed out waiting for isolated Edge test profile.');
}
const b = await browser();
try {
  const p = await b.newPage(),
    errors = [],
    remote = [];
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) remote.push(r.url());
  });
  await p.setOfflineMode(true);
  const cdp = await p.createCDPSession();
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: out });
  const get = (sel) => p.$eval(sel, (el) => el.textContent);
  const click = (sel) => p.click(sel);
  const done = () => p.waitForSelector('#busy[hidden]');
  const file = async (name) => {
    const path = join(out, name);
    for (let i = 0; i < 120; i++) {
      if (existsSync(path)) return path;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error('Download missing ' + name + ' ' + JSON.stringify(errors));
  };
  const open = async (path) => {
    await click('#import');
    await (await p.$('#file')).uploadFile(path);
    await p.waitForFunction(() => !document.getElementById('dialog').open);
    await done();
  };
  const shot = (name) => p.screenshot({ path: join(out, name + '.png') });
  const set = async (sel, val) =>
    p.$eval(
      sel,
      (el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input'));
      },
      val,
    );
  await p.setViewport({ width: 1440, height: 900 });
  await p.goto(pathToFileURL(input).href);
  await done();
  await p.waitForSelector('#rows tr[data-id="3"]');
  await shot('preview');
  await click('#research');
  await click('#pptRun');
  await p.waitForSelector('#pptPlots:not([hidden])');
  assert.match(await get('#pptSummary'), /Hz.*mm/);
  assert.ok(await p.$eval('#pptAmp', (el) => el.width >= 4 && el.height >= 4));
  await click('#pptPhase');
  assert.match(await get('#pptReadout'), /px.*A = .* K.*φ =/);
  const firstSummary = await get('#pptSummary');
  await set('#pptBin', '1.5');
  assert.ok(await p.$('#pptPlots[hidden]'));
  assert.ok(await p.$('#pptReadout[hidden]'));
  assert.ok(await p.$('#pptCSV:disabled'));
  await click('#pptRun');
  assert.match(await get('#pptSummary'), /整数/);
  await set('#pptBin', '2');
  await click('#pptRun');
  assert.notEqual(await get('#pptSummary'), firstSummary);
  assert.match(await get('#pptSummary'), /Hz/);
  await shot('phase');
  await click('#pptCSV');
  assert.match(readFileSync(await file('ThermalVision-phase.csv'), 'utf8'), /amplitude_K,phase_deg/);
  await (await p.$('#refFile')).uploadFile(resolve('examples/reference.csv'));
  await p.waitForFunction(() => !document.getElementById('refCSV').disabled);
  assert.match(await get('#refSummary'), /3\/3/);
  await click('#refCSV');
  assert.equal(
    readFileSync(await file('ThermalVision-validation.csv'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('matched,')).length,
    3,
  );
  await p.select('#tvVolumeUnit', 'mm');
  await (await p.$('#tvVolumeFile')).uploadFile(resolve('examples/volume.csv'));
  await p.waitForSelector('#tvVolumeXY');
  for (const plane of ['XY', 'XZ', 'YZ'])
    assert.ok(await p.$eval('#tvVolume' + plane, (e) => e.width > 1 && e.height > 1));
  const oldVol = await p.$eval('#tvVolumeXY', (e) => e.toDataURL());
  await p.select('#tvVolumeTime', '2');
  assert.notEqual(await p.$eval('#tvVolumeXY', (e) => e.toDataURL()), oldVol);
  // Each scientific map must remain inside its own panel, including on a phone.
  for (const width of [1440, 360]) {
    await p.setViewport({ width, height: 900 });
    for (const selector of ['#pptAmp', '#pptPhase', '#tvVolumeXY', '#tvVolumeXZ', '#tvVolumeYZ']) {
      const inside = await p.$eval(selector, (el) => {
        const c = el.getBoundingClientRect(),
          b = el.parentElement.getBoundingClientRect();
        return (
          c.width > 0 &&
          c.height > 0 &&
          c.left >= b.left - 1 &&
          c.right <= b.right + 1 &&
          c.top >= b.top - 1 &&
          c.bottom <= b.bottom + 1
        );
      });
      assert.ok(inside, selector + ' outside its panel at ' + width);
    }
    assert.ok(await p.$eval('#dialog', (d) => d.scrollWidth <= d.clientWidth + 1));
  }
  await p.setViewport({ width: 1440, height: 900 });
  await shot('research');
  await click('#close');
  await click('#inspect');
  await shot('studio');
  await click('#measure');
  const pick = async (id) => {
    const xy = await p.$eval(
      '#cad',
      (e, id) => {
        const b = e.getBoundingClientRect();
        for (let y = 5; y < b.height; y += 5)
          for (let x = 5; x < b.width; x += 5) {
            const q = e.hit(x, y);
            if (q?.id === id && q.i === -1) return [x + b.left, y + b.top];
          }
      },
      id,
    );
    assert.ok(xy);
    await p.mouse.click(...xy);
  };
  await pick(1);
  await pick(2);
  const measured = await get('#readout strong');
  assert.match(measured, /15\.6/);
  await p.select('#zscale', '1');
  assert.equal(await get('#readout strong'), measured);
  await shot('measure');
  await click('#clear');
  await click('#measure');
  await click('#solo');
  await shot('focused');
  await click('#solo');
  for (const side of ['top', 'right', 'front', 'iso']) await click('[data-side=' + side + ']');
  await click('[data-axis=Y]');
  await set('#row', 20);
  await click('#saveCut');
  await file('section-YZ-20.csv');
  await click('#obj');
  assert.match(readFileSync(await file('ThermalVision.obj'), 'utf8'), /^f /m);
  await click('#stClose');
  await click('#verify');
  assert.match(await get('#content'), /0.012 mm/);
  await shot('comparison');
  await click('#close');
  await click('tr[data-id="2"]');
  assert.equal(await get('#selected'), '02');
  const before = await get('#time');
  await click('#next');
  assert.notEqual(await get('#time'), before);
  await click('#back');
  assert.equal(await get('#time'), before);
  await click('#language');
  assert.equal(await get('#selected'), '02');
  assert.equal(await get('#time'), before);
  await click('#inspect');
  assert.doesNotMatch(await p.$eval('#studio', (e) => e.innerText), /[\u4e00-\u9fff]/u);
  await click('#stClose');
  const english = await p.$eval('main', (e) => e.innerText);
  assert.doesNotMatch(english, /[\u4e00-\u9fff]/u);
  for (const id of ['help', 'sim', 'verify', 'sensitivity', 'import', 'export']) {
    await click('#' + id);
    assert.doesNotMatch(await get('#content'), /[\u4e00-\u9fff]/u);
    await click('#close');
  }
  await click('#language');
  await click('#sensitivity');
  await p.select('#perturb', '20');
  assert.match(await get('#study'), /20%/);
  await shot('sensitivity');
  await click('#sweepCSV');
  await file('sensitivity-02.csv');
  await click('#close');
  const digest = () => p.$eval('#depth', (e) => e.toDataURL().slice(-1500));
  const old = await digest(),
    rect = await (await p.$('#depth')).boundingBox();
  await p.mouse.move(rect.x + 130, rect.y + 110);
  await p.mouse.down();
  await p.mouse.move(rect.x + 210, rect.y + 160, { steps: 6 });
  await p.mouse.up();
  assert.notEqual(await digest(), old);
  for (const mode of ['depth', 'error', '3d']) await click('[data-mode="' + mode + '"]');
  await click('#mark');
  await click('#mark');
  await set('#alpha', '1.5');
  await p.waitForSelector('#dirty:not([hidden])');
  await click('#run');
  await done();
  await p.waitForSelector('#dirty[hidden]');
  await click('#reset');
  await click('#run');
  await done();
  await click('[data-png="curve"]');
  await file('ThermalVision-curve.png');
  await click('#example');
  const downloaded = await file('temperature-difference.csv');
  await click('#export');
  await click('#csv');
  await file('ThermalVision-regions.csv');
  await click('#pack');
  const archive = unzipSync(readFileSync(await file('ThermalVision-analysis.zip')));
  for (const f of [
    'surfaces.obj',
    'depth.png',
    'frame.png',
    'curve.png',
    'curves.csv',
    'regions.csv',
    'pixels.csv',
    'session.tv.json',
    'settings.json',
    'README.txt',
  ])
    assert.ok(archive[f].length > 64, f);
  const json = join(out, 'saved.tv.json');
  writeFileSync(json, archive['session.tv.json']);
  assert.equal(strFromU8(archive['regions.csv']).split('\n').length, 4);
  console.log('Offline launch, ROI, language, rotation, settings and exports OK');
  await click('#sim');
  await p.select('#kind', 'none');
  await click('#generate');
  await done();
  assert.equal(await get('#count'), '0');
  await click('#sim');
  await p.select('#kind', 'one');
  await set('#z', '1.6');
  await click('#generate');
  await done();
  assert.equal(await get('#count'), '1');
  for (const csv of [sample, downloaded]) {
    await open(csv);
    assert.equal(await get('#count'), '3');
    assert.equal(await get('#type'), '导入');
    assert.match(await get('#rows'), /1\.39/);
  }
  const corrupt = join(out, 'bad.csv');
  writeFileSync(corrupt, 'invalid');
  await open(corrupt);
  assert.match(await get('#toast'), /表头/);
  assert.equal(await get('#count'), '3');
  await open(json);
  assert.equal(await get('#type'), '模拟');
  assert.equal(await get('#count'), '3');
  await click('#verify');
  assert.match(await get('#content'), /0.012 mm/);
  await click('#close');
  if (process.env.THERMALVISION_COMSOL_CSV) {
    await open(resolve(process.env.THERMALVISION_COMSOL_CSV));
    assert.match(await get('#shape'), /8 × 8 px.*12 帧/);
    assert.equal(await p.$eval('#pitch', (e) => +e.value), 1);
    await click('#research');
    await click('#pptRun');
    assert.match(await get('#pptSummary'), /Hz/);
    await click('#close');
    console.log('Real COMSOL 6 transient CSV -> UI -> phase map OK');
  }
  if (process.env.THERMALVISION_VOLUME_CSV) {
    await click('#research');
    await p.select('#tvVolumeUnit', 'mm');
    await (await p.$('#tvVolumeFile')).uploadFile(resolve(process.env.THERMALVISION_VOLUME_CSV));
    await p.waitForSelector('#tvVolumeXY');
    assert.match(await get('#tvVolumeStatus'), /4 × 4 × 4.*13/);
    for (const plane of ['XY', 'XZ', 'YZ'])
      assert.equal(await p.$eval('#tvVolume' + plane, (e) => e.width * e.height), 16);
    await click('#close');
    console.log('COMSOL 6 volumetric solver samples -> UI -> three orthogonal planes OK');
  }
  if (process.env.THERMALVISION_FLIR_CSV) {
    await open(resolve(process.env.THERMALVISION_FLIR_CSV));
    assert.match(await get('#shape'), /8 × 6 px.*10 帧/);
    assert.equal(await p.$eval('#pitch', (e) => +e.value), 0.35);
    console.log('Synthetic FLIR calibration container series -> UI OK');
  }
  console.log('Blank control, custom disk, CSV, malformed input and ZIP project reopen OK');
  for (const width of [1920, 1280, 1024, 768, 390, 360, 320]) {
    await p.setViewport({ width, height: width > 1400 ? 1080 : 800 });
    for (let lang = 0; lang < 2; lang++) {
      if (width === 390 && lang === 0) await shot('narrow');
      const over = await p.evaluate(() =>
        ['body', 'header', '.table h2', '.graph h2', '.map h2', '.map:nth-child(2) h2'].filter((sel) => {
          const el = document.querySelector(sel);
          return el.scrollWidth > el.clientWidth + 2;
        }),
      );
      assert.deepEqual(over, [], width + ' ' + lang + ' overflowing ' + over.join(','));
      await click('#language');
    }
  }
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  console.log('7 viewport widths × 2 languages, no network requests or page errors. Output:', out);
} finally {
  await b.close();
}
