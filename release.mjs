import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';
const read = readFileSync;
const { version } = JSON.parse(read('package.json', 'utf8'));
mkdirSync('dist', { recursive: true });
const html = read('index.html');
const files = {
  'ThermalVision.html': html,
  'standard.csv': read('examples/standard.csv'),
  'examples/reference.csv': read('examples/reference.csv'),
  ...Object.fromEntries(
    [
      'tools/comsol_bridge.py',
      'tools/flir_bridge.py',
      'docs/comsol.md',
      'docs/flir.md',
      'docs/research.md',
      'docs/field.md',
      'examples/volume.csv',
    ].map((k) => [k, read(k)]),
  ),
  '使用说明.txt': Buffer.from('\uFEFF' + read('docs/使用说明.txt', 'utf8').replace(/\r?\n/g, '\r\n')),
  '方法说明.md': read('docs/方法说明.md'),
};
writeFileSync('dist/ThermalVision.html', html);
const portable = 'dist/ThermalVision-' + version + '-portable.zip';
writeFileSync(portable, zipSync(files, { level: 8 }));
console.log(portable);
