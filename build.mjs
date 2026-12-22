import { build } from 'esbuild'; import fs from 'node:fs';
const nm = 'node_modules/', min = !process.argv.includes('--dev');
const virt = { name: 'virt', setup(b) {
  b.onResolve({ filter: /^virtual:/ }, a => ({ path: a.path, namespace: 'v' }));
  b.onLoad({ filter: /.*/, namespace: 'v' }, a => {
    const d = nm + 'three/examples/jsm/libs/draco/gltf/';
    if (a.path === 'virtual:draco-js') return { contents: fs.readFileSync(d + 'draco_wasm_wrapper.js'), loader: 'text' };
    if (a.path === 'virtual:draco-wasm') return { contents: fs.readFileSync(d + 'draco_decoder.wasm'), loader: 'binary' };
    if (a.path === 'virtual:stars') return { contents: fs.readFileSync(nm + '@takram/three-atmosphere/assets/stars.bin'), loader: 'binary' };
  }); } };
const r = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'esm', target: 'es2022', minify: min, write: false, plugins: [virt], charset: 'utf8', legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning', metafile: true });
let js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const lic = '/* 使用ライブラリ: three.js (MIT), 3d-tiles-renderer (Apache-2.0), @takram/three-atmosphere, three-clouds, three-geospatial (MIT), postprocessing (Zlib), astronomy-engine (MIT), Draco (Apache-2.0) */\n';
const html = fs.readFileSync('index.html', 'utf8').replace('/*APP*/', () => lic + js);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/minatobi-heli-yokohama.html', html); console.log((html.length / 1e6).toFixed(2) + 'MB');
