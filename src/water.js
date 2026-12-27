import { BufferAttribute, BufferGeometry, HalfFloatType, Matrix4, Mesh, PerspectiveCamera, Plane, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget } from 'three';
import { COAST } from './ground.js';
import { SEA_Y } from './config.js';
import { HASH, HAZE } from './glsl.js';

function radialGrid() {
  const rings = 90, seg = 144, pos = [], idx = [];
  for (let r = 0; r <= rings; r++) { const R = r === 0 ? 0 : 30 * Math.pow(130000 / 30, r / rings); for (let s = 0; s <= seg; s++) { const a = s / seg * Math.PI * 2; pos.push(Math.cos(a) * R, 0, Math.sin(a) * R); } }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); return g;
}

export class Water {
  constructor(shared) {
    this.shared = shared; this.scale = 0.5;
    this.rt = new WebGLRenderTarget(16, 16, { type: HalfFloatType, generateMipmaps: false });
    this.cam = new PerspectiveCamera(); this.cam.layers.set(1);
    this.mat = new Matrix4();
    this.u = { ...shared.uniforms, uRefl: { value: this.rt.texture }, uReflMat: { value: this.mat }, uUp: { value: new Vector2(0, 1) }, uTan: { value: new Vector2(1, 1) }, uSunW: shared.sunW, uSunCol: shared.sunCol, uAmb: shared.amb };
    this.mesh = new Mesh(radialGrid(), new ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG }));
    this.mesh.frustumCulled = false; this.mesh.position.y = SEA_Y;
  }
  setSize(w, h) { this.rt.setSize(Math.max(64, Math.round(w * this.scale)), Math.max(64, Math.round(h * this.scale))); }
  // 水面で上下反転したカメラから建物だけを描く
  renderReflection(renderer, scene, camera) {
    const c = this.cam; c.projectionMatrix.copy(camera.projectionMatrix);
    const p = camera.matrixWorld.elements; const pos = new Vector3(p[12], 2 * SEA_Y - p[13], p[14]);
    const f = new Vector3(-p[8], p[9], -p[10]), u = new Vector3(p[4], -p[5], p[6]).negate();
    c.position.copy(pos); c.up.copy(u); c.lookAt(pos.clone().add(f)); c.updateMatrixWorld();
    // 水面より下を切り捨てる斜めの近接面
    const plane = new Plane(new Vector3(0, 1, 0), -SEA_Y - 0.2).applyMatrix4(c.matrixWorldInverse);
    const cp = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), P = c.projectionMatrix.elements;
    const q = new Vector4((Math.sign(cp.x) + P[8]) / P[0], (Math.sign(cp.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    cp.multiplyScalar(2 / cp.dot(q)); P[2] = cp.x; P[6] = cp.y; P[10] = cp.z + 1; P[14] = cp.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    this.mat.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const rt = renderer.getRenderTarget(), a = renderer.getClearAlpha();
    renderer.setRenderTarget(this.rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, c);
    renderer.setRenderTarget(rt); renderer.setClearAlpha(a);
    // 画面上での鉛直方向
    const e = c.matrixWorldInverse.elements; this.u.uUp.value.set(e[4], e[5]).normalize();
    this.u.uTan.value.set(1 / P[0], 1 / P[5]);
  }
}
const VERT = `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); w.y-=dot(w.xz,w.xz)/12742000.; vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const FRAG = /* glsl */`
precision highp float;
varying vec3 vP; uniform vec3 uCam,uSunW,uSunCol,uAmb; uniform float uTime,uNight; uniform samplerCube uSkyCube;
uniform sampler2D uMask; uniform vec4 uMaskXf;
${COAST}
uniform sampler2D uRefl; uniform mat4 uReflMat; uniform vec2 uUp,uTan;
${HASH}
${HAZE}
vec3 gn(vec2 p){ // 勾配ノイズの傾き
  vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f),du=6.*f*(1.-f);
  float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+vec2(1,1));
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));
}
void main(){
  ${COAST ? 'if(coastAt(vP.xz)<.46) discard;' : ''}
  vec3 V=uCam-vP; float dist=length(V); V/=dist;
  float fp=dist*.0011/max(V.y,.05); // 1画素が覆う水面の長さ
  vec2 s=vec2(0.); float rough=.0006; vec2 p=vP.xz; mat2 m=mat2(.8,.6,-.6,.8);
  float L=26.,A=.018;
  for(int i=0;i<5;i++){ vec2 q=(p+uTime*vec2(1.1,.7)*sqrt(L)*.32)/L; float keep=1.-smoothstep(L*.12,L*.55,fp);
    s+=gn(q).yz*A*keep*m[0].x*1.25; rough+=A*A*.55*(1.-keep); p=m*p; L*=.36; A*=1.28; }
  float gust=.55+.26*uRain+.9*vnoise(vP.xz/420.+uTime*.01); s*=gust; rough*=gust*gust;
  vec3 N=normalize(vec3(-s.x,1.,-s.y)); vec3 R=reflect(-V,N); R.y=abs(R.y)+.004; R=normalize(R);
  float NV=clamp(dot(N,V),0.,1.); float sig=sqrt(rough);
  float F=.02+.98*pow(1.-NV,5.)/(1.+18.*sig);
  vec3 sky=textureLod(uSkyCube,normalize(R+vec3(0.,sig*1.2,0.)),1.+sig*14.).rgb;
  // 建物と灯りの映り込み。波で縦に伸びる
  vec4 cp=uReflMat*vec4(vP,1.); vec2 uv=cp.xy/cp.w*.5+.5;
  float jit=h21(gl_FragCoord.xy+fract(uTime)*61.);
  float len=(.012+sig*1.55)/uTan.y; vec2 side=vec2(uUp.y,-uUp.x);
  uv+=side*s.x*.35/uTan.x+uUp*(s.y*.9)/uTan.y*.5;
  vec4 acc=vec4(0.); float ws=0.;
  for(int i=0;i<14;i++){ float t=(float(i)+jit)/14.*2.-1.; float w=exp(-2.2*t*t); vec2 o=uUp*t*len+side*(h21(vec2(float(i),jit*17.))-.5)*len*.05;
    vec2 q=uv+o; float in1=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.); // 異常な 1 サンプルが波の範囲全体に拡大しないようにする。
    vec4 sampleColor=texture2D(uRefl,q);
    if(!any(isnan(sampleColor))&&!any(isinf(sampleColor))) acc+=sampleColor*w*in1;
    ws+=w*max(in1,.35);
  }
  acc/=ws; acc.a=clamp(acc.a,0.,1.);
  sky=mix(sky,vec3(.12,.15,.19)*uInvE*(1.+uDay)*(1.-.86*uDeep),uCloud*.77);
  sky+=vec3(.028,.033,.064)*uDeep*uInvE;
  vec3 refl=sky*(1.-acc.a)+acc.rgb;
  // 深い港の青みと街明かりの映り込み。上空でも暗部を潰さない。
  vec3 body=vec3(.006,.024,.036)*uAmb + vec3(.004,.011,.021)*uInvE;
  refl+=acc.rgb*.48;
  vec3 col=refl*F+body*(1.-F);
  // 低い太陽のきらめき
  vec3 H=normalize(V+uSunW); float c2=max(H.y*H.y,1e-5); float al=max(rough*2.+.0012,.0012);
  float D=exp(-(1.-c2)/(c2*al))/(3.14159*al*c2*c2); col+=uSunCol*D*.25*F*step(0.,uSunW.y+.02);
  gl_FragColor=vec4(harborHaze(col,dist),1.);
}
`;
