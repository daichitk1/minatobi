import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { HASH } from './glsl.js';

// 大気・雲と機内の間に挟み、空にだけ雲底を足す。軽量設定も同じ天候を保つ。
export function weatherEffect(camera, uni, volumeClouds) {
  return new Effect('HarborWeather', `
    uniform float uCloud, uRain, uDay, uDeep, uInvE, uTime;
    uniform mat4 uInverse, uWorld;
    ${HASH}
    float overcast(vec2 p) {
      mat2 m=mat2(.8,-.6,.6,.8);
      return .55*vnoise(p)+.25*vnoise(m*p*2.1)+.13*vnoise(p*4.4)+.07*vnoise(m*p*8.7);
    }
    void mainImage(const in vec4 src,const in vec2 uv,const in float depth,out vec4 outColor){
      vec3 c=src.rgb;
      float gray=dot(c,vec3(.24,.66,.1));
      if (uCloud>.01) {
        c=mix(c,gray*vec3(.83,.94,1.1),uCloud*.59);
        c*=1.-.14*uCloud;
      }
      if (depth>.999999) {
        vec4 p=uInverse*vec4(uv*2.-1.,.5,1.);
        vec3 ray=normalize(mat3(uWorld)*p.xyz);
        float h=smoothstep(-.02,.55,ray.y);
        vec2 coord=ray.xz*2.15/max(.07,ray.y+.08)+uTime*vec2(.009,.004);
        vec3 glow=mix(vec3(.069,.062,.092),vec3(.005,.011,.038),h);
        c+=uInvE*glow*uDeep;
        // 昼は地平線の霞から青空に移る。地上からの見上げでも境目を作らない。
        c+=vec3(.10,.23,.38)*uDay*uInvE*(1.-.45*h);
        if (uCloud>.01 ${volumeClouds ? '' : '|| ray.y>0.'}) {
          float density=overcast(coord);
          vec3 cover=mix(vec3(.45,.47,.52),vec3(.91,1.04,1.25),uDay);
          cover=mix(cover,vec3(.067,.065,.096),uDeep)*mix(1.,.61,h);
          cover*=mix(.54,1.36,density)*(1.-.30*uRain);
          float amount=uCloud*mix(.73,.97,smoothstep(.14,.6,density));
          ${volumeClouds ? '' : `if(uCloud<.01) {
            cover=mix(vec3(1.23,.58,.29),vec3(1.9,1.93,2.05),uDay);
            cover=mix(cover,vec3(.03,.031,.055),uDeep);
            amount=.57*smoothstep(.59,.75,density)*smoothstep(0.,.12,ray.y);
          }`}
          c=mix(min(c,vec3((uCloud>.01?4.0:9999.)*uInvE)),cover*uInvE,amount);
        }
      }
      if(uRain>.1) {
        vec2 q=vec2(uv.x*290.+uv.y*25.,uv.y*27.+uTime*22.);
        vec2 r=fract(q)-.5;
        float drip=step(.958,h21(floor(q)))*exp(-80.*r.x*r.x-13.*r.y*r.y);
        c+=drip*vec3(.22,.25,.29)*uInvE*mix(1.,.31,uDeep);
      }
      outColor=vec4(c,1.);
    }
  `, {
    attributes: EffectAttribute.DEPTH, blendFunction: BlendFunction.SRC,
    uniforms: new Map([
      ...['uCloud', 'uRain', 'uDay', 'uDeep', 'uInvE', 'uTime'].map(k => [k, uni[k]]),
      ['uInverse', { value: camera.projectionMatrixInverse }], ['uWorld', { value: camera.matrixWorld }],
    ]),
  });
}
