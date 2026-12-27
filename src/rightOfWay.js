import { models } from './vehicleGeometry.js';

// traffic.progress の等加速区間を逆にたどり、車体の前端・後端が通る時刻を得る。
// 短い減速では減速と発進が重なるため、その間だけ速度が一定の区間になる。
export function passage(trip,lane,s,leaving) {
  const b=lane.brakeTime;
  let t=trip.start+s/lane.speed;
  for(const {begin,end} of trip.stops){
    if(t<=begin-b)break;
    if(t>=begin+b){t+=end-begin;continue;}
    const dt=t-begin;
    const minSpeed=Math.max(0,1-(end-begin)*.5/b);
    if(minSpeed&&Math.abs(dt)<b*minSpeed*minSpeed){
      t=(begin+end)*.5+dt/minSpeed;
    }else if(dt<0||(!leaving&&dt===0)){
      t=begin+b-2*Math.sqrt(-b*dt);
    }else t=end-b+2*Math.sqrt(b*dt);
  }
  return t;
}

// 地図に交点が記録されない合流や、信号のない交差点にも対応する。
// 車体が各地点を占める時間帯を、発車時刻とそこまでの信号待ちから求める。
function occupied(lane,s){
  const times=[];
  for(const trip of lane.trips){
    // 車線の標本間隔は最大2.8m。車体の両端に半区間の余裕を取り、
    // 減速中や発進直後の滞在時間も含めて交差部の占有を見積もる。
    const reach=.5*models[trip.type].length+1.41;
    const a=passage(trip,lane,s-reach,false),b=passage(trip,lane,s+reach,true);
    times.push(a,b-a);
  }
  return times;
}

// 幹線から順に通過枠を取る。交差する軌跡の組だけを見つけ、同時に重なる便は
// 細い道の出発時刻表から外す。走行中の車を消したり途中で位置補正したりしない。
export function reserveCrossings(lanes,period){
  const order=lanes.slice().sort((a,b)=>b.road.narrow-a.road.narrow||b.road.length-a.road.length);
  const size=order.reduce((s,l)=>s+l.road.count+1,1);
  const xs=new Float32Array(size),zs=new Float32Array(size),along=new Float32Array(size);
  const links=new Int32Array(size),owner=new Uint16Array(size);
  // ±2,110m の範囲を4.5m単位で索引化。隣接する8マスまでを調べる。
  const grid=new Int32Array(1024*1024),slots=new Array(size);
  const neighbors=[-1025,-1024,-1023,-1,0,1,1023,1024,1025];
  let count=0;
  function check(i,j){
    const p=order[owner[i]],q=order[owner[j]];
    const a=slots[i]??=occupied(p,along[i]),b=slots[j]??=occupied(q,along[j]);
    for(let m=0;m<a.length;m+=2){
      const trip=p.trips[m>>1];
      if(trip.omit)continue;
      for(let n=0;n<b.length;n+=2){
        if(q.trips[n>>1].omit)continue;
        const d=b[n]-a[m],t=d-Math.floor(d/period)*period;
        if(t<a[m+1]||period-t<b[n+1]){
          trip.omit=true;
          break;
        }
      }
    }
  }
  for(let id=0;id<order.length;id++){
    const lane=order[id],{road,arc,dir,offset,length}=lane;
    for(let i=0;i<=road.count;i++){
      const s=dir>0?arc[i]:length-arc[i];
      if(s<3||s>length-3)continue;
      const k=i*5,index=++count;
      const x=xs[index]=road.path[k]+dir*offset*road.path[k+3];
      const z=zs[index]=road.path[k+1]-dir*offset*road.path[k+2];
      const key=(Math.floor(x/4.5)+512)*1024+Math.floor(z/4.5)+512;
      along[index]=s;owner[index]=id;
      for(const step of neighbors)for(let j=grid[key+step];j;j=links[j]){
        if(order[owner[j]].road===road)continue;
        if((x-xs[j])**2+(z-zs[j])**2<2.76**2)check(index,j);
      }
      links[index]=grid[key];grid[key]=index;
    }
  }
  for(const lane of lanes)lane.trips=lane.trips.filter(t=>!t.omit);
  // 左折先で続けて別の通りと交差する場合に同じ索引を使う。
  // 1 回の問い合わせで、曲線を細かく分割した同じ車線は一度だけ返す。
  const marks=new Uint32Array(order.length);
  let query=0;
  return function nearby(p,from,to,visit){
    const key=(Math.floor(p.x/4.5)+512)*1024+Math.floor(p.z/4.5)+512;
    query++;
    for(const step of neighbors)for(let j=grid[key+step];j;j=links[j]){
      const id=owner[j],lane=order[id];
      if(marks[id]===query||lane.road===from.road||lane.road===to.road)continue;
      if((p.x-xs[j])**2+(p.z-zs[j])**2>4.3**2)continue;
      marks[id]=query;
      visit(lane);
    }
  };
}
