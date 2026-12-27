import { writeFileSync } from 'node:fs';
import { areasByCode } from '../src/destinations.js';
import { MAX_ZOOM } from '../src/config.js';
import { launch, real } from './browser.mjs';
const [, , times = '94', q = 'low', extra = '', size = '1280x720'] = process.argv; const [w, h] = size.split('x').map(Number);
const { browser: b, page: p, logs, entry } = await launch(w, h);
const hosts = new Map();
let bytes = 0;
if (real) {
  const session = await p.context().newCDPSession(p);
  await session.send('Network.enable');
  const requests = new Set();
  session.on('Network.responseReceived', ({ requestId, response }) => {
    if (!response.url.startsWith('https:')) return;
    const host = new URL(response.url).host;
    if (response.status === 200 || response.status === 206) hosts.set(host, (hosts.get(host) || 0) + 1);
    else if (response.status >= 400) logs.push('HTTP ' + response.status + ' ' + response.url);
    requests.add(requestId);
  });
  session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    if (requests.delete(requestId)) bytes += encodedDataLength;
  });
}
await p.goto(entry + `?manual&shot&q=${q}&pr=1${real ? '&real' : ''}${extra}`);
await p.waitForFunction(() => window.__heli?.atmo && window.__heli?.captainReady, null, { timeout: 300000 });
if(process.env.SHOT_ZOOM){
  const amount=Number(process.env.SHOT_ZOOM);
  if(!Number.isFinite(amount)||amount < -12 || amount>MAX_ZOOM)throw Error('SHOT_ZOOM の範囲は -12 から '+MAX_ZOOM+' です');
  await p.evaluate(zoom=>{window.__heli.look.zoom=zoom;},amount);
}
// 撮影前に、口の形を追加した後も各表情が独立して動くことを確認する。
await p.evaluate(() => {
  const { cabin: { captain }, plan: { T } } = window.__heli;
  const face = captain.head.getObjectByName('face');
  const weight = name => face.morphTargetInfluences[face.morphTargetDictionary[name]];
  captain.animate(6, T, .8, 1, 0, .5);
  if (!(captain.head.rotation.y > 1 && weight('smile') > .5 && weight('speak') > 0 &&
        weight('blink') === 0 && weight('round') === .5)) throw Error('機長の挨拶の表情が不正です');
  captain.animate(T.lift, T, 0, 1, 0);
  if (!(Math.abs(captain.head.rotation.y) < .4 && weight('smile') === 0 &&
        weight('speak') === 0 && weight('round') === 0)) throw Error('離陸時に機長が前方を向いていません');
});
for (const t of times.split(',')) {
  const t0 = Date.now();
  const info = await p.evaluate(async ({t,checkHDR}) => {
    const a = window.__heli, S = a.tiles;
    a.state = t === 'title' ? 'title' : 'fly';
    const T = t === 'title' ? a.preview : +t;
    a.headset = T >= a.plan.T.headset;
    a.force = true;
    a.composer.passes.find(x => x.name === 'Cabin').enabled = t !== 'title' && !location.search.includes('nocab');
    a.time = a.t = T;

    // 読み込み中の GPU 描画を省き、タイルの選択とデコードを先に進める。
    const render = a.composer.render, reflect = a.water.renderReflection;
    a.composer.render = a.water.renderReflection = () => {};
    const real = location.search.includes('real');
    let idle = 0;
    try {
      for (let i = 0; i < (real ? 4000 : 400); i++) {
        a.render(T, 0);
        if (t==='title' || T<=a.plan.T.lift || T>=a.plan.T.hover) a.settlePad(true);
        await new Promise(r => setTimeout(r, 25));
        const pr = S.progress();
        if (real && i % 400 === 0) console.log('進捗', JSON.stringify(pr), a.blds, a.maskOk);
        idle = pr.act === 0 ? idle + 1 : 0;
        if (idle > 14 && i > 30 && a.mask && !a.detailPending && (!real || S.sets.filter(s => s.need).every(s => s.t.root))) break;
      }
    } finally {
      a.composer.render = render;
      a.water.renderReflection = reflect;
    }
    const frames = a.clouds ? 10 : 2;
    for (let i = 1; i < frames; i++) a.render(T, 1 / 60);
    // 非有限値は大気やブルームで広がってから黒くなるため、最初の描画直後に検出する。
    const pass=a.composer.passes.find(x=>x.name==='RenderPass');
    const original=pass.render;
    let invalid=0;
    if(checkHDR)pass.render=function(renderer,source,...rest){
      original.call(this,renderer,source,...rest);
      const {width,height}=source;
      const pixels=new Uint16Array(width*height*4);
      renderer.readRenderTargetPixels(source,0,0,width,height,pixels);
      // 半精度浮動小数点の指数部が 0b11111 のときは ±Inf または NaN。
      for(let i=0;i<pixels.length;i++)if(i%4!==3 && (pixels[i]&0x7c00)===0x7c00)invalid++;
    };
    try {a.render(T,1/60);} finally {pass.render=original;}
    if(invalid)throw Error('描画結果に無効な色が含まれます '+invalid);
    // SwiftShader では雲の履歴フレームが描き終わるまで待ってから撮影する。
    const gl = a.renderer.getContext();
    const row = new Uint8Array(gl.drawingBufferWidth * 4);
    gl.readPixels(0, Math.floor(gl.drawingBufferHeight / 2), gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
    const peak = row.reduce((max, v, i) => i % 4 === 3 ? max : Math.max(max, v), 0);
    document.getElementById('fade').style.opacity = 0;
    document.getElementById('poster').hidden = true;
    document.getElementById('title').hidden = t !== 'title';
    if (t === 'title') {
      document.getElementById('go').disabled = false;
      document.getElementById('goLabel').textContent = '搭乗する';
      document.getElementById('load').textContent = '自動飛行　・　機長の日本語ガイド付き';
    }
    const sets = S.sets.map(({id, t}) => {
      let textured = 0;
      t.group.traverseVisible(o => { if (o.material?.map) textured++; });
      return { id, visible: t.stats.visible, failed: t.stats.failed, textured };
    });
    return {
      mask: a.maskOk, cacheMB: Math.round(S.terrain.lruCache.cachedBytes / 1e6),
      limitMB: Math.round(S.terrain.lruCache.maxBytesSize / 1e6), sets,
      prog: S.progress(), blds: a.blds, sunAlt: a.sunAlt.toFixed(2),
      E: a.renderer.toneMappingExposure.toFixed(0), calls: a.renderer.info.render.calls,
      tris: a.renderer.info.render.triangles, alt: Math.round(a.heli.alt), pad: a.padH,
      peak, lost: a.renderer.getContext().isContextLost(),
    };
  }, {t,checkHDR:process.env.SHOT_HDR==='1'});
  if (process.env.SAVE_COVER && real && t==='title') {
    const image=await p.evaluate(()=>document.getElementById('view').toDataURL('image/webp',.84));
    writeFileSync(process.env.SAVE_COVER,Buffer.from(image.split(',')[1],'base64'));
  }
  await p.screenshot({ path: `${process.env.SHOT_DIR || "shots"}/${t}.jpg`, type: 'jpeg', quality: 95 }); console.log(t, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info));
  if (real) {
    console.log('HTTP 200/206', Object.fromEntries(hosts), '累計 MB', (bytes/1e6).toFixed(1));
    const regional = /^\d{5}$/.test(info.sets[1].id);
    const city = regional ? info.sets.slice(1,2) : info.sets.filter(s => ['nishi', 'naka'].includes(s.id));
    // 地方便はカタログの実体 URL を使い、LOD1 の棟には写真がない。
    const sources = ['assets.cms.plateau.reearth.io','tile.plateauview.mlit.go.jp','cyberjapandata.gsi.go.jp'];
    if (areasByCode.get(info.sets[1].id)?.source==='osm') sources.shift();
    if (!regional) sources.push('api.plateauview.mlit.go.jp');
    if (!info.mask || !info.blds || !city.every(s => s.visible && (regional || s.textured) && !s.failed) ||
        info.sets[0].visible < 2 || (regional && info.cacheMB>1.1*info.limitMB) ||
        !sources.every(host=>hosts.has(host)) || info.peak < 20 || info.lost || info.prog.pending ||
        logs.some(line => /PAGEERR|Shader Error|VALIDATE_STATUS|GL_INVALID/.test(line))) {
      console.error('実データの描画を確認できませんでした');
      process.exitCode = 1;
    }
  }
}
if (!real) console.log(JSON.stringify((await import('./mock.mjs')).stats));
console.log([...new Set(logs)].sort().slice(0, 40).join('\n'));
await b.close();
