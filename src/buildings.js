import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Matrix4, MeshLambertMaterial, Points, ShaderMaterial, Vector3, AdditiveBlending, DoubleSide } from 'three';
import { ecefToWorld, toLocal } from './geo.js';
import { regional } from './destinations.js';
import { HASH, HAZE } from './glsl.js';

// 横浜市の建物データには用途(bldg:usage)が入っていないため、位置・高さ・名称から種別を推定する
const OFFICE = 0, HOME = 1, HOTEL = 2, SHOP = 3, HOUSE = 4, LIGHTUP = 5, TOWER = 6;
const near = (lon, lat, r, type) => { const p = toLocal(lon, lat, 0); return { x: p.x, z: p.z, r, type }; };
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
function classify(x, z, h, name, seed) {
  if (name && /ホテル/.test(name)) return HOTEL;
  if (name && /病院/.test(name)) return HOTEL;
  for (const p of PLACES) if (Math.hypot(x - p.x, z - p.z) < p.r) return p.type;
  // みなとみらい中央〜臨港パーク側の高層は住宅が多い
  const homeBelt = !regional && x > -640 && x < -200 && z < -300 && z > -830;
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
        .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=facadeNormal(vNormal); if(dot(normal,vViewPosition)<0.) normal=-normal; vec3 nonPerturbedNormal=normal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          #if TEXTURED==0
            float sd=vB.x; diffuseColor.rgb=mix(mix(vec3(.27,.25,.23),vec3(.42,.39,.35),sd),vec3(.24,.24,.26),step(.7,fract(sd*7.3)));
            if(abs(facadeNormal(vWN).y)>.6) diffuseColor.rgb*=.72;
          #endif`)
        .replace('#include <opaque_fragment>', 'if(any(isnan(outgoingLight))||any(isinf(outgoingLight)))outgoingLight=diffuseColor.rgb*.32*uInvE; outgoingLight=harborHaze(outgoingLight,length(uCam-vWP));\n#include <opaque_fragment>')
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
      const g = mesh.geometry, p = g.attributes.position, b = g.attributes._batchid ?? g.attributes._feature_id_0;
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
  function deckTower(mesh,base,height) {
    const attr = new Float32Array(mesh.geometry.attributes.position.count*4);
    for(let i=0;i<attr.length;i+=4) attr.set([.54,base,height,OFFICE],i);
    mesh.geometry.setAttribute('aB',new BufferAttribute(attr,4));
    mesh.material=patch(mesh.material,false);
  }
  return { process, lights, deckTower };
}

const FRAG = /* glsl */`
varying vec3 vWP; varying vec3 vWN; varying vec4 vB;
uniform float uGlow, uNight; uniform samplerCube uSkyCube; uniform vec3 uCam;
${HASH}
${HAZE}
// 一部の細い三角形は法線の長さが 0。ハーフフロートの映り込みにも有限値だけを書く。
vec3 facadeNormal(vec3 n) {
  float d=dot(n,n);
  return d>1e-10 ? n*inversesqrt(d) : vec3(0.,1.,0.);
}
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
vec3 cityWindows(inout vec3 alb){
  vec3 N=facadeNormal(vWN); vec3 V=normalize(uCam-vWP); if(dot(N,V)<0.) N=-N;
  float ty=vB.w, y=vWP.y-vB.y, H=max(vB.z,1.);
  float wall=1.-smoothstep(.2,.45,abs(N.y));
  float lum=dot(alb,vec3(.3,.59,.11));
  float dark=1.-smoothstep(.06,.34,lum);
  #if TEXTURED==0
    dark=.55;
  #endif
  // 航空写真に焼き込まれた昼の陰影を圧縮し、日没後は壁面を青灰色に寄せる。
  if(ty>-.5){
    float base=smoothstep(0.,min(H*.45,24.),max(0.,y));
    alb=mix(alb,vec3(lum),.22*uNight)/(1.+.95*lum);
    alb*=mix(vec3(.95,.98,1.),vec3(.54,.65,.82),uNight)*mix(.64,1.,base);
  }
  // 空と街からの回り込み。逆光の壁にも写真のディテールを残す。
  vec3 bounce=alb*vec3(.17,.225,.32)*mix(1.,.56,uNight)*uInvE;
  vec3 refl=vec3(0.);
  if(wall>0.&&ty>-.5){ // ガラスへの空の映り込み
    vec3 R=reflect(-V,N); R.y=abs(R.y)+.02;
    float F=.065+.36*pow(1.-clamp(dot(N,V),0.,1.),4.);
    refl=textureLod(uSkyCube,normalize(R),1.5).rgb*F*mix(.10,.72,dark)*vec3(.72,.87,1.)*wall*smoothstep(12.,45.,H);
  }
  if(wall<=0.||uGlow<=0.||ty<-.5) return refl+bounce;
  vec3 T=facadeNormal(vec3(N.z,0.,-N.x));
  float u=dot(vWP,T)+vB.x*37.;
  float fh=4.1,ww=2.9,lit=.49,I=.84; vec2 mg=vec2(.10,.245); vec3 c1=vec3(1.,.65,.33),c2=vec3(.80,.92,1.);
  if(ty>.5&&ty<1.5){fh=3.05;ww=4.3;lit=.31;mg=vec2(.235,.215);I=1.18;c1=vec3(1.,.66,.36);c2=vec3(1.,.88,.68);}
  else if(ty>1.5&&ty<2.5){fh=3.3;ww=3.6;lit=.36;mg=vec2(.22,.22);I=1.26;c1=vec3(1.,.51,.20);c2=vec3(1.,.84,.61);}
  else if(ty>2.5&&ty<3.5){fh=4.4;ww=5.2;lit=.58;mg=vec2(.13,.23);I=.84;c1=vec3(1.,.84,.62);c2=vec3(.9,.96,1.);}
  else if(ty>3.5&&ty<4.5){fh=2.9;ww=4.2;lit=.28;mg=vec2(.28,.28);I=.68;c1=vec3(1.,.68,.38);c2=vec3(1.,.9,.74);}
  vec3 e=vec3(0.);
  if(ty>4.5&&ty<5.5){ // ライトアップ
    e=alb*vec3(1.,.66,.36)*(3.2*exp(-y/9.)+.7);
    vec2 sc=vec2(u/5.,y/5.); e+=winPat(sc,.7,vec2(.3,.28),1.,vec3(1.,.72,.42),vec3(1.,.72,.42))*.5;
  } else if(ty>5.5){ // 電波塔
    e=vec3(1.,.8,.6)*.10*step(.82,fract(y/18.))+alb*vec3(.5,.7,1.)*.35*smoothstep(.3,.9,y/H);
  } else {
    // 階高を棟の高さに合わせ、夕方は住宅・客室から徐々に点灯。
    fh=H/max(1.,floor(H/fh+.5));
    float early=(ty>.5&&ty<2.5) ? .52 : .72;
    lit*=mix(early,1.,uNight)*(.80+.36*fract(vB.x*17.));
    vec2 sc=vec2(u/ww,(y-.35)/fh);
    // 消灯中もガラスと外壁に反射率の差をつける。
    vec2 fw=clamp(fwidth(sc)*.5,.001,.23);
    vec2 frame=smoothstep(mg-fw,mg+fw,.5-abs(fract(sc)-.5));
    float detail=(1.-smoothstep(.14,.45,max(fw.x,fw.y)))*smoothstep(9.,24.,H);
    float glass=frame.x*frame.y;
    refl*=mix(1.,.38+glass*1.18,detail);
    bounce*=mix(1.,1.12-.67*glass,detail);
    e=winPat(sc,lit,mg,ty,c1,c2);
    e*=I*mix(.12,1.,dark)*(1.-smoothstep(H-2.2,H,y))*smoothstep(.35,1.5,y);
    e*=.54+.65*fract(vB.x*13.7);
    // 低層部の店舗と看板
    float g=(1.-smoothstep(4.2,5.2,y))*step(y,5.2)*step(ty,3.6)*smoothstep(.2,1.,y);
    vec3 sc3=mix(vec3(1.,.8,.55),.5+.5*cos(6.28*(vec3(0.,.33,.67)+h21(floor(vec2(u/9.,3.))+vB.x*17.))),.35);
    float shop=h21(floor(vec2(u/6.,7.))+vB.x);
    e+=g*sc3*step(.52,shop)*shop*.32*mix(.18,1.,dark);
  }
  return bounce+refl+e*uGlow*wall*smoothstep(3.,6.,H);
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
