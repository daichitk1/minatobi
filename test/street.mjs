// 手動送りを使わず、製品版の時計、描画、スマホ・PC の操作を通して確認する。
import assert from 'node:assert/strict';
import { launch, real } from './browser.mjs';
import { models } from '../src/vehicleGeometry.js';

const key=process.argv[2]||'sumida';
assert.ok(real);
const {page,browser,logs,entry}=await launch(1120,700);
const shot=id=>page.screenshot({path:(process.env.SHOT_DIR||'shots')+'/street-'+id+'.jpg',quality:93});
const waitView=async street=>{
  await page.waitForFunction(n=>{
    const a=window.__heli;
    return a?.state==='fail'||(a?.scene?.live && a.scene.street===n);
  },street,{timeout:320000});
  const data=await page.evaluate(()=>{
    const a=window.__heli;
    return {state:a.state,sound:!!a.audio.on,message:document.querySelector('#failMsg').innerText,
      street:a.scene?.street,zoom:a.look.zoom,t:a.t,live:a.scene?.live};
  });
  assert.equal(data.state,'scene',data.message);
  assert.equal(data.street,street);
  assert.ok(data.live&&!data.sound);
  assert.equal(await page.getAttribute('#streetMode','aria-pressed'),String(!!street));
  if(/^https?:/.test(entry))assert.equal(new URL(page.url()).searchParams.get('street'),street?String(street):null);
  return data;
};

const pose=()=>page.evaluate(names=>{
  const a=window.__heli,vehicles={};
  for(const {name,geometry:g} of a.traffic.group.children){
    if(!names.includes(name))continue;
    const state=g.getAttribute('iState'),p=g.getAttribute('iPose');
    for(let i=0;i<g.instanceCount;i++){
      const k=name+state.getZ(i);
      vehicles[k]=[p.getX(i),p.getY(i),p.getZ(i),p.getW(i)];
    }
  }
  const pass=a.composer.passes.find(p=>'reused' in p);
  return {camera:a.camera.matrixWorld.toArray(),time:a.Uni.uTraffic.value,t:a.t,vehicles,
    reused:pass.reused,traffic:a.detailStats.traffic,signs:a.detailStats.signs,trees:a.detailStats.streetTrees,
    streets:a.streetViews.length};
},models.map(m=>m.id));

try{
  await page.goto(entry+'?city='+key+'&q=low&pr=.8&time=day&weather=clear&view=132&street=1&zoom=25');
  const start=await waitView(1);
  assert.equal(start.zoom,25);
  await page.waitForFunction(()=>window.__heli.composer.passes.some(p=>p.reused>=2),null,{timeout:260000});
  const a=await pose();
  assert.ok(a.streets>=2&&a.trees>0&&a.traffic.near>0);
  assert.ok(a.signs.fascias>0&&a.signs.blades>0);
  assert.equal(a.t,132);
  await page.waitForFunction(t=>window.__heli.Uni.uTraffic.value>t+1.5,a.time);
  const b=await pose();
  assert.deepEqual(a.camera,b.camera);
  assert.equal(a.t,b.t);
  assert.ok(b.reused>a.reused);
  let moved=0;
  for(const [k,p] of Object.entries(a.vehicles)){
    assert.ok(p.every(Number.isFinite));
    const q=b.vehicles[k];
    if(!q)continue;
    if((q[0]-p[0])*p[2]+(q[1]-p[1])*p[3]>.5)moved++;
  }
  assert.ok(moved>0,'画面内の同じ車が進行方向に移動する');
  console.log({moved,traffic:b.traffic,trees:b.trees,signs:b.signs,reused:b.reused});
  await page.waitForSelector('#sceneStatus',{state:'hidden'});
  await shot('direct');
  await page.click('#zoomIn');
  assert.equal(await page.evaluate(()=>window.__heli.look.zoom),35);
  await page.mouse.move(500,300);
  await page.mouse.down();await page.mouse.move(580,353,{steps:3});await page.mouse.up();
  assert.equal(await page.evaluate(()=>window.__heli.gazeAuto),false);
  await page.click('#resetScene');
  assert.ok(await page.evaluate(()=>window.__heli.gazeAuto&&window.__heli.look.zoom===window.__heli.scene.defaultZoom));
  await page.keyboard.press('ArrowRight');
  await waitView(2);
  await page.setViewportSize({width:390,height:844});
  await page.waitForSelector('#sceneStatus',{state:'hidden'});
  await shot('mobile');
  for(const [width,height] of [[390,844],[320,620],[760,365]]){
    await page.setViewportSize({width,height});
    assert.ok(await page.evaluate(()=>{
      const buttons=[...document.querySelectorAll('#sceneTools button')].map(b=>b.getBoundingClientRect());
      const credit=document.querySelector('#cred').getBoundingClientRect();
      return buttons.every((r,i)=>r.width>30&&r.left>=0&&r.right<=innerWidth&&r.bottom<=credit.top&&
        buttons.every((s,j)=>i===j||r.right<=s.left||r.left>=s.right||r.bottom<=s.top||r.top>=s.bottom));
    }),width+'px の操作ボタンと出典表示');
  }
  await page.setViewportSize({width:390,height:844});
  await page.click('#streetMode');
  const sky=await waitView(0);
  assert.equal(sky.t,start.t);
  await page.click('#streetMode');await waitView(1);
  await page.click('#closeScene');
  assert.ok(await page.isVisible('#title'));
  for(const k of ['view','street','zoom'])if(/^https?:/.test(entry))assert.ok(!new URL(page.url()).searchParams.has(k));
  await shot('mobile-title');
  await page.click('#showStreet');
  await waitView(1);
  await page.keyboard.press('Escape');
  assert.ok(await page.isVisible('#title'));
  await page.click('#showMap');await page.click('#openStreet');await waitView(1);
  assert.ok(await page.isHidden('#chart'));
  assert.deepEqual(logs.filter(x=>/PAGEERR|Shader Error|VALIDATE_STATUS|GL_INVALID|補景を一部省略/.test(x)),[]);
  console.log('街角の自動走行、静止中の再描画、拡大、街角と上空の行き来、スマホの表示を確認');
}finally{await browser.close()}
