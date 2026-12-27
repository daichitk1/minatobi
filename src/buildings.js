import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, MeshLambertMaterial, Points, ShaderMaterial, Vector3, AdditiveBlending, DoubleSide } from 'three';
import { ecefToWorld, toLocal } from './geo.js';
import { regional } from './destinations.js';
import { HASH, HAZE } from './glsl.js';
import { CITY_LIGHT, inCityMap } from './cityLight.js';
import { releaseImage } from './focus.js';
import { CITY_PHOTO } from './cityPhoto.js';
import { Storefronts } from './storefronts.js';

import {
  OFFICE, HOME, HOTEL, SHOP, HOUSE, LIGHTUP, TOWER, FACTORY,
  recordedUse, buildingInfo, measureFootprints, putFoot, seedFor, roofDetails,
} from './architecture.js';
import { SURFACES } from './surfaces.js';

const near = (lon, lat, r, type) => { const p = toLocal(lon, lat, 0); return { x: p.x, z: p.z, r, type }; };
// 札幌のように、放送塔と足元の別施設が同じ棟 ID を持つと名称だけでは判別できない。
// 位置に加え高さも照合し、隣の低層建物まで投光しない。
const TOWERS=[
  near(141.35643,43.0611,26,TOWER), near(139.7454,35.6586,47,TOWER),
  near(139.8107,35.7101,42,TOWER),
].filter(p=>p.x*p.x+p.z*p.z<5000*5000);
const PLACES = regional ? [] : [
  near(139.6430, 35.4525, 95, LIGHTUP),   // 赤レンガ倉庫一帯
  near(139.6422, 35.4492, 40, LIGHTUP),   // 横浜税関
  near(139.6425, 35.4478, 45, LIGHTUP),   // 県庁
  near(139.6408, 35.4468, 28, LIGHTUP),   // 開港記念会館
  near(139.6299, 35.4598, 40, TOWER),
  near(139.6370, 35.4576, 60, HOTEL),
  near(139.6382, 35.4518, 40, HOTEL),
  near(139.6359, 35.4512, 40, HOME),
  near(139.6388, 35.4540, 70, HOTEL),
];
function classify(x, z, h, name, seed, use, area) {
  if(h>80 && TOWERS.some(p=>(x-p.x)**2+(z-p.z)**2<p.r*p.r))return TOWER;
  if (h>80 && (h>480 || /東京スカイツリー|東京タワー|日本電波塔|テレビ塔|通天閣|マリンタワー|ポートタワー/.test(name||'')))return TOWER;
  if (h<65 && /東京駅|大阪城天守閣|旧北海道庁|北海道庁旧本庁舎/.test(name||''))return LIGHTUP;
  for (const p of PLACES) if (Math.hypot(x - p.x, z - p.z) < p.r) return p.type;
  const type=recordedUse(use,name);
  if (type!=null) return type;
  if (h<16 && area>600) return FACTORY;
  // みなとみらい中央〜臨港パーク側の高層は住宅が多い
  const homeBelt = !regional && x > -640 && x < -200 && z < -300 && z > -830;
  if (h > 45) return homeBelt ? HOME : (h > 60 && x < -1000 && seed > 0.6 ? HOTEL : (x > 700 && h > 60 && seed > 0.45 ? HOTEL : OFFICE));
  if (h < 11) return HOUSE;
  return seed < 0.42 ? OFFICE : seed < 0.78 ? HOME : SHOP;
}

// GPUへ送り終えた画像はCPU側から手放す

export function createBuildingSystem(shared, quality) {
  const lights = new ObstacleLights(shared);
  const signs = new Storefronts(quality);
  const stats = {recordedUse:0, floors:0, glbRecords:0, pitched:0, joined:0, equipment:0, balconies:0, parapets:0, frontages:0};
  const M = new Matrix4(), v = new Vector3();

  function patch(material, textured, detail=false) {
    const m = new MeshLambertMaterial({ map: material.map || null, color: 0xffffff, side: DoubleSide });
    m.defines = { TEXTURED: textured ? 1 : 0, DETAIL: detail ? 1 : 0 };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, shared.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aB;\n#if TEXTURED == 0\nattribute vec4 aFoot; varying vec4 vFoot;\n#endif\nvarying vec3 vWP; varying vec3 vWN; flat varying vec4 vB;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz; vWN=mat3(modelMatrix)*normal; vB=aB;\n#if TEXTURED == 0\nvFoot=aFoot*(1./32.);\n#endif');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG)
        .replace('#include <normal_fragment_begin>', 'vec3 norm=faceNormal(); vec3 normal=mat3(viewMatrix)*norm; float faceDirection=1.; vec3 nonPerturbedNormal=normal;')
        .replace('#include <opaque_fragment>', 'if(any(isnan(outgoingLight))||any(isinf(outgoingLight)))outgoingLight=diffuseColor.rgb*.32*uInvE; outgoingLight=harborHaze(outgoingLight,length(uCam-vWP));\n#include <opaque_fragment>')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float openness=skyAccess(vWP,norm);
          totalEmissiveRadiance += cityWindows(diffuseColor.rgb,openness,norm);`)
        .replace('#include <aomap_fragment>',`#include <aomap_fragment>
          reflectedLight.directDiffuse*=citySun(vWP,norm);
          reflectedLight.indirectDiffuse*=openness;`);
    };
    m.customProgramCacheKey = () => 'bldg' + (textured ? 1 : detail ? 2 : 0);
    return m;
  }

  function process(scene, plainOnly, distant) {
    scene.updateMatrixWorld(true);
    const bt=scene.batchTable;
    const table=scene.userData.structuralMetadata?.tableAccessors?.[0];
    if(table)stats.glbRecords+=table.count;
    // _BATCHID と _FEATURE_ID_0 のどちらでも、必要な列だけを棟ごとに読む。
    const col=k=>{
      try {
        if(bt?.getPropertyArray)return bt.getPropertyArray(k);
        if(table?.definition.properties[k]){
          return Array.from({length:table.count},(_,i)=>table.getPropertyValue(k,i));
        }
      } catch { /* 収録元の形式が非対応の列だけ、外形からの推定に戻す。 */ }
      return null;
    };
    const hs = col('bldg:measuredHeight'), names = col('gml:name'), ids = col('gml_id') ?? col('gml:id');
    const uses=col('bldg:usage'), floors=col('bldg:storeysAboveGround');
    const meshes = [];
    scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    // 棟ごとの範囲を求める
    const info = new Map();
    const per = meshes.map(mesh => {
      M.multiplyMatrices(ecefToWorld, mesh.matrixWorld);
      const g = mesh.geometry, p = g.attributes.position, b = g.attributes._batchid ?? g.attributes._feature_id_0;
      if (!g.attributes.normal) g.computeVertexNormals();
      const wp = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(M);
        wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z;
        const id = b ? Math.round(b.getX(i)) : 0;
        let q = info.get(id);
        if (!q) info.set(id, q = buildingInfo());
        if (v.y < q.lo) q.lo = v.y; if (v.y > q.hi) q.hi = v.y;
        if (mesh.material.map) q.textured=true;
        q.x += v.x; q.z += v.z; q.n++;
      }
      return { mesh, wp, p, b };
    });
    for (const [id, q] of info) {
      q.x /= q.n; q.z /= q.n;
      // 外形から起こす建物は、斜面用に延長した根入れ分を地上階に数えない。
      q.lo+=scene.userData.foundationDepth || 0;
      q.h = q.hi - q.lo;
      q.key = ids?.[id];
    }
    if(!plainOnly&&!distant) measureFootprints(per,info);
    for (const [id,q] of info) {
      q.seed=seedFor(q);
      const h=Math.max(q.h,Number(hs?.[id])||0);
      q.type=plainOnly ? -1 : classify(q.x,q.z,h,names?.[id],q.seed,uses?.[id],4*q.w*q.d);
      // 用途に対して階高が破綻する場合は収録値の不一致とみなし、高さから求める。
      const n=Number(floors?.[id]);
      q.floors=(Number.isInteger(n)&&n>=1&&n<=200&&q.h/n>2.05&&q.h/n<7.2)?n:0;
      if(q.floors) stats.floors++;
      if(recordedUse(uses?.[id],names?.[id])!=null)stats.recordedUse++;
      if(!q.key)q.key=[Math.round(q.x),Math.round(q.z),Math.round(q.h)].join('/');
      if(!plainOnly && !distant && q.h>=60 && q.h<700) {
        q.top=Array.from({length:4},()=>({s:-Infinity,p:null}));
        q.threshold=q.hi-Math.max(2,q.h*.015);
      }
    }
    for (const { mesh, wp, p, b } of per) {
      const old=mesh.material, tex=!!old.map;
      const a = new Float32Array(p.count*4);
      const foot=tex?null:new Int16Array(p.count*4);
      for (let i=0; i<p.count; i++) {
        const q=info.get(b?Math.round(b.getX(i)):0);
        const j=i*4;
        a[j]=q.seed; a[j+1]=q.lo; a[j+2]=q.h; a[j+3]=q.type+q.floors/512;
        if(foot&&!plainOnly&&!distant)putFoot(foot,j,q,wp[i*3],wp[i*3+2]);
        if(q.top && wp[i*3+1]>=q.threshold)lights.collect(q,wp[i*3],wp[i*3+1],wp[i*3+2]);
      }
      if(foot)mesh.geometry.setAttribute('aFoot',new BufferAttribute(foot,4));
      mesh.geometry.setAttribute('aB',new BufferAttribute(a,4));
      if(old.map){ old.map.anisotropy=shared.anisotropy; old.map.onUpdate=releaseImage; }
      mesh.material=patch(old,tex); old.dispose();
      if(!distant){mesh.layers.enable(1);inCityMap(mesh);}
    }
    if(!plainOnly&&!distant) {
      lights.register(scene,info);
      signs.register(scene,info);
      const roofs=roofDetails(scene,info,()=>patch({},false,true),quality.level===0?2050:2550);
      if(roofs){
        stats.pitched+=roofs.userData.pitched;stats.equipment+=roofs.userData.equipment;
        stats.joined+=roofs.userData.joined;
        stats.balconies+=roofs.userData.balconies;
        stats.parapets+=roofs.userData.parapets;
        stats.frontages+=roofs.userData.frontages;
        roofs.layers.enable(1);inCityMap(roofs);
      }
    }
    return info.size;
  }
  function deckTower(mesh,base,height) {
    const p=mesh.geometry.attributes.position;
    const attr=new Float32Array(p.count*4), foot=new Int16Array(p.count*4);
    const {width,depth}=mesh.geometry.parameters;
    for(let i=0;i<p.count;i++) {
      attr.set([.416,base,height,OFFICE],i*4);
      foot.set([p.getX(i)*32,p.getZ(i)*32,width*16,depth*16],i*4);
    }
    mesh.geometry.setAttribute('aB',new BufferAttribute(attr,4));
    mesh.geometry.setAttribute('aFoot',new BufferAttribute(foot,4));
    const old=mesh.material;
    mesh.material=patch(old,false);
    old.dispose();
    inCityMap(mesh);
  }
  return {process,lights,signs,deckTower,stats};
}

const FRAG = /* glsl */`
varying vec3 vWP; varying vec3 vWN; flat varying vec4 vB;
uniform float uGlow, uNight; uniform samplerCube uSkyCube; uniform vec3 uCam;
${HASH}
${HAZE}
${CITY_LIGHT}
${CITY_PHOTO}
// 一部の細い三角形は法線の長さが 0。ハーフフロートの映り込みにも有限値だけを書く。
vec3 facadeNormal(vec3 n) {
  float d=dot(n,n);
  return d>1e-10 ? n*inversesqrt(d) : vec3(0.,1.,0.);
}
vec3 faceNormal(){
  #if DETAIL==1
    return facadeNormal(cross(dFdx(vWP),dFdy(vWP)));
  #else
    vec3 n=facadeNormal(vWN);
    return dot(n,uCam-vWP)<0.?-n:n;
  #endif
}
${SURFACES}
// 画素より小さくなった窓は、まず横方向を同じフロアの平均に寄せる。
// 遠景で複数階をひとつの発光ブロックに置き換えない。
vec3 winPat(vec2 sc,float lit,vec2 mg,float ty,vec3 c1,vec3 c2){
  vec2 span=max(fwidth(sc),vec2(.001)), cell=floor(sc), f=fract(sc);
  vec2 edge=min(span*.5,vec2(.25));
  vec2 pane=smoothstep(mg-edge,mg+edge,min(f,1.-f));
  vec2 blur=smoothstep(vec2(.35),vec2(1.15),span);
  vec2 cover=1.-2.*mg;
  pane=mix(pane,cover,blur);
  float seed=vB.x*71.;
  float room=h21(cell+seed);
  float floorKey=h21(vec2(seed,cell.y));
  float suite=h21(vec2(floor(cell.x/5.)+seed,cell.y));
  bool office=ty<.5;
  float useRate=office ? clamp(lit+(floorKey-.5)*.85,.03,.95) : lit;
  float on=office ? step(suite,useRate)*step(.07,room) : step(room,useRate);
  // 近景ではサッシと、カーテンの閉じ具合による室内の明暗を残す。
  float level=.30+1.08*h21(cell+seed+13.);
  float frame=smoothstep(.012,.012+edge.x,abs(f.x-.5));
  float shade=smoothstep(.25,.86,fract(room*5.7));
  float curtain=mix(.23,1.,smoothstep(.19,.33,f.x-.29*shade));
  float interior=mix(.62,1.18,f.y)*mix(.34,1.,frame);
  if(!office) interior*=curtain;
  level*=mix(interior,1.,max(blur.x,blur.y));
  float warmth=office ? fract(floorKey*9.1) : fract(room*13.);
  vec3 tone=mix(c1,c2,smoothstep(.25,.85,warmth));
  vec3 mean=mix(c1,c2,.45);
  float horizontal=office ? smoothstep(1.,4.,span.x) : blur.x;
  vec3 light=mix(tone*on*level,mean*useRate*.82,horizontal);
  light=mix(light,mean*lit*.78,blur.y);
  return light*pane.x*pane.y;
}
vec3 cityWindows(inout vec3 alb,float openness,vec3 N){
  float ty=floor(vB.w+.5), y=vWP.y-vB.y, H=max(vB.z,1.);
  float wall=1.-smoothstep(.2,.50,abs(N.y));
  float lum=dot(alb,vec3(.3,.59,.11));
  float dark=1.-smoothstep(.06,.34,lum);
  float fh=4.02,ww=2.25,lit=.43,I=.88;
  vec2 mg=vec2(.085,.185);
  vec3 c1=vec3(1.,.73,.49),c2=vec3(.77,.91,1.);
  if(ty==1.){fh=3.05;ww=3.7;lit=.31;mg=vec2(.19,.19);I=1.18;c1=vec3(1.,.66,.36);c2=vec3(1.,.88,.68);}
  else if(ty==2.){fh=3.3;ww=3.5;lit=.36;mg=vec2(.215,.215);I=1.26;c1=vec3(1.,.51,.20);c2=vec3(1.,.84,.61);}
  else if(ty==3.){fh=4.4;ww=3.8;lit=.5;mg=vec2(.105,.24);I=.84;c1=vec3(1.,.84,.62);c2=vec3(.9,.96,1.);}
  else if(ty==4.){fh=2.95;ww=3.45;lit=.25;mg=vec2(.255,.275);I=.72;c1=vec3(1.,.68,.38);c2=vec3(1.,.9,.74);}
  else if(ty==7.){fh=6.5;ww=4.8;lit=.13;mg=vec2(.16,.375);I=.64;}
  float floors=floor((vB.w-ty)*512.+.5);
  fh=H/(floors>0.?floors:max(1.,floor(H/fh+.5)));
  float u=dot(vWP,facadeNormal(vec3(N.z,0.,-N.x)))+vB.x*37.;
  vec3 V=facadeNormal(uCam-vWP);
  vec3 refl=vec3(0.);
  #if TEXTURED==0
    if(y<-.015){
      alb=vec3(.14,.132,.125);
      return vec3(0.);
    }
    if(ty==6.)alb=vec3(.54,.54,.53);
    else if(ty==-4.)alb=mix(vec3(.51,.51,.49),vec3(.21,.20,.185),smoothstep(.025,.10,vFoot.x));
    else if(ty==-3.)alb=balconyFinish();
    else if(ty==-1.)alb=vec3(.32,.31,.30);
    else if(ty<=-2.)alb=equipmentFinish(N,ty);
    else {
      if (wall<.5) alb=roofFinish(ty);
      else {
        float side=facadeAxis(u,ww);
        refl=facade(alb,N,V,ty,side,vec2(u/ww,y/fh),mg,openness,dark);
      }
    }
  #else
    // 写真を残し、光を反射する高層部にだけカーテンウォールの細部を補う。
    if (wall>0. && ty>=0. && ty!=6.) {
      float high=smoothstep(38.,92.,H)*smoothstep(.09,.23,y/H);
      float glaze=0.;
      if(uFacadesReady && high>0. && ty!=5. && ty!=7. && ty!=1. && ty!=4.) {
        float k=fract(vB.x*12.47);
        int layer=k<.45?3:k>.67?5:4;
        vec3 sampleWall=wallSample(layer,vec2(u/1.66,y/fh),vB.x);
        glaze=high*wall*mix(.55,1.,dark)*(1.-smoothstep(1400.,2900.,length(vWP-uCam)));
        vec3 glassTint=mix(vec3(.55,.85,.84),vec3(.77,.84,1.04),fract(vB.x*27.81));
        alb=mix(alb,sampleWall*glassTint,.79*glaze);
      }
      alb*=1.+wall*uDay*(.03+.28*dark);
      refl=glassReflection(N,V,openness)*(mix(.025,.34,dark)+glaze*1.08)*wall*smoothstep(7.,35.,H);
    }
  #endif
  // 壁や屋根の微小な三角形で無効な色が出ても、大気散乱で周囲へ広げない。
  if(any(isnan(alb))||any(isinf(alb)))alb=vec3(.20,.21,.22);
  lum=dot(alb,vec3(.3,.59,.11));
  if(ty>-.5){
    float base=smoothstep(0.,min(H*.45,20.),max(0.,y));
    alb=mix(alb,vec3(lum),.22*uNight)/(1.+.47*lum);
    alb*=mix(vec3(.99,1.,1.02),vec3(.54,.65,.82),uNight)*mix(.65,1.,base);
  }
  vec3 bounce=openness*alb*vec3(.095,.116,.141)*(mix(1.,.56,uNight)+.61*uDay*wall)*uInvE;
  if(ty==6.) {
    // 放送塔の鉄骨は窓として扱わない。写真を下地に展望台の帯と投光を描く。
    float h=y/H;
    vec3 light=H>470.?mix(vec3(.2,.48,.98),vec3(.78,.905,1.),smoothstep(.21,.71,h))
                    :mix(vec3(1.,.30,.07),vec3(1.,.81,.51),smoothstep(.56,.96,h));
    float strip=H>470.?exp(-(h-.548)*(h-.548)*8281.)+exp(-(h-.707)*(h-.707)*27225.):0.;
    vec3 steel=alb*(.34+vec3(.1,.10,.08)*uDay);
    return bounce+steel*.54*uInvE+light*(steel*2.7+strip*1.22)*uGlow;
  }
  if(wall<=0.||uGlow<=0.||ty<-.5||uDay>.995)return refl+bounce;
  vec3 e=vec3(0.);
  if(ty>4.5&&ty<5.5){ // ライトアップ
    e=alb*vec3(1.,.66,.36)*(3.2*exp(-y/9.)+.7);
    vec2 sc=vec2(u/5.,y/5.); e+=winPat(sc,.7,vec2(.3,.28),1.,vec3(1.,.72,.42),vec3(1.,.72,.42))*.5;
  } else {
    // 階高を棟の高さに合わせ、夕方は住宅・客室から徐々に点灯。
    float early=(ty>.5&&ty<2.5) ? .52 : .72;
    lit*=mix(early,1.,uNight)*(.80+.36*fract(vB.x*17.));
    vec2 sc=vec2(u/ww,y/fh);
    e=winPat(sc,lit,mg,ty,c1,c2);
    e*=I*mix(.12,1.,dark)*(1.-smoothstep(H-2.2,H,y))*smoothstep(.35,1.5,y);
    e*=.54+.65*fract(vB.x*13.7);
    // 低層部の店舗と看板
    float g=(1.-smoothstep(4.2,5.2,y))*step(y,5.2)*step(ty,3.6)*smoothstep(.2,1.,y);
    vec3 sc3=mix(vec3(1.,.8,.55),.5+.5*cos(6.28*(vec3(0.,.33,.67)+h21(floor(vec2(u/9.,3.))+vB.x*17.))),.35);
    float shop=h21(floor(vec2(u/6.,7.))+vB.x);
    e+=g*sc3*step(.52,shop)*shop*.32*mix(.18,1.,dark);
  }
  // 1画素に何室も入る遠景では、窓一つの照度を壁全体に広げない。
  // 地区単位の明暗を残したまま、遠い棟から街の地明かりに馴染ませる。
  float away=smoothstep(1550.,5150.,length(vWP-uCam));
  float glow=mix(.052,.247,vnoise(vWP.xz/167.));
  float line=mix(1.,glow,away)*mix(.61,1.,openness);
  return bounce+refl+e*uGlow*wall*smoothstep(3.,6.,H)*line;
}
`;

// 高さ60m以上の建物の屋上に赤い点滅灯
class ObstacleLights {
  constructor(shared) {
    this.max=2304;
    this.tiles=new WeakMap();
    this.visible=new Set();
    this.dirty=true;
    this.pos = new Float32Array(this.max * 3); this.seed = new Float32Array(this.max * 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('aS', new BufferAttribute(this.seed, 2).setUsage(DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new Points(g, new ShaderMaterial({
      uniforms: { ...shared.uniforms, uPx: shared.px }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute vec2 aS; varying float vI; uniform float uTime,uPx;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
          float d=-mv.z; float ph=fract(uTime/1.5+aS.x); float blink=smoothstep(0.,.12,ph)*(1.-smoothstep(.42,.62,ph));
          vI=blink*(.86+.62*aS.y);
          gl_Position.z-=.000004*gl_Position.w;
          gl_PointSize=uPx*clamp(4700./d,2.8,16.); vI*=clamp(d/500.,.5,1.)*mix(1.,.6,smoothstep(1500.,6000.,d)); }`,
      fragmentShader: `varying float vI; uniform float uInvE,uNight;
        void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard;
          float c=exp(-r*7.)*1.6+exp(-r*2.2)*.22; gl_FragColor=vec4(vec3(1.,.05,.02)*c*vI*3.1*uInvE*smoothstep(.01,.65,uNight),1.); }`,
    }));
    this.points.frustumCulled = false; this.points.layers.enable(1); this.points.renderOrder = 5;
  }
  collect(q,x,y,z) {
    const s=[x+z,x-z,-x+z,-x-z];
    for(let k=0;k<4;k++) if(s[k]>q.top[k].s) q.top[k]={s:s[k],p:[x,y,z]};
  }
  register(scene,info) {
    const items=[];
    for(const q of info.values()){
      if(!q.top)continue;
      const kept=[];
      for(const t of q.top){
        if(t.p&&!kept.some(k=>Math.hypot(k[0]-t.p[0],k[2]-t.p[2])<10))kept.push(t.p);
      }
      items.push({key:q.key,points:kept,seed:q.seed,big:q.h>150?1:0});
    }
    if(items.length)this.tiles.set(scene,items);
  }
  show(scene,visible) {
    const list=this.tiles.get(scene);
    if(!list)return;
    if(visible)this.visible.add(list);
    else this.visible.delete(list);
    this.dirty=true;
  }
  // 粗いタイルの灯りを残すと、詳細モデルの側面や空中で点滅する。
  // 表示中のモデルの最上部だけを一つの描画にまとめ直す。
  update(night) {
    this.points.visible=night>.01;
    if(!this.dirty||!this.points.visible)return;
    this.dirty=false;
    let count=0;
    const seen=new Set();
    for(const list of this.visible)for(const item of list){
      if(seen.has(item.key))continue;
      seen.add(item.key);
      for(const p of item.points){
        if(count>=this.max)break;
        this.pos.set(p,count*3);this.pos[count*3+1]+=.92;
        this.seed[count*2]=item.seed;this.seed[count*2+1]=item.big;
        count++;
      }
    }
    const g=this.points.geometry;
    g.setDrawRange(0,count);
    g.attributes.position.needsUpdate=true;
    g.attributes.aS.needsUpdate=true;
  }
}
