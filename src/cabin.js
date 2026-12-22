import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, MeshDepthMaterial, PCFShadowMap, Group, HemisphereLight, Mesh, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, RingGeometry, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3 } from 'three';
import { HASH } from './glsl.js';

// 機体の外形（自作の断面曲線。特定の機種には似せていない）
const Zf = -1.98, Zr = 2.5;
function section(z) {
  let w, h, cy, n;
  if (z < -.35) { const u = Math.min(1, (-.35 - z) / (-.35 - Zf)); const k = Math.sqrt(Math.max(0, 1 - Math.pow(u, 2.5))); w = .80 * Math.pow(k, .85); h = .86 * Math.pow(k, .92); cy = .90 - .40 * Math.pow(u, 1.5); n = 2.7 - .6 * u; }
  else if (z < .95) { w = .80; h = .86; cy = .90; n = 2.7; }
  else { const u = Math.min(1, (z - .95) / (Zr - .95)), s = u * u * (3 - 2 * u); w = .80 + (.17 - .80) * s; h = .86 + (.19 - .86) * s; cy = .90 + .32 * s; n = 2.7 - .7 * s; }
  return { w, h, cy, n };
}
// th: 0=天井 → ±π=床
function surf(z, th, inset, out) {
  const { w, h, cy, n } = section(z), c = Math.cos(th), s = Math.sin(th), p = 2 / n;
  out.set(Math.sign(s) * Math.pow(Math.abs(s), p) * Math.max(.001, w - inset), cy + Math.sign(c) * Math.pow(Math.abs(c), p) * Math.max(.001, h - inset), z);
  return out;
}
const NZ = 150, NT = 160;
function shell(inset, door) {
  const pos = [], uv = [], nor = [], idx = [], a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
  const z0 = door ? -.62 : Zf + .002, z1 = door ? .50 : Zr, nz = door ? 48 : NZ, t0 = door ? -2.36 : -Math.PI, t1 = door ? -.36 : Math.PI, nt = door ? 60 : NT;
  for (let i = 0; i <= nz; i++) for (let j = 0; j <= nt; j++) {
    const z = z0 + (z1 - z0) * i / nz, th = t0 + (t1 - t0) * j / nt, e = .004;
    surf(z, th, inset, a); surf(Math.min(Zr, z + e), th, inset, b); surf(z, th + e, inset, c); d.crossVectors(b.sub(a), c.sub(a)); if (d.lengthSq() < 1e-14) d.set(0, 0, z < 0 ? -1 : 1); d.normalize(); if (d.x * a.x + d.y * (a.y - .9) < 0) d.negate();
    pos.push(a.x, a.y, a.z); nor.push(d.x, d.y, d.z); uv.push(z, th);
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) { const k = i * (nt + 1) + j; idx.push(k, k + 1, k + nt + 1, k + 1, k + nt + 2, k + nt + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); return g;
}
// 窓の形。sd<0 が開口
const SHAPES = /* glsl */`
float gX;
float rb(vec2 p,vec2 a,vec2 b,float r){ vec2 c=(a+b)*.5,h=abs(b-a)*.5-r; vec2 q=abs(p-c)-h; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float frontGlass(vec2 p){ float t=abs(p.y); float sl=(p.x+.62)*.26; return max(rb(vec2(p.x,t+sl),vec2(-1.93,-.6),vec2(-.70,1.66),.10),.030-abs(gX)); }
float chin(vec2 p){ return rb(vec2(p.x,abs(p.y)),vec2(-1.66,1.98),vec2(-1.04,2.55),.10); }
float skylight(vec2 p){ return rb(vec2(p.x,abs(p.y)),vec2(-.42,.10),vec2(.34,.44),.07); }
float doorGlass(vec2 p){ return rb(vec2(p.x,abs(p.y)),vec2(-.555,.52),vec2(.405,1.70),.13); }
float rearGlass(vec2 p){ return rb(vec2(p.x,abs(p.y)),vec2(.62,.56),vec2(1.36,1.62),.15); }
float doorHole(vec2 p){ return rb(vec2(p.x,-p.y),vec2(-.61,.37),vec2(.49,2.35),.16); }
float bodyGlass(vec2 p){ float d=min(min(frontGlass(p),chin(p)),min(rearGlass(p),skylight(p))); if(p.y>0.) d=min(d,doorGlass(p)); return d; }
`;
function skin(inset, inner, isDoor, U) {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: inner ? .92 : .32, metalness: inner ? 0 : .1, side: DoubleSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=uv; vL=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; varying vec3 vL;\n${HASH}\n${SHAPES}`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); if(dot(normal,vViewPosition)<0.) normal=-normal; vec3 nonPerturbedNormal=normal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        gX=vL.x; float g=${isDoor ? 'doorGlass(vQ)' : 'bodyGlass(vQ)'}; ${isDoor ? 'if(doorHole(vQ)>-.012||g<0.) discard;' : 'if(g<0.||doorHole(vQ)<0.) discard; g=min(g,abs(doorHole(vQ)));'}
        ${inner ? `vec3 c=mix(vec3(.20,.203,.21),vec3(.36,.36,.345),smoothstep(1.35,1.75,vL.y)); c*=.86+.22*h21(floor(vQ*vec2(420.,300.))); float seam=min(abs(fract(vQ.x*1.6)-.5),1.); c*=1.-.25*smoothstep(.012,.0,abs(seam-.5)*.0+abs(fract(vQ.x*1.1+.13)-.5)); c=mix(vec3(.012),c,smoothstep(.006,.03,g));`
    : `vec3 c=vec3(.80,.81,.80); float st=vL.y-.62-.12*sin((vL.z+1.)*1.1); c=mix(c,vec3(.045,.10,.20),smoothstep(.02,.0,st)); c=mix(c,vec3(.80,.42,.10),smoothstep(.012,.0,abs(st-.045)-.012)); c=mix(vec3(.015),c,smoothstep(.010,.028,g));`}
        diffuseColor.rgb=c;`);
  };
  m.customProgramCacheKey = () => 'skin' + inner + isDoor; return m;
}
function skinDepth(isDoor) {
  const m = new MeshDepthMaterial(); m.side = DoubleSide;
  m.onBeforeCompile = s => { s.vertexShader = 'varying vec2 vQ; varying vec3 vL;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=uv; vL=position;'); s.fragmentShader = `varying vec2 vQ; varying vec3 vL;\n${SHAPES}\n` + s.fragmentShader.replace('void main() {', `void main() { gX=vL.x; ${isDoor ? 'if(doorHole(vQ)>-.012||doorGlass(vQ)<0.) discard;' : 'if(bodyGlass(vQ)<0.||doorHole(vQ)<0.) discard;'}`); };
  m.customProgramCacheKey = () => 'skinD' + isDoor; return m;
}
function glass(isDoor, U) {
  return new ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: 'varying vec2 vQ; varying vec3 vL,vN; uniform vec3 uEye; void main(){ vQ=uv; vL=(modelMatrix*vec4(position,1.)).xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*vec4(vL,1.); }',
    fragmentShader: `varying vec2 vQ; varying vec3 vL,vN; uniform vec3 uEye,uSunB,uSunC,uAmbC; uniform float uInvE,uNight,uTime; uniform sampler2D uPanel; uniform float uIn;
      ${HASH}
      ${SHAPES}
      void main(){ gX=vL.x;
        float g=${isDoor ? 'doorGlass(vQ)' : 'bodyGlass(vQ)'}; if(g>0.${isDoor ? '' : '||doorHole(vQ)<0.'}) discard;
        vec3 V=normalize(vL-uEye), N=normalize(vN); if(dot(N,V)>0.) N=-N; float c=max(dot(-V,N),0.); float F=.045+.75*pow(1.-c,4.5);
        vec3 R=reflect(V,N), e=vec3(0.);
        // 計器盤の映り込み（平面 z=-1.16 との交点から計器の絵を拾う）
        vec3 po=vec3(.13,.67,-1.17); vec3 pn=normalize(vec3(0.,.42,1.)); float dn=dot(R,pn); 
        if(abs(dn)>1e-3){ float t=dot(po-vL,pn)/dn; if(t>0.){ vec3 h=vL+R*t-po; vec2 q=vec2(h.x/.86,dot(h,normalize(vec3(0.,1.,-.42)))/.40)+.5; if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.) e+=texture2D(uPanel,q).rgb*${isDoor ? '.38' : '.7'}; } }
        // 室内のぼんやりした映り込み。白いシャツと座席の輪郭
        float seat=smoothstep(.55,.1,length((vL.xz+R.xz*.7)-vec2(-.35,.25)))*smoothstep(-.2,.35,R.y+.2); e+=vec3(.075,.07,.065)*seat; e+=vec3(.020,.022,.028)*(1.-abs(R.y));
        vec3 col=e*F*uInvE*(.25+1.0*uNight)*uIn;
        // 拭き跡と細かい傷。低い光で浮かぶ
        vec2 w=vQ*vec2(3.2,2.3); float arc=vnoise(vec2(length(w-vec2(-1.,4.5))*26.,atan(w.y-4.5,w.x+1.)*3.)); float scr=smoothstep(.86,.99,arc)*vnoise(vQ*9.);
        float dust=smoothstep(.985,1.,h21(floor(vQ*vec2(520.,380.))));
        float toSun=pow(max(dot(V,uSunB),0.),10.); col+=uSunC*(scr*.010+dust*.018+.0012)*toSun*uIn; col+=uAmbC*(scr*.010+dust*.022+.004)*uIn;
        float edge=smoothstep(-.05,0.,g); col+=uAmbC*edge*.02;
        gl_FragColor=vec4(col,1.);
      }`,
  });
}
// 開口部の縁（内張りと外板の間）を埋める帯
function rim(loop, insetA, insetB) {
  const pos = [], idx = [], a = new Vector3();
  loop.forEach(([z, th]) => { surf(z, th, insetA, a); pos.push(a.x, a.y, a.z); surf(z, th, insetB, a); pos.push(a.x, a.y, a.z); });
  const n = loop.length; for (let i = 0; i < n; i++) { const p = i * 2, q = ((i + 1) % n) * 2; idx.push(p, q, p + 1, q, q + 1, p + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const rloop = (z0, t0, z1, t1, r, f = (z, t) => [z, t]) => { const o = [], c = [[z1 - r, t1 - r, 0], [z0 + r, t1 - r, 1], [z0 + r, t0 + r, 2], [z1 - r, t0 + r, 3]]; for (const [cz, ct, k] of c) for (let i = 0; i <= 10; i++) { const a = (k + i / 10) * Math.PI / 2; o.push([cz + Math.cos(a) * r, ct + Math.sin(a) * r]); }
  const d = []; o.forEach((p, i) => { const q = o[(i + 1) % o.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / .03)); for (let j = 0; j < n; j++) d.push(f(p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n)); }); return d; };
const thAt = (z, x) => { const { w, n } = section(z); return Math.asin(Math.min(1, Math.pow(Math.min(1, x / Math.max(.02, w)), n / 2))); };

export function createCabin(shared) {
  const scene = new Scene(), root = new Group(); scene.add(root);
  const U = { uEye: { value: new Vector3() }, uSunB: { value: new Vector3() }, uSunC: { value: new Color() }, uAmbC: { value: new Color() }, uInvE: shared.uniforms.uInvE, uNight: shared.uniforms.uNight, uTime: shared.uniforms.uTime, uPanel: { value: null }, uIn: { value: 0 } };
  const inst = instruments(); U.uPanel.value = inst.tex;
  root.add(new Mesh(shell(0, false), skin(0, false, false, U)), new Mesh(shell(.045, false), skin(.045, true, false, U)));
  const rubber = new MeshLambertMaterial({ color: 0x101112, side: DoubleSide });
  const fg = s => rloop(-1.93, -.6, -.70, 1.66, .10, (z, t) => [z, s * Math.max(thAt(z, .030), t - (z + .62) * .26)]);
  for (const s of [-1, 1]) { root.add(new Mesh(rim(fg(s), -.004, .05), rubber)); root.add(new Mesh(rim(rloop(-1.66, 1.98, -1.04, 2.55, .10, (z, t) => [z, s * t]), -.004, .05), rubber)); root.add(new Mesh(rim(rloop(.62, .56, 1.36, 1.62, .15, (z, t) => [z, s * t]), -.004, .05), rubber)); root.add(new Mesh(rim(rloop(-.42, .10, .34, .44, .07, (z, t) => [z, s * t]), -.004, .05), rubber)); }
  root.add(new Mesh(rim(rloop(-.555, .52, .405, 1.70, .13), -.004, .05), rubber));
  root.add(new Mesh(rim(rloop(-.61, .37, .49, 2.35, .16, (z, t) => [z, -t]), .0, .05), rubber));
  const bodyGlass = new Mesh(shell(.02, false), glass(false, U)); bodyGlass.renderOrder = 10; root.add(bodyGlass);
  // 左前ドア（前縁が蝶番）
  const hinge = new Vector3(-.795, .9, -.61), door = new Group(), dIn = new Group(); door.position.copy(hinge); dIn.position.copy(hinge).negate(); door.add(dIn); root.add(door);
  dIn.add(new Mesh(shell(0, true), skin(0, false, true, U)), new Mesh(shell(.04, true), skin(.04, true, true, U)), new Mesh(rim(rloop(-.555, .52, .405, 1.70, .13, (z, t) => [z, -t]), -.004, .045), rubber), new Mesh(rim(rloop(-.60, .38, .48, 2.34, .16, (z, t) => [z, -t]), .0, .045), rubber));
  const dg = new Mesh(shell(.02, true), glass(true, U)); dg.renderOrder = 10; dIn.add(dg);
  const dark = new MeshStandardMaterial({ color: 0x1d1e20, roughness: .85 }), leather = new MeshStandardMaterial({ color: 0x3a3430, roughness: .72 }), metal = new MeshStandardMaterial({ color: 0x777a7d, roughness: .4, metalness: .6 });
  const add = (g, m, x, y, z, rx = 0, ry = 0, rz = 0, p = root) => { const o = new Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); p.add(o); return o; };
  add(new BoxGeometry(.05, .035, .16), dark, -.70, .92, .08, 0, 0, 0, dIn); add(new BoxGeometry(.05, .05, .34), dark, -.715, .66, -.06, 0, 0, 0, dIn);
  // 床・座席
  add(new BoxGeometry(1.30, .03, 2.5), new MeshStandardMaterial({ color: 0x26282a, roughness: .95 }), 0, .27, -.1);
  const seat = (x, z) => { const s = new Group(); s.position.set(x, 0, z); root.add(s); add(new BoxGeometry(.50, .15, .48, 1, 1, 1), leather, 0, .56, -.02, .06, 0, 0, s); add(new CapsuleGeometry(.075, .36, 4, 12), leather, 0, .60, -.25, 0, 0, Math.PI / 2, s); const b = add(new BoxGeometry(.48, .66, .11), leather, 0, .93, .27, .20, 0, 0, s); for (const e of [-.2, .2]) add(new CapsuleGeometry(.05, .5, 4, 10), leather, e, 0, .05, 0, 0, 0, b); add(new BoxGeometry(.27, .17, .09), leather, 0, 1.36, .37, .2, 0, 0, s); add(new BoxGeometry(.42, .24, .4), dark, 0, .4, 0, 0, 0, 0, s); };
  seat(-.37, .16); seat(.37, .16); seat(-.37, 1.02); seat(.37, 1.02);
  // 計器盤と中央の台
  const panel = add(new PlaneGeometry(.86, .40), new ShaderMaterial({ uniforms: { t: { value: inst.tex }, uInvE: U.uInvE, uNight: U.uNight, uAmbC: U.uAmbC }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform float uInvE,uNight; uniform vec3 uAmbC; void main(){ vec3 c=texture2D(t,v).rgb; c*=c; gl_FragColor=vec4(c*uInvE*(.95-.35*uNight)+uAmbC*.02,1.); }' }), .13, .67, -1.17, -.40);
  const housing = add(new BoxGeometry(.90, .44, .14), dark, .13, .655, -1.255, -.40); const vis = add(new BoxGeometry(.94, .018, .22), dark, .13, .868, -1.235, .10); const top = add(new BoxGeometry(.88, .016, .50), dark, .13, .835, -1.54, -.05);
  add(new BoxGeometry(.24, .26, .52), dark, .0, .40, -.90, .12); add(new BoxGeometry(.20, .015, .44), metal, .0, .545, -.88, .12);
  for (let i = 0; i < 10; i++) add(new CylinderGeometry(.008, .008, .02, 8), metal, -.06 + (i % 5) * .03, .56 - Math.floor(i / 5) * .0, -.80 - Math.floor(i / 5) * .12, .1);
  // 操縦桿（操縦士側）
  add(new CylinderGeometry(.014, .018, .55, 10), dark, .37, .58, -.42, -.35); const grip = add(new CapsuleGeometry(.021, .1, 4, 10), dark, .37, .86, -.52, -.2);
  // 操縦士。装飾のない簡素な人形
  const suit = new MeshStandardMaterial({ color: 0xb9c0c8, roughness: .95 }), skinM = new MeshStandardMaterial({ color: 0x8a6550, roughness: .8 }), hat = new MeshStandardMaterial({ color: 0x15171a, roughness: .45 });
  const pilot = new Group(); pilot.position.set(.37, 0, .12); root.add(pilot);
  const torso = add(new CapsuleGeometry(.165, .32, 8, 20), suit, 0, .90, .02, .08, 0, 0, pilot); torso.scale.set(1.18, 1, .78);
  const head = new Group(); head.position.set(0, 1.29, -.02); pilot.add(head); add(new SphereGeometry(.098, 24, 18), skinM, 0, 0, 0, 0, 0, 0, head).scale.set(.9, 1.15, 1.02); add(new SphereGeometry(.104, 28, 16, 0, 7, 0, 1.75), hat, 0, .014, .012, 0, 0, 0, head).scale.set(.95, 1.12, 1.08);
  for (const s of [-1, 1]) { add(new CylinderGeometry(.034, .038, .034, 20), hat, s * .094, -.004, .008, 0, 0, Math.PI / 2, head); } add(new CapsuleGeometry(.006, .09, 3, 6), hat, -.06, -.07, -.09, Math.PI / 2, .5, 0, head);
  const arm = (x0, y0, z0, x1, y1, z1, r) => { const a = new Vector3(x0, y0, z0), b = new Vector3(x1, y1, z1), o = new Mesh(new CapsuleGeometry(r, a.distanceTo(b), 4, 12), suit); o.position.copy(a).lerp(b, .5); o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()); pilot.add(o); };
  arm(-.19, 1.06, .02, -.22, .80, -.14, .048); arm(-.22, .80, -.14, -.25, .62, -.36, .04); arm(.19, 1.06, .02, .21, .84, -.18, .048); arm(.21, .84, -.18, .04, .80, -.58, .04); arm(-.09, .62, -.05, -.12, .60, -.5, .075); arm(.09, .62, -.05, .12, .60, -.5, .075);
  // 脚・尾部・回転翼
  for (const s of [-1, 1]) { add(new CylinderGeometry(.032, .032, 2.6, 12), metal, s * .86, -.33, -.2, Math.PI / 2); for (const z of [-.75, .55]) add(new CylinderGeometry(.026, .026, .62, 10), metal, s * .72, -.10, z, 0, 0, s * -.55); }
  add(new CylinderGeometry(.10, .18, 3.2, 20), new MeshStandardMaterial({ color: 0xcfd0cd, roughness: .35 }), 0, 1.24, 4.0, Math.PI / 2 + .02); add(new BoxGeometry(.04, .9, .42), new MeshStandardMaterial({ color: 0x0c1a33, roughness: .4 }), 0, 1.6, 5.5, .35);
  add(new CylinderGeometry(.045, .06, .52, 16), metal, 0, 2.08, .35); add(new CylinderGeometry(.13, .13, .09, 20), dark, 0, 2.30, .35); const cowl = add(new SphereGeometry(1, 36, 14, 0, 7, 0, Math.PI / 2), new MeshStandardMaterial({ color: 0xcfd0cd, roughness: .35 }), 0, 1.70, .85); cowl.scale.set(.40, .26, 1.15); const cowl2 = add(new SphereGeometry(1, 28, 12, 0, 7, 0, Math.PI / 2), new MeshStandardMaterial({ color: 0x0c1a33, roughness: .4 }), 0, 1.86, .40); cowl2.scale.set(.15, .17, .38);
  const blade = new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uSpin: { value: 0 }, uAmbC: U.uAmbC, uA: { value: 1 } }, vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 p; uniform float uSpin,uA; uniform vec3 uAmbC; void main(){ float r=length(p),a=atan(p.y,p.x); float w=0.; for(int i=0;i<3;i++){ float d=mod(a-uSpin-float(i)*2.0944+3.14159,6.28318)-3.14159; w+=exp(-pow(d*r/(.35+.16*r),2.)); } float al=(.030+.26*w)*smoothstep(5.1,3.6,r)*smoothstep(.25,.5,r)*uA; gl_FragColor=vec4(uAmbC*.05,al); }' });
  const disc = new Mesh(new RingGeometry(.2, 5.1, 72, 1), blade); disc.rotation.x = -Math.PI / 2; disc.position.set(0, 2.30, .35); disc.renderOrder = 4; root.add(disc);
  // 照明
  const hemi = new HemisphereLight(0xffffff, 0x222222, 1), sun = new DirectionalLight(0xffffff, 1), glow = new PointLight(0xa8c4ff, 0, 2.6, 1.6), dome = new PointLight(0xffc489, 0, 3, 1.7); sun.position.set(0, 1, 0); glow.position.set(.13, .96, -.50); dome.position.set(0, 1.64, .55); scene.add(hemi, sun, sun.target, glow, dome);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 2; Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 20 }); sun.shadow.bias = -.006; sun.shadow.normalBias = .03; sun.target.position.set(0, .9, 0);
  root.traverse(o => { if (!o.isMesh || o === bodyGlass || o === dg || o === disc || o === panel) return; o.castShadow = o.receiveShadow = true; const g = o.geometry, isShell = o.material.onBeforeCompile && g.attributes.position.count > 2000 && o.material.isMeshStandardMaterial; if (isShell) o.customDepthMaterial = skinDepth(o.parent === dIn); });
  return { scene, U, door, inst, blade, hemi, sun, glow, dome, head, pilot, housing, panel, grip };
}

// 計器の絵（自作の汎用表示）
function instruments() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 480; const x = cv.getContext('2d'), tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
  const F = "'Helvetica Neue',Arial,sans-serif", D = Math.PI / 180;
  const dial = (cx, cy, r, v, label, max, step) => { x.save(); x.translate(cx, cy); x.fillStyle = '#08090b'; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.strokeStyle = '#34383d'; x.lineWidth = 4; x.stroke(); x.fillStyle = x.strokeStyle = '#b9c0c4'; x.font = `${r * .24}px ${F}`; x.textAlign = 'center'; x.textBaseline = 'middle'; for (let a = 0; a <= max; a += step / 2) { const t = (-225 + 270 * a / max) * D, big = a % step === 0; x.lineWidth = big ? 3 : 1.5; x.beginPath(); x.moveTo(Math.cos(t) * r * .92, Math.sin(t) * r * .92); x.lineTo(Math.cos(t) * r * (big ? .78 : .84), Math.sin(t) * r * (big ? .78 : .84)); x.stroke(); if (big) x.fillText(a, Math.cos(t) * r * .60, Math.sin(t) * r * .60); } x.fillStyle = '#7c858b'; x.font = `${r * .17}px ${F}`; x.fillText(label, 0, r * .42); const t = (-225 + 270 * Math.min(1, v / max)) * D; x.strokeStyle = '#f2f2ee'; x.lineWidth = 5; x.beginPath(); x.moveTo(-Math.cos(t) * r * .14, -Math.sin(t) * r * .14); x.lineTo(Math.cos(t) * r * .82, Math.sin(t) * r * .82); x.stroke(); x.fillStyle = '#33383c'; x.beginPath(); x.arc(0, 0, r * .09, 0, 7); x.fill(); x.restore(); };
  const draw = s => {
    x.fillStyle = '#141618'; x.fillRect(0, 0, 1024, 480); x.fillStyle = '#0a0b0c'; for (const [a, b] of [[16, 16], [1008, 16], [16, 464], [1008, 464]]) { x.beginPath(); x.arc(a, b, 6, 0, 7); x.fill(); }
    dial(112, 120, 88, s.speed * 1.944, 'KNOTS', 160, 20); dial(112, 350, 88, s.torque, 'TRQ %', 120, 20); dial(300, 350, 84, s.rpm, 'ROTOR %', 120, 20);
    // 姿勢・高度の画面
    x.save(); x.beginPath(); x.rect(408, 28, 270, 300); x.clip(); x.translate(543, 178); x.save(); x.rotate(s.roll); const py = -s.pitch / D * 6; x.fillStyle = '#1f5f9d'; x.fillRect(-300, -500 + py, 600, 500); x.fillStyle = '#6a4a26'; x.fillRect(-300, py, 600, 500); x.strokeStyle = '#e8e8e8'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(-300, py); x.lineTo(300, py); x.stroke(); for (let a = -20; a <= 20; a += 5) if (a) { const w = a % 10 ? 18 : 36; x.beginPath(); x.moveTo(-w, py - a * 6); x.lineTo(w, py - a * 6); x.stroke(); } x.restore(); x.strokeStyle = '#ffd34a'; x.lineWidth = 5; x.beginPath(); x.moveTo(-60, 0); x.lineTo(-22, 0); x.lineTo(-22, 9); x.moveTo(60, 0); x.lineTo(22, 0); x.lineTo(22, 9); x.stroke(); x.restore();
    x.fillStyle = 'rgba(0,0,0,.62)'; x.fillRect(598, 152, 80, 46); x.fillRect(408, 152, 66, 46); x.fillStyle = '#7dff9a'; x.font = `600 27px ${F}`; x.textAlign = 'right'; x.textBaseline = 'middle'; x.fillText(Math.round(s.alt * 3.281 / 10) * 10, 670, 176); x.fillText(Math.round(s.speed * 1.944), 464, 176);
    x.fillStyle = 'rgba(0,0,0,.62)'; x.fillRect(498, 286, 90, 36); x.fillStyle = '#fff'; x.textAlign = 'center'; const hd = ((s.heading / D) % 360 + 360) % 360; x.fillText(String(Math.round(hd)).padStart(3, '0') + '°', 543, 305);
    // 地図の画面
    x.fillStyle = '#04070a'; x.fillRect(706, 28, 292, 300); x.save(); x.beginPath(); x.rect(706, 28, 292, 300); x.clip(); x.translate(852, 200); x.rotate(-s.heading); const k = .10; x.strokeStyle = '#1f6f5a'; x.lineWidth = 2; for (const r of [60, 120, 180]) { x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); } x.translate(-s.x * k, -s.z * k); x.fillStyle = '#12344a'; x.strokeStyle = '#d06ad8'; x.lineWidth = 4; x.beginPath(); s.route.forEach((p, i) => i ? x.lineTo(p.x * k, p.z * k) : x.moveTo(p.x * k, p.z * k)); x.closePath(); x.stroke(); x.restore(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(852, 184); x.lineTo(862, 212); x.lineTo(852, 205); x.lineTo(842, 212); x.fill();
    // 時計と表示灯
    x.fillStyle = '#04070a'; x.fillRect(408, 352, 270, 92); x.fillStyle = '#ffb15a'; x.font = `600 52px ${F}`; x.textAlign = 'center'; x.fillText(s.clock, 543, 400); const lab = ['FUEL', 'OIL', 'GEN', 'DOOR', 'HYD', 'XPDR']; lab.forEach((l, i) => { const a = 706 + (i % 3) * 99, b = 352 + Math.floor(i / 3) * 48, on = l === 'DOOR' ? s.door : l === 'XPDR'; x.fillStyle = on ? (l === 'DOOR' ? '#c26a10' : '#1d6b3a') : '#1b1e21'; x.fillRect(a, b, 92, 40); x.fillStyle = on ? '#fff' : '#596066'; x.font = `600 19px ${F}`; x.fillText(l, a + 46, b + 21); });
    dial(300, 120, 84, (s.alt * 3.281 / 100) % 10, 'ALT x100', 10, 1);
    tex.needsUpdate = true;
  };
  return { tex, draw };
}
