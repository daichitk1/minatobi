import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { randomAt, sampleRoad } from './roadNetwork.js';
import { approaches } from './pavement.js';
import { curb, narrowRoadsOnly, phaseOffset } from './traffic.js';
import { boxes } from './streetObjects.js';
import { trafficLayer } from './trafficPass.js';

const steel=0x787d7e,back=0x444948,post=0x777167,ivory=0xd8d7c8;
export function fitAvenues(objects,network,mask,compact=false) {
  const cells=new Map();
  let signals=0,boards=0,posts=0;
  const lights=[];
  const max=compact?1190:1830;
  const local=narrowRoadsOnly(network);
  const placed=new Set();
  for(const road of network.roads){
    if(road.length<43||(local?!road.height:road.narrow<6))continue;
    const marks=approaches(road),edge=curb(road);
    const avenue=road.width>12;
    // 基準点を進行方向の左側に置く。道路を向く案内板は対向車に裏面を見せる。
    function mount(s,dir,shift=0){
      if(s<2||s>road.length-2)return;
      const p=sampleRoad(road,s);
      const l=dir*(edge+.42+shift);
      const x=p.x+l*p.dz,z=p.z-l*p.dx;
      if(Math.max(Math.abs(x),Math.abs(z))>max||network.occupied(x,z))return;
      const alt=mask.heightAt(x,z);
      if(!Number.isFinite(alt))return;
      const k=Math.floor(x/580)*100+Math.floor(z/580);
      let list=cells.get(k);
      if(!list)cells.set(k,list=[]);
      return {x,z,part:boxes(list,x,SEA_Y+alt-drop(x,z),z,-dir*p.dx,-dir*p.dz,true)};
    }
    // 細い坂道は片側の路肩に視線誘導標と小さな防犯灯を置く。
    if(local){
      const dir=road.seed>.82?-1:1;
      const pitch=13.2+4.1*road.seed;
      for(let s=6.8,i=0;s<road.length-3;s+=pitch,i++){
        if(marks.some(m=>Math.abs(m.s-s)<m.half+4.2))continue;
        const site=mount(s,dir,-.32);
        if(!site)continue;
        const {x,z,part}=site;
        const other=network.nearest(x,z,9,road.id);
        if(other&&other.distance<other.edge.w*.5+1.1)continue;
        if(i%5===1){
          part(0,2.59,0,.177,6.18,.177,steel);
          part(0,.86,0,.213,1.42,.213,back);
          for(const h of [.56,.98,1.4])part(0,h,0,.219,.155,.219,0xe7b835);
          part(.39,5.6,0,.9,.085,.098,steel);
          part(.84,5.57,0,.61,.14,.22,ivory,{lit:true,both:true});
          const p=sampleRoad(road,s);
          lights.push([x-dir*p.dz*.84,z+dir*p.dx*.84,road.width]);
          posts++;
          if(i%15===1){
            part(0,2.54,.152,1.17,.69,.085,steel,{label:'slow',glow:.22});
            boards++;
          }
        }else{
          part(0,.36,0,.089,1.31,.089,ivory);
          part(0,.855,0,.1,.161,.102,back);
          part(0,1.023,0,.148,.145,.103,0xe99724);
        }
      }
      continue;
    }
    for(const {s,j,half,main} of marks){
      if(!j.signal)continue;
      for(const dir of [1,-1]){
        const pole=mount(s+dir*(half+4.81),dir);
        if(!pole)continue;
        const {x,z,part}=pole;
        const k=Math.round(x*.5)*4096+Math.round(z*.5);
        if(placed.has(k))continue;
        placed.add(k);
        const reach=Math.min(5.59,edge*.57);
        part(0,2.95,0,.205,6.17,.205,steel);
        part(0,.54,0,.31,1.15,.31,back);
        part(reach*.5,5.676,0,reach+.12,.146,.146,steel);
        part(reach,5.51,.186,1.462,.53,.27,0x1b2327,{phase:phaseOffset(j,main)});
        part(reach,5.799,.221,1.562,.061,.485,0x474f51);
        // 横断歩道を照らす小型灯と反射帯。
        part(0,2.83,0,.29,.46,.268,back);
        part(0,1.28,0,.238,.144,.236,0xf0cc5a);
        signals++;
        // 横断歩道の開口部を空け、歩道の端に短い防護柵を置く。
        if(avenue&&road.length>82&&Math.max(Math.abs(x),Math.abs(z))<1080&&
            s+dir*(half+14)>0&&s+dir*(half+14)<road.length){
          const rail=mount(s+dir*(half+9.46),dir,-.272);
          if(rail){
            const tint=j.seed<.5?0x777877:0xb4b5ae;
            for(const i of [-3.3,-1.1,1.1,3.3])rail.part(0,.582,i,.093,.925,.093,tint);
            for(const h of [.52,.98])rail.part(0,h,0,.084,.076,6.73,tint);
          }
        }
        if(!avenue||!main||randomAt(j.seed,dir)<.53)continue;
        const at=s-dir*99.8;
        if(marks.some(m=>Math.abs(m.s-at)<m.half+(m.j.signal?21:7.3)))continue;
        const gantry=mount(at,dir);
        if(!gantry)continue;
        const sign=gantry.part;
        const width=Math.min(6.41,edge-.3);
        const center=edge*.55;
        sign(0,4.13,0,.254,8.43,.254,steel);
        sign(0,.53,0,.44,1.18,.44,back);
        for(const y of [6.52,8.04])sign(center*.5+width*.215,y,0,center+width*.43,.18,.16,steel);
        sign(center,7.24,.21,width,width*.517,.295,0x7a8180,
          {label:'route'+Math.floor(randomAt(j.seed,dir*14)*3),glow:.54});
        boards++;
      }
    }
    if(!avenue)continue;
    const distance=32.2+8*road.seed;
    for(let s=21,i=0;s<road.length-9;s+=distance,i++){
      if(marks.some(m=>Math.abs(m.s-s)<m.half+7.9))continue;
      for(const dir of [-1,1]){
        if(road.width<20&&(i%2?1:-1)!==dir)continue;
        const site=mount(s,dir,-.045);
        if(!site)continue;
        const {x,z,part}=site;
        const other=network.nearest(x,z,11,road.id);
        if(other&&other.distance<other.edge.w*.5+1.32)continue;
        part(0,4.32,0,.148,8.84,.148,post);
        part(0,.46,0,.224,1.1,.224,back);
        part(.86,8.69,0,1.74,.107,.107,post);
        part(1.81,8.64,0,.94,.157,.392,ivory,{lit:true,both:true});
        if(randomAt(x,z)>.93){
          part(.44,3.68,.16,.986,.986,.13,post,{label:'parking',both:true,glow:1.1});
        }
        const p=sampleRoad(road,s);
        lights.push([x-dir*p.dz*1.81,z+dir*p.dx*1.81,road.width]);
        posts++;
      }
    }
  }
  for(const list of cells.values()){
    objects.install(list.filter(e=>e.options.phase==null),'青看板・街路灯・信号柱',true);
    const lamps=objects.install(list.filter(e=>e.options.phase!=null),'歩車道の信号');
    lamps?.layers.set(trafficLayer);
  }
  return {signals,boards,posts,lights};
}
