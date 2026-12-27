import assert from 'node:assert/strict';
import {
  BoxGeometry, BufferAttribute, Group, Mesh, MeshBasicMaterial, Texture, Vector3,
} from 'three';
import { worldToECEF, ecefToWorld, tileX, tileY, toLocal } from '../src/geo.js';
import { ORIGIN,SEA_Y } from '../src/config.js';
import { cityBlock } from '../src/footprints.js';
import { roofWings } from '../src/wings.js';
import { createBuildingSystem } from '../src/buildings.js';
import {
  recordedUse, seedFor, OFFICE, HOUSE, HOME, HOTEL, FACTORY, SHOP, BALCONY, PARAPET,
  CONDENSER, TRIM, SKYLIGHT, FIXTURE, roofDetails,
} from '../src/architecture.js';
import { photoGrid, photoTasks } from '../src/cityPhoto.js';
import { roadWidth, railWidth, roadside } from '../src/streets.js';
import { treetop } from '../src/trees.js';

for(const [usage,type] of [['共同住宅',HOME],['店舗等併用住宅',HOUSE],['宿泊施設',HOTEL],
  ['事務所建築物',OFFICE],['運輸倉庫施設',FACTORY],['商業施設',SHOP],['不明',null]]){
  assert.equal(recordedUse(usage,''),type);
}
assert.equal(recordedUse('不明','テストホテル'),HOTEL);
assert.ok(seedFor({key:'bldg_a'})===seedFor({key:'bldg_a',x:45,z:30}));
assert.ok(seedFor({key:'bldg_a'})!==seedFor({key:'bldg_b'}));

const tolerance=(a,b,delta)=>assert.ok(Math.abs(a-b)<=delta,`${a} と ${b} の差`);
// 傾いた住宅、L字、T字、中庭、斜めの隅切りを、壁の開始位置と向きによらず判別する。
const checkWings=(loops,topArea)=>{
  const q={x:897,z:-370,dx:Math.cos(.771),dz:Math.sin(.771),topArea,rim:[]};
  for(const loop of loops)for(let i=0;i<loop.length;i++){
    const edge=[loop[i],loop[(i+1)%loop.length]];
    for(const [u,v] of i%2?edge:edge.reverse())q.rim.push(q.x+u*q.dx-v*q.dz,57,q.z+u*q.dz+v*q.dx);
  }
  return roofWings(q).map(r=>r.map(v=>Math.round(v*10)/10));
};
const ell=[[0,0],[10,0],[10,4],[4,4],[4,9],[0,9]];
const tee=[[0,0],[10,0],[10,4],[7,4],[7,9],[3,9],[3,4],[0,4]];
assert.deepEqual(checkWings([ell],60),[[5,2,5,2],[2,4.5,2,4.5]]);
assert.deepEqual(checkWings([tee],60),[[5,2,5,2],[5,4.5,2,4.5]]);
assert.deepEqual(checkWings([ell],77),[]);
assert.deepEqual(checkWings([[[0,0],[10,0],[10,7],[6,9],[0,9]]],86),[]);
const around=checkWings([[[0,0],[10,0],[10,10],[0,10]],[[3,3],[7,3],[7,7],[3,7]]],84);
assert.equal(around.length,4);
for(const [x,z,w,d] of around)assert.ok(x+w<=3||z+d<=3||x-w>=7||z-d>=7);
// 北東・南西の点をワールド座標から写真へ投影し、正式な地図タイルの座標と照合。
for(const z of [14,16,17,18]){
  const {lon,lat}=ORIGIN;
  const {xf,x0,y0}=photoGrid(lon,lat,z,16);
  for(const direction of [-1,0,1]){
    const lo=lon+.013*direction,la=lat+.011*direction,p=toLocal(lo,la,12);
    const dx=(xf.x*p.x+xf.z)*16+x0-tileX(lo,z);
    const dz=(xf.y*p.z+xf.w)*16+y0-tileY(la,z);
    tolerance(dx*256,0,.35);
    tolerance(dz*256,0,.35);
  }
}
const {lon,lat}=ORIGIN;
const focus=photoGrid(lon,lat,18,8,lon+.008,lat-.003);
const point=toLocal(lon+.008,lat-.003,1);
const {xf}=focus;
tolerance((xf.x*point.x+xf.z)*8+focus.x0,tileX(lon+.008,18),.001);
tolerance((xf.y*point.z+xf.w)*8+focus.y0,tileY(lat-.003,18),.001);
const adjacent={...focus,x0:focus.x0+2,y0:focus.y0-1};
const tasks=photoTasks([focus,adjacent],8);
assert.equal(tasks.length,8*8*2-6*7);
const unique=new Set();
for(const {tx,ty,slots} of tasks)for(const [x,y] of slots) {
  const grid=y<8?focus:adjacent;
  assert.equal(tx,grid.x0+x);
  assert.equal(ty,grid.y0+y%8);
  unique.add(x+':'+y);
}
assert.equal(unique.size,128);
assert.equal(photoTasks([focus,focus],8).length,64);
assert.equal(roadWidth({ftCode:2704,rnkWidth:2}),0);
assert.equal(roadWidth({ftCode:2711,rnkWidth:1}),0);
assert.equal(roadWidth({ftCode:2701,rnkWidth:4,Width:21}),21);
assert.ok(roadWidth({ftCode:2703,rnkWidth:3})>=13);
assert.equal(railWidth({railState:2,snglDbl:2}),0);
assert.equal(railWidth({railState:3,snglDbl:1}),0);
assert.ok(railWidth({railState:1,snglDbl:2})>railWidth({railState:0,snglDbl:1}));
const lamps=[];
roadside([[0,0],[30,0],[30,0],[30,73]],15,(x,z)=>lamps.push([x,z]));
assert.equal(lamps.length,3);
tolerance(lamps[0][1],6.45,.01);
tolerance(lamps[1][0],36.45,.01);
tolerance(lamps[2][1]-lamps[1][1],31,.01);
const vegetation=new Uint8Array(9*4);
for(let i=0;i<9;i++)vegetation.set([53,81,39,255],i*4);
assert.equal(treetop(vegetation,16,12),0); // 均一な緑の屋根
vegetation[9]=111;
assert.equal(treetop(vegetation,16,12),9);
vegetation[3]=0;
assert.equal(treetop(vegetation,16,12),0); // 欠測画素

const buildings=createBuildingSystem({uniforms:{},anisotropy:2,px:{value:1}},{level:0});
// 香南の外形データは地下にも壁がある。地上の高さに入れると住宅が一階分高くなる。
const {lon:x,lat:z}=ORIGIN;
const corners=[[x,z],[x+.0001,z],[x+.0001,z+.00008],[x,z+.00008],[x,z]];
const features=[{geometry:{coordinates:[corners]},properties:{ele:2,height:8.4}}];
const block=cityBlock(new TextEncoder().encode(JSON.stringify({features})),()=>7);
buildings.process(block,false,false);
const structure=block.geometry.attributes.aB;
tolerance(structure.getY(0),SEA_Y+7,.001);
tolerance(structure.getZ(0),8.4,.001);
assert.equal(structure.getW(0),HOUSE);
const shape=[...ell,ell[0]].map(([u,v])=>[x+u*.000011,z+v*.000009]);
const lHouse=cityBlock(new TextEncoder().encode(JSON.stringify({features:[
  {geometry:{coordinates:[shape]},properties:{ele:2,height:6}},
]})),()=>7);
lHouse.batchTable={getPropertyArray:k=>k==='gml_id'?['bldg_f']:null};
buildings.process(lHouse,false,false);
const addition=lHouse.getObjectByName('屋根補景');
assert.equal(addition.userData.joined,1);
assert.equal(addition.geometry.index.count,36);
for(let i=0;i<addition.geometry.attributes.position.count;i++){
  const p=new Vector3().fromBufferAttribute(addition.geometry.attributes.position,i);
  assert.ok(p.x<4.1 || -p.z<4.1);
  assert.ok(p.y>SEA_Y+13 && p.y<SEA_Y+15.2);
}
const testBuilding=({height=6,usage='住宅',textured=false,distance=160,angle=.731,floors=2,plain=false,distant=false,width=12,depth=6,key='bldg_f',glb=false}={})=>{
  const scene=new Group(),g=new BoxGeometry(width,height,depth);
  const ids=new Float32Array(g.attributes.position.count);
  g.setAttribute(glb?'_feature_id_0':'_batchid',new BufferAttribute(ids,1));
  const box=new Mesh(g,new MeshBasicMaterial({map:textured?new Texture():null}));
  box.position.set(distance,46+height/2,90);
  box.rotation.y=angle;
  scene.matrixAutoUpdate=false;
  scene.matrix.copy(worldToECEF);
  scene.add(box);
  const props={'gml_id':[key],'bldg:measuredHeight':[height],'bldg:storeysAboveGround':[floors],'bldg:usage':[usage]};
  if(glb){
    scene.userData.structuralMetadata={tableAccessors:[
      {count:1,definition:{properties:props},getPropertyValue:(k,id)=>props[k][id]},
    ]};
  } else scene.batchTable={getPropertyArray:k=>props[k]};
  assert.equal(buildings.process(scene,plain,distant),1);
  scene.updateMatrixWorld(true);
  return {scene,box,roof:scene.getObjectByName('屋根補景')};
};
const {box,roof}=testBuilding();
assert.ok(roof?.userData.pitched===1);
const bounds=box.geometry.attributes.aFoot;
for(let i=0;i<bounds.count;i++){
  tolerance(bounds.getZ(i)/32,6,.04);
  tolerance(bounds.getW(i)/32,3,.04);
  tolerance(Math.abs(bounds.getX(i))/32,6,.04);
  tolerance(Math.abs(bounds.getY(i))/32,3,.04);
}
const desc=box.geometry.attributes.aB;
tolerance(desc.getY(0),46,.001);
tolerance(desc.getZ(0),6,.001);
assert.equal(desc.getW(0),HOUSE+2/512);
for(let i=0;i<roof.geometry.attributes.position.count;i++){
  const p=new Vector3().fromBufferAttribute(roof.geometry.attributes.position,i)
    .applyMatrix4(roof.matrixWorld).applyMatrix4(ecefToWorld);
  assert.ok(p.y>52 && p.y<54.2 && Math.abs(p.x-160)<8 && Math.abs(p.z-90)<8);
}
assert.ok(!testBuilding({textured:true}).roof);
assert.ok(!testBuilding({plain:true}).roof);
assert.ok(!testBuilding({distant:true}).roof);
assert.ok(!testBuilding({distance:3600}).roof);
const apartment={height:24,usage:'共同住宅',width:32,depth:14,floors:8};
const terrace=testBuilding(apartment).roof;
assert.equal(terrace.userData.balconies,1);
const v=terrace.geometry.attributes;
let floorCount=new Set();
for(let i=0;i<v.aB.count;i++) {
  if(v.aB.getW(i)!==BALCONY)continue;
  const y=v.position.getY(i)-46;
  assert.ok(y>=2.8&&y<=24.01);
  if(v.aFoot.getY(i)===0)floorCount.add(Math.round(y));
}
assert.equal(floorCount.size,8);
const glbBuilding=testBuilding({...apartment,glb:true});
assert.equal(buildings.stats.glbRecords,1);
assert.deepEqual(glbBuilding.roof.geometry.attributes.position.array,terrace.geometry.attributes.position.array);
assert.equal(glbBuilding.box.geometry.attributes.aB.getW(0),HOME+8/512);
assert.ok(!testBuilding({...apartment,textured:true}).roof);
const office=testBuilding({height:150,usage:'事務所',width:48,depth:33,floors:38});
assert.ok(office.roof?.userData.equipment===1);
assert.equal(office.roof.userData.parapets,1);
const coping=office.roof.geometry.attributes;
let rimCount=0;
for(let i=0;i<coping.position.count;i++){
  if(coping.aB.getW(i)!==PARAPET)continue;
  const p=new Vector3().fromBufferAttribute(coping.position,i)
    .applyMatrix4(office.roof.matrixWorld).applyMatrix4(office.box.matrixWorld.clone().invert());
  assert.ok(Math.abs(Math.abs(p.x)-24)<.16 && Math.abs(Math.abs(p.z)-16.5)<.16);
  assert.ok(p.y>=74.81 && p.y<76.1);
  rimCount++;
}
assert.equal(rimCount,4*8);
assert.equal(office.box.geometry.attributes.aB.getW(0),OFFICE+38/512);
// 屋根の設備が敷地の外へ出ないこと。庇は外壁に沿い、上階の途中からは生えない。
const shed=testBuilding({height:20,usage:'工場',width:112,depth:58,floors:3});
assert.equal(shed.roof.userData.frontages,1);
const attrs=shed.roof.geometry.attributes, types=new Set();
const back=shed.box.matrixWorld.clone().invert().multiply(shed.roof.matrixWorld);
for(let i=0;i<attrs.position.count;i++){
  const ty=attrs.aB.getW(i);
  types.add(ty);
  const p=new Vector3().fromBufferAttribute(attrs.position,i).applyMatrix4(back);
  if(ty===TRIM){
    assert.ok(Math.abs(p.x)<57.61 && Math.abs(p.z)<30.61 && p.y>-6 && p.y<10.2);
    assert.ok(Math.min(Math.abs(Math.abs(p.x)-56),Math.abs(Math.abs(p.z)-29))<1.61);
  }else if(ty!==PARAPET){
    assert.ok(Math.abs(p.x)<56 && Math.abs(p.z)<29 && p.y>9.6 && p.y<12);
  }
}
for(const tag of [CONDENSER,TRIM,SKYLIGHT,FIXTURE])assert.ok(types.has(tag));
// L字形などの非矩形屋根では、余白の小さな場所も含めて内接円内に収める。
for(const radius of [1.5,5.22,10,31])for(const type of [OFFICE,FACTORY,HOME]){
  const q={x:40,z:52,dx:.6,dz:.8,w:70,d:43,edge:139,hi:48,lo:8,h:40,
    type,seed:.76,topArea:4500,safe:{radius,x:29,z:49}};
  const mesh=roofDetails(new Group(),new Map([[0,q]]),()=>new MeshBasicMaterial(),1500);
  assert.equal(mesh.userData.equipment,1);
  const points=mesh.geometry.attributes.position;
  for(let i=0;i<points.count;i++){
    const d=Math.hypot(points.getX(i)-q.safe.x,points.getZ(i)-q.safe.z);
    assert.ok(d<radius && points.getY(i)>47.65);
  }
}
const lights=buildings.lights;
lights.show(office.scene,true);
lights.update(0);
assert.equal(lights.points.visible,false);
lights.update(1);
assert.equal(lights.points.geometry.drawRange.count,4);
lights.show(office.scene,false);
lights.update(1);
assert.equal(lights.points.geometry.drawRange.count,0);
console.log('写真の位置、用途・階数、実測外観の保持、補景の向きと高さ、道路・樹林・航空障害灯を確認');
