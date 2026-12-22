import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Matrix4, MeshLambertMaterial, Points, ShaderMaterial, Vector3, AdditiveBlending, DoubleSide } from 'three';
import { ecefToWorld, toLocal } from './geo.js';
import { HASH } from './glsl.js';

// 横浜市の建物データには用途(bldg:usage)が入っていないため、位置・高さ・名称から種別を推定する
const OFFICE = 0, HOME = 1, HOTEL = 2, SHOP = 3, HOUSE = 4, LIGHTUP = 5, TOWER = 6;
const near = (lon, lat, r, type) => { const p = toLocal(lon, lat, 0); return { x: p.x, z: p.z, r, type }; };
const PLACES = [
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
function classify(x, z, h, name, seed) {
  if (name && /ホテル/.test(name)) return HOTEL;
  if (name && /病院/.test(name)) return HOTEL;
  for (const p of PLACES) if (Math.hypot(x - p.x, z - p.z) < p.r) return p.type;
  // みなとみらい中央〜臨港パーク側の高層は住宅が多い
  const homeBelt = x > -640 && x < -200 && z < -300 && z > -830;
  if (h > 45) return homeBelt ? HOME : (h > 60 && x < -1000 && seed > 0.6 ? HOTEL : (x > 700 && h > 60 && seed > 0.45 ? HOTEL : OFFICE));
  if (h < 11) return HOUSE;
  return seed < 0.42 ? OFFICE : seed < 0.78 ? HOME : SHOP;
}

// GPUへ送り終えた画像はCPU側から手放す
function releaseImage(t) { const i = t.image; if (i && i.close) { const s = { width: i.width, height: i.height }; i.close(); t.source.data = s; t.onUpdate = null; } }

export function createBuildingSystem(shared) {
  const lights = new ObstacleLights(shared);
  const plain = [new Color(0x8f8a84), new Color(0xa39c92), new Color(0x7d7d80), new Color(0xb0aaa0), new Color(0x8c7f74)].map(c => c);
  const M = new Matrix4(), v = new Vector3();

  function patch(material, textured) {
    const m = new MeshLambertMaterial({ map: material.map || null, color: 0xffffff, side: DoubleSide });
    m.defines = { TEXTURED: textured ? 1 : 0 };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, shared.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aB; varying vec3 vWP; varying vec3 vWN; varying vec4 vB;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz; vWN=mat3(modelMatrix)*normal; vB=aB;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG)
        .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); if(dot(normal,vViewPosition)<0.) normal=-normal; vec3 nonPerturbedNormal=normal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          #if TEXTURED==0
            float sd=vB.x; diffuseColor.rgb=mix(mix(vec3(.27,.25,.23),vec3(.42,.39,.35),sd),vec3(.24,.24,.26),step(.7,fract(sd*7.3)));
            if(abs(normalize(vWN).y)>.6) diffuseColor.rgb*=.72;
          #endif`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += cityWindows(diffuseColor.rgb);`);
    };
    m.customProgramCacheKey = () => 'bldg' + (textured ? 1 : 0);
    return m;
  }

  function process(scene, plainOnly) {
    scene.updateMatrixWorld(true);
    const bt = scene.batchTable;
    const col = k => { try { return bt ? (bt.getPropertyArray ? bt.getPropertyArray(k) : null) : null; } catch { return null; } };
    const hs = col('bldg:measuredHeight'), names = col('gml:name'), ids = col('gml_id');
    const meshes = [];
    scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    // 棟ごとの範囲を求める
    const info = new Map();
    const per = meshes.map(mesh => {
      M.multiplyMatrices(ecefToWorld, mesh.matrixWorld);
      const g = mesh.geometry, p = g.attributes.position, b = g.attributes._batchid;
      if (!g.attributes.normal) g.computeVertexNormals();
      const wp = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(M);
        wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z;
        const id = b ? Math.round(b.getX(i)) : 0;
        let q = info.get(id);
        if (!q) info.set(id, q = { lo: 1e9, hi: -1e9, x: 0, z: 0, n: 0 });
        if (v.y < q.lo) q.lo = v.y; if (v.y > q.hi) q.hi = v.y;
        q.x += v.x; q.z += v.z; q.n++;
      }
      return { mesh, wp, p, b };
    });
    for (const [id, q] of info) {
      q.x /= q.n; q.z /= q.n;
      q.h = q.hi - q.lo;
      const s = Math.sin(q.x * 12.9898 + q.z * 78.233) * 43758.5453; q.seed = s - Math.floor(s);
      const name = names ? names[id] : '';
      q.type = plainOnly ? -1 : classify(q.x, q.z, Math.max(q.h, hs ? +hs[id] || 0 : 0), name, q.seed);
      q.key = ids ? ids[id] : null;
    }
    for (const { mesh, wp, p, b } of per) {
      const a = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) {
        const q = info.get(b ? Math.round(b.getX(i)) : 0);
        a[i * 4] = q.seed; a[i * 4 + 1] = q.lo; a[i * 4 + 2] = q.h; a[i * 4 + 3] = q.type;
      }
      mesh.geometry.setAttribute('aB', new BufferAttribute(a, 4));
      const old = mesh.material; const tex = !!old.map;
      if (old.map) { old.map.anisotropy = shared.anisotropy; old.map.onUpdate = releaseImage; }
      mesh.material = patch(old, tex); old.dispose();
      mesh.layers.enable(1);
      if (!plainOnly) for (const [id, q] of info) if (q.h >= 60 && q.h < 400) lights.collect(q, wp, b, id);
    }
    if (!plainOnly) for (const q of info.values()) if (q.top) lights.commit(q);
    return info.size;
  }
  return { process, lights };
}

const FRAG = /* glsl */`
varying vec3 vWP; varying vec3 vWN; varying vec4 vB;
uniform float uGlow, uNight; uniform samplerCube uSkyCube; uniform vec3 uCam;
${HASH}
float litCell(vec2 c,float lit,float ty){
  if(ty<.5) return step(h21(vec2(floor(c.x/7.)+vB.x*91.,c.y)),lit)*step(h21(c+vB.x*57.),.93);
  return step(h21(c+vB.x*57.),lit);
}
vec3 winPat(vec2 sc,float k,float lit,vec2 mg,float ty,vec3 c1,vec3 c2,vec2 fw){
  vec2 q=sc/k, c=floor(q), f=fract(q);
  float r=h21(c+vB.x*31.7+k*3.1);
  vec3 col=mix(c1,c2,step(.62,fract(r*7.77)));
  float cover=(1.-2.*mg.x)*(1.-2.*mg.y);
  if(k<1.5){
    vec2 w=smoothstep(mg-fw,mg+fw,f)*smoothstep(mg-fw,mg+fw,1.-f);
    float on=litCell(c,lit,ty);
    float inner=.72+.5*f.y*(1.-.6*step(1.5,ty));
    return col*w.x*w.y*(on*(.45+.95*r)*inner+(1.-on)*.012);
  }
  float sdv=sqrt(lit*(1.-lit))/k*1.8;
  return col*cover*clamp(lit+(r-.5)*3.2*sdv,0.,1.)*.9;
}
vec3 cityWindows(vec3 alb){
  vec3 N=normalize(vWN); vec3 V=normalize(uCam-vWP); if(dot(N,V)<0.) N=-N;
  float ty=vB.w, y=vWP.y-vB.y, H=max(vB.z,1.);
  float wall=1.-smoothstep(.2,.45,abs(N.y));
  float lum=dot(alb,vec3(.3,.59,.11));
  float dark=1.-smoothstep(.06,.34,lum);
  #if TEXTURED==0
    dark=.55;
  #endif
  vec3 refl=vec3(0.);
  if(wall>0.&&ty>-.5){ // ガラスへの空の映り込み
    vec3 R=reflect(-V,N); R.y=abs(R.y)+.02;
    float F=.05+.75*pow(1.-max(dot(N,V),0.),4.);
    refl=textureLod(uSkyCube,normalize(R),1.5).rgb*F*mix(.25,1.,dark)*wall*smoothstep(12.,45.,H);
  }
  if(wall<=0.||uGlow<=0.||ty<-.5) return refl;
  vec3 T=normalize(vec3(N.z,0.,-N.x));
  float u=dot(vWP,T)+vB.x*37.;
  float fh=4.1,ww=2.9,lit=.64,I=.72; vec2 mg=vec2(.08,.24); vec3 c1=vec3(1.,.84,.62),c2=vec3(.93,.95,.96);
  if(ty>.5&&ty<1.5){fh=3.05;ww=4.6;lit=.44;mg=vec2(.24,.24);I=1.05;c1=vec3(1.,.66,.36);c2=vec3(1.,.88,.68);}
  else if(ty>1.5&&ty<2.5){fh=3.3;ww=4.0;lit=.5;mg=vec2(.2,.24);I=.95;c1=vec3(1.,.7,.4);c2=vec3(1.,.82,.58);}
  else if(ty>2.5&&ty<3.5){fh=4.4;ww=5.2;lit=.8;mg=vec2(.08,.22);I=1.1;c1=vec3(1.,.84,.62);c2=vec3(.9,.96,1.);}
  else if(ty>3.5&&ty<4.5){fh=2.9;ww=4.2;lit=.36;mg=vec2(.28,.28);I=.9;c1=vec3(1.,.68,.38);c2=vec3(1.,.9,.74);}
  vec3 e=vec3(0.);
  if(ty>4.5&&ty<5.5){ // ライトアップ
    e=alb*vec3(1.,.66,.36)*(3.2*exp(-y/9.)+.7);
    vec2 sc=vec2(u/5.,y/5.); e+=winPat(sc,1.,.7,vec2(.3,.28),1.,vec3(1.,.72,.42),vec3(1.,.72,.42),fwidth(sc)+1e-4)*.5;
  } else if(ty>5.5){ // 電波塔
    e=vec3(1.,.8,.6)*.10*step(.82,fract(y/18.))+alb*vec3(.5,.7,1.)*.35*smoothstep(.3,.9,y/H);
  } else {
    vec2 sc=vec2(u/ww,y/fh); vec2 fw=max(fwidth(sc),vec2(1e-4));
    float lod=max(0.,log2(max(fw.x,fw.y)*1.7)); float l0=min(floor(lod),6.),lf=clamp(lod-l0,0.,1.);
    e=mix(winPat(sc,exp2(l0),lit,mg,ty,c1,c2,fw),winPat(sc,exp2(l0+1.),lit,mg,ty,c1,c2,fw),lf);
    e*=I*mix(.35,1.,dark)*smoothstep(H,H-2.2,y);
    float bright=.38+.85*fract(vB.x*13.7); e*=bright;
    // 低層部の店舗と看板
    float g=(1.-smoothstep(4.2,5.2,y))*step(y,5.2)*step(ty,3.6);
    vec3 sc3=mix(vec3(1.,.8,.55),.5+.5*cos(6.28*(vec3(0.,.33,.67)+h21(floor(vec2(u/9.,3.))+vB.x*17.))),.35);
    e+=g*sc3*(.35+.7*h21(floor(vec2(u/6.,7.))+vB.x))*.8;
  }
  return refl+e*uGlow*wall;
}
`;

// 高さ60m以上の建物の屋上に赤い点滅灯
class ObstacleLights {
  constructor(shared) {
    this.max = 1200; this.count = 0; this.seen = new Set();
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
          float k=mix(blink,1.,aS.y*.0); vI=k*(1.+.8*aS.y);
          gl_Position.z-=.0004*gl_Position.w;
          gl_PointSize=uPx*clamp(6200./d,3.6,20.); vI*=clamp(d/500.,.5,1.)*mix(1.,.6,smoothstep(1500.,6000.,d)); }`,
      fragmentShader: `varying float vI; uniform float uInvE,uNight;
        void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard;
          float c=exp(-r*7.)*1.6+exp(-r*2.2)*.22; gl_FragColor=vec4(vec3(1.,.05,.02)*c*vI*5.*uInvE*(.35+.65*uNight),1.); }`,
    }));
    this.points.frustumCulled = false; this.points.layers.enable(1); this.points.renderOrder = 5;
  }
  collect(q, wp, b, id) {
    if (this.seen.has(q.key)) return;
    q.top = q.top || [-1e9, -1e9, -1e9, -1e9].map(s => ({ s, p: null }));
    const th = q.hi - Math.max(2, q.h * 0.015);
    for (let i = 0; i < wp.length / 3; i++) {
      if (b && Math.round(b.getX(i)) !== id) continue;
      const y = wp[i * 3 + 1]; if (y < th) continue;
      const x = wp[i * 3], z = wp[i * 3 + 2], s = [x + z, x - z, -x + z, -x - z];
      for (let k = 0; k < 4; k++) if (s[k] > q.top[k].s) q.top[k] = { s: s[k], p: [x, y, z] };
    }
  }
  commit(q) {
    if (this.seen.has(q.key)) return; if (q.key) this.seen.add(q.key);
    const kept = [];
    for (const t of q.top) if (t.p && !kept.some(k => Math.hypot(k[0] - t.p[0], k[2] - t.p[2]) < 9)) kept.push(t.p);
    for (const p of kept) this.add(p[0], p[1] + 1.2, p[2], q.seed, q.h > 150 ? 1 : 0);
  }
  add(x, y, z, seed, big) {
    if (this.count >= this.max) return;
    this.pos.set([x, y, z], this.count * 3); this.seed.set([seed, big], this.count * 2); this.count++;
    const g = this.points.geometry; g.setDrawRange(0, this.count);
    g.attributes.position.needsUpdate = true; g.attributes.aS.needsUpdate = true;
  }
}
