import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { sampleRoad, randomAt } from './roadNetwork.js';
import { curb, laneCount, mainAxis, visitLane } from './traffic.js';

// 一つの街で複数の通りを選ぶ。低いカメラでも建物に隠れにくいように
// 道路の延長上から交差点を見る。直線の長さと沿道の建物の数も考慮する。
export function streetViews(network,mask,lanes=[],entryTime=70) {
  const candidates=[],busy=new Map();
  for(const road of network.roads)if(road.height){
    for(const {s,j} of road.marks){
      if(s<36||road.length-s<36||!j.signal)continue;
      busy.set(j,(busy.get(j)||0)+laneCount(road));
    }
  }
  function scout(road,s,j,dir){
    const p=sampleRoad(road,s);
    const x=p.x,z=p.z;
    const r=Math.hypot(x,z);
    if(r>1530)return;
    const a=mask.heightAt(x,z);
    if(!Number.isFinite(a)&&mask.ok)return;
    const base=SEA_Y+(a||0)-drop(x,z);
    const width=curb(road);
    const setback=Math.min(86+width*3.05,(dir>0?s:road.length-s)-9);
    if(setback<55)return;
    const from=sampleRoad(road,s-dir*setback);
    const dx=x-from.x,dz=z-from.z,distance=Math.hypot(dx,dz);
    if(distance<setback*.96)return;
    let curve=0,left=0,right=0;
    for(const t of [.16,.31,.46,.60,.75,.90]){
      const pt=sampleRoad(road,s-dir*setback*t);
      curve=Math.max(curve,Math.hypot(pt.x-x+dx*t,pt.z-z+dz*t));
      for(const sign of [-1,1]){
        const off=(width+10)*sign;
        if(network.occupied(pt.x+pt.dz*off,pt.z-pt.dx*off)){
          if(sign>0)left++;
          else right++;
        }
      }
    }
    if(curve>width*1.14) return;
    const seed=randomAt(x,z);
    const roll=seed>.5?1:-1;
    const shift=Math.min(6,width*.57)*roll;
    const cx=from.x+dz/distance*shift,cz=from.z-dx/distance*shift;
    const y=base+54+1.72*width;
    const elevation=mask.heightAt(cx,cz);
    if((elevation||0)>y-SEA_Y-32)return;
    // 両側に建物がある通りを優先。川や公園に面した場所も次の候補に残す。
    const fronts=(left+right)*1.38-(left?0:7.8)-(right?0:7.8);
    const score=(j?.signal?38:0)+(busy.get(j)||0)*6+
      (j&&mainAxis(j,p.dx,p.dz)?3:0)+width*.92+fronts-r*.035-curve*1.4+seed*3;
    candidates.push({x,z,cx,cz,y,score,signal:!!j?.signal,
      yaw:Math.atan2(x-cx,cz-z),pitch:Math.atan2(base+2.1-y,Math.hypot(cx-x,cz-z))});
  }
  for(const r of network.roads){
    if(!r.height||r.narrow<5.5)continue;
    for(const {j,s} of r.marks){
      if(!j.signal||s<20||s>r.length-20)continue;
      for(const dir of [-1,1])scout(r,s,j,dir);
    }
    if(r.length>158)scout(r,r.length*.5,null,r.seed>.5?1:-1);
  }
  const selected=[];
  for(const p of candidates.sort((a,b)=>b.score-a.score)){
    if(selected.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<216))continue;
    selected.push(p);
    if(selected.length===6)break;
  }
  // 海沿いや山あいでは直線が短い。道路の接線を斜め上から追い、
  // 集落の建物と、開いてすぐに通る車が見える場所を優先する。
  if(selected.length<2){
    const bends=[];
    function bend(r,s,dir,bonus){
      const {x,z,dx,dz}=sampleRoad(r,s);
      const dist=Math.hypot(x,z);
      if(dist>1720||network.occupied(x,z))return;
      const h=mask.heightAt(x,z);
      if(!Number.isFinite(h)&&mask.ok)return;
      const base=SEA_Y+(h||0)-drop(x,z);
      let walls=0;
      for(const off of [-30,-19,-11,11,19,30]){
        for(const a of [-19,0,19])if(network.occupied(x+dx*a+dz*off,z+dz*a-dx*off))walls++;
      }
      for(const side of [1,-1]){
        const cx=x-dir*dx*52+side*dz*31,cz=z-dir*dz*52-side*dx*31;
        let rise=0;
        for(const t of [.24,.52,.76,1]){
          const alt=mask.heightAt(x+(cx-x)*t,z+(cz-z)*t);
          if(Number.isFinite(alt))rise=Math.max(rise,(alt-(h||0))/t);
        }
        if(rise>75)continue;
        const y=base+Math.max(50,rise+34);
        const score=bonus+walls*6.3+r.width-dist*.021-rise*.28-8*network.occupied(cx,cz);
        bends.push({x,z,cx,cz,y,score,signal:false,yaw:Math.atan2(x-cx,cz-z),
          pitch:Math.atan2(base+1.42-y,Math.hypot(cx-x,cz-z))});
      }
    }
    for(const lane of lanes)visitLane(lane,entryTime+3,p=>{
      if(p.fade>.93)bend(p.road,p.roadS,lane.dir,31);
    });
    for(const r of network.roads)if(r.height){
      for(let s=45;s<r.length-30;s+=52)for(const dir of [-1,1])bend(r,s,dir,0);
    }
    for(const p of bends.sort((a,b)=>b.score-a.score)){
      if(selected.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<147))continue;
      selected.push(p);
      if(selected.length===4)break;
    }
  }
  return selected;
}
