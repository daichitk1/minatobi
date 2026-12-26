import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, NoColorSpace, Vector4 } from 'three';
import { regional, current } from './destinations.js';
import { DEM_URL, ORIGIN } from './config.js';
import { tileX, tileY, toLonLat, M_PER_LON, M_PER_LAT } from './geo.js';
import { HASH, HAZE } from './glsl.js';

// 国土地理院の標高タイル(DEM5A)は水面が「データなし」なので、それを海と運河の形として使う
export async function loadWaterMask(onProgress) {
  if (!regional) return maskAt(15,0,onProgress);
  const [near,far]=await Promise.all([maskAt(14,3400,onProgress), maskAt(10,35000)]);
  return {...near,far};
}

async function maskAt(Z, radius, onProgress) {
  const [w0,e0,n0,s0] = regional ?
    [ORIGIN.lon-radius/M_PER_LON,ORIGIN.lon+radius/M_PER_LON,ORIGIN.lat+radius/M_PER_LAT,ORIGIN.lat-radius/M_PER_LAT] :
    [139.602,139.694,35.492,35.421];
  const x0=Math.floor(tileX(w0,Z)), x1=Math.floor(tileX(e0,Z)), y0=Math.floor(tileY(n0,Z)), y1=Math.floor(tileY(s0,Z));
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const cv = document.createElement('canvas'); cv.width = w * 256; cv.height = h * 256;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  let ok = 0, done = 0;
  const heights = Z===10 ? null : new Float32Array(cv.width * cv.height).fill(NaN);
  const jobs = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (jobs.length) {
      const [x, y] = jobs.shift();
      try {
        const r = await fetch(DEM_URL(Z, x, y));
        if (r.ok) { const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); cx.drawImage(b, (x - x0) * 256, (y - y0) * 256); b.close(); ok++; }
      } catch { /* 欠けたタイルは海として扱う */ }
      onProgress?.(++done / (w * h));
    }
  }));
  const im = cx.getImageData(0, 0, cv.width, cv.height), d = im.data;
  for (let i = 0, k = 0; i < d.length; i += 4, k++) {
    const no = d[i + 3] === 0 || (d[i] === 128 && d[i + 1] === 0 && d[i + 2] === 0);
    if (heights && !no) { const v = d[i] * 65536 + d[i + 1] * 256 + d[i + 2]; heights[k] = (v < 8388608 ? v : v - 16777216) * 0.01; }
    // 灰色は未配信。広域マスク、次いで PLATEAU の海面高に任せる。
    const m = regional && d[i+3]===0 ? 128 : no ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = m; d[i + 3] = 255;
  }
  cx.putImageData(im, 0, 0); cx.filter = 'blur(0.8px)'; cx.drawImage(cv, 0, 0);
  const t = new CanvasTexture(cv); t.colorSpace = NoColorSpace; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.flipY = false; t.anisotropy = 4;
  // uv = (x*ax+bx, z*ay+by)
  const n = 2 ** Z, ax = n / 360 / M_PER_LON / w, bx = (tileX(ORIGIN.lon, Z) - x0) / w;
  const dy = (tileY(ORIGIN.lat - 0.01, Z) - tileY(ORIGIN.lat + 0.01, Z)) / 0.02;
  const ay = dy / M_PER_LAT / h, by = (tileY(ORIGIN.lat, Z) - y0) / h;
  const heightAt = (x, z) => { const [lo, la] = toLonLat(x, z); const px = Math.floor((tileX(lo, Z) - x0) * 256), py = Math.floor((tileY(la, Z) - y0) * 256); return heights?.[py * cv.width + px]; };
  return { texture: t, xf: new Vector4(ax, bx, ay, by), ok, heightAt };
}

export function groundMaterial(shared) {
  const m = new MeshLambertMaterial({ color: 0x4a4f45 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float hh=vWP.y+dot(vWP.xz,vWP.xz)/12742000.; if(isWater(vWP.xz,hh)) discard;`)
      .replace('#include <opaque_fragment>', 'outgoingLight=harborHaze(outgoingLight,length(uCam-vWP));\n#include <opaque_fragment>')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        diffuseColor.rgb=pow(diffuseColor.rgb,vec3(1.02))*.87;
        totalEmissiveRadiance += streetGlow(diffuseColor.rgb,hh);`);
  };
  m.customProgramCacheKey = () => 'ground';
  return m;
}

// 標高が海面を下回る市街地にも建物がある。地形と水面で同じ陸域判定を使う。
export const COAST = regional ? `
uniform sampler2D uFarMask;
uniform vec4 uFarMaskXf;
float sampleMask(sampler2D tex,vec4 xf,vec2 p){
  vec2 uv=p*xf.xz+xf.yw;
  if(any(lessThan(uv,vec2(.002)))||any(greaterThan(uv,vec2(.998))))return .5;
  return texture2D(tex,uv).r;
}
float coastAt(vec2 p){
  float nearMask=sampleMask(uMask,uMaskXf,p);
  return abs(nearMask-.5)<.03 ? sampleMask(uFarMask,uFarMaskXf,p) : nearMask;
}
` : '';

const FRAG = /* glsl */`
varying vec3 vWP; uniform sampler2D uMask; uniform vec4 uMaskXf; uniform float uGlow,uSeaY,uNight; uniform vec3 uCam;
${HASH}
${HAZE}
${COAST}
bool isWater(vec2 p,float h){
  vec2 uv=vec2(p.x*uMaskXf.x+uMaskXf.y,p.y*uMaskXf.z+uMaskXf.w);
  // 海岸の低い三角網が水面に突き出る場合は、標高タイルの汀線を優先する。
  // 標高の大きな湖や山の欠測域を海面まで切り下げない。
  ${regional ? 'float coast=coastAt(p); return coast>.54 ? h<uSeaY+9. : coast>.46 && h<uSeaY+.45;' : ''}
  if(uv.x>.002&&uv.x<.998&&uv.y>.002&&uv.y<.998) return texture2D(uMask,uv).r>.5;
  return h<uSeaY+.45;
}
// 近くの街灯は路面の光だまり、遠くの街灯は画面上の丸い点として描く
float pools(vec2 p,float cell,float r,float dens){
  vec2 q=p/cell, i=floor(q), f=q-i; float a=0.;
  for(int y=0;y<2;y++)for(int x=0;x<2;x++){ vec2 o=vec2(float(x),float(y))-step(f,vec2(.5)); vec2 c=i+o,h=h22(c+cell),d=(o+.2+.6*h-f)*cell; a+=step(h21(c*1.7+cell),dens)*exp(-dot(d,d)/(2.*r*r)); }
  return a;
}
vec3 dots(vec2 p,vec2 jx,vec2 jy,float cell,float dens,float rp){
  float det=jx.x*jy.y-jx.y*jy.x; det=abs(det)<1e-6?1e-6:det; vec2 q=p/cell, i=floor(q), f=q-i; vec3 a=vec3(0.);
  for(int y=0;y<2;y++)for(int x=0;x<2;x++){ vec2 o=vec2(float(x),float(y))-step(f,vec2(.5)); vec2 c=i+o,h=h22(c+cell),d=(o+.15+.7*h-f)*cell;
    vec2 s=vec2(d.x*jy.y-d.y*jy.x,d.y*jx.x-d.x*jx.y)/det; float r=h21(c*1.7+cell); float g=exp(-dot(s,s)/(2.*rp*rp));
    a+=step(r,dens)*g*(.35+1.3*h21(c+7.))*mix(vec3(1.,.6,.28),vec3(1.,.93,.82),step(.5,h.x)); }
  return a;
}
vec3 streetGlow(vec3 alb,float h){
  if(uGlow<=0.) return vec3(0.);
  float mx=max(alb.r,max(alb.g,alb.b)),mn=min(alb.r,min(alb.g,alb.b));
  float sat=(mx-mn)/max(mx,.001), lum=dot(alb,vec3(.3,.59,.11));
  float dist=length(uCam-vWP); vec2 p=vWP.xz,jx=dFdx(p),jy=dFdy(p); float px=max(length(jx),length(jy));
  float green=smoothstep(.0,.05,alb.g-max(alb.r,alb.b)*.98);
  float urban=(1.-green)*(1.-smoothstep(95.,170.,h-${regional ? Math.max(0,current.deck-80).toFixed(1) : '0.'}))*(1.-smoothstep(.35,.62,sat));
  float road=(1.-smoothstep(.14,.34,sat))*smoothstep(.02,.07,lum)*(1.-smoothstep(.3,.62,lum));
  float near=1.-smoothstep(1400.,3200.,dist);
  vec3 warm=vec3(1.,.62,.3), white=vec3(.95,.95,.9);
  float tone=step(.45,h21(floor(p/130.)));
  vec3 c=mix(warm,white,tone*.8);
  vec3 e=c*pools(p,27.,2.8,.72)*mix(.07,1.,road)*.32*near+c*road*.019*near;
  // 遠景の街明かり。見かけの間隔が一定になるよう段階的に間引く
  float far=smoothstep(350.,1800.,dist), L=log2(max(px*6.,40.)), l0=floor(L), lf=L-l0, rp=.54;
  e+=mix(dots(p,jx,jy,exp2(l0),.62,rp),dots(p,jx,jy,exp2(l0+1.),.62,rp),lf)*far*1.14*(1.-smoothstep(26000.,60000.,dist));
  e+=warm*.010*far; e*=mix(1.,.25+1.5*vnoise(p/520.)*(.4+1.2*vnoise(p/1900.+7.)),far);
  return e*urban*uGlow*step(.012,lum);
}
`;
