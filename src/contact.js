// 深度から数 m の範囲の凹みを拾う。前景と離れた建物を跨ぐサンプルは除き、
// 手すり、機器と屋根の接点のように街区の影地図に収まらない細部だけを暗くする。
// アンビエントオクルージョンを大気のパスの深度で計算するので、機内や字幕には掛からない。
export const CONTACT=/* glsl */`
vec3 atDepth(vec2 uv,float depth) {
  vec4 p=uInverse*vec4(uv*2.-1.,depth*2.-1.,1.);
  return p.xyz/max(p.w,1.e-8);
}
vec3 neighbour(vec2 uv,vec3 p) {
  return atDepth(uv,readDepth(uv))-p;
}
float obscuredBy(vec3 d,vec3 n,float radius) {
  float dist2=dot(d,d);
  float horizon=max(dot(n,d)*inversesqrt(dist2+.0025)-.095,0.);
  return horizon*(1.-smoothstep(.016,1.,dist2/(radius*radius)));
}
float localShade(vec2 uv,float depth) {
  vec3 p=atDepth(uv,depth);
  float px=-p.z*2.*uInverse[1][1]*texelSize.y;
  float fade=(1.-smoothstep(1.25,3.55,px))*(1.-smoothstep(1320.,2850.,-p.z));
  if(fade<.01)return 1.;
  vec2 x=vec2(texelSize.x,0.), y=vec2(0.,texelSize.y);
  vec3 a=neighbour(uv+x,p), b=neighbour(uv-x,p);
  vec3 c=neighbour(uv+y,p), d=neighbour(uv-y,p);
  // 輪郭で奥のビルを法線に取り込まないよう左右の奥行きの近い方を採用。
  vec3 r=abs(a.z)<abs(b.z)?a:-b;
  vec3 t=abs(c.z)<abs(d.z)?c:-d;
  if(max(abs(r.z),abs(t.z))>7.*px)return 1.;
  vec3 n=cross(r,t);
  n*=inversesqrt(max(dot(n,n),1.e-12));
  float range=clamp(px*8.,1.55,12.);
  float near=obscuredBy(a,n,range)+obscuredBy(b,n,range)+obscuredBy(c,n,range)+obscuredBy(d,n,range);
  vec2 s=(x+y)*2.,v=(x-y)*2.;
  float mid=obscuredBy(neighbour(uv+s,p),n,range)+obscuredBy(neighbour(uv-s,p),n,range)
           +obscuredBy(neighbour(uv+v,p),n,range)+obscuredBy(neighbour(uv-v,p),n,range);
  s=(x*5.+y);
  v=(y*5.-x);
  float far=obscuredBy(neighbour(uv+s,p),n,range)+obscuredBy(neighbour(uv-s,p),n,range)
           +obscuredBy(neighbour(uv+v,p),n,range)+obscuredBy(neighbour(uv-v,p),n,range);
  float factor=clamp(.275*near+.163*mid+.097*far,0.,.63);
  return 1.-factor*fade*(.54+.46*uDay);
}
`;
