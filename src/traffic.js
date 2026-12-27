import { randomAt, sampleRoad } from './roadNetwork.js';
import { models } from './vehicleGeometry.js';
import { reserveCrossings } from './rightOfWay.js';
import { planTurns, followTurn } from './turns.js';

// 時刻から任意の車の位置を直接引けるよう、各車線に周期的な発車時刻表を持つ。
// 飛行の一時停止、見回し、途中からの再生で前フレームの位置に依存しない。
export const CYCLE = 68;
export const GREEN = 27;
const YELLOW = 3;
const clamp=(a,b,c)=>Math.min(c,Math.max(a,b));
const mod=(x,m)=>x-m*Math.floor(x/m);
export const mainAxis=(j,dx,dz)=>Math.abs(j.dx*dx+j.dz*dz)>.73;
export const phaseOffset=(j,main)=>j.seed*CYCLE+(main?0:CYCLE*.5);
export const lampState=(time,offset)=>{
  const t=mod(time+offset,CYCLE);
  return t<GREEN?'green':t<GREEN+YELLOW?'amber':'red';
};
export const stopLine=(crossWidth)=>crossWidth*.5+5.6;
export const laneCount=r=>r.narrow>=20?3:r.narrow>=13?2:1;
export const laneWidth=r=>Math.min(3.48,r.narrow*.47/laneCount(r));
export const curb=r=>laneWidth(r)*laneCount(r)+.43;
const minLength=r=>r.width<5.5?180:105;
export const narrowRoadsOnly=network=>!network.roads.some(r=>r.narrow>=5.5&&r.length>=minLength(r));

// 同じカーブでも内輪側の道のりは短い。車線ごとに距離を積算し、
// 内側で渋滞したときも前の車との間隔を道路の中心線ではなく実距離で保つ。
function laneShape(road,dir,index){
  const offset=road.narrow<5.5?0:(index+.5)*laneWidth(road);
  const {path,count}=road;
  const arc=new Float32Array(count+1);
  let x=0,z=0,radius=Infinity;
  for(let i=0;i<=count;i++){
    const k=i*5;
    const px=path[k]+dir*offset*path[k+3],pz=path[k+1]-dir*offset*path[k+2];
    if(i){
      const d=Math.max(.005,Math.hypot(px-x,pz-z));
      arc[i]=arc[i-1]+d;
      const bend=Math.hypot(path[k+2]-path[k-3],path[k+3]-path[k-2]);
      if(bend>.001)radius=Math.min(radius,d/bend);
    }
    x=px;z=pz;
  }
  return {offset,arc,length:arc[count],radius};
}

function gatesFor(road,dir,{arc,length}) {
  const gates=[];
  let enter=0,exit=length;
  const pt={};
  for(const {s,j} of road.marks) {
    if(!j.signal)continue;
    sampleRoad(road,s,pt);
    const main=mainAxis(j,pt.dx,pt.dz);
    const width=main?j.minor:j.major;
    const t=s/road.step,i=Math.min(road.count-1,Math.floor(t));
    const d=arc[i]+(arc[i+1]-arc[i])*(t-i);
    const center=dir>0?d:length-d;
    const line=center-stopLine(width)-4.23;
    // 区間の境界が交差点の中にあり停止位置を取れないときは、車体が
    // 横断歩道を外れた位置で走り始め、次の停止線までに走行を終える。
    if(line<23)enter=Math.max(enter,center+width*.5+8.7);
    else if(line>length-18)exit=Math.min(exit,line);
    else gates.push({line,width,center,offset:phaseOffset(j,main),j});
  }
  if(dir<0)gates.reverse();
  return {gates,enter,exit};
}

// 軽・乗用車・タクシーに加え、幅のある道の歩道寄りには路線バスも。
export function vehicleType(road,index,r,radius=Infinity){
  const w=road.narrow;
  if(w<5.5)return r<.6?1:r<.83?0:4;
  // 内側の急カーブで車体の角が隣車線にはみ出す区間は小型車を使う。
  if(w>=12 && radius>13 && index===laneCount(road)-1 && r<.064)return 6;
  if(w>=10 && radius>8 && r<.106)return 5;
  return r<.210?4:r<.323?3:r<.52?2:r<(w<10?.79:.646)?1:0;
}

function schedule(road,dir,index,seed,local) {
  const shape=laneShape(road,dir,index);
  const {gates,enter,exit}=gatesFor(road,dir,shape);
  const main=road.width>=12,alley=road.width<5.5;
  const speed=(alley?4.7:main?9.4:7.1)+2.1*seed-index*.68;
  const brakeTime=speed/(4.05+1.13*randomAt(seed,48)-index*.23);
  const reaction=.31+randomAt(seed,4)*1.04+index*.23;
  const maxSpace=main?12.94:9.43;
  let n=alley?(local?2:1):main?7+Math.floor(seed*3):3+Math.floor(seed*3);
  // 次の赤信号で全車が列になっても、最後尾が一つ前の交差点を塞がない密度にする。
  for(let j=1;j<gates.length;j++){
    const room=gates[j].line-gates[j-1].line-gates[j-1].width-20;
    n=Math.min(n,Math.max(1,1+Math.floor(room/maxSpace)));
  }
  const trips=Array.from({length:n},(_,i)=>({
    start: (seed+(i+(randomAt(seed,21+i)-.5)*.64)/n)*CYCLE,
    type:vehicleType(road,index,randomAt(seed+i*13,8),shape.radius),
    delay:0,stops:[],
  }));
  // 車体中心ではなくバンパー間で車間を決める。大型車は長めに間隔を取り、
  // 青になってからの反応と加速も、車線ごと・運転者ごとに少しずつ変える。
  const queue=trips.map(({type},i)=>{
    const half=models[type].length*.5;
    const gap=1.72+1.58*randomAt(seed,i+15);
    const space=half+models[trips[mod(i-1,n)].type].length*.5+gap;
    const headway=space/speed+1.03+.65*randomAt(seed,3+i);
    const release=brakeTime+reaction+.58*randomAt(seed,46+i)+(type>=5?.26:0);
    return {space,headway,release,front:half+gap*.63-4.23};
  });
  // 連続する信号に最初の車が着く時刻を順に伝播。前周期の列も流し、
  // 赤信号で並ぶときは先頭から車間を空けて停止、順番に発進する。
  for(const {line,offset} of gates){
    let last=-Infinity,back=0;
    for(let k=-2*n;k<n;k++){
      const trip=trips[mod(k,n)];
      const {space,headway,release,front}=queue[mod(k,n)];
      const arrival=trip.start+Math.floor(k/n)*CYCLE+line/speed+trip.delay;
      let departure=Math.max(arrival,last+headway);
      const phase=mod(departure+offset,CYCLE);
      if(phase>GREEN || phase<release)departure+=(phase>GREEN?CYCLE:0)+release-phase;
      back=arrival<last+space/speed?back+space:front;
      last=departure;
      if(k<0||departure-arrival<.001)continue;
      const end=departure-back/speed;
      const begin=arrival-back/speed;
      trip.stops.push({begin,end});
      trip.delay+=departure-arrival;
    }
  }
  for(const t of trips){
    t.end=t.start+shape.length/speed+t.delay;
    // 列の一部が道路データの始点より手前の場合は出発時刻を繰り下げる。
    while(t.stops[0]?.begin<t.start){
      const stop=t.stops.shift();
      t.start+=stop.end-stop.begin;
    }
  }
  return {road,dir,index,seed,gates,enter,exit,speed,brakeTime,trips,...shape};
}

export function makeTraffic(network) {
  const lanes=[];
  // 離島などに細道しかないときは都市部の路地のようには間引かない。
  const local=narrowRoadsOnly(network);
  let vehicles=0;
  for(const road of network.roads){
    if(road.length<(local?115:minLength(road)))continue;
    const alley=road.width<5.5;
    if(alley&&!local&&road.seed<.67)continue;
    const number=laneCount(road);
    const start=lanes.length;
    for(const dir of [1,-1]){
      if(alley && dir!==(road.seed>.82?-1:1))continue;
      for(let i=0;i<number;i++){
        const lane=schedule(road,dir,i,randomAt(road.seed*723,dir*(i+2)),local);
        lanes.push(lane);
      }
    }
    // 区間単位でも視野外判定できるようにする。
    const path=road.path;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for(let i=0;i<path.length;i+=5){
      l=Math.min(l,path[i]);r=Math.max(r,path[i]);
      t=Math.min(t,path[i+1]);b=Math.max(b,path[i+1]);
    }
    const bounds={x:(l+r)*.5,z:(t+b)*.5,r:Math.hypot(r-l,b-t)*.5+20};
    for(let i=start;i<lanes.length;i++)lanes[i].bounds=bounds;
  }
  const nearby=reserveCrossings(lanes,CYCLE);
  const active=lanes.filter(l=>l.trips.length);
  const turns=planTurns(active,CYCLE,{placeCar,progress,visitLane,laneCount,nearby});
  for(const lane of active)for(const t of lane.trips)vehicles+=(t.end-t.start)/CYCLE;
  return {lanes:active,vehicles:Math.round(vehicles),turns};
}

// max(0,t) と移動平均の畳み込みで停車・発進の前後を等加速度につなぐ。
function ramp(t,b){
  return t<-b?0:t>b?t:(t+b)*(t+b)*.25/b;
}
export function progress(lane,trip,t,out={}){
  const b=lane.brakeTime;
  let dt=t-trip.start,v=1,braking=false;
  for(const {begin,end} of trip.stops){
    if(t<begin-b)break;
    if(t>end+b){dt-=end-begin;continue;}
    dt-=ramp(t-begin,b)-ramp(t-end,b);
    v-=(clamp(t-begin,-b,b)-clamp(t-end,-b,b))*.5/b;
    if(t<end-b+.13)braking=true;
  }
  out.s=dt*lane.speed;
  out.speed=clamp(v,0,1)*lane.speed;
  out.braking=braking;
  return out;
}

// 日本の左側通行。東向きなら道路中心より北側を通る。
// 道幅の変わる境界で急に横に動かないよう、区間の最小の幅員に合わせる。
export function placeCar(lane,s,out={}) {
  const {road,dir,arc,length,offset}=lane;
  out.road=road;
  const d=dir>0?s:length-s;
  let lo=0,hi=road.count;
  while(hi-lo>1){
    const k=(lo+hi)>>1;
    if(arc[k]<d)lo=k;else hi=k;
  }
  out.roadS=(lo+(d-arc[lo])/(arc[hi]-arc[lo]))*road.step;
  sampleRoad(road,out.roadS,out);
  out.dx*=dir;out.dz*=dir;
  out.x+=out.dz*offset;
  out.z-=out.dx*offset;
  return out;
}

export function visitLane(lane,time,visit,scratch={}) {
  const {enter,exit,trips,seed}=lane;
  for(let i=0;i<trips.length;i++){
    const trip=trips[i];
    let cycle=Math.floor((time-trip.start)/CYCLE);
    for(let t=time-cycle*CYCLE;t<trip.end;t+=CYCLE,cycle--){
      const p=scratch;
      const turn=trip.turn;
      p.turning=!!turn&&t>=turn.start;
      p.indicator=!!turn&&t>turn.start-3.3&&t<turn.bendEnd+.35;
      if(p.turning)followTurn(p,turn,t,placeCar);
      else {
        progress(lane,trip,t,p);
        placeCar(lane,p.s,p);
      }
      p.seed=randomAt(seed+i*13,cycle+8);
      p.type=trip.type;
      p.fade=clamp(Math.min(p.s-enter,(turn?.distance??exit)-p.s)/18,0,1);
      visit(p,lane);
    }
  }
}
