import { Color, DoubleSide, Float32BufferAttribute, InstancedBufferGeometry, ShaderMaterial } from 'three';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { sampleRoad, randomAt } from './roadNetwork.js';
import { approaches, footway } from './pavement.js';
import { CYCLE, GREEN, curb, phaseOffset } from './traffic.js';
import { CITY_LIGHT, ROAD_SURFACE } from './cityLight.js';
import { HAZE } from './glsl.js';

const outfits=[0xf8f4df,0xe9e7df,0xe3ebf3,0x37383b,0x232f4d,0x343332,0xd6c4ac,0xcb6557,
  0x92b3c8,0x556161,0xdebc62,0x846058,0x577c85,0x776881,0x464a58].map(c=>new Color(c));

// 歩道の通行人。並木の建物側に、路地や壁で途切れない区間を探す。
// 幹線では人通りを増やし、住宅地や夜は通りに静かな時間も設ける。
function sidewalks(groups,road,stops,network,mask,range) {
  const wide=road.narrow>=12;
  if(!wide&&road.seed<.56)return;
  const edge=curb(road),p={};
  for(const side of [-1,1]){
    const offset=side*(edge+(wide?1.71:1.24));
    let start,fronts=0;
    for(let s=6;s<=road.length;s+=3){
      sampleRoad(road,s,p);
      const x=p.x+offset*p.dz,z=p.z-offset*p.dx;
      let clear=s<road.length-6&&Math.max(Math.abs(x),Math.abs(z))<range&&
        !stops.some(c=>Math.abs(c.s-s)<c.half+(c.j.signal?22:4))&&
        !network.occupied(x,z)&&!network.occupied(x+side*p.dz*.51,z-side*p.dx*.51);
      if(clear){
        const other=network.nearest(x,z,14,road.id);
        if(other&&other.distance<other.edge.w*.5+1.3)clear=false;
      }
      if(clear){
        start??=s;
        if(network.occupied(x+side*p.dz*7,z-side*p.dx*7))fronts++;
        if(s-start<54)continue;
      }
      if(start==null)continue;
      const length=s-start-(clear?0:3);
      const seed=randomAt(road.seed+side,start);
      if(length>=18&&(fronts>1||seed>(wide?.53:.89))){
        sampleRoad(road,start+length*.5,p);
        const x=p.x+offset*p.dz,z=p.z-offset*p.dx;
        const h=mask.heightAt(x,z);
        if(Number.isFinite(h)){
          const count=wide&&fronts>1?2+Math.floor(3*seed):1+Math.floor(1.35*seed);
          groups.push({road,x,z,y:SEA_Y+h-drop(x,z),start,length,offset,
            seed,count,speed:1.12+.41*randomAt(seed,21),dir:randomAt(seed,22)<.5?1:-1});
        }
      }
      start=undefined;fronts=0;
    }
  }
}
function walkSidewalk(g,time,night,visit,p){
  for(let i=0;i<g.count;i++){
    const u=randomAt(g.seed,i+61);
    if(u>1-.63*night)continue;
    const t=time+CYCLE*(g.seed+(i+.6*u)/g.count);
    const d=(t-CYCLE*Math.floor(t/CYCLE))*g.speed;
    if(d>g.length)continue;
    sampleRoad(g.road,g.start+(g.dir>0?d:g.length-d),p);
    const shift=g.offset+.34*(u-.5);
    p.x+=shift*p.dz;p.z-=shift*p.dx;
    p.dx*=g.dir;p.dz*=g.dir;
    p.fade=Math.min(1,d/3,(g.length-d)/3);
    p.seed=u;p.braking=false;
    visit(p,g.y,outfits[Math.floor(randomAt(u,9)*outfits.length)],Math.sin(d*4.65+u*23.2));
  }
}

// 斜交する道路では横断歩道の端が隣の車道に掛かることがある。
// 交差方向の走行帯から離れた白線の内側と、次の路地までの歩道を探す。
function crossingSpace(net,r,at,dir,base,reach) {
  const {x,z}=base,dx=dir*base.dx,dz=dir*base.dz;
  function blocked(x,z){
    const near=net.nearest(x,z,14,r.id);
    if(!near)return false;
    return near.distance<curb(net.roads[near.edge.route])+.15;
  }
  let inner=-1.26;
  for(;inner<1.46;inner+=.45){
    let open=true;
    for(let i=-5;i<=5;i++){
      const b=reach*i/5;
      if(blocked(x+inner*dx+b*dz,z+inner*dz-b*dx)){
        open=false;
        break;
      }
    }
    if(open)break;
  }
  if(inner>1.46)return;
  let length=Math.min(22,dir>0?r.length-at-1:at-1);
  const p={};
  for(let d=3;d<=length;d+=2.5){
    sampleRoad(r,at+dir*d,p);
    if(blocked(p.x+p.dz*reach,p.z-p.dx*reach)||blocked(p.x-p.dz*reach,p.z+p.dx*reach)){
      length=d-1.5;
      break;
    }
  }
  if(length>=4)return {inner,length};
}

// 横断歩道の両端から、各人の歩幅と待ち時間に合わせて歩く。行列と同じく
// 任意の時刻で評価できる。横断が終わるまでは直交する車に青信号を出さない。
export function pedestrianRoutes(network,mask,compact){
  const groups=[];
  const point={};
  const range=compact?1230:1790;
  for(const r of network.roads){
    if(r.length<50||r.narrow<7)continue;
    const stops=approaches(r);
    sidewalks(groups,r,stops,network,mask,range);
    for(const {s,j,half,main} of stops){
      if(!j.signal)continue;
      for(const dir of [-1,1]){
        const at=s+dir*(half+2.31);
        if(at<8||at>r.length-8)continue;
        sampleRoad(r,at,point);
        const {x,z,w}=point;
        if(Math.max(Math.abs(x),Math.abs(z))>range)continue;
        const dx=point.dx*dir,dz=point.dz*dir;
        const edge=curb(r);
        const room=footway(r,w)-edge;
        const reach=edge+Math.min(room*.63,1.33);
        if(network.occupied(x+reach*dz,z-reach*dx)&&network.occupied(x-reach*dz,z+reach*dx))continue;
        const altitude=mask.heightAt(x,z);
        if(!Number.isFinite(altitude))continue;
        const seed=randomAt(x,z),crowd=w>18?5:w>12?3:2;
        const ppl=Math.floor(.88+seed*crowd*1.71);
        if(!ppl)continue;
        const space=crossingSpace(network,r,at,dir,point,reach+Math.min(.88,room*.53));
        if(!space)continue;
        const passengers=[];
        for(let i=0;i<Math.min(ppl,Math.ceil((1.54-space.inner)*3));i++){
          const u=randomAt(seed*10,i*7+11);
          const lane=i%2?1:-1;
          const row=Math.floor(i/4);
          const halfWidth=reach+Math.min(.88,(u+row*.65)*room*.22);
          const speed=1.15+.52*randomAt(u,7);
          const cross=2*halfWidth/speed;
          const start=.49+Math.min(GREEN-cross-2.3,i*.63+u*1.3);
          const wait=Math.min(13,randomAt(u,8)*20);
          const limit=Math.min(space.length,(CYCLE-cross-wait-3)*speed*.5);
          if(limit<4)continue;
          const paint=outfits[Math.floor(randomAt(u,9)*outfits.length)];
          const shift=lane*(.32+(i%4>=2?.72:0)+u*.18);
          const stripe=space.inner+(1.26+shift)*Math.max(0,1.26-space.inner)/2.52;
          passengers.push({u,lane,halfWidth,speed,start,wait,cross,limit,paint,stripe});
        }
        if(passengers.length)groups.push({x,z,y:SEA_Y+altitude-drop(x,z),dx,dz,passengers,
          track:r,at,dir,offset:phaseOffset(j,!main)});
      }
    }
  }
  return groups;
}

export function visitPedestrians(group,time,night,visit,p={}) {
  if(group.road)return walkSidewalk(group,time,night,visit,p);
  const {track,at,dir,offset}=group;
  for(const person of group.passengers){
    const {u,lane,halfWidth,speed,start,wait,cross,limit,paint,stripe}=person;
    if(u>1.-.49*night)continue;
    const t0=time+offset-start;
    const t=t0-CYCLE*Math.floor((t0+wait+limit/speed)/CYCLE);
    if(t>cross+limit/speed)continue;
    const before=Math.max(0,-t-wait)*speed,after=Math.max(0,t-cross)*speed;
    const waiting=t>=-wait&&t<0;
    const walk=before>0?-before:Math.min(t*speed,2*halfWidth)+after;
    // 渡る前後は交差点の接線を延長せず、曲がりくねる歩道に沿って進む。
    const b=lane*(Math.min(Math.max(t,0),cross)*speed-halfWidth);
    sampleRoad(track,at+dir*(before+after),p);
    const dx=dir*p.dx,dz=dir*p.dz;
    p.x+=stripe*dx+b*dz;p.z+=stripe*dz-b*dx;
    // 角では方向転換。停止中は脚の振りを止める。
    const angle=Math.min(1,Math.max(before,after)*1.15)*Math.PI*.5;
    const f=Math.sign(after-before)*Math.sin(angle),r=lane*Math.cos(angle);
    p.dx=f*dx+r*dz;p.dz=f*dz-r*dx;
    p.fade=Math.min(1,(limit-Math.max(before,after))/3);
    p.seed=u;p.braking=false;
    const swing=waiting?0:Math.sin(walk*4.65+u*23.2);
    visit(p,group.y,paint,swing);
  }
}

// 進行方向は +X。靴、腕、髪や手荷物も同じ形状でまとめ、足の角度だけを
// 歩いた距離から変える。雨の時には傘の頂点も使用する。
export function pedestrianModel(){
  const g=new InstancedBufferGeometry();
  const positions=[],normals=[],bits=[],index=[];
  function belt(a,b,kind,part=0,n=6){
    const k=positions.length/3;
    for(let i=0;i<n;i++){
      const t=2*Math.PI*i/n,c=Math.cos(t),s=Math.sin(t);
      for(const [x,y,z,dx,dz] of [a,b]){
        positions.push(x+dx*c,y,z+dz*s);
        normals.push(c,Math.min(1.55,(a[3]-b[3])/Math.max(.02,b[1]-a[1])),s);
        bits.push(kind,part);
      }
      const j=k+i*2,u=k+(i+1)%n*2;
      index.push(j,j+1,u,u,j+1,u+1);
    }
  }
  // 上着・頭・髪
  belt([0,.75,0,.139,.193],[.01,1.33,0,.164,.222],1);
  belt([.01,1.33,0,.164,.222],[.012,1.445,0,.081,.083],1);
  belt([.02,1.422,0,.089,.088],[.028,1.616,0,.127,.124],2);
  belt([.008,1.581,0,.14,.137],[.01,1.68,0,.123,.114],3);
  belt([.01,1.68,0,.123,.114],[.01,1.73,0,.006,.003],3);
  for(const side of [-1,1]){
    belt([0,.081,.103*side,.063,.071],[0,.86,.093*side,.11,.084],4,side,4);
    belt([.045,.024,.103*side,.147,.08],[.037,.116,.103*side,.118,.076],3,side,4);
    belt([.035,.769,.221*side,.049,.055],[0,1.33,.201*side,.103,.083],1,side*2,4);
  }
  belt([-.031,.565,.258,.166,.082],[-.03,.819,.258,.16,.06],5,2,4);
  belt([.139,.85,.184,.02,.016],[.139,1.95,.184,.019,.017],6,0,4);
  belt([.092,1.898,.074,.617,.61],[.092,2.148,.074,.006,.004],7,0,10);
  g.setAttribute('position',new Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new Float32BufferAttribute(normals,3));
  g.setAttribute('aJoint',new Float32BufferAttribute(bits,2));
  g.setIndex(index);
  return g;
}

export function pedestrianMaterial(uniforms){
  return new ShaderMaterial({side:DoubleSide,uniforms,
    vertexShader:/* glsl */`
      attribute vec4 iPose,iData,iState;
      attribute vec2 aJoint;
      uniform float uRain;
      varying vec3 vP,vN,vColor;
      varying float vFade;
      ${ROAD_SURFACE}
      void main(){
        vec3 q=position;
        float part=aJoint.x,joint=aJoint.y,seed=iState.z;
        if((part>5.5&&uRain<.2)||(part==5.&&seed>.42)){
          gl_Position=vec4(2.,2.,2.,1.);return;
        }
        float swing=iState.w;
        if(joint!=0.){
          bool leg=abs(joint)<1.5;
          float h=leg?.858:1.32;
          float a=sign(joint)*swing*(leg?.366:-.329);
          q.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*(q.xy-vec2(0.,h))+vec2(0.,h);
        }
        q.y*=.92+.151*seed;
        q.y+=.018*swing*swing;
        mat2 orient=mat2(iPose.zw,vec2(-iPose.w,iPose.z));
        vec2 p=iPose.xy+orient*q.xz;
        vP=vec3(p.x,roadHeight(iPose.xy,iState.x)+q.y+.138,p.y);
        vec2 N=orient*normal.xz;
        vN=vec3(N.x,normal.y,N.y);
        vColor=iData.rgb;
        if(part==2.)vColor=vec3(.59,.32,.18);
        if(part==3.||part==6.)vColor=vec3(.036,.025,.021);
        if(part==4.)vColor=mix(vec3(.024,.027,.035),vec3(.085,.113,.167),fract(seed*78.));
        if(part==5.)vColor=vec3(.172,.116,.068);
        if(part==7.)vColor=mix(vColor,vec3(.67,.713,.745),.47);
        vFade=iData.w;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader:/* glsl */`
      varying vec3 vP,vN,vColor;
      varying float vFade;
      uniform float uNight;
      uniform vec3 uCam,uSunW,uSunCol,uAmb;
      ${CITY_LIGHT}
      ${HAZE}
      void main(){
        if(vFade<1.&&vFade<fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.067,.0058)))))discard;
        vec3 n=normalize(vN);
        float light=citySun(vP,vec3(0.,1.,0.))*max(dot(n,uSunW),0.);
        vec3 lit=vColor*((uAmb*.74+uSunCol*light)*.31831+vec3(.139,.134,.136)*uInvE);
        gl_FragColor=vec4(harborHaze(lit,length(uCam-vP)),1.);
      }`,
  });
}
