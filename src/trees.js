import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  InstancedMesh, Matrix4, MeshLambertMaterial,
} from 'three';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { HASH, HAZE } from './glsl.js';
import { CITY_LIGHT, inCityMap } from './cityLight.js';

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

function samples(shared,mask,low) {
  const u=shared.uniforms;
  const width=1024;
  const photo=sampleGrid(u.uPhoto,u.uPhotoGrid,width);
  const map=sampleGrid(u.uStreets,u.uStreetGrid,width);
  if(!photo)return [];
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
    if(!density)continue;
    if(map){
      const r=map.index(x,z);
      if(r>=0&&(map.data[r]>46||map.data[r+2]>30))continue;
    }
    const h=mask.heightAt(x,z);
    if(!Number.isFinite(h))continue;
    // 急斜面では地形と標高タイルの標本間隔が異なるため、樹冠は地表側で表現する。
    const range=Math.max(Math.abs(mask.heightAt(x+14,z)-h),Math.abs(mask.heightAt(x-14,z)-h),
      Math.abs(mask.heightAt(x,z+14)-h),Math.abs(mask.heightAt(x,z-14)-h));
    if(!(range<2.45))continue;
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
  return g;
}

function foliage(shared) {
  const m=new MeshLambertMaterial({side:DoubleSide,vertexColors:true});
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,shared.uniforms);
    s.vertexShader=s.vertexShader.replace('#include <common>',`#include <common>
        varying vec3 vWP;`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
        varying vec3 vWP; uniform float uNight; uniform vec3 uCam;
        ${HASH}
        ${HAZE}
        ${CITY_LIGHT}`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 uvLeaf=vWP.xz+vWP.y*vec2(.47,.73);
        float cluster=vnoise(uvLeaf*1.05);
        float leaves=vnoise(uvLeaf*2.9);
        float edge=1.-abs(dot(normalize(vNormal),normalize(vViewPosition)));
        float nearTree=1.-smoothstep(580.,1550.,length(vWP-uCam));
        if(.59*cluster+.41*leaves < nearTree*(.195+.39*edge*edge))discard;
        diffuseColor.rgb*=.36+.88*cluster+.56*leaves;`)
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.directDiffuse*=.13+.87*citySun(vWP,vec3(0.,1.,0.));`)
      .replace('#include <opaque_fragment>',`
        outgoingLight=harborHaze(outgoingLight+diffuseColor.rgb*.076*uInvE,length(vWP-uCam));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>'leaf';
  return m;
}

export function plantTrees(world,shared,mask,quality){
  const rows=samples(shared,mask,quality.level===0);
  if(!rows.length)return 0;
  const cells=new Map();
  for(const tree of rows){
    const key=Math.floor(tree.x/700)*10+Math.floor(tree.z/700);
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push(tree);
  }
  const g=crownGeometry(),m=foliage(shared);
  const matrix=new Matrix4(),tint=new Color();
  for(const group of cells.values()) {
    const mesh=new InstancedMesh(g,m,group.length);
    mesh.name='緑地の補景';
    for(const [i,{x,z,y,size,seed}] of group.entries()) {
      const w=(3.0+1.68*seed)*size;
      const angle=seed*26.9, c=Math.cos(angle),s=Math.sin(angle);
      const h=(7.5+4.3*((17.3*seed)%1))*size;
      matrix.set(c*w,0,-s*w*.83,x, 0,h,0,y-.52, s*w,0,c*w*.83,z, 0,0,0,1);
      mesh.setMatrixAt(i,matrix);
      const l=.7+.85*((seed*14.92)%1);
      tint.setRGB(.036+.054*seed,.101+.066*seed,.034+.042*((seed*3.26)%1)).multiplyScalar(l);
      mesh.setColorAt(i,tint);
    }
    inCityMap(mesh);
    mesh.layers.enable(1);world.add(mesh);
  }
  return rows.length;
}
