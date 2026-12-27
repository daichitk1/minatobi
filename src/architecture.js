// PLATEAU が外形だけを収録する棟の補景。壁面の一番長い上辺を基準に
// コーナーと棟の向きを求める。道路に対して斜めの建物にも同じ処理を使える。
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { worldToECEF } from './geo.js';
import { roofWings } from './wings.js';

export const OFFICE=0, HOME=1, HOTEL=2, SHOP=3, HOUSE=4, LIGHTUP=5, TOWER=6, FACTORY=7;
export const FIXTURE=-2, BALCONY=-3, PARAPET=-4;
export const CONDENSER=-5, TRIM=-6, SKYLIGHT=-7;

export function recordedUse(usage, name) {
  if (/ホテル|旅館|宿泊|病院/.test(name || '') || /宿泊/.test(usage)) return HOTEL;
  if (/共同住宅|集合住宅|寄宿舎|長屋|マンション|団地/.test(usage) || /マンション|アパート|団地/.test(name)) return HOME;
  if (/工場|倉庫|車庫|処理施設|農林|運輸|発電/.test(usage)) return FACTORY;
  if (/住宅/.test(usage)) return HOUSE;
  if (/物販|百貨店|店舗|商業|遊興|販売|飲食/.test(usage)) return SHOP;
  if (/事務|官公|業務|文教|教育|学校/.test(usage)) return OFFICE;
  return null;
}

export function buildingInfo() {
  return {lo:Infinity,hi:-Infinity,x:0,z:0,n:0,edge:0,dx:1,dz:0,
    minU:Infinity,maxU:-Infinity,minV:Infinity,maxV:-Infinity,
    topArea:0,textured:false};
}

// 平らな最上面の面積を測る。複雑な屋根を四角い追加モデルで塞がないために使う。
export function measureFootprints(parts, info) {
  for (const {mesh, wp, b} of parts) {
    const index = mesh.geometry.index?.array;
    const count = index ? index.length : wp.length/3;
    for (let i=0;i<count;i+=3) {
      const a = index ? index[i] : i;
      const q = info.get(b ? Math.round(b.getX(a)) : 0);
      const j=a*3, k=index ? index[i+1]*3 : j+3, l=index ? index[i+2]*3 : j+6;
      // 低層階の外壁の下辺。写真付きの棟でも通りに面した区間だけ看板を付けられる。
      if(q.h>4.5&&q.h<115&&q.x*q.x+q.z*q.z<2000**2){
        const base=q.lo+2.55;
        const u=wp[j+1]<base,v=wp[k+1]<base,w=wp[l+1]<base;
        if(u+v+w===2){
          const s=u?j:k,e=w?l:k,t=!u?j:!v?k:l;
          if(Math.abs(wp[s+1]-wp[e+1])<.87&&wp[t+1]-wp[s+1]>2.21&&
            (wp[e]-wp[s])**2+(wp[e+2]-wp[s+2])**2>4.14**2){
            (q.walls??=[]).push(wp[s],wp[s+2],wp[e],wp[e+2]);
          }
        }
      }
      if (q.textured) continue;
      const high=q.hi-.32;
      const aj=wp[j+1]>high, ak=wp[k+1]>high, al=wp[l+1]>high;
      if (aj && ak && al) {
        const twice=Math.abs((wp[k]-wp[j])*(wp[l+2]-wp[j+2])-(wp[k+2]-wp[j+2])*(wp[l]-wp[j]));
        q.topArea+=twice*.5;
        // L字形や中庭のある屋上は外接矩形を使わず、三角形の内接円に載せる。
        if(q.h>=9 && twice>16){
          const a=Math.hypot(wp[k]-wp[l],wp[k+2]-wp[l+2]);
          const b=Math.hypot(wp[l]-wp[j],wp[l+2]-wp[j+2]);
          const c=Math.hypot(wp[j]-wp[k],wp[j+2]-wp[k+2]);
          const sum=a+b+c, radius=twice/sum;
          if(radius>(q.safe?.radius||1.45))q.safe={radius,
            x:(a*wp[j]+b*wp[k]+c*wp[l])/sum,
            z:(a*wp[j+2]+b*wp[k+2]+c*wp[l+2])/sum};
        }
      } else if (aj+ak+al===2) {
        const start=aj?j:k, end=al?l:k;
        const x=wp[end]-wp[start], z=wp[end+2]-wp[start+2], span=x*x+z*z;
        // 外壁の上端を記録する。切り欠きや中庭を横切る架空の壁を作らず、
        // 屋根を分割した三角形の対角線も縁として扱わない。
        const bottom=!aj?j:!ak?k:l;
        if(q.h>2.7 && q.h<=300 && q.x*q.x+q.z*q.z<2050*2050 &&
           span>.81 && wp[bottom+1]<q.hi-1.5 && Math.abs(wp[start+1]-wp[end+1])<.24){
          (q.rim??=[]).push(wp[start],wp[start+1],wp[start+2],wp[end],wp[end+1],wp[end+2]);
        }
        if(span>q.edge) {
          const inv=(x<0?-1:1)/Math.sqrt(span);
          q.edge=span; q.dx=x*inv; q.dz=z*inv;
        }
      }
    }
  }
  // 同一の棟が複数のメッシュに分かれる場合も、最後に決めた向きで測る。
  for (const {wp,b} of parts) {
    for (let j=0;j<wp.length;j+=3) {
      const q = info.get(b ? Math.round(b.getX(j/3)) : 0);
      if(q.textured) continue;
      const x=wp[j],z=wp[j+2];
      const u=x*q.dx+z*q.dz, v=z*q.dx-x*q.dz;
      q.minU=Math.min(u,q.minU); q.maxU=Math.max(u,q.maxU);
      q.minV=Math.min(v,q.minV); q.maxV=Math.max(v,q.maxV);
    }
  }
  for (const q of info.values()) {
    if(q.textured) continue;
    const midU=(q.minU+q.maxU)*.5, midV=(q.minV+q.maxV)*.5;
    q.x=midU*q.dx-midV*q.dz;
    q.z=midU*q.dz+midV*q.dx;
    q.w=(q.maxU-q.minU)*.5;
    q.d=(q.maxV-q.minV)*.5;
    if(q.w<q.d) {
      [q.w,q.d]=[q.d,q.w];
      [q.dx,q.dz]=[-q.dz,q.dx];
    }
  }
}

const fixed=x=>Math.min(32767,Math.max(-32767,Math.round(32*x)));
// 3.125cm 刻みで棟の中心からの距離と外寸を記録。写真付きメッシュでは不要。
export function putFoot(a,i,q,x,z) {
  if(q.textured) return;
  x-=q.x; z-=q.z;
  a[i]=fixed(x*q.dx+z*q.dz);
  a[i+1]=fixed(z*q.dx-x*q.dz);
  a[i+2]=fixed(q.w);
  a[i+3]=fixed(q.d);
}

export function seedFor(q) {
  if (q.key) {
    let h=2166136261;
    for (let i=0;i<q.key.length;i++) h=Math.imul(h^q.key.charCodeAt(i),16777619);
    return (h>>>0)/4294967296;
  }
  const hash=Math.sin(Math.round(q.x)*12.9898+Math.round(q.z)*78.233)*43758.5453;
  return hash-Math.floor(hash);
}

// 室外機の架台、配管ラック、階段室や採光モニター。数値は m、w,d は設置面の半幅。
// 非矩形の棟は屋根の三角形の内接円に収まる長方形を使う。
function furnishRoof(q,full,near,box) {
  const seed=q.seed,flip=seed<.5?1:-1,back=(seed*13.7)%1<.5?1:-1;
  let w=q.w,d=q.d,u=0,v=0;
  if(!full){
    const {x,z,radius}=q.safe;
    u=(x-q.x)*q.dx+(z-q.z)*q.dz;
    v=(z-q.z)*q.dx-(x-q.x)*q.dz;
    w=radius*.77;
    d=radius*.61;
  }
  const put=(x,z,a,b,h,ty=FIXTURE,y=-.24)=>box(u+flip*x,v+back*z,a,b,h,ty,y);
  const variant=seed*29.71%1;
  const tall=q.h>36;
  const plant=q.type===FACTORY;
  if(!near || w<4.6 || d<3.1){
    const unit=!tall && variant<.52;
    const a=Math.min(unit?1.17:4.7,w*.49), b=Math.min(unit?1.29:3.35,d*.49);
    put(w*.24,-d*variant*.36,a,b,unit?1.3:Math.min(4.35,1.4+.37*d),unit?CONDENSER:FIXTURE);
    return;
  }
  // 倉庫や工場には長手方向に並ぶ採光窓と換気口を設ける。
  if(plant && w>=12 && d>=7){
    const n=Math.min(5,Math.max(1,Math.floor(d/10)));
    const half=Math.min(13.,w*.30), spacing=1.46*d/n;
    for(let i=0;i<n;i++){
      const z=-d*.82+(i+.5)*spacing;
      for(const x of [-w*.46,w*.46]) {
        put(x,z,half,1.16,.47);
        put(x,z,half-.14,.98,1.13,SKYLIGHT,.42);
      }
    }
    const count=Math.min(8,Math.floor(w/6));
    for(let j=0;j<count;j++)put(((j+.5)/count-.5)*1.58*w,.78*d,1.47,1.09,1.76,CONDENSER);
    return;
  }
  const home=q.type===HOME;
  const core=tall || variant>.31;
  if(core){
    const a=Math.min(tall?9:4.35,w*(home ? .22 : .34));
    const b=Math.min(tall?5.8:3.6,d*(home ? .4 : .44));
    const x=w*(home ? .58 : .39), z=d*(variant-.5)*.77;
    const h=(tall?4.1:2.48)+variant*1.37;
    put(x,z,a,b,h);
    if(a>2.4 && b>1.9){
      put(x,z,a+.18,b+.18,h+.23,TRIM,h-.07);
      if(tall||variant>.66)put(x-.24*a,z+.2*b,a*.51,b*.48,h+1.37,CONDENSER,h+.18);
    }
  }
  const count=Math.min(tall?6:4,Math.max(1,Math.floor(w/2.85)));
  const first=-w*.8+1.05;
  const z=d*(core ? .48 : variant-.21);
  const rows=d>7 && !home && (variant<.65||tall)?2:1;
  for(let line=0;line<rows;line++) {
    const offset=z-line*d*.91;
    const mid=first+1.24*(count-1);
    if(count>1)put(mid,offset,1.24*count,1.35,.34,TRIM);
    for(let i=0;i<count;i++)put(first+2.48*i,offset,.9,1.07,1.45+variant*.7,CONDENSER,count>1?.3:-.24);
    if(count>1 && d>=5)put(mid,offset-1.33,1.25*count,.19,.67,TRIM);
  }
  if(!core && w>6.2)put(.45*w,.18*d,Math.min(4.,.31*w),Math.min(2.2,d*.41),1.93,CONDENSER);
}

// 実際の壁の上辺ごとに庇・縦ルーバー・戸境の仕切りを張り出す。中庭や切り欠きも横断しない。
function frontDetails(q,box) {
  const rim=q.rim;
  const factory=q.type===FACTORY, home=q.type===HOME;
  const bays=(q.seed*6.874)%1;
  const fh=factory?6.5:home?3.05:q.type===HOTEL?3.3:q.type===SHOP?4.4:4.02;
  const floor=q.h/(q.floors||Math.max(1,Math.round(q.h/fh)));
  let worked=false;
  for(let j=0;j<rim.length;j+=6){
    const x=rim[j]-q.x,z=rim[j+2]-q.z;
    const dx=rim[j+3]-rim[j],dz=rim[j+5]-rim[j+2];
    const len=Math.hypot(dx,dz);
    if(len<11.2 || (home && len<16))continue;
    const a=(dx*q.dx+dz*q.dz)/len, b=(dz*q.dx-dx*q.dz)/len;
    const u=x*q.dx+z*q.dz,v=z*q.dx-x*q.dz;
    const beam=(along,half,depth,base,top)=>{
      box(u+a*along,v+b*along,half,depth,top-q.h,TRIM,base-q.h,a,b);
      worked=true;
    };
    if(!home && (factory||q.type===SHOP||bays>.45)) {
      const y=Math.min(5.2,floor);
      beam(len*.5,len*(factory ? .39 : .47),factory?1.6:1.07,y-.42,y);
    }
    if(!home && (bays<.36||factory||q.h>40))beam(len*.5,len*.50,.53,q.h-.74,q.h-.28);
    if(factory || (home && Math.abs(a)>.92 && bays<.74) || (!home && bays>.46)) {
      const n=Math.min(14,Math.max(2,Math.round(len/(factory?10.8:home?7.4:6.6))));
      const inset=home ? .71 : .47;
      const start=home?floor:Math.min(floor,5.2);
      for(let k=0;k<=n;k++) {
        const t=inset+(len-2*inset)*k/n;
        beam(t,home ? .15 : .27,home?1.19:.46,start-.23,q.h+.13);
      }
    }
  }
  return worked;
}

// 立体の補景はタイルごとに一つのメッシュ。元の壁、実測の傾斜屋根、写真のある棟は変形しない。
export function roofDetails(scene, info, material, maxDistance) {
  const positions=[],bounds=[],description=[],indices=[];
  let pitched=0,joined=0,equipment=0,balconies=0,parapets=0,frontages=0;
  for (const q of info.values()) {
    if(q.textured || !q.edge || q.h<2.7 || q.d<1.5 || q.h>300) continue;
    const distSq=q.x*q.x+q.z*q.z;
    if(distSq>maxDistance*maxDistance) continue;
    const area=q.w*q.d*4;
    const coverage=q.topArea/area;
    const full=coverage>=.93 && coverage<=1.05;
    const seed=q.seed;
    const small=q.type===HOUSE && q.w<12.5 && q.d<8 && q.h<11.5 && seed<.88;
    const wings=small && !full && coverage>.42 && coverage<.93 ? roofWings(q) : [];
    if(!full&&!q.safe&&!wings.length)continue;
    const point=(u,y,v,ty,a=u,b=v,w=q.w,d=q.d)=>{
      positions.push(q.x+u*q.dx-v*q.dz,q.hi+y,q.z+u*q.dz+v*q.dx);
      bounds.push(fixed(a),fixed(b),fixed(w),fixed(d));
      description.push(seed,q.lo,q.h,ty);
    };
    const box=(u,v,w,d,h,ty,bottom,a=1,b=0)=>{
      const i=positions.length/3;
      const corner=(x,y,z)=>point(u+a*x-b*z,y,v+b*x+a*z,ty,x,z,w,d);
      for(const y of [bottom,h]){
        corner(-w,y,-d);corner(w,y,-d);
        corner(w,y,d);corner(-w,y,d);
      }
      indices.push(i+4,i+6,i+5,i+4,i+7,i+6);
      if(bottom<-.35)indices.push(i,i+1,i+2,i,i+2,i+3);
      for(let k=0;k<4;k++) {
        const start=i+k,end=i+(k+1)%4;
        indices.push(start,start+4,end,end,start+4,end+4);
      }
    };
    if(q.rim && q.rim.length<=216 && coverage>.60 && coverage<1.05 && distSq<1650*1650 &&
       q.h>=11.8 && q.d>4. && area>174 && area<52000 && (q.type<=SHOP||q.type===FACTORY) &&
       frontDetails(q,box))frontages++;
    // 陸屋根に沿った立ち上がりと笠木。屋上の輪郭が確認できる近景のビルだけを対象にする。
    if(q.h>11 && q.rim && q.rim.length>=18 && q.rim.length<=480 && coverage>.55 && coverage<1.05 &&
       q.d>3.35 && area<52000 && q.type!==HOUSE && q.type!==TOWER && q.type!==LIGHTUP &&
       distSq<1750*1750 && (q.h>28||seed<.72)) {
      const height=(q.h>32 ? .72 : .39)+.37*((seed*11.73)%1);
      const rim=q.rim;
      for(let j=0;j<rim.length;j+=6){
        const i=positions.length/3, dx=rim[j+3]-rim[j],dz=rim[j+5]-rim[j+2];
        const k=.14/Math.hypot(dx,dz);
        for(const a of [j,j+3]){
          for(const side of [-1,1])for(const y of [-.18,height]){
            positions.push(rim[a]+dz*k*side,rim[a+1]+y,rim[a+2]-dx*k*side);
            bounds.push(fixed(height-y),0,0,0);
            description.push(seed,q.lo,q.h,PARAPET);
          }
        }
        indices.push(i,i+4,i+1, i+4,i+5,i+1, i+1,i+5,i+3, i+5,i+7,i+3,
          i+3,i+7,i+2, i+7,i+6,i+2);
      }
      parapets++;
    }
    // 共同住宅の長辺に、張り出した床と立ち上がりのある手すりを付ける。
    // 実際に四角い外形を持つ棟に限り、窓の階高と合わせて配置する。
    if(q.type===HOME && coverage>.984 && coverage<1.01 && q.h>=9 && q.d>3.6 &&
       q.w>6.5 && q.w<58 && distSq<1750*1750 && seed<.91) {
      const floors=q.floors||Math.max(1,Math.round(q.h/3.05));
      const fh=q.h/floors;
      const reach=.76+.46*((seed*17)%1);
      const w=q.w-Math.min(q.w*.13,.35+seed*1.52);
      const ledge=(level,dir,cap)=>{
        const i=positions.length/3,y=level*fh-q.h;
        const outside=dir*(q.d+reach),inside=dir*(q.d-.16);
        for (const u of [-w,w]){
          point(u,y-.18,inside,BALCONY,u,-.18,reach,0);
          point(u,y-.18,outside,BALCONY,u,-.18,reach,1);
          point(u,y,outside,BALCONY,u,0,reach,1);
          point(u,y,inside,BALCONY,u,0,reach,0);
        }
        indices.push(i,i+4,i+1, i+1,i+4,i+5, i+1,i+5,i+2, i+2,i+5,i+6,
          i+2,i+6,i+3, i+3,i+6,i+7, i,i+1,i+2, i,i+2,i+3, i+4,i+5,i+6, i+4,i+6,i+7);
        if(!cap){
          point(-w,y+1.04,outside,BALCONY,-w,1.04,reach,1);
          point(w,y+1.04,outside,BALCONY,w,1.04,reach,1);
          point(-w,y+1.04,inside,BALCONY,-w,1.04,reach,0);
          point(w,y+1.04,inside,BALCONY,w,1.04,reach,0);
          indices.push(i+2,i+6,i+8,i+8,i+6,i+9, i+3,i+2,i+8,i+8,i+10,i+3, i+7,i+6,i+9,i+9,i+11,i+7);
        }
      };
      if(floors>=3 && floors<=54 && fh>2.4 && fh<4.75) {
        const main=q.dx<0 ? -1:1; // v軸を南寄りに選ぶ。
        for(let f=1;f<=floors;f++){
          ledge(f,main,f===floors);
          if(q.d>=8 && seed>.46)ledge(f,-main,f===floors);
        }
        balconies++;
      }
    }
    if(small && (full||wings.length)) {
      // 寄棟と切妻。3D タイルの上面を軒高とし、軒の張り出しは十数cmに抑える。
      const parts=full?[[0,0,q.w+.16,q.d+.16]]:wings;
      const span=Math.max(...parts.map(([, ,w,d])=>Math.min(w,d)));
      const slope=Math.min(2.11/span,q.h*.27/span,.28+.25*((seed*13)%1));
      for(const [u,v,a,b] of parts){
        const i=positions.length/3,w=Math.max(a,b),d=Math.min(a,b);
        const rise=.035+d*slope;
        const ridge=full?(seed<.4?w:Math.max(0,w-d*(.76+.2*seed))):w-d;
        const vertex=(x,y,z)=>a>=b?point(u+x,y,v+z,HOUSE):point(u-z,y,v+x,HOUSE);
        vertex(-w,.035,-d); vertex(w,.035,-d);
        vertex(w,.035,d); vertex(-w,.035,d);
        vertex(-ridge,rise,0); vertex(ridge,rise,0);
        indices.push(i,i+4,i+1, i+1,i+4,i+5, i+2,i+5,i+3, i+3,i+5,i+4,
          i+3,i+4,i, i+1,i+5,i+2);
      }
      pitched++;
      if(!full)joined++;
    } else if (q.h>8.5 && q.d>3.35 && q.w>4.8 && area<52000 &&
               (seed<.8||q.h>31||area>500) && q.type<=FACTORY && q.type!==TOWER && q.type!==LIGHTUP) {
      furnishRoof(q,full,distSq<1520*1520 || q.h>40 || area>1100,box);
      equipment++;
    }
  }
  if(!indices.length) return null;
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(new Float32Array(positions),3));
  geometry.setAttribute('aFoot',new BufferAttribute(new Int16Array(bounds),4));
  geometry.setAttribute('aB',new BufferAttribute(new Float32Array(description),4));
  geometry.setIndex(indices);
  // 同じ稜線を共有し、フラグメント側で面ごとに法線を求める。
  const mesh=new Mesh(geometry,material());
  mesh.name='屋根補景';
  mesh.userData={pitched,joined,equipment,balconies,parapets,frontages};
  mesh.matrixAutoUpdate=false;
  mesh.matrix.copy(scene.matrixWorld).invert().multiply(worldToECEF);
  scene.add(mesh);
  return mesh;
}
