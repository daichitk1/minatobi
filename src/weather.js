import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { HASH } from './glsl.js';
import { CONTACT } from './contact.js';

// 大気・雲と機内の間に挟み、空にだけ雲底を足す。軽量設定も同じ天候を保つ。
export function weatherEffect(camera, uni, volumeClouds, compact=false) {
  return new Effect('HarborWeather', `
    uniform float uCloud, uRain, uDay, uDeep, uInvE, uTime;
    uniform mat4 uInverse, uWorld;
    uniform vec3 uSunW;
    ${HASH}
    ${compact?'':CONTACT}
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
      if (depth<.999999) {
        ${compact?'':'c*=localShade(uv,depth);'}
        // 日向の白い外壁や屋根が一律に灰色にならないよう、日中の露出だけを補う。
        float day=uDay*(1.-uCloud);
        // 晴天時の街並み。明るい屋根と窓の奥の陰で露出を分ける。
        float luma=max(0.,gray/max(uInvE,.00001));
        c*=mix(vec3(1.),vec3(1.28,1.34,1.40)*mix(.44,1.20,smoothstep(.008,.31,luma)),day);
      } else {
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
            // 上層の薄い雲と積雲の陰を分け、日を受ける縁だけを明るくする。
            vec2 drift=vec2(vnoise(coord*3.4),vnoise(coord*4.9+2.))-.5;
            float fringe=overcast(coord*9.3+drift*.84);
            float clump=overcast(coord*2.47+drift*.45);
            float cloud=density*.53+clump*.34+fringe*.13;
            float shade=clamp(.62+3.8*(cloud-overcast(coord+uSunW.xz*.17))+.62*(fringe-.5),0.,1.);
            float bright=pow(max(dot(ray,uSunW),0.),9.);
            cover=mix(vec3(1.26,.58,.29),vec3(1.84,1.89,1.98),uDay);
            cover=mix(cover,vec3(.033,.034,.051),uDeep);
            cover*=.58+.67*shade+.48*bright;
            float wisps=overcast(vec2(coord.x*.91+coord.y*.2,coord.y*6.)+drift*.49);
            amount=(.59*smoothstep(.569,.735,cloud)+.13*smoothstep(.52,.83,wisps))*smoothstep(.02,.21,ray.y);
          }`}
          c=mix(min(c,vec3((uCloud>.01?4.0:9999.)*uInvE)),cover*uInvE,amount);
        }
      }
      if(uRain>.1) {
        vec2 q=vec2(uv.x*290.+uv.y*25.,uv.y*27.+uTime*22.);
        vec2 r=fract(q)-.5;
        float drip=step(.974,h21(floor(q)))*exp(-99.*r.x*r.x-17.*r.y*r.y);
        c+=drip*vec3(.148,.175,.21)*uInvE*mix(1.,.37,uDeep);
      }
      outColor=vec4(c,1.);
    }
  `, {
    attributes: EffectAttribute.DEPTH, blendFunction: BlendFunction.SRC,
    uniforms: new Map([
      ...['uCloud', 'uRain', 'uDay', 'uDeep', 'uInvE', 'uSunW'].map(k => [k, uni[k]]),
      ['uTime',uni.uTraffic],
      ['uInverse', { value: camera.projectionMatrixInverse }], ['uWorld', { value: camera.matrixWorld }],
    ]),
  });
}
