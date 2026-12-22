const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'out', 'foco-verao', 'minha-voz');
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(path.join(root, 'public', 'foco-verao', 'minha-voz', 'index.html'), path.join(output, 'index.html'));
require('./build-foco-verao-voice.cjs');

const deployment = path.join(root, 'out', 'foco-verao-worker');
fs.mkdirSync(deployment, { recursive: true });
fs.copyFileSync(path.join(output, 'voice.js'), path.join(deployment, 'voice.txt'));
fs.copyFileSync(path.join(root, 'foco-verao-server', 'dashboard.js'), path.join(deployment, 'dashboard.txt'));
fs.copyFileSync(path.join(root, 'foco-verao-server', 'keyboard.js'), path.join(deployment, 'keyboard.txt'));
fs.copyFileSync(path.join(root, 'foco-verao-server', 'access.js'), path.join(deployment, 'access.txt'));
esbuild.buildSync({
  entryPoints: [path.join(root, 'foco-verao-server', 'worker.mjs')],
  bundle: true,
  external: ['./voice.txt', './dashboard.txt', './keyboard.txt', './access.txt'],
  format: 'esm',
  target: 'es2022',
  outfile: path.join(deployment, 'worker.mjs'),
});
