import assert from 'node:assert/strict';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { guideFor } from '../src/guide.js';
import { Euler, Quaternion, Vector3 } from 'three';

if (isMainThread) {
  const { areasByCode, destinations, featured, findCity, harbor } = await import('../src/destinations.js');
  assert.equal(new Set(destinations.map(d=>d.key)).size,destinations.length);
  assert.equal(findCity('constructor'),harbor);
  assert.equal(findCity('tokyo').code,'13101');
  assert.equal([...areasByCode.values()].filter(d=>d.pref==='東京都' && /^131/.test(d.code)).length,23);
  const cues=new Set(), remaining=[...areasByCode.keys()];
  const cities=new Set([...areasByCode.values()].map(d=>d.cityCode));
  const all=JSON.parse(readFileSync(new URL('../scripts/lines.json',import.meta.url)));
  const voices=JSON.parse(readFileSync(new URL('../src/assets/cities.json',import.meta.url)));
  const readings=JSON.parse(readFileSync(new URL('../src/readings.json',import.meta.url)));
  const wardReadings=JSON.parse(readFileSync(new URL('../src/wardReadings.json',import.meta.url)));
  const sightReadings=JSON.parse(readFileSync(new URL('../src/sightReadings.json',import.meta.url)));
  const areas=[...areasByCode.values()];
  assert.deepEqual(new Set(Object.keys(wardReadings)),new Set(areas.map(d=>d.ward).filter(Boolean)));
  assert.deepEqual(new Set(Object.keys(sightReadings)),new Set(featured.map(d=>d.key)));
  assert.equal(featured.filter(d=>d.code?.startsWith('131')).length,23);
  assert.deepEqual(new Set(featured.filter(d=>d!==harbor).map(d=>d.pref)),new Set(areas.map(d=>d.pref)));
  assert.deepEqual(Object.keys(readings).sort(),[...cities].sort());
  assert.deepEqual(Object.keys(voices).sort(),areas.map(d=>'city'+d.code).sort());
  for (const [key,v] of Object.entries(voices)) {
    assert.ok(Math.abs(Buffer.from(v.mouth,'base64').length/30 - v.seconds)<.034);
    assert.equal(Buffer.from(v.mouth,'base64').length,Buffer.from(v.rounding,'base64').length);
    const bytes=Buffer.from(v.mp3,'base64');
    const rate=areasByCode.get(key.slice(4)).ward ? 5000 : 6000;
    assert.ok(bytes.length>=v.seconds*rate && bytes.length<v.seconds*rate+1200,key);
    assert.equal(bytes.toString('ascii',0,3),'ID3');
  }
  // 実行時と同様、都市ごとにモジュールの状態を独立させる。
  async function check() {
    while(remaining.length){
      const code=remaining.shift();
      const worker=new Worker(new URL(import.meta.url),{workerData:code});
      const used=await new Promise((resolve,reject)=>{
        worker.on('message',resolve);
        worker.on('error',err=>reject(new Error(code+' '+err.stack)));
        worker.on('exit',status=>{if(status)reject(new Error(code+' '+status));});
      });
      for(const key of used)cues.add(key);
    }
  }
  await Promise.all([check(),check(),check()]);
  for (const f of featured) if (f!==harbor) {
    assert.ok(cues.has(f.key) && cues.has(f.key+'_return'),f.key);
  }
  const { PLANS, WEATHER, TIMES }=await import('../src/flight.js');
  for(const p of Object.values(PLANS))for(const time in TIMES)for(const w in WEATHER)
    for(const c of guideFor(p,time,w)) cues.add(c.key);
  assert.deepEqual([...cues].sort(),Object.keys({...all,...voices}).sort());
  console.log(cities.size+'市区町村、'+areasByCode.size+'地域、'+(featured.length-1)*2+'地点の視線、'+cues.size+'種類の台詞を確認');
} else {
  globalThis.location={search:'?city='+workerData};
  const { current:d, findCity, nearby }=await import('../src/destinations.js');
  const { PLANS, WEATHER, TIMES, pose, makePose, gaze, PARKED_ALT }=await import('../src/flight.js');
  const { BUILDINGS, SEA_Y }=await import('../src/config.js');
  const p=PLANS.city;
  assert.equal(d.code,workerData);
  assert.equal(findCity(d.key),d);
  assert.ok(nearby(d).every(x=>x!==d));
  assert.equal(BUILDINGS[0].id,d.code);
  for(const b of BUILDINGS)for(const url of [b.url,b.simple].filter(Boolean))
    assert.match(url,/^https:\/\/assets\.cms\.plateau\.reearth\.io\/assets\/.+\/tileset\.json$/);
  assert.ok(d.lat>23 && d.lat<46 && d.lon>122 && d.lon<155 && d.sea>10 && d.sea<70);
  assert.ok(p.length>5000 && p.length<8700 && p.speed<50 && p.alt>PARKED_ALT);
  assert.equal(p.targets.length,d.points.length);
  // 旋回中の機体と視線の両方を反映して、名所が案内中に窓の中央付近にくるか検査する。
  for(const [i,target] of p.targets.entries()){
    const start=i===0?67:p.T.end*.68;
    assert.ok(Math.hypot(target.x,target.z)<d.radius);
    for(let t=start;t<=start+11;t+=.25){
      const heli=pose(t,makePose(),p);
      const [yaw,pitch]=gaze(t,p);
      const rotation=heli.quat.multiply(new Quaternion().setFromEuler(new Euler(pitch,-yaw,0,'YXZ')));
      const v=new Vector3(target.x,SEA_Y+target.h,target.z).sub(heli.pos).applyQuaternion(rotation.invert()).normalize();
      const degrees=Math.acos(-v.z)*180/Math.PI;
      assert.ok(degrees<12,target.label+' '+t+'秒 '+degrees+'度');
    }
  }
  assert.ok(p.T.cruise<p.T.descend);
  assert.ok(p.views.every(([t],i)=>!i || t>p.views[i-1][0]));
  const start=pose(0,makePose(),p);
  let a=pose(0,makePose(),p), b=makePose(), prev=gaze(0,p);
  for(let i=1;i<=p.T.end*10;i++){
    const t=i/10;
    pose(t,b,p);
    const g=gaze(t,p);
    assert.ok(Number.isFinite(b.alt) && b.alt>=PARKED_ALT-1e-5 && b.alt<p.alt+2);
    assert.ok(b.progress>=a.progress && b.progress<=1);
    assert.ok(Math.abs(a.alt-b.alt)<1.05 && a.quat.angleTo(b.quat)<.04);
    assert.ok(Math.hypot(g[0]-prev[0],g[1]-prev[1])<(t>=p.T.lift && t<p.T.touchdown ? .03 : .11));
    if(b.onGround)assert.ok(start.pos.distanceTo(b.pos)<1e-6 && b.speed===0);
    [a,b]=[b,a];prev=g;
  }
  assert.ok(p.route[0].distanceTo(p.route.at(-1))<.001);
  assert.equal(a.progress,1);
  const cues=new Set();
  for(const k in TIMES)for(const w in WEATHER){
    let end=0;
    for(const cue of guideFor(p,k,w)){
      assert.ok(cue.start>end && cue.end>cue.start && cue.end<=p.T.end, cue.key);
      if(cue.key==='city'+d.code)
        assert.equal(cue.text,d.title.replace('（テスト）','')+'の上空です。');
      else assert.ok(!/横浜|みなとみらい|ベイブリッジ/.test(cue.text));
      end=cue.end;
      cues.add(cue.key);
    }
  }
  assert.ok(cues.has('city'+d.code));
  parentPort.postMessage([...cues]);
}
