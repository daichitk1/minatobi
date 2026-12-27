import assert from 'node:assert/strict';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Euler, Quaternion, Vector3 } from 'three';

if (isMainThread) {
  const { areasByCode, destinations, featured, findCity, harbor } = await import('../src/destinations.js');
  const { PLANS, WEATHER, TIMES }=await import('../src/flight.js');
  const { guideFor }=await import('../src/guide.js');
  const { default: bank }=await import('../src/voiceBank.js');
  const data=path=>JSON.parse(readFileSync(new URL('../'+path+'.json',import.meta.url)));
  const readings=data('src/readings'), wardReadings=data('src/wardReadings');
  const sightReadings=data('src/sightReadings'), places=data('src/places');
  const written=data('scripts/lines');
  const areas=[...areasByCode.values()];
  const cities=new Set(areas.map(d=>d.cityCode));
  assert.equal(new Set(destinations.map(d=>d.key)).size,destinations.length);
  assert.equal(findCity('constructor'),harbor);
  assert.equal(findCity('tokyo').code,'13101');
  assert.equal(areas.filter(d=>d.pref==='東京都' && /^131/.test(d.code)).length,23);
  assert.deepEqual(new Set(Object.keys(wardReadings)),new Set(areas.map(d=>d.ward).filter(Boolean)));
  assert.deepEqual(new Set(Object.keys(sightReadings)),new Set(featured.map(d=>d.key)));
  assert.equal(featured.filter(d=>d.code?.startsWith('131')).length,23);
  assert.deepEqual(new Set(featured.filter(d=>d!==harbor).map(d=>d.pref)),new Set(areas.map(d=>d.pref)));
  assert.deepEqual(Object.keys(readings).sort(),[...cities].sort());
  assert.deepEqual(Object.keys(places).sort(),areas.filter(d=>!featured.includes(d)).map(d=>d.code).sort());
  for(const [key,v] of Object.entries(bank)){
    if(written[key])assert.equal(v.text,written[key].text,key);
    assert.ok(Math.abs(Buffer.from(v.mouth,'base64').length/30-v.seconds)<.034,key);
    assert.equal(Buffer.from(v.mouth,'base64').length,Buffer.from(v.rounding,'base64').length);
    const bytes=Buffer.from(v.mp3,'base64');
    if(!written[key]){
      const rate=key.startsWith('city') && !areasByCode.get(key.slice(4)).ward?6000:5000;
      assert.ok(bytes.length>=v.seconds*rate && bytes.length<v.seconds*rate+1200,key);
    }
    assert.equal(bytes.toString('ascii',0,3),'ID3');
  }
  const cues=new Set(), remaining=[...areasByCode.keys()], paths={};
  function narration(code,p){
    const d=areasByCode.get(code);
    const local=new Set();
    for(const k in TIMES)for(const w in WEATHER){
      let end=0;
      for(const cue of guideFor(p,k,w)){
        assert.ok(cue.start>end && cue.end>cue.start && cue.end<=p.T.end,code+' '+cue.key);
        if(cue.key==='city'+d.code){
          assert.equal(cue.text,d.title.replace('（テスト）','')+'の上空です。');
        }else assert.ok(!/横浜|みなとみらい|ベイブリッジ/.test(cue.text),cue.key);
        if(cue.key===d.key || cue.key===d.key+'_return'){
          assert.ok(cue.end-cue.start<11,code+' '+cue.key);
          if(places[code])assert.ok(cue.text.includes(d.points[Number(cue.key.endsWith('_return'))][0]),code);
        }
        end=cue.end;
        local.add(cue.key);
      }
    }
    for(const key of ['city'+code,d.key,d.key+'_return'])assert.ok(local.has(key),key);
    for(const k of local)cues.add(k);
    // 新規都市の名所が未設定の場合に使う共通案内も検査する。
    for(const c of guideFor({...p,targets:[]},'day','clear'))cues.add(c.key);
  }
  // 参照点が異なる都市ごとに飛行環境を初期化する。音声は親プロセスで1回だけ読む。
  async function check() {
    while(remaining.length){
      const code=remaining.shift();
      const worker=new Worker(new URL(import.meta.url),{workerData:code});
      const {plan,samples}=await new Promise((resolve,reject)=>{
        worker.on('message',resolve);
        worker.on('error',err=>reject(new Error(code+' '+err.stack)));
        worker.on('exit',status=>{if(status)reject(new Error(code+' '+status));});
      });
      narration(code,plan);
      if(samples)paths[code]=samples;
    }
  }
  await Promise.all([check(),check(),check()]);
  for(const p of Object.values(PLANS))for(const time in TIMES)for(const w in WEATHER)
    for(const c of guideFor(p,time,w))cues.add(c.key);
  assert.deepEqual([...cues].sort(),Object.keys(bank).sort());
  if(process.env.FLIGHT_SAMPLES){
    mkdirSync('shots',{recursive:true});
    writeFileSync('shots/flight-paths.json',JSON.stringify(paths));
  }
  console.log(cities.size+'市区町村、'+areasByCode.size+'地域、'+areas.length*2+'地点の視線、'+cues.size+'種類の台詞を確認');
} else {
  globalThis.location={search:'?city='+workerData};
  const { current:d, findCity, nearby }=await import('../src/destinations.js');
  const { PLANS, pose, makePose, gaze, PARKED_ALT, titleView, viewpoints }=await import('../src/flight.js');
  const { BUILDINGS, SEA_Y, buildingsForQuality, QUALITY }=await import('../src/config.js');
  const p=PLANS.city;
  assert.equal(d.code,workerData);
  assert.equal(findCity(d.key),d);
  assert.ok(nearby(d).every(x=>x!==d));
  assert.equal(BUILDINGS[0].id,d.code);
  assert.equal(BUILDINGS.length,new Set(BUILDINGS.map(b=>b.id)).size);
  assert.ok(BUILDINGS[0].need && BUILDINGS.slice(1).every(b=>!b.need));
  const reduced=buildingsForQuality(QUALITY.low);
  const mobile=buildingsForQuality({...QUALITY.low,compact:true});
  assert.deepEqual(buildingsForQuality(QUALITY.medium),BUILDINGS);
  assert.deepEqual(buildingsForQuality(QUALITY.high),BUILDINGS);
  const edges=BUILDINGS.filter(b=>b.adjacent && b.level===1);
  assert.ok(edges.length<=5);
  for(const [selected,count] of [[reduced,5],[mobile,2]]){
    const outer=selected.filter(b=>b.distant);
    assert.ok(outer.length<=count);
    assert.deepEqual(outer.slice(0,edges.length).map(b=>b.id),edges.slice(0,count).map(b=>b.id));
    assert.ok(outer.every(b=>b.url.endsWith('lod1/tileset.json')));
    assert.ok(BUILDINGS.filter(b=>b.need || b.adjacent && b.level===0).every(b=>selected.includes(b)));
    // 大通公園から見た豊平川対岸の区は、東区や北区が見えても必要。
    if(d.code==='01101')assert.ok(selected.some(b=>b.id==='01105'));
  }
  const background=BUILDINGS.filter(b=>b.distant);
  assert.ok(background.length<=8);
  for(const b of background){
    assert.ok(b.url.includes('lod1/tileset.json') && b.id!==d.code);
    if(b.glb)assert.equal(b.url,findCity(b.id).simple);
  }
  if(BUILDINGS[0].balanced){
    assert.equal(d.lod,3);
    assert.match(BUILDINGS[0].balanced,/_lod2\/tileset\.json$/);
    assert.match(BUILDINGS[0].balanced,new RegExp('[/_]'+d.code+'_'));
    assert.ok(BUILDINGS[0].balanced.includes('_'+d.year+'_'));
  }
  for(const b of BUILDINGS)for(const url of [b.url,b.simple,b.balanced].filter(Boolean)){
    if(b.source==='archive')assert.match(url,/^https:\/\/assets\.cms\.plateau\.reearth\.io\/assets\/.+_op\.zip$/);
    else if(b.source==='osm')assert.equal(url,'https://www.openstreetmap.org/');
    else assert.match(url,/^https:\/\/assets\.cms\.plateau\.reearth\.io\/assets\/.+\/tileset\.json$/);
  }
  assert.ok(d.lat>23 && d.lat<46 && d.lon>122 && d.lon<155 && d.sea>10 && d.sea<70);
  assert.ok(p.length>5000 && p.length<8700 && p.speed<50 && p.alt>PARKED_ALT);
  assert.equal(p.targets.length,2);
  assert.equal(new Set(p.targets.map(t=>t.label)).size,2);
  const stops=viewpoints(p);
  assert.deepEqual(stops.map(s=>s[1]),[p.targets[0].label,p.name,p.targets[1].label]);
  assert.ok(stops.every(([t],i)=>t>=40 && t<=p.T.end-26 && (i===0||t>stops[i-1][0])));
  for(const aspect of [16/9,4/3,390/844]) {
    const {pos}=pose(p.T.end*.5,makePose(),p);
    const {azimuth,elevation,fov}=titleView(p,pos,aspect);
    const first=p.targets[0];
    const inverse=new Quaternion().setFromEuler(new Euler(elevation,-azimuth,0,'YXZ')).invert();
    const v=new Vector3(first.x,SEA_Y+first.h,first.z).sub(pos).applyQuaternion(inverse);
    const half=-v.z*Math.tan(fov*Math.PI/360);
    assert.ok(half>0 && Math.abs(v.x)<.42*half*aspect && Math.abs(v.y)<.78*half);
    if(aspect<.6){
      const center=.5-.5*v.y/half;
      assert.ok(center>.28&&center<.57,d.code+' 縦画面の中心 '+center);
      const tower=({sumida:635,shiba:352})[p.region];
      if(tower)for(const y of [0,tower]){
        const edge=new Vector3(first.x,SEA_Y+y,first.z).sub(pos).applyQuaternion(inverse);
        const screen=.5+.5*edge.y/(edge.z*Math.tan(fov*Math.PI/360));
        assert.ok(screen>.21 && screen<.631,p.region+' 縦画面の塔 '+screen);
      }
    }
  }
  const {chartFor}=await import('../src/routeMap.js');
  const {bounds,labels}=chartFor(p), boxes=[], unit=bounds[2]/410;
  for(const [x,z,label,dx,dz] of labels){
    const u=x/unit+dx,v=z/unit+dz-4,r=label.length*6+2;
    assert.ok(Math.abs(u)+r<=204 && Math.abs(v)<=118,label);
    assert.ok(!boxes.some(([a,b,w])=>Math.abs(a-u)<r+w && Math.abs(b-v)<17),label);
    boxes.push([u,v,r]);
  }
  const samples=process.env.FLIGHT_SAMPLES ? {route:[],goals:[]} : null;
  // 旋回中の機体と視線の両方を反映して、名所が案内中に窓の中央付近にくるか検査する。
  for(const [i,target] of p.targets.entries()){
    const start=i===0?67:p.T.end*.68;
    const frames=[];
    const view=stops[i*2][0];
    assert.ok(view>=start && view<=start+11);
    if(samples)samples.goals.push({...target,frames,view});
    assert.ok(Math.hypot(target.x,target.z)<d.radius);
    for(let dt=0;dt<=11;dt+=.25){
      const t=start+dt;
      const heli=pose(t,makePose(),p);
      if(samples && Number.isInteger(dt))frames.push([heli.pos.x,heli.pos.z,heli.alt]);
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
    if(samples && i%5===0)samples.route.push([b.pos.x,b.pos.z,b.alt]);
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
  const {id,T,region,areaCode,targets}=p;
  parentPort.postMessage({plan:{id,T,region,areaCode,targets},samples});
}
