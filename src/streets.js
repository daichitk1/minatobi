import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Float32BufferAttribute,
  LinearMipmapLinearFilter, NoColorSpace, Points, ShaderMaterial, Vector4,
} from 'three';
import { drop, tileX, tileY } from './geo.js';
import { ORIGIN, SEA_Y } from './config.js';
import { photoGrid } from './cityPhoto.js';
import { collectRoad, roadNetwork, surfaceRoad } from './roadNetwork.js';

// 地理院地図Vector の道路中心線・幅員区分・水域を１枚にまとめる。
// R=道路、G=区画線（Rの低い場所は線路）、B=水面。市街地を外れたら空中写真に戻す。
// 地物等の属性一覧 ZL14～16 https://maps.gsi.go.jp/help/pdf/vector/attribute.pdf
export function roadWidth(p) {
  if(p.ftCode===2704 || p.ftCode>=2710) return 0; // トンネル、庭園路、徒歩道、階段
  const measured=Number(p.Width);
  return measured>0 && measured<65 ? measured : [2.35,4.15,7.8,15.3,23.5][p.rnkWidth] || 4.2;
}

export function railWidth(p) {
  if (p.railState!==0 && p.railState!==1) return 0;
  return [0,4.1,7.8,3.6,10.8][p.snglDbl]||0;
}

// 道路中心線を一定間隔でたどり、幅員に合わせて左右の路肩に灯りを置く。
// カーブの途中でポリラインが細かく分割されても間隔を引き継ぐ。
export function roadside(line,width,add) {
  if(width<7.4)return;
  const interval=width>=13?31:42;
  let side=1,travel=interval*.55;
  for(let i=1;i<line.length;i++) {
    const a=line[i-1],b=line[i];
    const dx=b[0]-a[0], dz=b[1]-a[1],distance=Math.hypot(dx,dz);
    if(!distance)continue;
    for(;travel<distance;travel+=interval) {
      const x=a[0]+dx*travel/distance, z=a[1]+dz*travel/distance;
      const offset=width*.43/distance;
      add(x-dz*offset*side,z+dx*offset*side);
      if(width>=18)add(x+dz*offset*side,z-dx*offset*side);
      side*=-1;
    }
    travel-=distance;
  }
}

function paintTile(bytes,ctx,xOffset,yOffset,sx,sy,lights,segments,blocks) {
  const {layers}=new VectorTile(new Pbf(new Uint8Array(bytes)));
  const bounds=[xOffset/sx,yOffset/sy,(xOffset+1)/sx,(yOffset+1)/sy];
  const paths=[];
  const path=(f,width=0)=>{
    const p=new Path2D();
    const k=1/f.extent;
    for(const line of f.loadGeometry()) {
      if(!line.length)continue;
      p.moveTo(line[0].x*k,line[0].y*k);
      for(let i=1;i<line.length;i++)p.lineTo(line[i].x*k,line[i].y*k);
      if(f.type===3)p.closePath();
      if(width>=4){
        const coords=line.map(p=>[(xOffset+p.x*k)/sx,(yOffset+p.y*k)/sy]);
        if(surfaceRoad(f.properties))collectRoad(segments,coords,width,bounds);
        roadside(coords,width,(x,z)=>{
          // 地図タイルの縁ではみ出した線分は隣のタイルが受け持つ。
          if(x*sx<xOffset||x*sx>=xOffset+1||z*sy<yOffset||z*sy>=yOffset+1)return;
          if(Math.hypot(x,z)<2210)lights.push([x,z,width]);
        });
      }
    }
    return p;
  };
  ctx.save();
  try {
    // 建物の平面だけを小さな別マスクに取る。緑地や通り沿いの樹木を
    // 壁の中に植えず、PLATEAU の 3D タイルの取得順にも依存しない。
    if(layers.building){
      const shapes=new Path2D();
      for(let i=0;i<layers.building.length;i++){
        const f=layers.building.feature(i);
        if(f.type!==3)continue;
        const k=1/f.extent;
        for(const ring of f.loadGeometry()){
          if(ring.length<3)continue;
          shapes.moveTo(ring[0].x*k,ring[0].y*k);
          for(let j=1;j<ring.length;j++)shapes.lineTo(ring[j].x*k,ring[j].y*k);
          shapes.closePath();
        }
      }
      blocks.save();
      blocks.translate(xOffset,yOffset);
      blocks.beginPath();blocks.rect(0,0,1,1);blocks.clip();
      blocks.fill(shapes,'evenodd');
      blocks.restore();
    }
    ctx.translate(xOffset,yOffset);
    ctx.beginPath();
    ctx.rect(0,0,1,1);
    ctx.clip();
    ctx.fillStyle='#0000ff';
    for(let i=0;i<(layers.waterarea?.length||0);i++) {
      const f=layers.waterarea.feature(i);
      if(f.type===3)ctx.fill(path(f),'evenodd');
    }
    for(let i=0;i<(layers.road?.length||0);i++) {
      const f=layers.road.feature(i);
      const width=roadWidth(f.properties);
      if(f.type!==2 || !width)continue;
      paths.push([path(f,width),width,f.properties.ftCode===2703]);
    }
    // 幅員はメートル。歩道や路肩の上に車道、最後に中央線を描く。
    ctx.lineJoin='round';ctx.lineCap='round';
    paths.sort((a,b)=>a[1]-b[1]);
    for(const [p,width] of paths){
      ctx.lineWidth=(width+Math.min(3,width*.19))*sx;
      ctx.strokeStyle='#760500';ctx.stroke(p);
    }
    for(const [p,width,bridge] of paths){
      ctx.lineWidth=width*sx;
      ctx.strokeStyle=bridge?'#ff0000':width<5?'#a10000':width<11?'#d00000':'#fa0000';
      ctx.stroke(p);
    }
    ctx.lineCap='butt';
    for(const [p,width] of paths){
      if(width<7.5)continue;
      const divided=width>=14;
      ctx.lineWidth=(divided ? .63 : .35)*sx;
      ctx.strokeStyle=divided?'#ff9b00':'#edbc00';
      ctx.setLineDash(divided?[]:[5.8*sx,5.1*sx]);
      ctx.stroke(p);
    }
    // 地下線とトンネルには線路を描かない。線路敷とレールの縁だけを補う。
    ctx.setLineDash([]);
    for(let i=0;i<(layers.railway?.length||0);i++) {
      const f=layers.railway.feature(i),width=railWidth(f.properties);
      if(f.type!==2 || !width)continue;
      const p=path(f);
      for(const [w,color] of [[width,'#0b7600'],[width*.70,'#12ef00'],[width*.42,'#127700']]){
        ctx.lineWidth=w*sx;ctx.strokeStyle=color;ctx.stroke(p);
      }
    }
    return paths.length;
  } finally {ctx.restore();}
}

export async function cityStreets(shared,quality,limit) {
  const size=Math.min(limit,quality.compact?2048:quality.level===0?3072:4096), zoom=14;
  const {xf}=photoGrid(ORIGIN.lon,ORIGIN.lat,zoom,1);
  const cx=tileX(ORIGIN.lon,zoom),cy=tileY(ORIGIN.lat,zoom);
  const radius=2300;
  const gx=xf.x*radius, gy=xf.y*radius;
  const grid=new Vector4(.5/radius,.5/radius,.5,.5);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.setTransform(size/(2*gx),0,0,size/(2*gy),size/2,size/2);
  const n=Math.min(size,3072),silhouette=document.createElement('canvas');
  silhouette.width=silhouette.height=n;
  const blocks=silhouette.getContext('2d',{willReadFrequently:true});
  blocks.setTransform(n/(2*gx),0,0,n/(2*gy),n/2,n/2);
  const queue=[];
  for(let y=Math.floor(cy-gy);y<=Math.floor(cy+gy);y++){
    for(let x=Math.floor(cx-gx);x<=Math.floor(cx+gx);x++)queue.push({x,y});
  }
  let available=0,roads=0;
  const lights=[],segments=[];
  const requested=queue.length;
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),26000);
  try {
    await Promise.all(Array.from({length:3},async()=>{
      while(queue.length && !abort.signal.aborted) {
        const {x,y}=queue.pop();
        try {
          const url=`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${zoom}/${x}/${y}.pbf`;
          const res=await fetch(url,{signal:abort.signal,priority:'low'});
          if(!res.ok)continue;
          const bytes=await res.arrayBuffer();
          roads+=paintTile(bytes,ctx,x-cx,y-cy,xf.x,xf.y,lights,segments,blocks);
          available++;
        } catch { /* 欠測区間は背景の空中写真と標高から得た水際を使う。 */ }
      }
    }));
  } finally {clearTimeout(timer);}
  if(available) {
    const tex=new CanvasTexture(canvas);
    tex.colorSpace=NoColorSpace;tex.flipY=false;
    tex.minFilter=LinearMipmapLinearFilter;
    tex.anisotropy=shared.anisotropy;
    shared.uniforms.uStreets.value=tex;
    shared.uniforms.uStreetGrid.value.copy(grid);
    shared.lightSites=lights;
    shared.roads=roadNetwork(segments);
    const pixels=blocks.getImageData(0,0,n,n).data;
    const occupied=new Uint8Array(n*n);
    for(let i=0;i<occupied.length;i++)occupied[i]=pixels[i*4+3];
    silhouette.width=silhouette.height=1;
    const occupiedAt=(x,z)=>occupied[Math.floor(n*(.5+x*grid.x))+n*Math.floor(n*(.5+z*grid.y))]>56;
    shared.roads.occupied=occupiedAt;
  }
  return {available,requested,roads,routes:shared.roads?.roads.length||0,signals:shared.roads?.lights.length||0};
}

// 照明の現況データではなく、道路形状に沿う夜間の演出。昼間は描画しない。
export function addStreetLights(world,shared,mask) {
  const sites=shared.lightSites || [];
  delete shared.lightSites;
  const pos=[],value=[];
  for(const [x,z,width] of sites){
    const h=mask.heightAt(x,z);
    if(!Number.isFinite(h))continue;
    const large=width>=13, seed=Math.abs(Math.sin(x*23.3+z*14.2));
    if(!large && seed<.36)continue;
    pos.push(x,SEA_Y+h-drop(x,z)+(large?8:5.7),z);
    value.push((large ? .98 : .44)*(.54+.69*seed),Math.sin(Math.floor(x/230)*26.36+Math.floor(z/170)*71.9)>.1?1:0);
  }
  if(!pos.length)return 0;
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(pos,3));
  g.setAttribute('aLamp',new Float32BufferAttribute(value,2));
  const material=new ShaderMaterial({
    uniforms:{...shared.uniforms,uPx:shared.px},transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:`attribute vec2 aLamp; varying vec3 vTint; uniform float uPx;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*p;
      float distanceM=length(p.xyz);
      gl_PointSize=uPx*clamp(5470./distanceM,3.9,14.);
      vTint=mix(vec3(1.,.48,.18),vec3(.97,.855,.69),aLamp.y)*aLamp.x*(1.-smoothstep(1350.,3800.,distanceM));
    }`,
    fragmentShader:`varying vec3 vTint; uniform float uGlow;
    void main(){
      vec2 p=2.*gl_PointCoord-1.; float r=dot(p,p);
      float glow=exp(-r*12.)*1.56+exp(-r*3.8)*.122;
      gl_FragColor=vec4(vTint*glow*uGlow,1.);
    }`,
  });
  const points=shared.streetLights=new Points(g,material);
  points.name='幹線道路の灯り';points.renderOrder=4;points.layers.enable(1);
  world.add(points);
  return pos.length/3;
}

export const CITY_STREETS=/* glsl */`
uniform sampler2D uStreets;
uniform vec4 uStreetGrid;
vec3 streetAt(vec2 p) {
  vec2 uv=p*uStreetGrid.xy+uStreetGrid.zw;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>=.5||uStreetGrid.x==0.)return vec3(0.);
  return texture2D(uStreets,uv).rgb*(1.-smoothstep(.435,.50,edge));
}
`;
