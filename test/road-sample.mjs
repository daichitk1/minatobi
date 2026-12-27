// 地理院地図Vector の保存済みの道路タイルを使う任意の検査。通信や WebGL は不要。
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { areasByCode,findCity } from '../src/destinations.js';
import { tileX,tileY } from '../src/geo.js';
import { photoGrid } from '../src/cityPhoto.js';
import { roadWidth } from '../src/streets.js';
import { collectRoad,roadNetwork,surfaceRoad } from '../src/roadNetwork.js';
import { streetViews } from '../src/streetViews.js';
import { makeTraffic,visitLane,CYCLE } from '../src/traffic.js';
import { models } from '../src/vehicleGeometry.js';

const [root,...ids]=process.argv.slice(2);
assert.ok(root&&existsSync(root),'node test/road-sample.mjs <experimental_bvmap のディレクトリ> [地域コード…]');
const cities=ids.length?ids.map(id=>{
  const city=findCity(id);
  assert.ok(city.code===id||city.key===id,'不明な地域 '+id);
  return city;
}):[...areasByCode.values()];

function streets({lon,lat,title}){
  const cx=tileX(lon,14),cy=tileY(lat,14),{xf}=photoGrid(lon,lat,14,1);
  const segments=[];
  for(let x=Math.floor(cx-2300*xf.x);x<=cx+2300*xf.x;x++){
    for(let y=Math.floor(cy-2300*xf.y);y<=cy+2300*xf.y;y++){
      const path=join(root,'14',String(x),y+'.pbf');
      if(!existsSync(path))continue;
      const layer=new VectorTile(new Pbf(readFileSync(path))).layers.road;
      const bounds=[(x-cx)/xf.x,(y-cy)/xf.y,(x+1-cx)/xf.x,(y+1-cy)/xf.y];
      for(let i=0;i<(layer?.length||0);i++){
        const f=layer.feature(i);
        if(f.type!==2||!surfaceRoad(f.properties))continue;
        for(const line of f.loadGeometry()){
          const pts=line.map(p=>[(x-cx+p.x/f.extent)/xf.x,(y-cy+p.y/f.extent)/xf.y]);
          collectRoad(segments,pts,roadWidth(f.properties),bounds);
        }
      }
    }
  }
  assert.ok(segments.length,title+' に道路の標本がありません');
  return roadNetwork(segments);
}

// 二台の車の四軸に沿って車体の矩形を投影する。
function overlap(p,q){
  const x=p.x-q.x,z=p.z-q.z;
  const cos=Math.abs(p.dx*q.dx+p.dz*q.dz),sin=Math.abs(p.dx*q.dz-p.dz*q.dx);
  const a=p.model.length*.5,b=p.model.width*.5,c=q.model.length*.5,d=q.model.width*.5;
  return Math.abs(x*p.dx+z*p.dz)<a+cos*c+sin*d&&Math.abs(x*q.dx+z*q.dz)<c+cos*a+sin*b&&
    Math.abs(x*p.dz-z*p.dx)<b+sin*c+cos*d&&Math.abs(x*q.dz-z*q.dx)<d+sin*a+cos*b;
}

// 最長のバスの対角線が10m未満なので、隣接する8マスまで調べれば足りる。
assert.ok(models.every(m=>Math.hypot(m.length,m.width)<10));
const adjacent=[0,-1,1,-512,-513,-511,512,511,513],grid=new Uint32Array(512*512);
const cars=[],scratch={};
let samples=0,checked=0;
for(const city of cities){
  const net=streets(city);
  const {lanes}=makeTraffic(net);
  // 地形や建物の遮蔽は実際のブラウザで別途確認する。
  net.occupied=()=>false;
  for(const l of lanes)l.road.height=true;
  const views=streetViews(net,{heightAt:()=>0},lanes,70);
  assert.ok(views.length,city.title+' で街角が見つかりません');
  let t,n,visible=false;
  function inspect(p){
    if(!Number.isFinite(p.x+p.z+p.dx+p.dz+p.speed+p.fade))throw Error(city.title+' の座標が不正です');
    if(p.fade<.79)return;
    if(!visible)visible=views.some(v=>(p.x-v.x)**2+(p.z-v.z)**2<80**2);
    const key=Math.floor(p.x/10+256)*512+Math.floor(p.z/10+256);
    p.model=models[p.type];
    for(const step of adjacent)for(let i=grid[key+step];i;i=cars[i].next){
      if(overlap(p,cars[i]))throw Error(`${city.title} ${t.toFixed(2)}秒で車体が重なっています (${p.x}, ${p.z})`);
    }
    const q=cars[++n]??={};
    q.x=p.x;q.z=p.z;q.dx=p.dx;q.dz=p.dz;q.model=p.model;
    q.next=grid[key];q.key=key;grid[key]=n;
  }
  for(t=0;t<CYCLE;t+=.12){
    n=0;
    for(const l of lanes)visitLane(l,t,inspect,scratch);
    samples+=n;
    for(let i=1;i<=n;i++)grid[cars[i].key]=0;
  }
  assert.ok(visible,city.title+' で街角の近くを走る車が見つかりません');
  if(++checked%50===0)console.log(checked,'/',cities.length);
}
console.log(checked+' 地域の道路標本で、街角の候補と車体の位置 '+samples+' 件を確認');
