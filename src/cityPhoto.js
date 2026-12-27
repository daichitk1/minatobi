import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Vector4 } from 'three';
import { ORIGIN } from './config.js';
import { current } from './destinations.js';
import { tileX, tileY } from './geo.js';

// 国土地理院のシームレス空中写真。写真のない屋根と近景の道路が同じ位置・縮尺になるようにする。
// 局所平面から Web Mercator への一次近似。東西・南北で WGS84 の曲率半径が異なる。
export function photoGrid(lon,lat,zoom,count,centerLon=lon,centerLat=lat) {
  const rad=lat*Math.PI/180, e2=.00669437999014, t=1-e2*Math.sin(rad)**2;
  const east=6378137/Math.sqrt(t), north=east*(1-e2)/t;
  const k=2**zoom/(2*Math.PI*Math.cos(rad));
  const x=tileX(lon,zoom), y=tileY(lat,zoom);
  const x0=Math.round(tileX(centerLon,zoom)-count*.5), y0=Math.round(tileY(centerLat,zoom)-count*.5);
  return {x0,y0,xf:new Vector4(k/east/count,k/north/count,(x-x0)/count,(y-y0)/count)};
}

// 案内地点どうしが近く、同じ写真が両方に必要な場合にも一度だけ読み込む。
export function photoTasks(grids,size) {
  const cells=new Map();
  for(const [i,{x0,y0}] of grids.entries()){
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const tx=x+x0,ty=y+y0,key=tx+'/'+ty,d=Math.hypot(x+.5-size/2,y+.5-size/2);
      if(!cells.has(key))cells.set(key,{tx,ty,d,slots:[]});
      const cell=cells.get(key);
      cell.d=Math.min(cell.d,d);
      cell.slots.push([x,y+i*size]);
    }
  }
  return [...cells.values()].sort((a,b)=>b.d-a.d);
}

async function atlas(shared,grids,size,pixels,zoom,uniform,signal) {
  const canvas=document.createElement('canvas');
  canvas.width=size*pixels;canvas.height=canvas.width*grids.length;
  const ctx=canvas.getContext('2d');
  let done=0;
  const tasks=photoTasks(grids,size),requested=tasks.length;
  await Promise.all(Array.from({length:6},async()=>{
    while(tasks.length&&!signal.aborted){
      const {tx,ty,slots}=tasks.pop();
      try{
        const url='https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/'+zoom+'/'+tx+'/'+ty+'.jpg';
        const r=await fetch(url,{signal,priority:'low'});
        if(!r.ok)continue;
        const bitmap=await createImageBitmap(await r.blob());
        try {
          for(const [x,y] of slots)ctx.drawImage(bitmap,x*pixels,y*pixels,pixels,pixels);
        } finally {bitmap.close();}
        done++;
      }catch{ /* 海上や配信されていないタイルの画素は透明のまま残す。 */ }
    }
  }));
  if(done>0) {
    const photo=new CanvasTexture(canvas);
    photo.flipY=false;
    photo.colorSpace=SRGBColorSpace;
    photo.anisotropy=shared.anisotropy;
    photo.magFilter=LinearFilter;
    photo.minFilter=LinearMipmapLinearFilter;
    uniform.value=photo;
  }
  return {zoom,available:done,requested};
}

export async function cityPhoto(shared,quality,limit) {
  const pixels=quality.level===0?192:256;
  const size=Math.min(quality.photoTiles,Math.floor(limit/pixels));
  const zoom=size>=14 ? 17 : 16;
  const grid=photoGrid(ORIGIN.lon,ORIGIN.lat,zoom,size);
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),45000);
  const u=shared.uniforms;
  try {
    const base=await atlas(shared,[grid],size,pixels,zoom,u.uPhoto,controller.signal);
    if(!base.available)return base;
    u.uPhotoGrid.value.copy(grid.xf);
    // 広域を優先し、標準以上で案内先の周囲に限り一段細かい写真を重ねる。
    const n=Math.min(quality.detailTiles||0,Math.floor(limit/512));
    if(n>=4 && !controller.signal.aborted && !navigator.connection?.saveData){
      const spots=current.points || [['ランドマークタワー',139.6311,35.4549],['赤レンガ倉庫',139.643,35.4525]];
      const grids=spots.slice(0,2).map(([,lon,lat])=>photoGrid(ORIGIN.lon,ORIGIN.lat,18,n,lon,lat));
      if(grids.length===2) {
        base.detail=await atlas(shared,grids,n,256,18,u.uClosePhoto,controller.signal);
        if(base.detail.available)grids.forEach(({xf},i)=>u.uCloseGrid.value[i].copy(xf));
      }
    }
    return base;
  }finally{clearTimeout(timeout);}
}

export const CITY_PHOTO=/* glsl */`
uniform sampler2D uPhoto;
uniform vec4 uPhotoGrid;
uniform sampler2D uClosePhoto;
uniform vec4 uCloseGrid[2];
vec4 localPhoto(vec2 xz){
  vec2 uv=xz*uPhotoGrid.xy+uPhotoGrid.zw;
  vec4 photo=texture2D(uPhoto,uv);
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  photo.a*=step(1.e-8,uPhotoGrid.x)*(1.-smoothstep(.415,.499,edge));
  if(uCloseGrid[0].x>0.){
    for(int i=0;i<2;i++){
      vec2 p=xz*uCloseGrid[i].xy+uCloseGrid[i].zw;
      float border=max(abs(p.x-.5),abs(p.y-.5));
      vec2 st=(p+vec2(0.,float(i)))*vec2(1.,.5);
      vec2 dx=dFdx(st),dy=dFdy(st);
      if(border>=.493)continue;
      vec4 fine=textureGrad(uClosePhoto,st,dx,dy);
      float blend=smoothstep(.68,.98,fine.a)*(1.-smoothstep(.39,.493,border));
      photo=mix(photo,fine,blend);
    }
  }
  return photo;
}
`;
