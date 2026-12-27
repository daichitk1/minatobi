import { HOUSE, HOME, HOTEL, OFFICE, SHOP } from './architecture.js';
import { randomAt } from './roadNetwork.js';
import { boxes } from './streetObjects.js';
import { tenants } from './signAtlas.js';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';

// 外壁と並走し、その壁の表側にある道路を探す。隙間の狭い棟や内庭には置かない。
export function frontage(q,network){
  let best=null,score=-Infinity;
  for(let i=0;i<q.walls.length;i+=4) {
    const a=q.walls[i],b=q.walls[i+1],c=q.walls[i+2],d=q.walls[i+3];
    const length=Math.hypot(c-a,d-b),x=(a+c)*.5,z=(b+d)*.5;
    let nx=(d-b)/length,nz=(a-c)/length;
    if((x-q.x)*nx+(z-q.z)*nz<0){nx=-nx;nz=-nz;}
    const at=network.nearest(x+nx*3,z+nz*3,28);
    if(!at)continue;
    const {edge:e,along}=at;
    if(e.w<5.5||Math.abs(e.dx*nx+e.dz*nz)>.55)continue;
    const distance=(e.from.x+along*e.dx-x)*nx+(e.from.z+along*e.dz-z)*nz;
    const clearance=distance-Math.min(e.w*.45,10.55);
    if(distance<4.1||clearance<.89||distance>e.w*.5+13.6)continue;
    if(network.occupied(x+nx*2.03,z+nz*2.03))continue;
    const v=Math.min(25,e.w)*.61+Math.min(19,length)*.7-.68*clearance;
    if(v>score){
      score=v;
      best={x,z,nx,nz,length,clearance,width:e.w};
    }
  }
  return best;
}

const frame=0xc3c2ba,bracket=0x57595b;
function shop(q,f,list,mask,counts){
  const {x,z,nx,nz,length,clearance,width}=f;
  const seed=q.seed;
  const wide=width>=12,shop=q.type===SHOP,hotel=q.type===HOTEL;
  const odds=shop?.95:hotel?.83:q.type===OFFICE?.63:q.type===HOME?.39:.22;
  if(randomAt(seed,46)>odds*(wide?1:.49)*(q.textured?.61:1))return;
  if(q.type===HOUSE&&(!wide||q.h<5.3))return;
  const id=hotel?20+Math.floor(randomAt(seed,8)*4):
    q.type===OFFICE&&randomAt(seed,1)<.73?12+Math.floor(randomAt(seed,32)*8):Math.floor(randomAt(seed,25)*12);
  const local=mask.heightAt(x,z);
  const g=Number.isFinite(local)?local+SEA_Y-drop(x,z):q.lo;
  const y=Math.min(q.lo+2.7,Math.max(q.lo,g));
  if(q.hi-y<4.35)return;
  const part=boxes(list,x,y,z,nx,nz);
  const color=parseInt(tenants[id][2].slice(1),16);
  const span=Math.min(length*.82,7.28+seed*5.4);
  const size=Math.max(.97,Math.min(1.81,span*.193));
  const outward=Math.min(clearance-.43,q.type===HOUSE||q.textured?.63:1.23);
  const fascia=3.57+Math.min(.72,Math.max(0,(q.hi-y-5)*.23));
  if(outward>.52){
    part(0,fascia,outward*.48,span+.096,size+.085,outward,bracket);
    part(0,fascia,outward+.013,span,size,.119,frame,{label:'shop'+id,glow:1.01});
    counts.fascias++;
    if((shop||q.type===HOUSE||id<12)&&clearance>2.7){
      part(0,fascia-size*.5-.10,outward*.5+.29,span+.14,.214,outward+.73,color);
      part(0,fascia-size*.5-.23,outward+.61,span+.134,.195,.087,color);
      if(id===4||id===5||id===9)part(0,fascia-size*.5-.12,outward+.673,span+.15,.103,.048,0xfff4eb);
    }
  }
  if(q.h>8.1&&clearance>2.23&&length>5.6&&randomAt(seed,17)<(wide?.78:.49)){
    const h=Math.min(q.hi-y-5,5.2+randomAt(seed,23)*6);
    const u=(length*.5-.68)*(seed>.45?1:-1);
    const out=Math.min(clearance-.8,1.72+.54*seed);
    const panel=Math.min(h*.285,1.72);
    for(const v of [5.42,h+4.42])part(u,v,out*.5,.176,.16,out,bracket);
    part(u,5.+h*.5,out,panel,h,.386,frame,{turn:true,label:'blade'+id,both:true,glow:1.32});
    counts.blades++;
  }
  // 大きな平屋根の外周に架台を立てる。勾配屋根、歴史的な建物、写真付きの屋根には付けない。
  if(!q.rim||q.textured||!wide||length<10.4||q.h<10||q.h>64||q.type===HOUSE||q.type===HOME||
    (!hotel && randomAt(seed,61)>(shop?.43:.31)))return;
  let roof=null;
  for(let i=0;i<q.rim.length;i+=6){
    const a=q.rim[i],b=q.rim[i+2],c=q.rim[i+3],d=q.rim[i+5],span=Math.hypot(a-c,b-d);
    if(span<9||Math.abs((a-c)*nx+(b-d)*nz)>.1*span)continue;
    if(Math.abs(((a+c)*.5-x)*nx+((b+d)*.5-z)*nz)>1.12)continue;
    if(!roof||span>roof.span)roof={x:(a+c)*.5,z:(b+d)*.5,span};
  }
  if(!roof)return;
  const sign=boxes(list,roof.x,q.hi,roof.z,nx,nz);
  const w=Math.min(roof.span*.84,11.3+seed*8.13),h=w*(hotel?.238:.345);
  for(const k of [-.42,0,.42]){
    sign(w*k,1.03,-.92,.162,2.19,.143,bracket);
    sign(w*k,h*.5+1.55,-1.26,.115,h,.112,bracket);
  }
  sign(0,1.55+h*.5,-.92,w,h,.52,frame,{label:hotel?'shop'+id:'ad'+Math.floor(randomAt(seed,34)*6),glow:1.36});
  counts.roofs++;
}

// 素材を持たない軽い候補だけを保存し、道路の到着とタイルの可視化が
// どちらの順でも一度だけ生成する。非表示のタイルには看板を残さない。
export class Storefronts{
  constructor(quality){
    this.tiles=new WeakMap();
    this.visible=new Set();
    this.range=quality.compact?1190:1790;
    this.stats={fascias:0,blades:0,roofs:0};
  }
  register(scene,info){
    const candidates=[];
    for(const q of info.values()){
      if(!q.walls||q.h>112||q.type>HOUSE||q.x*q.x+q.z*q.z>this.range**2)continue;
      const {x,z,lo,hi,h,seed,type,textured,walls,rim}=q;
      candidates.push({x,z,lo,hi,h,seed,type,textured,walls,rim});
    }
    if(candidates.length)this.tiles.set(scene,{candidates});
  }
  attach(objects,network,mask){
    this.objects=objects;this.network=network;this.mask=mask;
    for(const s of this.visible)this.show(s,true);
  }
  show(scene,visible){
    const tile=this.tiles.get(scene);
    if(!tile)return;
    if(visible)this.visible.add(scene);
    else this.visible.delete(scene);
    if(!this.objects)return;
    if(tile.candidates&&visible){
      const list=[];
      const counts=tile.counts={fascias:0,blades:0,roofs:0};
      for(const q of tile.candidates){
        const f=frontage(q,this.network);
        if(f)shop(q,f,list,this.mask,counts);
      }
      tile.mesh=this.objects.install(list,'店先の看板・袖看板・屋上広告');
      tile.candidates=null;
    }
    if(tile.mesh&&tile.active!==visible){
      tile.active=tile.mesh.visible=visible;
      for(const key in tile.counts)this.stats[key]+=tile.counts[key]*(visible?1:-1);
    }
  }
  dispose(scene){
    this.show(scene,false);
    const tile=this.tiles.get(scene);
    if(tile?.mesh)this.objects.remove(tile.mesh);
    this.tiles.delete(scene);
  }
}
