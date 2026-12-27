import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { HAZE, HASH } from './glsl.js';
import { CITY_LIGHT, ROAD_SURFACE } from './cityLight.js';
import { sampleRoad } from './roadNetwork.js';
import { curb, laneWidth, mainAxis, narrowRoadsOnly } from './traffic.js';

export function approaches(road) {
  return road.marks.map(({s,j})=>{
    const p=sampleRoad(road,s);
    const main=mainAxis(j,p.dx,p.dz);
    return {s,j,main,half:(main?j.minor:j.major)*.5};
  });
}

export function footway(road,width){
  const edge=curb(road);
  return Math.min(edge+5.7,Math.max(edge+.48,width*.5+.54));
}

// 写真に描き込むと遠方用の地図では白線が数ピクセルに潰れてしまう。
// 車と同じ中心線に沿う帯に、幅・停止線からの距離・歩道の境界をメートルで持たせる。
export function pavement(world,shared,mask,quality){
  const cells=new Map();
  const mat=paint(shared);
  const max=quality.compact?1220:1900;
  const local=narrowRoadsOnly(shared.roads);
  let length=0;
  for(const road of shared.roads.roads){
    const alley=road.narrow<5.5;
    if((alley&&(!local||!road.height))||road.length<34)continue;
    const crosses=approaches(road);
    const {path,count}=road,width=laneWidth(road),edge=alley?road.narrow*.464:curb(road);
    const strips=edge<6?2:4;
    let last=null,cell=null;
    const step=quality.compact?2:1;
    for(let i=0;i<=count;i=Math.min(i+step,count)){
      const k=i*5,x=path[k],z=path[k+1],dx=path[k+2],dz=path[k+3],s=i*road.step;
      if(Math.max(Math.abs(x),Math.abs(z))>max){
        last=null;
        if(i===count)break;
        continue;
      }
      const h=road.height?.[i]??(SEA_Y+(mask.heightAt(x,z)||0)-drop(x,z));
      let dist=1000,signal=0;
      for(const {s:at,j,half} of crosses){
        const d=Math.abs(s-at)-half;
        if(d<dist){dist=d;signal=j.signal?Math.sign(at-s):0;}
      }
      if(road.startDegree>1&&s<dist)dist=s;
      if(road.endDegree>1&&road.length-s<dist)dist=road.length-s;
      const shoulder=alley?edge+.29:footway(road,path[k+4]);
      const key=Math.floor(x/540)*100+Math.floor(z/540);
      const row={x,z,dx,dz,h,s,dist:Math.min(38,dist),signal,shoulder};
      function append({x,z,dx,dz,h,s,dist,signal,shoulder}){
        for(let j=0;j<=strips;j++){
          const t=(j*2/strips-1)*shoulder;
          cell.pos.push(x+dz*t,h,z-dx*t);
          cell.uv.push(t,s,alley?-width:width,edge);
          cell.junction.push(dist,signal,shoulder,road.seed);
        }
      }
      if(last){
        if(cell?.key!==key){
          cell=cells.get(key);
          if(!cell)cells.set(key,cell={key,pos:[],uv:[],junction:[],index:[]});
          append(last);
        }
        const n=cell.pos.length/3;
        for(let j=0;j<strips;j++){
          const a=n+j,b=a-strips-1;
          cell.index.push(a,b,a+1,b,b+1,a+1);
        }
        length+=s-last.s;
        append(row);
      }else cell=null;
      last=row;
      if(i===count)break;
    }
  }
  for(const cell of cells.values()){
    const g=new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(cell.pos,3));
    g.setAttribute('aRoad',new Float32BufferAttribute(cell.uv,4));
    g.setAttribute('aCrossing',new Float32BufferAttribute(cell.junction,4));
    g.setIndex(cell.index);
    const mesh=new Mesh(g,mat);
    mesh.name='歩道・車線・横断歩道';
    mesh.renderOrder=1;
    world.add(mesh);
  }
  return Math.round(length);
}

function paint(shared){
  return new ShaderMaterial({side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-.28,polygonOffsetUnits:-.8,
    uniforms:{...shared.uniforms,uAmb:shared.amb,uSunCol:shared.sunCol},
    vertexShader:/* glsl */`
      attribute vec4 aRoad,aCrossing;
      varying vec4 vRoad,vCross;
      varying vec3 vP;
      ${ROAD_SURFACE}
      void main(){
        vP=position;
        // 接続する二本の帯が斜めに重なる場所でも、交差点中心の無地の
        // アスファルトが外周の横断歩道を部分的に隠さない高さにする。
        vP.y=roadHeight(position.xz,position.y)+.073+.052*smoothstep(-2.9,1.,aCrossing.x);
        vRoad=aRoad;
        vCross=aCrossing;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float uGlow,uNight;
      uniform vec3 uSunW,uSunCol,uAmb,uCam;
      varying vec4 vRoad,vCross;
      varying vec3 vP;
      ${CITY_LIGHT}
      ${HASH}
      ${HAZE}
      float strip(float x,float r,float aa){
        return 1.-smoothstep(r-aa,r+aa,abs(x));
      }
      float repeatLine(float x,float interval,float r,float aa){
        float m=strip(mod(x+interval*.5,interval)-interval*.5,r,aa);
        return mix(m,2.*r/interval,smoothstep(.31,.82,aa/interval));
      }
      void main(){
        float span=length(uCam-vP);
        if(span>1830.)discard;
        float fade=1.-smoothstep(1230.,1830.,span);
        if(fade<.999&&h21(floor(gl_FragCoord.xy))>fade)discard;
        float x=vRoad.x,u=abs(x),s=vRoad.y,width=abs(vRoad.z),edge=vRoad.w;
        float d=vCross.x,sgn=vCross.y,seed=vCross.w;
        float aa=clamp(.51*fwidth(x),.024,2.),ab=clamp(.51*fwidth(s),.028,2.);
        float lineWidth=max(.096,aa*.57);
        float lineStrength=min(1.,.162/lineWidth);
        float grain=vnoise(vP.xz*3.75),patina=vnoise(vP.xz*.285);
        float lane=mod(u,width)-width*.5;
        float track=strip(abs(lane)-.71,.228,aa+.18);
        float wear=.79+.21*patina+.19*grain-.096*track;
        float side=smoothstep(-.12,.19,u-edge)*smoothstep(-.4,.37,d);
        float curbStone=strip(u-edge,.15,aa)*smoothstep(-.15,.23,d);
        float gutter=strip(u-edge+.225,.087,aa);
        vec3 asphalt=vec3(.077,.086,.094)*wear;
        vec3 paving=mix(vec3(.21,.206,.190),vec3(.147,.151,.153),seed)*(.65+.28*grain+.28*patina);
        float joint=max(repeatLine(s,1.23,.016,ab),repeatLine(u-edge,.78,.014,aa));
        paving*=1.-.17*joint*(1.-smoothstep(.19,.6,max(aa,ab)));
        float blocks=strip(u-edge-1.05,.18,aa)*step(edge+1.76,vCross.z);
        paving=mix(paving,vec3(.49,.328,.075),blocks*.52);
        vec3 road=mix(asphalt,paving,side);
        // 側溝のグレーチング、歩道境界と側溝寄りのマンホール。
        float grate=strip(u-edge+.245,.15,aa)*repeatLine(s+seed*13.,17.,.41,ab);
        float cover=length(vec2(u-edge+1.14,mod(s+43.*seed+21.,42.)-21.));
        road*=1.-side*.07;
        road*=1.-(.51*grate+.42*strip(cover,.363,max(aa,ab)))*step(1.,d);
        road=mix(road,vec3(.34,.348,.333)*wear,curbStone*.85);
        road*=1.-.51*gutter*smoothstep(.5,1.1,d);
        float lanes=smoothstep(-.27,.36,d)*(1.-smoothstep(edge-.24,edge+.05,u));
        float middle=strip(x,lineWidth+.023,aa);
        float dash=repeatLine(u,width,lineWidth,aa)*repeatLine(s,10.,2.43,ab);
        float boundary=strip(u-edge+.52,lineWidth,aa);
        float stripe=max(boundary,dash)*lineStrength;
        float orange=middle*lineStrength;
        if(abs(sgn)>.55) {
          // 横断歩道は道路全幅、停止線と直進矢印は交差点に近付く側だけ。
          float walk=strip(d-2.31,1.54,ab);
          float zebra=repeatLine(x,.90,.238,aa)*walk;
          float stop=strip(d-5.6,.205,ab);
          float arrow=strip(lane,.154,aa)*strip(d-14.66,1.71,ab);
          float wing=strip(abs(lane)-(d-12.1)*.52,.148,aa)*strip(d-12.77,.72,ab);
          float arrival=step(0.,x*sgn);
          float approach=max(stop,max(arrow,wing)*.94)*arrival;
          stripe=max(stripe*smoothstep(4.47,4.75,d),max(approach,zebra));
          orange*=smoothstep(4.2,4.72,d);
        }
        if(vRoad.z<0.){orange=0.;stripe=strip(u-edge+.17,.063,aa)*lineStrength*.73;}
        road=mix(road,vec3(.74,.745,.689),stripe*lanes*(.59+.31*grain));
        road=mix(road,vec3(.89,.485,.091),orange*lanes*.79);
        vec3 top=vec3(0.,1.,0.);
        float light=citySun(vP,top)*max(uSunW.y,0.);
        vec3 lit=road*(.31831*(uAmb*.95+uSunCol*light)+vec3(.114,.138,.157)*uInvE);
        float pool=.28+.72*repeatLine(s-21.,32.2+8.*seed,8.,5.);
        vec3 lamp=mix(vec3(1.,.57,.29),vec3(1.,.79,.56),seed);
        lit+=uGlow*(.18+.45*pool)*road*lamp;
        if(uRain>.1){
          vec3 ray=normalize(vP-uCam);
          ray.y=abs(ray.y);
          vec2 ripple=(vec2(grain,patina)-.5)*.075;
          float occluded=0.;
          for(int i=1;i<=4;i++){
            float reach=float(i*i)*4.8;
            float roof=cityHeight(vP.xz+(ray.xz+ripple)*reach);
            occluded=max(occluded,smoothstep(-2.,5.,roof-vP.y-ray.y*reach));
          }
          float poolWet=(.82+.13*patina+.05*grain)*(1.-.72*side);
          float sky=mix(.035,.008,occluded)*(.45+.55*uDay);
          float sheen=(.35+1.04*pow(1.-min(1.,ray.y),2.))*poolWet;
          lit*=1.-.34*poolWet;
          lit+=vec3(.71,.83,.99)*uInvE*sky*sheen;
        }
        gl_FragColor=vec4(harborHaze(lit,span),1.);
      }`,
  });
}
