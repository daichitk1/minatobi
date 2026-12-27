import { passage } from './rightOfWay.js';

// 信号交差点で歩道寄りの車線から左折。両車線の接線をつなぐ三次曲線に
// 減速区間と再加速区間を前後に設け、ウインカーも手前から点灯する。
const cross=(x,z,dx,dz)=>x*dz-z*dx;
const mod=(x,m)=>x-Math.floor(x/m)*m;
const brake=10,accel=17;

function curve(a,b,place){
  const p=place(a.lane,a.gate.center),q=place(b.lane,b.gate.center);
  const det=cross(p.dx,p.dz,q.dx,q.dz);
  if(det>-.964)return;
  const x=q.x-p.x,z=q.z-p.z;
  const radius=8.7;
  const s=a.gate.center+cross(x,z,q.dx,q.dz)/det-radius;
  const t=b.gate.center+cross(x,z,p.dx,p.dz)/det+radius;
  if(s-brake<42||t<0||s>a.lane.length)return;
  const next=b.lane.gates.find(g=>g.center>t);
  const finish=Math.min(b.lane.length-2,t+141,(next?.line??Infinity)-12);
  if(finish-t<52)return;
  const start=place(a.lane,s),end=place(b.lane,t);
  const length=radius*Math.acos(Math.max(-1,Math.min(1,p.dx*q.dx+p.dz*q.dz)));
  const arm=radius*4/3*Math.tan(length/radius*.25);
  return {s,t,start,end,arm,length,finish};
}

function bend(p,path,u){
  const {start:a,end:b,arm}=path;
  const x=a.x+a.dx*arm,z=a.z+a.dz*arm;
  const y=b.x-b.dx*arm,w=b.z-b.dz*arm;
  const v=1-u;
  p.x=v*v*v*a.x+3*v*v*u*x+3*v*u*u*y+u*u*u*b.x;
  p.z=v*v*v*a.z+3*v*v*u*z+3*v*u*u*w+u*u*u*b.z;
  const dx=v*v*(x-a.x)+2*v*u*(y-x)+u*u*(b.x-y);
  const dz=v*v*(z-a.z)+2*v*u*(w-z)+u*u*(b.z-w);
  const inv=1/Math.max(.001,Math.hypot(dx,dz));
  p.dx=dx*inv;p.dz=dz*inv;
  const pt=u<.5?a:b;
  p.road=pt.road;p.roadS=pt.roadS;p.w=pt.w;
}

// 加減速とも距離が時間の二次関数。元の車線からの走行距離も保つ。
export function followTurn(p,turn,time,place){
  const {from,to,path,start,speed,bendStart,bendEnd,cruise}=turn;
  if(time<bendStart){
    const t=time-start;
    p.speed=from.speed+(speed-from.speed)*t/(bendStart-start);
    p.s=path.s-brake+t*(from.speed+p.speed)*.5;
    place(from,p.s,p);
    p.braking=true;
    return;
  }
  p.braking=false;
  if(time<bendEnd){
    const u=(time-bendStart)/(bendEnd-bendStart);
    p.speed=speed;
    p.s=path.s+u*path.length;
    bend(p,path,u);
    return;
  }
  const t=time-bendEnd;
  p.speed=speed+(to.speed-speed)*Math.min(1,t/(cruise-bendEnd));
  const d=time<cruise?t*(speed+p.speed)*.5:accel+(time-cruise)*to.speed;
  p.s=path.s+path.length+d;
  place(to,path.t+d,p);
}

export function planTurns(lanes,period,{placeCar,progress,visitLane,laneCount,nearby}){
  const joints=new Map();
  for(const lane of lanes){
    if(lane.road.narrow<13||lane.index!==laneCount(lane.road)-1)continue;
    for(const gate of lane.gates){
      let arms=joints.get(gate.j);
      if(!arms)joints.set(gate.j,arms=[]);
      arms.push({lane,gate});
    }
  }
  let count=0;
  for(const [j,arms] of joints){
    if(arms.length!==4)continue;
    for(const a of arms){
      const from=a.lane;
      const b=arms.find(b=>{
        if(b.lane.road===from.road)return false;
        const p=placeCar(from,a.gate.center),q=placeCar(b.lane,b.gate.center);
        return cross(p.dx,p.dz,q.dx,q.dz)<-.964;
      });
      if(!b)continue;
      const path=curve(a,b,placeCar);
      if(!path)continue;
      const to=b.lane;
      for(const trip of from.trips){
        if(trip.turn||trip.type>4)continue;
        const start=passage(trip,from,path.s-brake,true);
        const phase=mod(start+a.gate.offset,period);
        const speed=4.5+.64*j.seed;
        const bendStart=start+2*brake/(from.speed+speed);
        const bendEnd=bendStart+path.length/speed;
        const cruise=bendEnd+2*accel/(to.speed+speed);
        const end=cruise+(path.finish-path.t-accel)/to.speed;
        // 横断者が渡り切る頃に曲がり、次方向の発進までに曲線を抜ける。
        if(phase<22.1||phase+bendStart-start>27.7||phase+bendEnd-start>32.1)continue;
        if(progress(from,trip,start).speed<from.speed-.03)continue;
        const turn={from,to,path,start,speed,bendStart,bendEnd,cruise,
          distance:path.s+path.length+path.finish-path.t};
        // 後続車の通過間隔と合流先の空きを確認。空かなければ元の直進便を残す。
        let clear=true;
        for(const other of from.trips){
          if(other===trip)continue;
          const gap=mod(passage(other,from,path.s,true)-bendStart,period);
          if(gap<2.18)clear=false;
        }
        const p={},q={};
        for(let t=bendEnd-.56;clear&&t<end;t+=.34){
          followTurn(p,turn,t,placeCar);
          visitLane(to,t,v=>{
            if((p.x-v.x)**2+(p.z-v.z)**2<12**2)clear=false;
          },q);
          nearby(p,from,to,lane=>visitLane(lane,t,v=>{
            if((p.x-v.x)**2+(p.z-v.z)**2<8.7**2)clear=false;
          },q));
        }
        if(!clear)continue;
        trip.turn=turn;trip.end=end;
        from.bounds.turned=true;
        count++;
        break;
      }
    }
  }
  for(const lane of lanes)if(lane.bounds.turned){
    lane.bounds.r+=169;lane.bounds.turned=false;
  }
  return count;
}
