// 配信時は一覧、3D エンジン、街別の音声を分割。別の街に移るときは共通部分を再利用する。
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { areasByCode } from '../src/destinations.js';
import voices from '../src/voiceBank.js';

function splitVoices() {
  const common={...voices};
  const flights=new Map();
  for (const d of areasByCode.values()) {
    const keys=['city'+d.code];
    if (d.points.length) keys.push(d.key,d.key+'_return');
    const local={};
    for (const k of keys) {
      if (!common[k]) throw Error('案内音声が見つかりません '+k);
      local[k]=common[k];
      delete common[k];
    }
    flights.set(d.code,local);
  }
  return {
    name:'flight-voices',
    setup(b) {
      b.onLoad({filter:/[/\\]voiceBank\.js$/},a=>({
        resolveDir:path.dirname(a.path),
        contents:[
          "import { current } from './destinations.js';",
          'const local={'+[...flights.keys()].map(code=>"'"+code+"':()=>import('voice:"+code+"')").join(',')+'};',
          'const clips='+JSON.stringify(common)+';',
          'if(current.code) Object.assign(clips,(await local[current.code]()).default);',
          'export default clips;'
        ].join('\n')
      }));
      b.onResolve({filter:/^voice:\d{5}$/},a=>({path:a.path.slice(6),namespace:'voice'}));
      b.onLoad({filter:/.*/,namespace:'voice'},a=>({
        contents:'export default '+JSON.stringify(flights.get(a.path))
      }));
    },
  };
}

export async function site(options,template,dir='dist/cloudflare') {
  const out=await build({...options,
    outdir:dir,splitting:true,metafile:true,
    entryNames:'minatobi-[name]-[hash]',chunkNames:'minatobi-[name]-[hash]',assetNames:'minatobi-[name]-[hash]',
    plugins:[...options.plugins,splitVoices()],
    loader:{...options.loader,'.webp':'file','.png':'file'},
  });
  const files=new Map(out.outputFiles.map(f=>[path.basename(f.path),f.contents]));
  const entry=path.basename(Object.keys(out.metafile.outputs).find(k=>out.metafile.outputs[k].entryPoint==='src/app.js'));
  if(!files.has(entry)) throw Error('一覧ページを作成できませんでした');
  files.set('index.html',Buffer.from(template.replace('<script type="module">/*APP*/</script>',
    '<script type="module" src="./'+entry+'"></script>')));
  files.set('_headers',Buffer.from('/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n/minatobi-*\n  Cache-Control: public, max-age=31536000, immutable\n'));
  fs.mkdirSync(dir,{recursive:true});
  const known=name=>['index.html','_headers'].includes(name) || /^minatobi-[a-z0-9_-]+-[A-Z0-9]{8}\.(js|webp|png)$/.test(name);
  // 比較ページとそこから参照する画像は、遊覧アプリだけを再ビルドした時にも残す。
  const comparison=name=>name==='comparison.html' || /^comparison-[a-z0-9_-]+-(before|after)\.jpg$/.test(name);
  const prev=fs.readdirSync(dir,{withFileTypes:true}).filter(f=>!f.isFile()||!comparison(f.name));
  if(prev.some(f=>!f.isFile() || !known(f.name))) throw Error(dir+' に想定外のファイルがあります。内容を確認してください。');
  for(const [name,v] of files){
    if(!known(name)||v.byteLength>25*1024**2)throw Error('不正な出力ファイル '+name);
  }
  for(const [name,v] of files)fs.writeFileSync(path.join(dir,name),v);
  // 古いビルドが残っている場合、このビルドが出力する形式のファイルだけを整理する。
  for(const f of prev)if(!files.has(f.name))fs.unlinkSync(path.join(dir,f.name));
  console.log(dir+' に一覧・3D 表示・街別の音声を分けて出力しました（'+files.size+'ファイル）');
}
