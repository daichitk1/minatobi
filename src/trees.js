import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  InstancedMesh, Matrix4, MeshLambertMaterial,
} from 'three';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { randomAt, sampleRoad } from './roadNetwork.js';
import { curb, narrowRoadsOnly } from './traffic.js';
import { approaches, footway } from './pavement.js';
import { HASH, HAZE } from './glsl.js';
import { CITY_LIGHT, inCityMap, ROAD_SURFACE } from './cityLight.js';

// 実際の空中写真から樹林とみられる色と細かな明暗の重なりを探す。
// 屋根の均一な緑やグラウンドは極力除き、位置と樹高は演出として補う。
function sampleGrid(uniform,grid,width){
  if(!grid.value.x)return null;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=width;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(uniform.value.image,0,0,width,width);
  const data=ctx.getImageData(0,0,width,width).data;
  const {x:scaleX,y:scaleZ,z:left,w:top}=grid.value;
  return {data,index(x,z) {
    const i=Math.floor((x*scaleX+left)*width),j=Math.floor((z*scaleZ+top)*width);
    if(i<3||i>=width-3||j<3||j>=width-3)return -1;
    return (i+j*width)*4;
  }};
}

export function treetop(data,index,stride) {
  let lo=255,hi=0,canopy=0,green=0;
  for(let dz=-stride;dz<=stride;dz+=stride)for(let dx=-4;dx<=4;dx+=4){
    const i=index+dz+dx;
    if(data[i+3]<240)return 0;
    const red=data[i],g=data[i+1],blue=data[i+2];
    if(g>red+3 && g>blue+8 && 2*g-red-blue>24 && g<156 && g>29)canopy++;
    green+=g;
    lo=Math.min(lo,g);
    hi=Math.max(hi,g);
  }
  if(canopy<4 || hi-lo<14 || green>1260 || lo>111)return 0;
  return canopy;
}

// 緑地と駐車場で同じ標本を共有し、植栽と駐車区画を重ねない。
export function groundSurvey(shared) {
  const u=shared.uniforms;
  const width=1024;
  const photo=sampleGrid(u.uPhoto,u.uPhotoGrid,width);
  const map=sampleGrid(u.uStreets,u.uStreetGrid,width);
  function open(x,z){
    if(!photo||!map)return false;
    const k=photo.index(x,z),r=map.index(x,z);
    if(k<0||r<0||photo.data[k+3]<240)return false;
    if(map.data[r]>104||map.data[r+1]>32||map.data[r+2]>19)return false;
    return !treetop(photo.data,k,width*4);
  }
  return {photo,map,width,open};
}

function samples(shared,mask,low,{photo,map,width},lots) {
  if(!photo)return [];
  const island=shared.roads&&narrowRoadsOnly(shared.roads);
  const step=6.65,rows=[];
  // 同じ場所なら画質や時刻を変えても樹木の位置は変わらない。
  let s=179758;
  const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
  for(let i=-274;i<=274;i++)for(let j=-274;j<=274;j++){
    const x=(i+rand()*.87)*step,z=(j+rand()*.87)*step,seed=rand();
    if(Math.max(Math.abs(x),Math.abs(z))>1560+seed*270)continue;
    const k=photo.index(x,z);
    if(k<0)continue;
    const density=treetop(photo.data,k,width*4);
    if(!density||shared.roads?.occupied(x,z))continue;
    if(map){
      const r=map.index(x,z);
      if(r>=0&&(map.data[r]>46||map.data[r+2]>30))continue;
    }
    if(lots.some(p=>(x-p.x)**2+(z-p.z)**2<11**2))continue;
    const h=mask.heightAt(x,z);
    if(!Number.isFinite(h))continue;
    // 急斜面では地形と標高タイルの標本間隔が異なるため、樹冠は地表側で表現する。
    const range=Math.max(Math.abs(mask.heightAt(x+14,z)-h),Math.abs(mask.heightAt(x-14,z)-h),
      Math.abs(mask.heightAt(x,z+14)-h),Math.abs(mask.heightAt(x,z-14)-h));
    if(!(range<(island?9.4:2.45)))continue;
    const size=(density>=6 ? .99 : .73)*(.61+.56*((seed*13.26)%1));
    const y=SEA_Y+h-drop(x,z);
    rows.push({x,z,y,size,seed});
  }
  const max=low?16200:29000;
  if(rows.length>max){
    // 山林の密度が高いときも、特定の方向が欠けないよう全域から均等に間引く。
    const fraction=rows.length/max;
    return Array.from({length:max},(_,i)=>rows[Math.floor(i*fraction)]);
  }
  return rows;
}

// 大通りには並木を作り、細い道は片側だけ、あるいは植栽を置かない。
// 樹種や樹齢の近い街路樹がひと続きの列に見える程度のばらつきに留める。
export function streetTrees(network,mask,compact=false){
  const rows=[],seen=new Set(),p={};
  if(!network)return rows;
  const rural=narrowRoadsOnly(network);
  for(const road of network.roads){
    if(road.length<57 || (rural?!road.height:road.narrow<7.3))continue;
    const wide=road.width>=12;
    if(!rural&&road.seed<(wide?.068:.715))continue;
    const marks=approaches(road);
    const interval=wide?11.2+4.88*road.seed:16.5+4.71*road.seed;
    const spread=wide?2.27+.60*road.seed:1.65;
    const edge=curb(road);
    for(const side of [-1,1]){
      if(!wide&&!rural&&side!==(road.seed>.86?-1:1))continue;
      for(let s=interval*(.42+road.seed*.39);s<road.length-6;s+=interval){
        const seed=randomAt(road.seed*17+side,s);
        if(seed<(rural?.47:wide?.123:.28))continue;
        const t=s+(rural?11:.96)*(seed-.5);
        sampleRoad(road,t,p);
        if(Math.max(Math.abs(p.x),Math.abs(p.z))>(compact?1340:1870))continue;
        if(marks.some(m=>Math.abs(m.s-t)<m.half+(m.j.signal?9.4:3.1)))continue;
        const space=footway(road,p.w)-edge;
        const u=side*(edge+(rural?2.3+seed*1.5:Math.min(1.04,space*.58)));
        const x=p.x+p.dz*u,z=p.z-p.dx*u;
        if(network.occupied(x,z)||network.occupied(x+side*p.dz*1.37,z-side*p.dx*1.37))continue;
        const other=network.nearest(x,z,16,road.id);
        if(other&&other.distance<other.edge.w*.5+2.8)continue;
        const h=mask.heightAt(x,z);
        if(!Number.isFinite(h))continue;
        const bin=Math.round(x/4)*2048+Math.round(z/4);
        if(seen.has(bin))continue;
        seen.add(bin);
        const species=road.seed*75%1;
        const height=(rural?4+3.3*seed:wide?6.66+2.97*species:5.26+1.69*species)*(.83+seed*.32);
        const radius=(rural?2.26:spread)*(species>.74?.776:1)*(.82+seed*.44);
        rows.push({x,z,y:SEA_Y+h-drop(x,z),height,radius,seed,species,avenue:true});
      }
    }
  }
  return rows;
}

// 枝下、幹、樹冠を一つの形状でインスタンス化。遠景は輪郭と影を中心に見せる。
function crownGeometry() {
  const pos=[],colors=[],norm=[];
  const count=6;
  const ring=(radius,y,shift)=>Array.from({length:count},(_,i)=>{
    const theta=Math.PI*2*(i+shift)/count;
    const r=radius*(1+.166*Math.sin(i*17.5+y*44));
    return [Math.cos(theta)*r,y+radius*.082*Math.sin(i*74.7),Math.sin(theta)*r];
  });
  const vertex=(v,trunk)=>{
    pos.push(...v);
    if(trunk){
      norm.push(0,1,0); colors.push(.34,.17,.14);
    }else{
      norm.push(v[0],(v[1]-.625)*2.85,v[2]);
      const l=.34+.76*v[1];
      colors.push(l,l,l);
    }
  };
  const tri=(a,b,c,trunk=false)=>{vertex(a,trunk);vertex(b,trunk);vertex(c,trunk);};
  const foot=ring(.076,-.42,0),low=ring(.857,.397,0),high=ring(.876,.795,.46);
  const top=[.075,1.,-.05],bottom=[0,.248,0];
  for(let i=0;i<count;i++){
    const j=(i+1)%count;
    tri(top,high[j],high[i]);
    tri(high[i],high[j],low[j]);
    tri(high[i],low[j],low[i]);
    tri(low[i],low[j],bottom);
    tri(foot[i],foot[j],bottom,true);
  }
  const g=new BufferGeometry();
  for(const [name,data] of [['position',pos],['color',colors],['normal',norm]])g.setAttribute(name,new Float32BufferAttribute(data,3));
  g.setAttribute('aTuft',new Float32BufferAttribute(new Float32Array(pos.length),3));
  return g;
}

// 細い幹を上で分け、枝ごとに葉のかたまりを作る。少しずつ半径と高さを変え、
// 真上から見ても外周が円にならない形にする。
function avenueGeometry(){
  const pos=[],norm=[],rgb=[],indices=[],tufts=[];
  function vertex(x,y,z,nx,ny,nz,light,u=0,v=0,w=0){
    pos.push(x,y,z);
    norm.push(nx,ny,nz);
    tufts.push(u,v,w);
    if(light<0)rgb.push(.63,.26,.175);
    else rgb.push(light,light,light);
    return pos.length/3-1;
  }
  function branch(x,y,z,r,a,b,c,w){
    const start=pos.length/3;
    for(let i=0;i<4;i++){
      const u=i*Math.PI*.5,dx=Math.cos(u),dz=Math.sin(u);
      vertex(x+dx*r,y,z+dz*r,dx,.16,dz,-1);
      vertex(a+dx*w,b,c+dz*w,dx,.12,dz,-1);
      const j=start+i*2,k=start+(i+1)%4*2;
      indices.push(j,j+1,k,j+1,k+1,k);
    }
  }
  function lobe(x,y,z,r,h,seed){
    const n=6;
    const peak=vertex(x+.04,y+h,z-.07,.04,1,-.14,1.27);
    const foot=vertex(x,y-h,z,x,-1,z,.49);
    const top=foot+1;
    for(let i=0;i<n;i++){
      for(let j=0;j<2;j++){
        const a=(i+.39*j)*2*Math.PI/n+seed;
        const dx=Math.cos(a),dz=Math.sin(a),rad=r*(.72+.37*randomAt(i+j*11,seed));
        const dy=(j?-.52:.48)+.37*(randomAt(i,seed+j)-.5);
        const py=y+h*dy;
        vertex(x+dx*rad,py,z+dz*rad,x*.97+dx*.73,dy*.93+.08,z*.97+dz*.73,
          (.38+py*.86)*(.82+.28*randomAt(i*2+j,seed)));
      }
      const k=top+i*2,b=top+(i+1)%n*2;
      indices.push(peak,b,k,k,b,k+1,k+1,b,b+1,k+1,b+1,foot);
    }
    // 枝先に小さな葉群を散らす。樹冠の外周でポリゴンの稜線が続かないようにする。
    for(let i=0;i<7;i++){
      const a=(i+.42*randomAt(i,seed))*2*Math.PI/7+seed;
      const dx=Math.cos(a),dz=Math.sin(a);
      const dy=.77-.22*i+.26*(randomAt(i+5,seed)-.5);
      const rad=r*Math.sqrt(1-dy*dy)*(.92+.16*randomAt(i+2,seed));
      const py=y+h*dy;
      const size=.19+.172*randomAt(i+11,seed);
      const k=pos.length/3;
      for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
        vertex(x+dx*rad,py,z+dz*rad,x+dx*.73,dy+.16,z+dz*.73,
          (.43+py*.87)*(.92+v*.19),u,v,size);
      }
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  branch(0,-.17,0,.078,.034,.58,.01,.029);
  lobe(.023,.778,-.038,.718,.264,3.31);
  for(let i=0;i<5;i++){
    const t=i*2*Math.PI/5,dx=Math.cos(t),dz=Math.sin(t);
    const y=.53+.12*randomAt(i,9);
    branch(.021,.31,.003,.034,.62*dx,y,.62*dz,.016);
    lobe(.503*dx,y,.503*dz,.557,.189+.057*randomAt(i,62),i+1.61);
  }
  const g=new BufferGeometry();
  for(const [name,data] of [['position',pos],['color',rgb],['normal',norm],['aTuft',tufts]])g.setAttribute(name,new Float32BufferAttribute(data,3));
  g.setIndex(indices);
  return g;
}

function foliage(shared) {
  const m=new MeshLambertMaterial({side:DoubleSide,vertexColors:true});
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,shared.uniforms);
    s.vertexShader=s.vertexShader.replace('#include <common>',`#include <common>
        ${ROAD_SURFACE}
        attribute vec3 aTuft; varying vec3 vTuft;
        varying vec3 vWP; varying float vCrown;`)
      .replace('#include <project_vertex>',`
        vCrown=step(.35,color.g);
        vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        vec3 base=instanceMatrix[3].xyz;
        vWP.y+=clamp(roadHeight(base.xz,base.y+.52)-base.y-.52,-14.,14.);
        vTuft=aTuft;
        vWP+=vec3(aTuft.xy,0.)*mat3(viewMatrix)*(aTuft.z*length(instanceMatrix[0].xyz));
        vec4 mvPosition=viewMatrix*vec4(vWP,1.);
        gl_Position=projectionMatrix*mvPosition;`);
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
        varying vec3 vWP,vTuft; varying float vCrown; uniform float uNight; uniform vec3 uCam;
        ${HASH}
        // 樹冠の中で高さごとに別のノイズを補間。斜めから見ても模様を引き伸ばさない。
        float leafNoise(vec3 p){
          vec2 k=vec2(17.13,13.71);
          vec2 uv=p.xz+k*floor(p.y);
          return mix(vnoise(uv),vnoise(uv+k),smoothstep(0.,1.,fract(p.y)));
        }
        ${HAZE}
        ${CITY_LIGHT}`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        if(vCrown>.5){
          float cluster=leafNoise(vWP*1.43);
          float leaves=leafNoise(vWP*4.87);
          float detail=leafNoise(vWP*11.4);
          float edge=1.-abs(dot(normalize(vNormal),normalize(vViewPosition)));
          float nearTree=1.-smoothstep(500.,1450.,length(vWP-uCam));
          float threshold=vTuft.z>0. ? .279+.433*dot(vTuft.xy,vTuft.xy)
                                    : .273+.34*edge*edge;
          float density=.33*cluster+.39*leaves+.28*detail;
          if(density < threshold*nearTree)discard;
          diffuseColor.rgb*=mix(1.12,clamp(-1.17+4.73*density,.21,2.54),nearTree);
          diffuseColor.rgb+=vec3(.057,.06,.012)*smoothstep(.54,.78,density)*nearTree;
        }`)
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.directDiffuse*=.13+.87*citySun(vWP,vec3(0.,1.,0.));`)
      .replace('#include <opaque_fragment>',`
        outgoingLight=harborHaze(outgoingLight+diffuseColor.rgb*.129*uInvE,length(vWP-uCam));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>'leaf';
  return m;
}

function plant(world,shared,rows,g,m,avenue=false){
  if(!rows.length)return 0;
  const cells=new Map();
  for(const tree of rows){
    const key=Math.floor(tree.x/700)*10+Math.floor(tree.z/700);
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push(tree);
  }
  const matrix=new Matrix4(),tint=new Color();
  for(const group of cells.values()) {
    const mesh=new InstancedMesh(g,m,group.length);
    mesh.name=avenue?'街路樹':'緑地の補景';
    for(const [i,{x,z,y,size,seed,height,radius,species}] of group.entries()) {
      const w=radius??(3.0+1.68*seed)*size;
      const angle=seed*26.9, c=Math.cos(angle),s=Math.sin(angle);
      const h=height??(7.5+4.3*((17.3*seed)%1))*size;
      matrix.set(c*w,0,-s*w*.83,x, 0,h,0,y-.52, s*w,0,c*w*.83,z, 0,0,0,1);
      mesh.setMatrixAt(i,matrix);
      const l=.7+.85*((seed*14.92)%1);
      tint.setRGB(.036+.054*seed,.101+.066*seed,.034+.042*((seed*3.26)%1)).multiplyScalar(l);
      if(avenue){
        const hue=.7*species+.3*seed;
        tint.setRGB(.047+.087*hue,.119+.094*hue,.031+.037*seed).multiplyScalar(.76+.42*(seed*39.3%1));
      }
      mesh.setColorAt(i,tint);
    }
    inCityMap(mesh);
    mesh.layers.enable(1);world.add(mesh);
  }
  return rows.length;
}

export function plantAvenues(world,shared,mask,quality){
  const roadside=streetTrees(shared.roads,mask,quality.compact);
  return plant(world,shared,roadside,avenueGeometry(),foliage(shared),true);
}

export function plantTrees(world,shared,mask,quality,survey,lots){
  const park=samples(shared,mask,quality.level===0,survey,lots);
  return plant(world,shared,park,crownGeometry(),foliage(shared));
}
