'use strict';
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');

const OUT = path.join(__dirname, '../renderer/vendor/whiteboard');
const FONTS = path.join(__dirname, '../node_modules/@excalidraw/excalidraw/dist/prod/fonts');
const SHIPPED = ['Assistant', 'Cascadia', 'ComicShanns', 'Lilita', 'Nunito', 'Virgil'];

fs.rmSync(OUT, { recursive: true, force: true });
esbuild.buildSync({
  entryPoints: { whiteboard: path.join(__dirname, '../renderer/whiteboard.src.js') }, outdir: OUT, bundle: true, splitting: true, format: 'esm',
  // define as undefined: Monaco's AMD loader is global, and UMD modules in the bundle would hand their exports to it instead.
  minify: true, conditions: ['production'], define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}', define: 'undefined' },
  loader: { '.woff2': 'file', '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning',
});
for (const f of fs.readdirSync(OUT).filter((n) => n.endsWith('.js'))) {
  const file = path.join(OUT, f), text = fs.readFileSync(file, 'utf8');
  const fixed = text.replace(/ASSETS_FALLBACK_URL",`https:\/\/esm\.sh\/\$\{[\w.]+\?`\$\{[\w.]+\}@\$\{[\w.]+\}`:"@excalidraw\/excalidraw"\}\/dist\/prod\/`\)/g, 'ASSETS_FALLBACK_URL","sloth://app/vendor/whiteboard/")');
  if (fixed !== text) fs.writeFileSync(file, fixed);
  if (/esm\.sh/.test(fixed)) throw new Error(`${f} still names esm.sh: the whiteboard must never ask the network`);
}
for (const family of SHIPPED) fs.cpSync(path.join(FONTS, family), path.join(OUT, 'fonts', family), { recursive: true });
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`whiteboard: ${(size(OUT) / 1e6).toFixed(1)} MB in ${OUT}`);
