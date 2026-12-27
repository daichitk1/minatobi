export const HASH = /* glsl */`
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;

// 地表付近の霞。空の散乱とは別に、遠い街と山のコントラストだけを和らげる。
export const HAZE = /* glsl */`
uniform float uInvE, uCloud, uRain, uDay, uDeep;
vec3 harborHaze(vec3 color, float distanceM) {
  float path=max(distanceM-450.,0.);
  float veil=.77*(1.-exp(-path/13700.));
  veil+=.20*smoothstep(3100.,13200.,path)*(1.-.54*uNight);
  vec3 air=mix(vec3(.24,.145,.116),vec3(.102,.078,.12),uNight);
  air=mix(air,vec3(.40,.56,.71),uDay);
  air=mix(air,vec3(.049,.044,.076),uDeep);
  air=mix(air,mix(vec3(.27,.30,.37),vec3(.051,.058,.081),uDeep)*(1.+uDay),uCloud);
  veil=mix(veil,.98*(1.-exp(-path/3100.)),uCloud*.47+uRain*.5);
  return mix(color,air*uInvE,veil);
}
`;
