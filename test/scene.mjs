// 比較画像と同じ時刻へ直接入る。遊覧を開始せず、次の見どころや搭乗画面へ戻れること。
import assert from 'node:assert/strict';
import { launch, real } from './browser.mjs';
import { findCity } from '../src/destinations.js';

const key=process.argv[2]||'sumida',city=findCity(key);
assert.ok(real && city.code);
const {page,browser,logs,entry}=await launch(1200,750);
const shot=id=>page.screenshot({path:(process.env.SHOT_DIR||'shots')+'/scene-'+id+'.jpg',quality:91});
const waitForView=async()=>{
  await page.waitForFunction(()=>window.__heli?.scene?.live || window.__heli?.state==='fail',null,{timeout:420000});
  const data=await page.evaluate(()=>{
    const a=window.__heli;
    return {state:a.state,time:a.t,sound:!!a.audio.on,buildings:a.blds,visible:a.tiles.sets[1].t.stats.visible,
      error:document.getElementById('failMsg').innerText,zoom:a.look.zoom};
  });
  console.log(data);
  assert.equal(data.state,'scene',data.error);
  assert.ok(data.buildings && data.visible && !data.sound);
  return data;
};
try {
  await page.goto(entry+'?city='+key+'&q=low&pr=.75&time=day&weather=clear&view=124&zoom=30');
  const opening=await waitForView();
  await page.waitForFunction(()=>!window.__heli.detailPending);
  const finishes=await page.evaluate(()=>window.__heli.detailStats.finishes);
  assert.deepEqual(finishes,{walls:1254,roofs:1254,sides:1254});
  assert.equal(opening.time,124);
  assert.equal(opening.zoom,30);
  await page.waitForSelector('#sceneStatus',{state:'hidden'});
  await shot('direct');
  await page.click('#zoomIn');
  assert.equal(await page.evaluate(()=>window.__heli.look.zoom),40);
  await page.click('#zoomOut');
  await page.click('#zoomOut');
  assert.equal(await page.evaluate(()=>window.__heli.look.zoom),20);
  await page.mouse.move(470,370);
  await page.mouse.down();await page.mouse.move(540,382,{steps:3});await page.mouse.up();
  assert.equal(await page.evaluate(()=>window.__heli.gazeAuto),false);
  await page.click('#resetScene');
  assert.deepEqual(await page.evaluate(()=>[window.__heli.gazeAuto,window.__heli.look.zoom]),[true,0]);
  await page.click('#prevScene');
  const prev=await waitForView();
  assert.ok(prev.time<opening.time);
  if(key==='sumida'){
    assert.equal(prev.time,70);
    assert.equal(await page.textContent('#sceneName'),city.points[0][0]);
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForSelector('#sceneStatus',{state:'hidden'});
  await shot('mobile');
  assert.ok(await page.evaluate(()=>{
    const tools=[...document.querySelectorAll('#sceneTools button')].map(b=>b.getBoundingClientRect());
    const credit=document.querySelector('#cred').getBoundingClientRect();
    return tools.every((r,i)=>r.width>30 && r.left>=0 && r.right<=innerWidth && r.bottom<=credit.top &&
      tools.every((s,j)=>i===j || r.right<=s.left || r.left>=s.right || r.bottom<=s.top || r.top>=s.bottom));
  }));
  await page.keyboard.press('ArrowRight');
  const next=await waitForView();
  assert.ok(next.time>prev.time);
  await page.click('#closeScene');
  assert.equal(await page.evaluate(()=>window.__heli.state),'title');
  if(/^https?:/.test(entry))assert.equal(new URL(page.url()).searchParams.has('view'),false);
  await page.click('#showMap');
  await page.waitForSelector('#openScene');
  await shot('map');
  await page.click('#openScene');
  assert.equal((await waitForView()).time,70);
  await page.keyboard.press('Escape');
  assert.ok(await page.isVisible('#title'));
  assert.ok(await page.isHidden('#chart'));
  assert.deepEqual(logs.filter(x=>/PAGEERR|Shader Error|VALIDATE_STATUS|GL_INVALID/.test(x)),[]);
  console.log('同じ時刻の3D表示、拡大、見回し、見どころ移動と航路図への復帰を確認');
}finally{await browser.close()}
