// 選択した都市の実データを取得し、実際のボタンから搭乗、着陸、再選択まで確認。
// 描画速度に依存しないよう遊覧中の時計だけを先に進める。
import assert from 'node:assert/strict';
import { launch, real } from './browser.mjs';
import { findCity } from '../src/destinations.js';
const key=process.argv[2] || 'tokyo';
const d=findCity(key);
assert.ok(real && d.code,'REAL=1 と全国の便を指定してください');
const {browser,page,entry,logs}=await launch(1200,760);
const snapshot=name=>page.screenshot({path:(process.env.SHOT_DIR || 'shots')+'/board-'+name+'.jpg',quality:90});
try{
  await page.goto(entry+'?city='+key+'&q=low&pr=0.45');
  await page.waitForSelector('body.regional');
  assert.equal(await page.textContent('h1'),d.name+'ヘリ遊覧');
  await page.click('#showMap');
  await page.waitForSelector('#chart');
  await snapshot('route');
  await page.click('#closeMap');
  await page.waitForFunction(()=>window.__heli.ready||window.__heli.state==='fail',null,{timeout:360000});
  const status=await page.evaluate(()=>{
    const a=window.__heli;
    return {state:a.state,buildings:a.blds,visible:a.tiles.sets.map(s=>[s.id,s.t.stats.visible]),mask:a.maskOk,
      error:document.getElementById('failMsg').textContent, end:a.plan.T.end};
  });
  console.log('搭乗前',status);
  assert.equal(status.state,'title');
  assert.ok(status.visible[0][1]>0 && status.visible[1][1]>0 && status.buildings && status.mask);
  await snapshot('ready');
  await page.click('#go');
  await page.waitForFunction(()=>window.__heli.state==='fly');
  const sound=await page.evaluate(()=>{
    const a=window.__heli;
    return {on:a.audio.on,prepared:a.audio.intercom.loaded===a.guide,clips:a.audio.intercom.clips.size,err:a.voiceError};
  });
  console.log('音声',sound);
  assert.ok(sound.on && sound.prepared && sound.clips>10 && !sound.err);
  await page.evaluate(()=>{const a=window.__heli;a.t=67.25;});
  await page.waitForFunction(()=>window.__heli.t>67.25);
  await page.click('#bP');
  await page.click('#bMap');
  await snapshot('flight');
  const mid=await page.evaluate(()=>{
    const a=window.__heli;
    return {paused:a.paused,position:a.heli.progress,pin:document.getElementById('currentPin').getAttribute('transform'),
      voice:a.guide.map(c=>c.text), caption:document.getElementById('words').textContent};
  });
  console.log('遊覧中',mid.position,mid.caption);
  assert.ok(mid.paused && mid.position>0 && mid.pin.startsWith('translate'));
  assert.ok(mid.voice.includes(d.title.replace('（テスト）','')+'の上空です。'));
  await page.click('#closeMap');
  // ブラウザから2点タッチを送り、拡大中の視点の保持と自動視点への復帰を確認する。
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3});
  const touch=(type,xs)=>cdp.send('Input.dispatchTouchEvent',{type,
    touchPoints:xs.map((x,id)=>({x,y:216,id:id+1}))});
  await touch('touchStart',[450,650]);
  await touch('touchMove',[395,705]);
  await touch('touchMove',[350,750]);
  await touch('touchEnd',[]);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await cdp.detach();
  const manual=await page.evaluate(()=>[window.__heli.gazeAuto,window.__heli.look.zoom]);
  assert.ok(!manual[0] && manual[1]>23 && manual[1]<28,JSON.stringify(manual));
  await page.keyboard.press('c');
  assert.deepEqual(await page.evaluate(()=>[window.__heli.gazeAuto,window.__heli.look.zoom]),[true,0]);
  assert.equal(await page.locator('#view.drag').count(),0);
  console.log('2本指の拡大と自動視点への復帰',manual[1]);
  await page.click('#resume');
  if(d.points.length){
    const second=await page.evaluate(()=>{
      const a=window.__heli;
      const cue=a.guide.find(c=>c.key===a.plan.region+'_return');
      a.t=cue.start+.1;
      return {text:cue.text,loaded:a.audio.intercom.clips.has(cue.key)};
    });
    assert.ok(second.loaded);
    await page.waitForFunction(text=>document.getElementById('words').textContent===text,second.text);
    await snapshot('return');
    console.log('2か所目の案内',second.text);
  }
  await page.evaluate(()=>{const a=window.__heli;a.t=a.plan.T.end-.1;});
  await page.waitForSelector('#end');
  assert.ok((await page.textContent('#endText')).includes(d.course));
  await snapshot('arrived');
  assert.match(await page.textContent('#tripCount'),/1 \/ [0-9]+ 便/);
  await page.click('#nextCity');
  assert.ok(await page.isVisible('#atlas'));
  assert.ok(await page.isVisible('#unseen'));
  await page.fill('#searchCity',d.code);
  assert.equal(await page.locator('#results .stamp').count(),1);
  await page.click('#unseen');
  assert.equal(await page.locator('.destination').count(),0);
  await page.click('#resetCity');
  await page.click('#dismiss');
  await page.click('#back');
  await page.click('#choose');
  await page.fill('#searchCity','大阪駅');
  assert.equal(await page.textContent('.destination b'),'大阪市北区');
  assert.ok(!logs.some(l=>/PAGEERR|Shader Error|VALIDATE_STATUS|GL_INVALID/.test(l)));
  console.log(key,'実景・搭乗・音声・一時停止・航路図・着陸・街の再選択を確認');
} finally {
  console.log(logs.filter(l=>/PAGEERR|Shader Error|VALIDATE_STATUS|GL_INVALID/.test(l)).slice(0,3));
  await browser.close();
}
