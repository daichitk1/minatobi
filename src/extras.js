import { regional, current } from './destinations.js';
import { BoxGeometry, AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, Group, LineSegments, Mesh, LineBasicMaterial, MeshLambertMaterial, Points, ShaderMaterial, SRGBColorSpace, TorusGeometry, Color, PlaneGeometry } from 'three';
import { PAD, SEA_Y } from './config.js';
import { toLocal } from './geo.js';

// 大観覧車: PLATEAUの建物モデルに含まれないため、位置と向きだけ航空写真に合わせて一般的な形で自作
export function createWheel(shared) {
  const g = new Group(); const c = toLocal(139.63677, 35.4553, 0); const base = SEA_Y + 3.5;
  g.position.set(c.x, base + 62, c.z); g.rotation.y = 82 * Math.PI / 180;   // 円の面はほぼ南北、海側（東）から正面に見える
  const wheel = new Group(); g.add(wheel);
  const steel = new MeshLambertMaterial({ color: 0xc9ced2 });
  for (const s of [-2.2, 2.2]) { const t = new Mesh(new TorusGeometry(48, .55, 6, 96), steel); t.position.z = s; wheel.add(t); const t2 = new Mesh(new TorusGeometry(42, .35, 6, 96), steel); t2.position.z = s; wheel.add(t2); }
  wheel.add(new Mesh(new CylinderGeometry(3.2, 3.2, 9, 24).rotateX(Math.PI / 2), steel));
  const n = 60, v = [], a = [], P = [], gondolas=[];
  for (let i = 0; i < n; i++) {
    const t = i / n * Math.PI * 2, x = Math.cos(t), y = Math.sin(t);
    v.push(x * 3, y * 3, 0, x * 48, y * 48, 0);
    const gon = new Mesh(CAB, new MeshLambertMaterial({ color: new Color().setHSL(i / n, .5, .55) })); gon.position.set(x * 50.5, y * 50.5, 0); wheel.add(gon); gondolas.push(gon);
    for (let r = 0; r < 20; r++) { const R = 5 + r / 19 * 43; P.push(x * R, y * R, 2.6); a.push(i / n, r / 19); P.push(x * R, y * R, -2.6); a.push(i / n, r / 19); }
    P.push(x * 50.5, y * 50.5, 0); a.push(i / n, 1.2);
  }
  const lg = new BufferGeometry(); lg.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  // 背景の露出が上がる夜も、スポークが白い円に潰れない明るさにする。
  const spokes = new LineBasicMaterial({ color: 0x384352, transparent:true, opacity:.60 });
  wheel.add(new LineSegments(lg, spokes));
  const pg = new BufferGeometry(); pg.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); pg.setAttribute('aS', new BufferAttribute(new Float32Array(a), 2));
  const pts = new Points(pg, new ShaderMaterial({
    uniforms: { ...shared.uniforms, uPx: shared.px }, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `attribute vec2 aS; varying vec3 vC; uniform float uTime,uPx,uGlow;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float d=-mv.z;
        float w=.5+.5*sin(aS.x*6.283*3.-uTime*.9+aS.y*7.); float w2=.5+.5*sin(aS.y*9.-uTime*1.4);
        vec3 a=mix(vec3(.12,.35,1.),vec3(.9,.18,.75),w), b=mix(vec3(.1,1.,.75),vec3(1.,.75,.25),w2); float m=smoothstep(.35,.65,.5+.5*sin(uTime*.17));
        vC=mix(a,b,m)*(.35+1.18*w2)*uGlow*mix(1.25,.7,smoothstep(700.,2600.,d)); gl_PointSize=uPx*clamp(1500./d,1.6,7.); }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard; gl_FragColor=vec4(vC*exp(-r*3.)*1.5,1.); }`,
  }));
  wheel.add(pts);
  for (const s of [-1, 1]) for (const e of [-1, 1]) { const L = 66, leg = new Mesh(new CylinderGeometry(.9, 1.3, L, 8), steel); leg.position.set(e * 13, -31, s * 7); leg.rotation.z = e * .42; leg.rotation.x = -s * .13; g.add(leg); }
  g.traverse(o => o.layers.enable(1));
  g.userData.tick = t => { wheel.rotation.z = -t * .007;
    for(const gon of gondolas)gon.rotation.z=-wheel.rotation.z;
    const {uDay,uInvE} = shared.uniforms;
    spokes.color.setRGB(.076,.084,.106).multiplyScalar(uInvE.value * (1.+1.42*uDay.value)); };
  return g;
}
const CAB = new CylinderGeometry(1.25, 1.25, 2.6, 8);

// 離着陸場（架空）
export function createPad(shared,buildings) {
  const g = new Group(); const c = toLocal(PAD.lon, PAD.lat, 0); g.position.set(c.x, PAD.y, c.z);
  if (regional) {
    // 市街地の架空の屋上ヘリポート。地面まで柱と外壁を伸ばす。
    const height = current.deck + 5;
    const tower = new Mesh(new BoxGeometry(55,height,55),new MeshLambertMaterial({color:0x525764}));
    tower.position.y=.2-height/2;
    tower.rotation.y=-.15;
    buildings.deckTower(tower,PAD.y-height,height);
    g.add(tower);
  }
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  x.fillStyle = '#77797a'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 52000; i++) { const v = 92 + Math.random() * 60 | 0; x.fillStyle = `rgba(${v},${v},${v + 2},.5)`; x.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2); }
  for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(20,20,22,${.05 + Math.random() * .09})`; x.beginPath(); x.ellipse(Math.random() * S, Math.random() * S, 20 + Math.random() * 90, 8 + Math.random() * 40, Math.random() * 3, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(25,25,27,.55)'; x.lineWidth = 2; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * S / 4, 0); x.lineTo(i * S / 4, S); x.moveTo(0, i * S / 4); x.lineTo(S, i * S / 4); x.stroke(); }
  const k = S / 60, px = m => S / 2 + m * k;                       // 60m四方
  x.strokeStyle = '#d9b43a'; x.lineWidth = .45 * k; x.beginPath(); x.arc(px(0), px(0), 9 * k, 0, 7); x.stroke();
  x.strokeStyle = '#d5d5cf'; x.lineWidth = .8 * k; x.beginPath(); x.moveTo(px(-2), px(-3)); x.lineTo(px(-2), px(3)); x.moveTo(px(2), px(-3)); x.lineTo(px(2), px(3)); x.moveTo(px(-2), px(0)); x.lineTo(px(2), px(0)); x.stroke();
  x.lineWidth = .18 * k; x.setLineDash([1.2 * k, .9 * k]); x.strokeRect(px(-14), px(-14), 28 * k, 28 * k); x.setLineDash([]);
  const im = x.getImageData(0, 0, S, S); for (let i = 0; i < S * S; i++) if (Math.random() < .3) { const f = .78 + Math.random() * .3; im.data[i * 4] *= f; im.data[i * 4 + 1] *= f; im.data[i * 4 + 2] *= f; } x.putImageData(im, 0, 0);
  const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 16;
  const slab = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: tex })); slab.position.y = .3; slab.rotation.y = -.15; g.add(slab);
  const sh = new Mesh(new CircleGeometry(1, 40).rotateX(-Math.PI / 2), new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uA: { value: 1 } }, vertexShader: 'varying vec2 vU; void main(){ vU=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vU; uniform float uA; void main(){ gl_FragColor=vec4(0.,0.,0.,uA*.62*smoothstep(1.,.15,length(vU))); }' }));
  sh.scale.set(2, 1, 3.6); sh.position.y = .34; g.add(sh); g.userData.shadow = sh;
  const P = [], A = [];
  for (let i = 0; i < 16; i++) { const t = i / 16 * Math.PI * 2; P.push(Math.cos(t) * 11.5, .52, Math.sin(t) * 11.5); A.push(.25, 1., .45); }
  for (let i = -14; i <= 14; i += 7) for (const s of [-1, 1]) { P.push(i, .5, s * 19); A.push(.3, .45, 1.); P.push(s * 19, .5, i); A.push(.3, .45, 1.); }
  for (const [a, b] of [[-28, -26], [28, -26], [-28, 26], [28, 26]]) { P.push(a, 7, b); A.push(2.6, 2.2, 1.6);
    const pole = new Mesh(new CylinderGeometry(.048,.092,6.7,12), new MeshLambertMaterial({color:0x5d616a}));
    pole.position.set(a,3.65,b);g.add(pole); }
  const lg = new BufferGeometry(); lg.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); lg.setAttribute('aC', new BufferAttribute(new Float32Array(A), 3));
  g.add(new Points(lg, new ShaderMaterial({ uniforms: { ...shared.uniforms, uPx: shared.px }, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'attribute vec3 aC; varying vec3 vC; uniform float uPx,uInvE,uNight; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float d=-mv.z; vC=aC*uInvE*(1.5+1.5*uNight); gl_PointSize=uPx*clamp(190./d,2.,34.); }',
    fragmentShader: 'varying vec3 vC; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard; gl_FragColor=vec4(vC*(exp(-r*22.)*3.+exp(-r*4.)*.22),1.); }' })));
  return g;
}
