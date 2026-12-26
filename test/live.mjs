// 操作や時計の書き換えなしで 1 便以上を通常再生し、各段階の実時刻を記録する。
import assert from 'node:assert/strict';
import { launch,real } from './browser.mjs';
import { findCity } from '../src/destinations.js';

if (!real) throw new Error('実データを使うため REAL=1 が必要です');
const ids=process.argv.length>2?process.argv.slice(2):['city'];
const city=findCity(process.env.SHOT_CITY || 'yokohama');
if (process.env.SHOT_CITY && !city.code && process.env.SHOT_CITY!=='yokohama') throw new Error('不明な地域です');
if (city.code) assert.deepEqual(ids,['city']);
const {browser,page,entry,logs}=await launch(1184,666);
const shot=name=>page.screenshot({path:(process.env.SHOT_DIR || 'shots')+'/'+name+'.jpg',type:'jpeg',quality:91});
try {
  await page.goto(entry+'?city='+city.key+'&q=low&pr=.35');
  for (const id of ids) {
    const [time, weather] = {city:['dusk','clear'],park:['day','rain'],bridge:['morning','cloudy']}[id];
    for(const [attr,value] of Object.entries({plan:id,time,weather})) {
      await page.locator('[data-'+attr+'="'+value+'"]').click();
    }
    await page.waitForFunction(()=>window.__heli?.ready || window.__heli?.state==='fail',null,{timeout:600000});
    assert.equal(await page.evaluate(()=>window.__heli.state),'title');
    const plan=await page.evaluate(()=>{
      const {id,areaCode,alt,T}=window.__heli.plan;
      return {id,areaCode,alt,T};
    });
    assert.equal(plan.id,id);
    assert.equal(plan.areaCode,city.code);
    await page.evaluate(() => {
      const a=window.__heli;
      const stats=window.stats={frames:0, previous:0, maxGap:0, top:0, start:null, end:null, phases:{}, spoken:[], started:null};
      function sample() {
        if (a.state==='fly' || a.state==='done') {
          const t=a.t;
          if (stats.start===null) {
            stats.start=a.heli.pos.toArray();stats.started=performance.now()-1000*t;
          }
          const name=document.getElementById('phase').textContent;
          stats.phases[name]??=+t.toFixed(2);
          stats.top=Math.max(stats.top,a.heli.alt);
          stats.maxGap=Math.max(stats.maxGap,t-stats.previous);
          stats.previous=t;stats.frames++;
          const cue=a.guide.find(c=>t>=c.start && t<c.end);
          if (cue && !stats.spoken.includes(cue.key)) stats.spoken.push(cue.key);
          if (a.state==='done') {
            stats.end=a.heli.pos.toArray(); stats.elapsed=(performance.now()-stats.started)/1000;
            stats.stopped=a.heli.onGround && a.heli.speed===0 && !a.audio.intercom.sources.length;
            stats.prepared=a.audio.intercom.loaded===a.guide && !a.voiceError;
            stats.expected=a.guide.map(c=>c.key);
            return;
          }
        }
        if(a.state!=='fail')requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await page.click('#go');
    console.log(new Date().toISOString(),id,'搭乗');
    await page.waitForFunction(()=>window.stats.end || window.__heli.state==='fail',null,{timeout:(plan.T.end+120)*1000});
    const stats=await page.evaluate(()=>window.stats);
    console.log(new Date().toISOString(),id,JSON.stringify(stats));
    assert.ok(stats.stopped && stats.prepared);
    assert.ok(Math.abs(stats.top-plan.alt)<3);
    assert.ok(Math.hypot(...stats.start.map((v,i)=>v-stats.end[i]))<.02);
    assert.ok(Math.abs(stats.elapsed-plan.T.end)<Math.max(3,2*stats.maxGap));
    if(city.code) assert.ok([city.key,city.key+'_return','city'+city.code].every(key=>stats.spoken.includes(key)));
    await shot('live-'+(city.code ? city.key : id));
    await page.waitForTimeout(1800);
    assert.deepEqual(await page.evaluate(()=>[window.__heli.state,window.__heli.t]),['done',plan.T.end]);
    assert.deepEqual(stats.spoken,stats.expected);
    assert.deepEqual(Object.keys(stats.phases),['搭乗','離陸準備','離陸','上昇','遊覧','降下','着陸進入','着陸','到着']);
    await page.click('#back');
  }
  assert.ok(!logs.some(l=>/PAGEERR|Shader Error|VALIDATE_STATUS/.test(l)),logs.join('\n'));
}finally{
  console.log([...new Set(logs)].slice(-6));
  await browser.close();
}
