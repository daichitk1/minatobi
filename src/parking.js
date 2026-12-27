import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { sampleRoad, randomAt } from './roadNetwork.js';
import { approaches, footway } from './pavement.js';
import { boxes } from './streetObjects.js';

const space=2.68,depth=10.6;
// 小さな平面駐車場。建物のある街区の空き地だけに置く。歩道の幅と
// 入出庫用の通路を確保し、交差点の角、線路、水際、斜面や樹林を避ける。
export function findLots(network,mask,open,compact){
  const sites=[],p={};
  for(const road of network.roads){
    if(road.narrow<5.5||road.length<42)continue;
    const stops=approaches(road);
    for(let s=14+road.seed*13;s<road.length-14;s+=13.3){
      if(stops.some(c=>Math.abs(c.s-s)<c.half+14.3))continue;
      sampleRoad(road,s,p);
      if(Math.max(Math.abs(p.x),Math.abs(p.z))>(compact?730:1230))continue;
      for(const sign of [-1,1]){
        const seed=randomAt(road.seed*7.6,sign*s);
        if(seed<(road.width>16?.09:.23))continue;
        const n=3+Math.floor(randomAt(seed,7)*3.3);
        const reach=footway(road,p.w)+depth*.5+1.23;
        const nx=p.dz*sign,nz=-p.dx*sign;
        const x=p.x-nx*reach,z=p.z-nz*reach;
        const h=mask.heightAt(x,z);
        if(!Number.isFinite(h))continue;
        const across=(u,v)=>[x+u*nz+v*nx,z-u*nx+v*nz];
        // 空中写真が不鮮明でも、周囲に建物のない農地や緑地には並べない。
        if(![-1,0,1].some(i=>network.occupied(...across(i*11,-12))||
          network.occupied(...across(i*14,0))||network.occupied(...across(i*12,-20))))continue;
        let clear=true;
        const half=n*space*.5+.42;
        for(let i=-n;i<=n&&clear;i++){
          for(const v of [-5.4,-3.35,-1.3,.75,2.8,5.22]){
            const [a,b]=across(i*half/n,v);
            if(network.occupied(a,b)){clear=false;break;}
            if(i%2===0||Math.abs(i)===n){
              const near=network.nearest(a,b,19,road.id);
              if((near&&near.distance<near.edge.w*.5+1.14)||!(Math.abs(mask.heightAt(a,b)-h)<.85)){
                clear=false;break;
              }
              if(v<3&&!open(a,b)){clear=false;break;}
            }
          }
        }
        if(clear)sites.push({x,z,y:SEA_Y+h-drop(x,z),nx,nz,n,seed});
      }
    }
  }
  const lots=[];
  for(const site of sites.sort((a,b)=>a.x*a.x+a.z*a.z-b.x*b.x-b.z*b.z)){
    if(lots.some(q=>(q.x-site.x)**2+(q.z-site.z)**2<23**2))continue;
    lots.push(site);
    if(lots.length>=(compact?108:320))break;
  }
  return lots;
}

export function fitLots(objects,sites,parked){
  const cells=new Map();
  for(const {x,z,y,nx,nz,n,seed} of sites){
    const k=Math.floor(x/530)*100+Math.floor(z/530);
    let list=cells.get(k);
    if(!list)cells.set(k,list=[]);
    const part=boxes(list,x,y,z,nx,nz,true);
    part(0,.024,0,n*space,.104,depth,seed>.64?0x777572:0x686969,{bays:n});
    const edge=-n*space*.5+.46;
    part(edge,1.8,4.65,.137,3.69,.137,0x56595f);
    part(edge,3.34,4.65,1.17,1.17,.18,0x566372,{label:'parking',both:true,glow:1.35});
    part(edge,.88,3.83,.692,1.78,.63,seed>.56?0xf3b324:0x43576c);
    part(edge,1.28,4.16,.46,.34,.04,0x212b30);
    part(edge,1.70,4.16,.66,.076,.04,0xc8e0d7,{lit:true});
    for(let i=0;i<n;i++){
      const u=space*(i-(n-1)*.5);
      for(const side of [-1,1])part(u+side*.77,.146,-4.39,.52,.162,.219,0xbcbab2);
      if(randomAt(seed*9.1,i)<.20+.42*seed)continue;
      const kind=randomAt(seed,i+5);
      const type=kind<.30?1:kind<.56?2:kind<.80?0:4;
      const front=randomAt(i,seed*37)<.73?1:-1;
      const angle=(randomAt(seed*81,i)-.5)*.065;
      const c=Math.cos(angle)*front,s=Math.sin(angle)*front;
      const a=u+(randomAt(seed,i+19)-.5)*.216,b=-2.64+(randomAt(i,seed)-.5)*.25;
      parked.push({x:x+nz*a+nx*b,y,z:z-nx*a+nz*b,dx:nx*c-nz*s,dz:nz*c+nx*s,
        seed:randomAt(i+48,seed),type,parked:true,indicator:false});
    }
  }
  for(const list of cells.values())objects.install(list,'駐車区画と精算機');
}
