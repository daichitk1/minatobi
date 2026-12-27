import { build } from 'esbuild';
import fs from 'node:fs';

const min = !process.argv.includes('--dev');
const localAssets = {
  name:'local-assets',
  setup(b) {
    b.onResolve({filter:/^virtual:/},a=>({path:a.path,namespace:'v'}));
    b.onLoad({filter:/.*/,namespace:'v'},a=>{
      const d='node_modules/three/examples/jsm/libs/draco/gltf/';
      if(a.path==='virtual:draco-js')return {contents:fs.readFileSync(d+'draco_wasm_wrapper.js'),loader:'text'};
      if(a.path==='virtual:draco-wasm')return {contents:fs.readFileSync(d+'draco_decoder.wasm'),loader:'binary'};
      if(a.path==='virtual:stars')return {contents:fs.readFileSync('node_modules/@takram/three-atmosphere/assets/stars.bin'),loader:'binary'};
    });
  },
};

const options={
  entryPoints:['src/app.js'], bundle:true,
  loader:{'.geojson':'text','.glb':'binary','.webp':'dataurl','.png':'dataurl'},
  format:'esm',target:'es2022',minify:min,write:false,
  plugins:[localAssets],charset:'utf8',legalComments:'none',
  define:{'process.env.NODE_ENV':'"production"'},logLevel:'warning',
};
const bundle=await build(options);
const escapeScript = s=>s.replace(/<\/script/gi,'<\\/script').replace(/<!--/g,'<\\!--');
const template=fs.readFileSync('index.html','utf8')
  .replace('/*STYLE*/',()=>fs.readFileSync('src/ui.css','utf8'))
  .replace('/*NOTICES*/',()=>escapeScript(fs.readFileSync('THIRD_PARTY_NOTICES.txt','utf8')));
const html=template.replace('/*APP*/',()=>escapeScript(bundle.outputFiles[0].text));
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/minatobi-heli-yokohama.html',html);
if (process.argv.includes('--japan')) {
  // 全国版は ?city= の指定がない場合だけ一覧で起動する。
  fs.writeFileSync('dist/minatobi-japan.html',html.replace('<html lang="ja">','<html lang="ja" data-entry="all">'));
}
console.log((Buffer.byteLength(html)/1e6).toFixed(2)+'MB');

if (process.argv.includes('--cloudflare')) {
  const { site }=await import('./scripts/site.mjs');
  await site(options,template);
}
