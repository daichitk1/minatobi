// Chromium で公開用 HTML を固定時間刻みで描画する。途中で止まった場合は同じコマンドで再開可能。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { launch, real } from './browser.mjs';
// 都市ごとに地球座標の原点と飛行プランが決まるので、各モジュールを読む前に指定する。
const destination=process.env.SHOT_CITY;
if(destination)globalThis.location={search:'?city='+encodeURIComponent(destination)};
const { current, regional }=await import('../src/destinations.js');
const { MAX_ZOOM }=await import('../src/config.js');
if(destination && !regional && destination!=='yokohama')throw new Error('不明な地域です '+destination);
const { PLANS, TIMES, WEATHER }=await import('../src/flight.js');
const { keyframes }=await import('./movie-steps.mjs');

if (!real) throw new Error('動画は街の実データを使います。REAL=1 を指定してください。');
const folder = path.resolve(process.argv[2] || 'shots/movie');
const frames = path.join(folder, 'frames');
fs.mkdirSync(frames, { recursive: true });
const [plan = 'city', time = 'dusk', weather = 'clear'] = process.argv.slice(3);
if (!Object.hasOwn(PLANS,plan) || !Object.hasOwn(TIMES,time) || !Object.hasOwn(WEATHER,weather)) throw new Error('プラン、時間帯または天候が不正です');
const p = PLANS[plan];
const compact=process.env.MOVIE_PREVIEW==='1';
const fullHD=!compact || process.env.MOVIE_FULL_HD==='1';
const fps = compact?24:30, seconds = p.T.end, width = fullHD?1920:1280, height = fullHD?1080:720;
const quality=fullHD?'medium':'low';
const zoom=Number(process.env.MOVIE_ZOOM||0);
if(!Number.isFinite(zoom)||zoom< -12||zoom>MAX_ZOOM)throw Error('動画のズームは -12 から '+MAX_ZOOM+' で指定してください');
const info=regional ? {city:current.key,route:{id:p.id,name:p.name,region:p.region,areaCode:p.areaCode,T:p.T,targets:p.targets}} : {};
const filename = i => path.join(frames, String(i).padStart(5, '0') + '.png');
// ダイジェストは必要な区間だけを収録する。フレーム番号は元の飛行時刻のまま保持。
const total = fps * seconds;
const ranges = process.env.MOVIE_RANGES?.split(',').map(x=>x.split('-').map(v=>Math.round(Number(v)*fps)));
const segments = ranges || [[0,total]];
for (const [i, pair] of segments.entries()) {
  if (pair.length!==2 || !pair.every(Number.isFinite) || pair[0] < (i ? segments[i-1][1] : 0) ||
      pair[1] > total || pair[0]>=pair[1]) throw new Error('録画する秒数の指定を確認してください');
}
const source=path.join(folder,'flight.html');
const key=path.join(folder,'render.json');
if(!fs.existsSync(source))fs.copyFileSync(new URL('../dist/minatobi-heli-yokohama.html',import.meta.url),source);
const sha256=createHash('sha256').update(fs.readFileSync(source)).digest('hex');
const meta=JSON.stringify({ width, height, fps, seconds, plan, time, weather, sha256, ranges, ...info, ...(zoom?{zoom}:{}) });
if(fs.existsSync(key) && fs.readFileSync(key,'utf8')!==meta)
  throw new Error('撮影時の HTML または動画の設定が変わりました。別の保存先を指定してください。');
fs.writeFileSync(key,meta);
if(process.env.MOVIE_INIT==='1'){console.log(meta);process.exit(0);}
const sparse = process.env.MOVIE_ADAPTIVE === '1';
if (sparse && compact)throw new Error('省時間収録は標準画質専用です');
if (sparse && ranges) throw new Error('省時間収録は全便で指定してください');
const keys = sparse ? keyframes(p, fps) : null;
if (keys) {
  fs.writeFileSync(path.join(folder, 'keyframes.json'), JSON.stringify([...keys]));
  console.log('省時間収録', keys.size, '枚 /', total);
}
const pending=[];
for(let [a,b] of segments){
  while(a<b && ((keys && !keys.has(a)) || fs.existsSync(filename(a))))++a;
  if(a<b)pending.push([a,b]);
}
if(!pending.length){ console.log('全フレーム作成済み'); process.exit(0); }
const first=pending[0][0];

const report = (...args) => console.log(new Date().toISOString(), ...args);
const { browser, page, entry, logs } = await launch(width, height, pathToFileURL(source));
const hosts = new Map(), domains = ['api.plateauview.mlit.go.jp', 'assets.cms.plateau.reearth.io', 'tile.plateauview.mlit.go.jp', 'cyberjapandata.gsi.go.jp'];
if(regional)domains.shift();
if(current.source==='osm')domains.shift();
page.on('response', r => {
  const host = new URL(r.url()).host;
  if (domains.includes(host) && [200,206].includes(r.status())) hosts.set(host, 1 + (hosts.get(host) || 0));
});
try {
  report(current.title+'の実データを準備', first, total);
  await page.addInitScript(() => {
    // 頭出し後も同じ離着陸場の地面や窓の汚れを得る。
    let s = 20261222;
    Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto(entry + '?manual&shot&pr=1&real&' + new URLSearchParams({city:current.key,q:quality,plan,time,weather}));
  await page.waitForFunction(() => window.__heli?.atmo && window.__heli.captainReady, null, { timeout: 360000 });
  const region=await page.evaluate(()=>window.__heli.plan.region || 'yokohama');
  if(region!==current.key)throw new Error('収録地域が異なります '+region);
  await page.evaluate(zoom => {
    const a = window.__heli;
    a.look.zoom=zoom;
    a.state = 'fly'; a.force = true; a.gazeAuto = true;
    a.composer.passes.find(x => x.name === 'Cabin').enabled = true;
    // 全経路のテクスチャをできるだけ保持し、撮影中の再取得を減らす。
    const cache = a.tiles.terrain.lruCache;
    cache.minBytesSize = 2.6e9; cache.maxBytesSize = 3.2e9;
    window.movie = {
      seek(t) { a.time = a.t = t; a.headset = t >= a.plan.T.headset; },
      status() {
        const tiles = a.tiles.sets.map(({ id, t }) => {
          let mapped = 0;
          if (id === 'nishi' || id === 'naka') t.group.traverseVisible(x => { if (x.material?.map) mapped++; });
          return [id, t.stats.visible, mapped, t.stats.failed];
        });
        return { tiles, mask: a.maskOk, buildings: a.blds, cacheMB: Math.round(cache.cachedBytes / 1e6),
          ...a.tiles.progress(), alt: Math.round(a.heli.alt) };
      },
      async settle(t, pad) {
        const render = a.composer.render, reflect = a.water.renderReflection;
        a.composer.render = a.water.renderReflection = () => {};
        this.seek(t);
        let idle = 0;
        try {
          for (let j = 0; j < 5000; j++) {
            a.render(t, 0);
            await new Promise(resolve => setTimeout(resolve, 25));
            if (a.state === 'fail' || a.renderer.getContext().isContextLost()) throw new Error('描画に失敗');
            idle = a.tiles.progress().act ? 0 : idle + 1;
            if (idle >= 12 && a.mask && !a.detailPending && a.blds && a.tiles.terrain.stats.visible &&
                a.tiles.sets.filter(s => s.need).every(s => s.t.root && s.t.stats.visible)) {
              if (pad) a.settlePad(true);
              return this.status();
            }
          }
          throw new Error('タイル待ち時間超過 ' + JSON.stringify(this.status()));
        } finally {
          a.composer.render = render; a.water.renderReflection = reflect;
        }
      },
      async capture({ i, fps, warm }) {
        const t = Math.max(i / fps, 0);
        this.seek(t);
        a.render(t, 1 / fps);
        const gl = a.renderer.getContext();
        if (a.tiles.progress().pending) {
          await this.settle(t, false);
          a.render(t, 1 / fps);
        }
        if (gl.isContextLost() || a.state === 'fail') throw new Error('WebGL が停止しました');
        // readPixels で CPU 描画も最後まで待ち、真っ黒な出力を検出。
        const row = new Uint8Array(gl.drawingBufferWidth * 4);
        gl.readPixels(0, gl.drawingBufferHeight >>> 1, gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
        const peak = row.reduce((p, x, k) => k % 4 === 3 ? p : Math.max(p, x), 0);
        if (!warm && peak < 18) throw new Error('黒フレーム ' + i);
        return { peak, status: i % fps === 0 ? this.status() : null,
          data: warm ? '' : a.renderer.domElement.toDataURL('image/png').split(',')[1] };
      },
    };
  },zoom);
  const schedule = [0, 3.5, 6, 11, 16, 21];
  for (let t = 26; t < p.T.hover; t += 6) schedule.push(t);
  schedule.push(p.T.hover,p.T.touchdown,seconds);
  const warmCount=fullHD?16:3;
  const preload = schedule.filter(t=>(t===0 && (!regional || first<fps*24)) || pending.some(([a,b])=>t>=a/fps-5 && t<=b/fps+1));
  for(const t of [...preload,Math.max(0,(first-warmCount)/fps)]) {
    const status = await page.evaluate(t => window.movie.settle(t, t === 0), t);
    report('準備', t, JSON.stringify(status));
    if (status.mask < (regional?1:80) || !status.buildings || status.tiles.some(x => x[3])) throw new Error('実データが揃いません');
  }
  report('HTTP 200/206', Object.fromEntries(hosts));
  if (!domains.every(d => hosts.has(d))) throw new Error('地図配信元を確認できません');
  let prev = Date.now();
  for (const [begin,end] of pending) {
    for (let i = begin - warmCount; i < end; i++) {
      const warm = i < begin;
      if (!warm && keys && !keys.has(i)) continue;
      const { data, status, peak } = await page.evaluate(p => window.movie.capture(p), { i, fps, warm });
      if (logs.some(s => /PAGEERR|Shader Error|VALIDATE_STATUS/.test(s))) throw new Error('ブラウザエラー');
      if (warm) continue;
      if (status && (!status.tiles[0][1] || status.tiles.some(x => x[3]) ||
        (regional ? !status.tiles[1][1] : !status.tiles.slice(1, 3).every(x => x[2])))) throw new Error('地形・建物の欠落 ' + JSON.stringify(status));
      const png = Buffer.from(data, 'base64');
      if (png.length < 16384 || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error('PNG 出力異常 ' + i);
      const dest = filename(i);
      fs.writeFileSync(dest + '.tmp', png);
      fs.renameSync(dest + '.tmp', dest);
      if (status || i === begin || i === end - 1 || i === begin + 5) {
        report('frame', i, '/', total, ((Date.now() - prev) / 1000).toFixed(2) + 's', 'peak', peak, JSON.stringify(status));
        prev = Date.now();
      }
    }
  }
  report('撮影完了', Object.fromEntries(hosts));
} finally {
  console.log([...new Set(logs)].slice(-18).join('\n'));
  await browser.close();
}
