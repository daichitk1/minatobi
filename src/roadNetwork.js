// 地理院地図Vectorの道路中心線を接続。距離は m、東が +x、南が +z。
// 建物や道路の読み込み順が変わっても同じ通りを同じ車が走る。
const limit = 2110;
const clip = (v,min,max)=>Math.max(min,Math.min(v,max));
export const randomAt = (x,z)=>{
  const v=Math.sin(x*12.9898+z*78.233)*43758.5453;
  return v-Math.floor(v);
};

export function surfaceRoad(p) {
  // 橋の床面や地下の高さは中心線には含まれない。
  return p.ftCode===2701 && !p.lvOrder && !p.tollSect && p.motorway!==1;
}

// タイルの描画用に含まれる周囲の余白を切り、両タイルが同じ道路を二重に持たないようにする。
export function collectRoad(out,coords,width,rect){
  if(width<4 || coords.length<2)return;
  const left=Math.max(-limit,rect[0]),top=Math.max(-limit,rect[1]);
  const right=Math.min(limit,rect[2]),bottom=Math.min(limit,rect[3]);
  if(left>=right||top>=bottom)return;
  const w=Math.min(width,34);
  for(let i=1;i<coords.length;i++) {
    const [x,z]=coords[i-1],dx=coords[i][0]-x,dz=coords[i][1]-z;
    if((!dx&&(x<left||x>=right))||(!dz&&(z<top||z>=bottom)))continue;
    const a=Math.max(0,dx?((dx>0?left:right)-x)/dx:0,dz?((dz>0?top:bottom)-z)/dz:0);
    const b=Math.min(1,dx?((dx>0?right:left)-x)/dx:1,dz?((dz>0?bottom:top)-z)/dz:1);
    if((b-a)*Math.hypot(dx,dz)<.1)continue;
    out.push([x+dx*a,z+dz*a,x+dx*b,z+dz*b,w]);
  }
}

// 路肩と壁の距離を求めるための索引。長い道路も途中の区画で拾う。
function spatialIndex(edges) {
  const grid=new Map(),step=42;
  const bin=v=>Math.floor(v/step);
  for(const e of edges) {
    const {from:a,to:b}=e;
    for(let i=bin(Math.min(a.x,b.x));i<=bin(Math.max(a.x,b.x));i++)
      for(let j=bin(Math.min(a.z,b.z));j<=bin(Math.max(a.z,b.z));j++){
        const k=i*512+j;
        let bucket=grid.get(k);
        if(!bucket)grid.set(k,bucket=[]);
        bucket.push(e);
      }
  }
  let mark=0;
  return function nearest(x,z,radius,exclude=-1) {
    mark++;
    let best=radius*radius,edge=null,side=0,along=0;
    for(let i=bin(x-radius);i<=bin(x+radius);i++)for(let j=bin(z-radius);j<=bin(z+radius);j++) {
      const bucket=grid.get(i*512+j);
      if(!bucket)continue;
      for(const e of bucket){
        if(e.check===mark || e.route===exclude)continue;
        e.check=mark;
        const u=x-e.from.x,v=z-e.from.z;
        const t=clip(u*e.dx+v*e.dz,0,e.length);
        const d=(u-t*e.dx)**2+(v-t*e.dz)**2;
        if(d>=best)continue;
        best=d;
        edge=e;
        along=t;
        side=u*e.dz-v*e.dx;
      }
    }
    return edge ? {edge,along,side,distance:Math.sqrt(best)} : null;
  };
}

function connect(node){
  const arms=node.arms;
  if(arms.length<2)return;
  const pairs=[];
  for(let i=0;i<arms.length;i++)for(let j=0;j<i;j++) {
    const a=arms[i],b=arms[j];
    const dot=-a.dx*b.dx-a.dz*b.dz;
    const ratio=Math.min(a.w,b.w)/Math.max(a.w,b.w);
    if(dot<(arms.length===2 ? .04 : .57) || ratio<.36 || (a.w<5.5)!==(b.w<5.5))continue;
    pairs.push({a,b,score:dot+.24*ratio});
  }
  for(const {a,b} of pairs.sort((a,b)=>b.score-a.score)){
    if(a.mate || b.mate)continue;
    a.mate=b;b.mate=a;
  }
}

function junction(node){
  const arms=node.arms.filter(e=>e.w>=5.5);
  if(arms.length<3)return;
  const main=arms.slice().sort((a,b)=>(b.w+(b.mate?9:0))-(a.w+(a.mate?9:0)))[0];
  const axis=e=>Math.abs(e.dx*main.dx+e.dz*main.dz)>.73;
  const cross=arms.filter(e=>!axis(e));
  if(!main.mate || !cross.length)return;
  const minor=Math.max(...cross.map(e=>e.w));
  const priority=main.w+minor+(cross.some(e=>e.mate)?20:0);
  const seed=randomAt(node.x,node.z);
  node.junction={x:node.x,z:node.z,dx:main.dx,dz:main.dz,major:main.w,minor,priority,seed,signal:false};
  return node.junction;
}

// 分岐では幅と向きが一番近い組を優先する。密集する交差点の信号を重複させない。
export function roadNetwork(segments) {
  const nodes=new Map(),edges=[],roads=[];
  const vertex=(x,z)=>{
    const id=Math.round(x*2)*16384+Math.round(z*2);
    let n=nodes.get(id);
    if(!n)nodes.set(id,n={x,z,id,arms:[]});
    return n;
  };
  segments.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3]||b[4]-a[4]);
  for(const [x,z,xx,zz,w] of segments) {
    const a=vertex(x,z),b=vertex(xx,zz);
    if(a===b||a.arms.some(e=>e.to===b))continue;
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    if(length<.14)continue;
    const e={from:a,to:b,dx:dx/length,dz:dz/length,length,w};
    const f={from:b,to:a,dx:-e.dx,dz:-e.dz,length,w};
    e.reverse=f;f.reverse=e;
    a.arms.push(e);b.arms.push(f);
    edges.push(e);
  }
  const crossings=[];
  for(const n of nodes.values()){
    connect(n);
    const j=junction(n);
    if(j)crossings.push(j);
  }
  const lights=[];
  for(const j of crossings.sort((a,b)=>b.priority-a.priority||b.seed-a.seed)){
    if(j.priority<28 || (j.major<10&&j.minor<10&&j.seed<.65))continue;
    if(lights.some(p=>(j.x-p.x)**2+(j.z-p.z)**2<76**2))continue;
    j.signal=true;
    lights.push(j);
  }
  function trace(first) {
    let run=[];
    const visited=new Set();
    for(let e=first;e&&e.route==null;e=e.reverse.mate) {
      // 曲がった一本の道が同じ交差点を二度通るときも、通過時間の
      // 調整が効くように、二度目の分岐で別の区間として続ける。
      if(visited.has(e.from)){
        roads.push(makeRoad(run,roads.length));
        run=[];
        visited.clear();
      }
      if(e.from.arms.length>=4)visited.add(e.from);
      e.route=e.reverse.route=roads.length;
      run.push(e);
    }
    if(run.length)roads.push(makeRoad(run,roads.length));
  }
  for(const e of edges) {
    if(!e.mate)trace(e);
    else if(!e.reverse.mate)trace(e.reverse);
  }
  for(const e of edges)if(e.route==null)trace(e);
  return {roads,edges,crossings,lights,nearest:spatialIndex(edges)};
}

// 短い線分が密集するカーブは、点ごとに角を丸めるだけでは内側の
// 車線が折り返してしまう。隣り合う三点の外接円から曲率を求め、
// 車線が収まらない区間だけを少しずつ緩める。端点と直線は動かさない。
function easeBends(path,count,narrow) {
  const radius=narrow>=20?15:narrow>=13?11:narrow>=5.5?7:4.5;
  for(let pass=0;pass<36;pass++){
    let changed=false;
    for(let j=1;j<count;j++){
      const k=(pass%2?count-j:j)*5;
      const ax=path[k]-path[k-5],az=path[k+1]-path[k-4];
      const bx=path[k+5]-path[k],bz=path[k+6]-path[k+1];
      const cross=ax*bz-az*bx;
      const abc=(ax*ax+az*az)*(bx*bx+bz*bz)*((ax+bx)**2+(az+bz)**2);
      const limit=4*radius*radius*cross*cross;
      if(limit<=abc)continue;
      const w=.45*Math.max(.18,1-Math.sqrt(abc/limit));
      path[k]+=(bx-ax)*w;
      path[k+1]+=(bz-az)*w;
      changed=true;
    }
    if(!changed)break;
  }
}

// 角を二次曲線でつなぎ、一定距離ごとにサンプルを持つ。交差点の手前から
// 少しずつハンドルを切り、地図の短い線分ごとに車の向きが跳ねないようにする。
function makeRoad(run,id) {
  const first=run[0],last=run.at(-1),raw=[],marks=[];
  if(first.from.junction)marks.push({s:0,j:first.from.junction});
  let length=0;
  const add=(x,z,w)=>{
    const v=raw.at(-1);
    if(v)length+=Math.hypot(x-v.x,z-v.z);
    raw.push({x,z,w,s:length});
  };
  add(first.from.x,first.from.z,first.w);
  let weighted=0,narrow=Infinity;
  for(let i=0;i<run.length;i++) {
    const a=run[i],b=run[i+1],n=a.to;
    weighted+=a.length*a.w;
    narrow=Math.min(narrow,a.w);
    if(!b){add(n.x,n.z,a.w);break;}
    const dot=a.dx*b.dx+a.dz*b.dz;
    const radius=dot>.998?0:Math.min(a.length*.46,b.length*.46,4.+10.*(1.-dot));
    if(radius>.38){
      const x=n.x-a.dx*radius,z=n.z-a.dz*radius;
      const xx=n.x+b.dx*radius,zz=n.z+b.dz*radius;
      for(let j=0;j<=6;j++){
        const u=j/6,v=1-u;
        add(x*v*v+2*n.x*u*v+xx*u*u,z*v*v+2*n.z*u*v+zz*u*u,a.w*v+b.w*u);
        if(j===3&&n.junction)marks.push({s:length,j:n.junction});
      }
    }else{
      add(n.x,n.z,(a.w+b.w)*.5);
      if(n.junction)marks.push({s:length,j:n.junction});
    }
  }
  if(last.to.junction)marks.push({s:length,j:last.to.junction});
  const count=Math.max(1,Math.ceil(length/2.8)),step=length/count;
  const path=new Float32Array((count+1)*5);
  for(let i=0,j=1;i<=count;i++){
    const s=i*step;
    while(j+1<raw.length&&raw[j].s<s)j++;
    const a=raw[j-1],b=raw[j],t=clip((s-a.s)/Math.max(.001,b.s-a.s),0,1);
    path[i*5]=a.x+(b.x-a.x)*t;
    path[i*5+1]=a.z+(b.z-a.z)*t;
    path[i*5+4]=a.w+(b.w-a.w)*t;
  }
  easeBends(path,count,narrow);
  // 座標を保ち、前後の車軸に相当する区間から接線をとる。
  for(let i=0;i<=count;i++){
    const j=Math.max(0,i-1)*5,k=Math.min(count,i+1)*5;
    const x=path[k]-path[j],z=path[k+1]-path[j+1],scale=1/Math.max(.01,Math.hypot(x,z));
    path[i*5+2]=x*scale;path[i*5+3]=z*scale;
  }
  const seed=randomAt(first.from.x+last.to.x,first.from.z+last.to.z);
  return {id,length,width:weighted/run.reduce((s,e)=>s+e.length,0),narrow,seed,path,step,count,marks,
    loop:first.from===last.to,startDegree:first.from.arms.length,endDegree:last.to.arms.length};
}

export function sampleRoad(road,distance,out={}) {
  const {step,count,path}=road;
  const f=clip(distance/step,0,count),i=Math.min(count-1,Math.floor(f)),t=f-i,k=i*5;
  out.x=path[k]+(path[k+5]-path[k])*t;
  out.z=path[k+1]+(path[k+6]-path[k+1])*t;
  const x=path[k+2]+(path[k+7]-path[k+2])*t,z=path[k+3]+(path[k+8]-path[k+3])*t;
  const r=1/Math.max(.001,Math.sqrt(x*x+z*z));
  out.dx=x*r;out.dz=z*r;
  out.w=path[k+4]+(path[k+9]-path[k+4])*t;
  return out;
}
