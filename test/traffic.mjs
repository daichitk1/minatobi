import assert from 'node:assert/strict';
import { PerspectiveCamera,Scene } from 'three';
import { collectRoad,roadNetwork,sampleRoad,surfaceRoad } from '../src/roadNetwork.js';
import { makeTraffic,visitLane,CYCLE,lampState,phaseOffset,placeCar,laneCount,vehicleType } from '../src/traffic.js';
import { vehicleGeometry,models } from '../src/vehicleGeometry.js';
import { streetTrees } from '../src/trees.js';
import { findLots, fitLots } from '../src/parking.js';
import { streetViews } from '../src/streetViews.js';
import { fitAvenues } from '../src/avenues.js';
import { frontage,Storefronts } from '../src/storefronts.js';
import { CityPass } from '../src/trafficPass.js';
import { pedestrianRoutes, visitPedestrians } from '../src/pedestrians.js';
import { OFFICE } from '../src/architecture.js';

assert.ok(surfaceRoad({ftCode:2701,lvOrder:0}));
for(const ftCode of [2703,2704,2710])assert.equal(surfaceRoad({ftCode}),false);
for(const p of [{lvOrder:1},{tollSect:1},{motorway:1}])assert.equal(surfaceRoad({ftCode:2701,...p}),false);
const segments=[];
const box=[-500,-500,500,500];
const line=[[-460,0],[-290,0],[-85,0],[0,0],[110,0],[330,0],[450,0]];
for(const bounds of [[-500,-500,27,500],[27,-500,500,500]]){
  collectRoad(segments,line,25,bounds);
  collectRoad(segments,[...line].reverse(),25,bounds);
}
for(const [x,width] of [[-290,15.3],[-85,15.3],[0,25],[110,25],[330,15.3]]){
  collectRoad(segments,[[x,-455],[x,0],[x,365]],width,box);
}
const network=roadNetwork([...segments]);
assert.equal(network.roads.length,6);
assert.equal(network.lights.length,5);
assert.equal(network.nearest(125,2,4).distance,2);
assert.equal(network.nearest(125,12,4),null);
const road=network.roads.find(r=>r.length>900);
assert.equal(road.length,910);
assert.equal(laneCount(road),3);
assert.equal(models[vehicleType(road,2,.035)].id,'bus');
assert.notEqual(models[vehicleType(road,2,.035,7)].id,'bus');
assert.ok(Math.abs(sampleRoad(road,460).x)<.01);
const repeat=roadNetwork([...segments].reverse());
assert.deepEqual(repeat.roads,network.roads);
// 細かい点が集中する急カーブでも内側の車線を折り返さない。
const curve=[];
collectRoad(curve,[[-148,0],[-6,0],[-1,0],[0,0],[.5,1],[.7,3],[.9,7],[2,154]],25,box);
const turnLanes=makeTraffic(roadNetwork(curve)).lanes;
assert.equal(turnLanes.length,6);
for(const l of turnLanes){
  assert.ok(l.radius>4);
  for(let s=.25;s<l.length;s+=.25){
    const p=placeCar(l,s-.25),q=placeCar(l,s);
    assert.ok((q.x-p.x)*p.dx+(q.z-p.z)*p.dz>.12);
  }
}
// ひと回りして同じ交差点に戻る道も、直交する二方向で通過時刻を調整する。
const loop=[];
collectRoad(loop,[[-250,0],[0,0],[100,0],[135,80],[85,156],[0,117],[0,0],[0,-200]],4.15,box);
const circuit=roadNetwork(loop);
assert.equal(circuit.roads.length,2);
assert.equal(circuit.edges.length,loop.length);
assert.equal(new Set(circuit.edges.map(e=>e.route)).size,2);
const {lanes,turns}=makeTraffic(network);
assert.ok(lanes.length>20);
assert.ok(turns>0);
const east=lanes.find(l=>l.road===road&&l.dir===1);
assert.ok(placeCar(east,44).dx>.999);
assert.ok(placeCar(east,44).z<0);
assert.ok(placeCar(lanes.find(l=>l.road===road&&l.dir===-1),40).z>0);

let stopped=0,braking=0,driving=0,blinking=0,turning=0;
const events=(lane,t)=>{
  const seen=[];
  visitLane(lane,t,p=>seen.push({...p}));
  return seen.sort((a,b)=>a.s-b.s);
};
for(const j of network.lights){
  for(let t=0;t<CYCLE;t+=.2){
    const a=lampState(t,phaseOffset(j,true)),b=lampState(t,phaseOffset(j,false));
    assert.ok(a==='red'||b==='red');
  }
}
for(const lane of lanes){
  for(let t=-15;t<2*CYCLE;t+=.23){
    const r=events(lane,t);
    for(const [i,p] of r.entries()){
      assert.ok(p.roadS>=-.001&&p.roadS<=p.road.length+.001);
      assert.ok(Number.isFinite(p.x+p.z+p.dx+p.dz+p.seed+p.fade));
      assert.ok(p.speed>=0&&p.speed<=11.51);
      if(p.indicator)blinking++;
      if(p.turning){
        turning++;
        const q=events(lane,t+.01).find(q=>p.seed===q.seed);
        if(q){
          assert.ok(Math.hypot(q.x-p.x,q.z-p.z)<.155);
          assert.ok(p.dx*q.dx+p.dz*q.dz>.98);
        }
        continue;
      }
      assert.ok(p.speed<=lane.speed);
      const length=models[p.type].length;
      if(i&&!r[i-1].turning){
        const q=r[i-1];
        const behind=models[q.type].length;
        assert.ok(p.s-q.s>(length+behind)/2);
      }
      if(p.speed<.01)stopped++;
      if(p.speed>5)driving++;
      if(p.braking)braking++;
      // 青信号に切り替わるまで、先頭車は交差方向の車線に進入しない。
      for(const gate of lane.gates){
        const center=gate.line+gate.width*.5+9.83;
        if(Math.abs(center-p.s)>gate.width*.48)continue;
        assert.notEqual(lampState(t,gate.offset+CYCLE*.5),'green');
      }
    }
  }
  assert.deepEqual(events(lane,23.2),events(lane,23.2));
  const a=events(lane,32.456),b=events(lane,32.466);
  for(const p of a){
    const q=b.find(q=>q.seed===p.seed);
    if(!q)continue;
    assert.ok(q.s>=p.s-.001&&q.s-p.s<.145);
    assert.ok(Math.abs(q.speed-p.speed)<.037);
  }
}
assert.ok(stopped>200&&braking>=stopped&&driving>200&&blinking>0&&turning>0);

// 折れ点とタイル境界を通過しても進行方向が急に反転しない。
const bend=roadNetwork([[-90,-20,0,0,7.8],[0,0,83,79,7.8]]).roads[0];
for(let s=.5;s<bend.length;s+=.5){
  const a=sampleRoad(bend,s),b=sampleRoad(bend,s-.5);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<.506);
  assert.ok(a.dx*b.dx+a.dz*b.dz>.98);
}
for(const model of models)for(const detail of [false,true]){
  const g=vehicleGeometry(model,detail);
  g.computeBoundingBox();
  const {min,max}=g.boundingBox;
  assert.ok(Math.abs(model.length-(max.x-min.x))<.25);
  assert.ok(max.y>model.height-.2&&max.y<model.height+.3);
  assert.ok(min.y>=-.01&&min.y<.32);
  assert.ok(g.attributes.normal.array.every(Number.isFinite));
  g.dispose();
}

const mask={heightAt:()=>3,ok:true};
const strip=roadNetwork([[-700,0,700,0,7.8]]);
strip.occupied=(_x,z)=>Math.abs(z)>19;
const lots=findLots(strip,mask,()=>true,false);
assert.ok(lots.length>0);
const bays=[],parked=[];
fitLots({install:items=>bays.push(...items)},lots,parked);
assert.equal(bays.filter(b=>b.options.bays).length,lots.length);
assert.equal(bays.filter(b=>b.options.label==='parking').length,lots.length);
assert.ok(parked.length>0&&parked.every(p=>p.parked&&Math.abs(p.z)>8&&!strip.occupied(p.x,p.z)));
for(let i=0;i<parked.length;i++){
  const p=parked[i];
  assert.ok(Math.abs(Math.hypot(p.dx,p.dz)-1)<1e-6);
  for(const q of parked.slice(i+1))assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>2.4);
}
assert.deepEqual(findLots(strip,mask,()=>false,false),[]);
assert.deepEqual(findLots(strip,{heightAt:()=>NaN},()=>true,false),[]);
strip.occupied=()=>true;
assert.deepEqual(findLots(strip,mask,()=>true,false),[]);
network.occupied=()=>false;
for(const r of network.roads)r.height=new Float32Array(r.count+1);
const rows=streetTrees(network,mask);
assert.ok(rows.length>30);
assert.ok(rows.every(row=>network.lights.every(j=>Math.hypot(row.x-j.x,row.z-j.z)>12)));
const views=streetViews(network,mask);
assert.ok(views.length>0);
assert.ok(views.every(v=>Number.isFinite(v.cx+v.cz+v.y)&&v.pitch<0));
// 対面通行の大通りがない地域でも、一車線の曲がり道から車を見つけられる。
const bends=[];
collectRoad(bends,[[-450,-10],[-320,22],[-130,109],[-31,107],[100,64],[250,2],[428,22]],4.15,box);
const island=roadNetwork(bends);
island.occupied=()=>false;
const local=makeTraffic(island);
assert.equal(local.lanes.length,1);
const lane=local.lanes[0];
lane.road.height=new Float32Array(lane.road.count+1);
const alleys=streetViews(island,mask,local.lanes,70);
assert.ok(alleys.length>0&&alleys.every(v=>!v.signal));
assert.ok(events(lane,73).some(p=>p.fade>.9&&Math.hypot(p.x-alleys[0].x,p.z-alleys[0].z)<2));
const roadside=[];
const details=fitAvenues({install:parts=>{roadside.push(...parts);}},island,mask);
assert.equal(details.signals,0);
assert.ok(details.posts>0&&details.lights.length===details.posts&&details.boards>0);
assert.ok(roadside.some(p=>p.options.label==='slow'));
assert.ok(roadside.every(p=>Number.isFinite(p.x+p.y+p.z)));
const people=pedestrianRoutes(network,mask,false);
assert.ok(people.some(g=>!g.road));
assert.ok(people.some(g=>g.road));
let walking=0;
for(const g of people){
  for(let t=0;t<CYCLE;t+=.14){
    visitPedestrians(g,t,0,(p,y,c,swing)=>{
      assert.ok(Number.isFinite(p.x+p.z+y+p.fade+c.r+swing));
      if(g.road){
        const across=network.nearest(p.x,p.z,18);
        assert.ok(across&&across.distance>g.road.narrow*.5-.55);
        assert.ok(Math.hypot(p.x-g.x,p.z-g.z)<32);
        walking++;
        return;
      }
      const across=(p.x-g.x)*g.dz-(p.z-g.z)*g.dx;
      if(Math.abs(across)<6)assert.equal(lampState(t,g.offset),'green');
    });
  }
}
assert.ok(walking>0);

// 斜めの交差点と、横断歩道の途中で道路データが切り替わる丁字路。
// 車線が横断歩道の角に近いときも、歩道の曲がりや出発位置を考慮する。
for(const junction of ['skew','tee']){
  const pieces=[];
  collectRoad(pieces,[[-275,0],[0,0],[259,0]],25,box);
  const branch=junction==='tee'?[[0,0],[0,-348]]:[[-71,-261],[0,0],[21,78],[73,143],[111,263]];
  collectRoad(pieces,branch,22,box);
  const net=roadNetwork(pieces);
  net.occupied=()=>false;
  const fleet=makeTraffic(net),routes=pedestrianRoutes(net,mask,false);
  assert.ok(net.lights.length===1&&routes.some(g=>g.track));
  if(junction==='tee')assert.ok(fleet.lanes.some(l=>l.enter>18));
  let visits=0;
  for(let t=0;t<CYCLE;t+=.15){
    const cars=fleet.lanes.flatMap(l=>events(l,t)).filter(p=>p.fade>.5&&Math.hypot(p.x,p.z)<52);
    for(const g of routes)visitPedestrians(g,t,0,p=>{
      if(p.fade<.5||Math.hypot(p.x,p.z)>41)return;
      visits++;
      for(const v of cars){
        const x=p.x-v.x,z=p.z-v.z,m=models[v.type];
        assert.ok(Math.abs(v.dx*x+v.dz*z)>m.length*.5+.1||Math.abs(v.dz*x-v.dx*z)>m.width*.5+.1);
      }
    });
  }
  assert.ok(visits>100);
}
const block={x:44,z:28,walls:[34,17,54,17],h:25,lo:3,hi:28,type:OFFICE,seed:.44};
const front=frontage(block,network);
assert.ok(front.nz<-.99&&front.length===20);
network.occupied=()=>true;
assert.equal(frontage(block,network),null);
assert.equal(streetTrees(network,mask).length,0);

const signs=new Storefronts({});
const fakeScene={},info=new Map([[1,block]]);
signs.register(fakeScene,info);
signs.show(fakeScene,true);
signs.dispose(fakeScene);
assert.equal(signs.visible.size,0);
const pass=new CityPass(new Scene(),new PerspectiveCamera());
pass.renderToScreen=true;pass.renderToScreen=false;
pass.setSize(390,844);pass.dispose();
console.log('車線の接続、左側通行、信号と車間、停止・発進、左折、歩行者、街路樹、看板、駐車区画と街角視点、離島の細道を確認');
