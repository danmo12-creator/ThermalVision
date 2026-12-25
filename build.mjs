import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
async function bundle(file, define = {}) {
  return (
    await build({
      entryPoints: ['src/' + file + '.mjs'],
      bundle: true,
      write: false,
      format: 'iife',
      target: 'es2020',
      minify: true,
      define,
    })
  ).outputFiles[0].text;
}
const worker = await bundle('worker');
const app = await bundle('app', { WORKER_SOURCE: JSON.stringify(worker) });
const page =
  read('src/index.html')
    .replace('/*styles*/', () => read('src/styles.css'))
    .replace('/*program*/', () => app.replace(/<\/script/gi, '<\\/script')) +
  '\n<!-- fflate\n' +
  read('node_modules/fflate/LICENSE') +
  '\n-->\n';
if (process.argv.includes('--check')) {
  if (page !== read('index.html')) throw Error('Please rebuild index.html');
} else writeFileSync('index.html', page);
console.log('Offline HTML:', Buffer.byteLength(page), 'bytes');
