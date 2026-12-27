import {
  AdditiveBlending, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group,
  InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, ShaderMaterial, Sphere,
} from 'three';
import { SEA_Y } from './config.js';
import { drop } from './geo.js';
import { HAZE } from './glsl.js';
import { CITY_LIGHT, ROAD_SURFACE } from './cityLight.js';
import { makeTraffic, visitLane } from './traffic.js';
import { models, vehicleGeometry } from './vehicleGeometry.js';
import { trafficLayer } from './trafficPass.js';
import { pedestrianMaterial, pedestrianModel, pedestrianRoutes, visitPedestrians } from './pedestrians.js';

const colors=[0xf6f6ed,0xe9edef,0xfafbfc,0xe7e9de,0xd7dbdf,0xb9bab9,0x9fa6a9,0x898f96,
  0x282e36,0x272a30,0x1c2026,0x394956,0x495e73,0x154676,0x577f99,0xa12023,0xb3a890,0xbfcdb7,
  0x14878b,0x39785b,0xb3472a,0x3367ab,0xd2a33e,0xf6bd3e].map(v=>new Color(v));

function enamel(type,seed){
  const r=(seed*541.17)%1;
  if(type===3)return colors[r<.56?10:r<.78?23:0];
  if(type===6)return colors[18+Math.floor(r*5)];
  if(type===5)return colors[r<.48?0:r<.7?21:19];
  if(type===4)return colors[Math.floor(r*6)];
  return colors[Math.floor(r*18)];
}

// モデルの頂点は不変。毎フレーム転送するのは視野内にある車の姿勢・色・制動だけ。
function batch(group,name,g,material,capacity,renderOrder=0) {
  const data=new InstancedInterleavedBuffer(new Float32Array(capacity*12),12,1);
  data.setUsage(DynamicDrawUsage);
  for(const [i,key] of ['iPose','iData','iState'].entries())g.setAttribute(key,new InterleavedBufferAttribute(data,4,i*4));
  g.instanceCount=0;
  const mesh=new Mesh(g,material);
  mesh.name=name;mesh.frustumCulled=false;mesh.renderOrder=renderOrder;
  mesh.layers.set(trafficLayer);
  group.add(mesh);
  return {mesh,g,data,clear(){g.instanceCount=0;},upload(){
    mesh.visible=!!g.instanceCount;
    if(!mesh.visible)return;
    data.clearUpdateRanges();
    data.addUpdateRange(0,g.instanceCount*12);
    data.needsUpdate=true;
  }};
}

function add(b,p,y,r,g,blue,k){
  if(b.g.instanceCount>=b.data.count)return false;
  const a=b.data.array,i=(b.g.instanceCount++)*12;
  a[i]=p.x;a[i+1]=p.z;a[i+2]=p.dx;a[i+3]=p.dz;
  a[i+4]=r;a[i+5]=g;a[i+6]=blue;a[i+7]=p.fade;
  a[i+8]=y;a[i+9]=p.parked?-1:p.braking?1:0;a[i+10]=p.seed;a[i+11]=k;
  return true;
}

const vertex=/* glsl */`
${ROAD_SURFACE}
attribute vec4 iPose,iData,iState;
vec2 worldDir(vec2 dir) {
  return mat2(iPose.zw,vec2(-iPose.w,iPose.z))*dir;
}
vec3 onStreet(vec2 positionXZ,float y){
  vec2 p=iPose.xy+worldDir(positionXZ);
  return vec3(p.x,roadHeight(p,iState.x)+y,p.y);
}
`;

function coachwork(uniforms){
  return new ShaderMaterial({uniforms,side:DoubleSide,
    vertexShader:vertex+/* glsl */`
      attribute vec4 aPart;
      varying vec3 vP,vN;
      flat varying vec4 vPart,vState;
      void main(){
        vP=onStreet(position.xz,position.y+.131);
        vec2 n=worldDir(normal.xz);
        vN=normalize(vec3(n.x,normal.y,n.y));
        vPart=aPart;
        if(aPart.w==1.)vPart.rgb*=iData.rgb;
        vState=vec4(iData.a,iState.yz,position.z<0.?iState.w:0.);
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float uNight,uGlow,uTraffic;
      uniform vec3 uCam,uSunW,uSunCol,uAmb;
      uniform samplerCube uSkyCube;
      varying vec3 vP,vN;
      flat varying vec4 vPart,vState;
      ${CITY_LIGHT}
      ${HAZE}
      void main(){
        float fade=vState.x;
        if(fade<1.&&fade<fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
        vec3 N=normalize(vN),V=normalize(uCam-vP);
        float part=vPart.a,dist=length(uCam-vP);
        float lit=citySun(vP,vec3(0.,1.,0.));
        vec3 shade=uAmb*mix(.56,.86,max(N.y,0.))+uSunCol*max(dot(N,uSunW),0.)*lit;
        vec3 color=vPart.rgb*(shade*.31831+uInvE*vec3(.042,.052,.063));
        bool windowGlass=part==2.||part==6.;
        if(windowGlass||part==1.){
          vec3 R=reflect(-V,N);
          float gloss=pow(1.-clamp(dot(N,V),0.,1.),4.);
          vec3 highlights=min(textureCube(uSkyCube,vec3(R.x,max(.04,R.y),R.z)).rgb,vec3(3.*uInvE));
          highlights*=smoothstep(-.35,.33,R.y)*(.45+.55*lit);
          if(windowGlass){
            color=vec3(.009,.021,.031)*uInvE;
            color+=highlights*(.155+.42*gloss);
            if(part==6.)color+=vec3(.75,.62,.40)*.55*uGlow;
          }else color+=highlights*(.035+.11*gloss);
          float spark=pow(max(0.,dot(R,uSunW)),68.);
          color+=lit*uSunCol*spark*.61;
        }
        if(part==3.&&vState.y>=0.)color+=vec3(1.,.94,.79)*5.7*uGlow;
        if(part==4.&&vState.y>=0.)color+=vec3(1.,.026,.006)*(1.7*uGlow+vState.y*(1.35*uInvE+2.8*uGlow));
        if(part==5.)color+=vPart.rgb*1.9*uGlow;
        if(vState.w>.5&&part>=3.&&part<=4.&&fract(uTraffic*1.34+vState.z)<.54)
          color=vec3(1.,.31,.013)*(4.7*uInvE+3.35*uGlow);
        gl_FragColor=vec4(harborHaze(color,dist),1.);
      }`,
  });
}

function quads(lights=false){
  const g=new InstancedBufferGeometry(),pos=[],ix=[];
  for(const k of lights?[-2,-1,1,2]:[0]){
    const j=pos.length/3;
    pos.push(-1,-1,k,1,-1,k,1,1,k,-1,1,k);
    ix.push(j,j+1,j+2,j,j+2,j+3);
  }
  g.setAttribute('position',new Float32BufferAttribute(pos,3));
  g.setIndex(ix);
  return g;
}

// 接地影とタイヤ下の遮蔽。日影では投影だけを弱める。
function shadow(uniforms){
  return new ShaderMaterial({uniforms,side:DoubleSide,transparent:true,depthWrite:false,
    vertexShader:vertex+/* glsl */`
      uniform vec3 uSunW;
      varying vec2 vLocal,vShift;
      varying vec3 vP;
      varying float vFade;
      void main(){
        vec2 sun=-uSunW.xz;
        vec2 shift=vec2(dot(sun,iPose.zw),dot(sun,vec2(-iPose.w,iPose.z)))*iData.z*.72/max(.47,uSunW.y);
        vec2 q=(iData.xy*1.41+abs(shift)*.5)*position.xy+shift*.5;
        vP=onStreet(q,.164);
        vLocal=q/iData.xy;
        vShift=shift/iData.xy;
        vFade=iData.w;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader:/* glsl */`
      varying vec2 vLocal,vShift;
      varying vec3 vP;
      varying float vFade;
      uniform float uDay,uRain;
      ${CITY_LIGHT}
      float imprint(vec2 p){
        vec2 q=abs(p);
        return 1.-smoothstep(.77,1.29,pow(dot(q*q,q*q),.25));
      }
      void main(){
        float ao=imprint(vLocal);
        float shadow=imprint(vLocal-vShift*clamp(dot(vLocal,vShift)/max(.001,dot(vShift,vShift)),0.,1.));
        float projected=shadow*uDay*(1.-.93*uRain)*citySun(vP,vec3(0.,1.,0.));
        gl_FragColor=vec4(0.,0.,0.,vFade*(.68*ao+.49*projected*(1.-.86*ao)));
      }`,
  });
}

function headlight(uniforms){
  return new ShaderMaterial({uniforms,side:DoubleSide,transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:vertex+/* glsl */`
      varying vec3 vCone;
      void main(){
        float u=.5+.5*position.x;
        float r=iData.y+2.2*u;
        vec3 p=onStreet(vec2(iData.x+u*12.,position.y*r),.181);
        vCone=vec3(u,position.y,iData.w);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float uGlow,uRain;
      varying vec3 vCone;
      void main(){
        float x=vCone.x,y=abs(vCone.y);
        float light=exp(-3.6*x)*(1.-smoothstep(.52,1.,x))*(.34+.78*exp(-15.*pow(abs(y-.52),2.)));
        float a=light*(1.-smoothstep(.75,1.,y))*vCone.z*(.41-.14*uRain);
        gl_FragColor=vec4(vec3(1.,.88,.62)*uGlow*a,1.);
      }`,
  });
}

function glints(uniforms){
  return new ShaderMaterial({uniforms,side:DoubleSide,transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:vertex+/* glsl */`
      varying vec2 vUv;
      varying vec3 vColor;
      uniform float uPx;
      uniform vec3 uCam;
      void main(){
        float dir=sign(position.z);
        float side=abs(position.z)*2.-3.;
        vec3 p=onStreet(vec2(dir*(iData.x+.076),side*iData.y*.738),iState.w+.139);
        float alignment=dot(normalize(uCam-p).xz,iPose.zw)*dir;
        float power=smoothstep(-.12,.56,alignment)*iData.w;
        vColor=(dir>0.?vec3(1.,.92,.73)*5.9:vec3(1.,.038,.011)*(2.29+3.7*iState.y))*power;
        vec4 view=viewMatrix*vec4(p,1.);
        float pixel=max(.001,-view.z)/(540.*max(.25,uPx)*projectionMatrix[1][1]);
        float radius=clamp(3.9*pixel,.65,2.6);
        vColor*=min(1.,.53/(radius*radius));
        view.xy+=position.xy*radius;
        vUv=position.xy;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:/* glsl */`
      varying vec2 vUv;
      varying vec3 vColor;
      uniform float uGlow;
      void main(){
        float r=dot(vUv,vUv);
        gl_FragColor=vec4(vColor*uGlow*(exp(-26.*r)+.084*exp(-3.9*r)),1.);
      }`,
  });
}

// 濡れた路面にランプの像が伸びる。ランプの高さと視線から反射位置を求め、
// 水膜の凹凸で像を細かく崩す。車の反対側にあるランプは見せない。
function wetReflections(uniforms){
  return new ShaderMaterial({uniforms,side:DoubleSide,transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:vertex+/* glsl */`
      varying vec2 vUv,vGround;
      varying vec3 vTint;
      uniform vec3 uCam;
      void main(){
        float dir=sign(position.z),side=abs(position.z)*2.-3.;
        vec3 p=onStreet(vec2(dir*(iData.x+.074),side*iData.y*.738),.15);
        vec3 v=normalize(uCam-p);
        vec2 longAxis=v.xz/max(.01,length(v.xz));
        float facing=smoothstep(.05,.69,dir*dot(v.xz,iPose.zw));
        vTint=(dir>0.?vec3(1.,.91,.71)*1.16:vec3(1.,.034,.01)*(.71+.88*iState.y))*iData.w*facing;
        float extent=clamp(2.45*iState.w*length(v.xz)/max(.12,v.y)+.84,1.3,7.7);
        vUv=vec2(position.x,.5+.5*position.y);
        p.xz+=longAxis*(extent*vUv.y)+vec2(-longAxis.y,longAxis.x)*vUv.x*.65;
        p.y=roadHeight(p.xz,iState.x)+.19;
        vGround=p.xz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float uGlow;
      varying vec2 vUv,vGround;
      varying vec3 vTint;
      void main(){
        float grit=fract(52.982*fract(dot(floor(vGround*19.),vec2(.06711,.00584))));
        vec2 q=vec2(vUv.x,vUv.y-.32);
        float wet=exp(-9.2*dot(q,q))*(1.-smoothstep(.72,1.,vUv.y));
        gl_FragColor=vec4(vTint*uGlow*wet*(.22+grit),1.);
      }`,
  });
}

function laneHeights(lanes,mask){
  for(const {road,bounds} of lanes) {
    if(road.height)continue;
    const h=road.height=new Float32Array(road.count+1);
    let low=Infinity,high=-Infinity;
    for(let j=0;j<=road.count;j++){
      const x=road.path[j*5],z=road.path[j*5+1];
      const y=mask.heightAt(x,z);
      h[j]=SEA_Y+(Number.isFinite(y)?y:0)-drop(x,z);
      low=Math.min(low,h[j]);high=Math.max(high,h[j]);
    }
    bounds.y=(high+low)*.5;
    bounds.r+=.5*(high-low);
  }
}

export function movingVehicles(world,shared,mask,quality){
  const {lanes,vehicles,turns}=makeTraffic(shared.roads);
  laneHeights(lanes,mask);
  const group=new Group();
  group.name='走行車両';
  world.add(group);
  const uniforms={...shared.uniforms,uPx:shared.px,uAmb:shared.amb,uSunCol:shared.sunCol,uGlow:{value:0}};
  const paint=coachwork(uniforms),compact=quality.compact;
  const cars=[false,true].map(detail=>models.map(m=>batch(group,m.id,vehicleGeometry(m,detail),paint,
    detail?(compact?156:426):(compact?780:1800))));
  const limit=compact?2200:5250;
  const walkers=pedestrianRoutes(shared.roads,mask,compact);
  const actors=compact?470:1260;
  const people=batch(group,'歩道と横断歩道の人々',pedestrianModel(),pedestrianMaterial(uniforms),actors);
  const shade=batch(group,'路面の接地影',quads(),shadow(uniforms),limit+actors,1);
  const cones=batch(group,'路面を照らす光',quads(),headlight(uniforms),limit,2);
  const halos=batch(group,'前照灯と尾灯',quads(true),glints(uniforms),limit,3);
  const mirrors=batch(group,'雨天の路面反射',quads(true),wetReflections(uniforms),limit,3);
  const all=[...cars.flat(),shade,cones,halos,mirrors,people];
  const frustum=new Frustum(),vp=new Matrix4(),sphere=new Sphere(),scratch={};
  const parked=[];
  const stats={lanes:lanes.length,vehicles,turns,visible:0,stopped:0,near:0,walking:0,parked:0};
  let lit=false,eye,maxDist,near,full;
  function pedestrian(p,y,color,stride){
    if(add(people,p,y,color.r,color.g,color.b,stride)){
      add(shade,p,y,.36,.28,1.54,0);
      stats.walking++;
    }
  }
  function vehicle(p){
    const {road}=p;
    const d2=(p.x-eye.x)**2+(p.z-eye.z)**2;
    if(d2>maxDist*maxDist || p.fade<=0)return;
    const y=p.parked?p.y:road.height[Math.max(0,Math.min(road.count,Math.round(p.roadS/road.step)))];
    sphere.center.set(p.x,y+1,p.z);
    sphere.radius=16;
    if(!frustum.intersectsSphere(sphere))return;
    const dist=Math.sqrt(d2+(eye.y-y)**2);
    if(dist>full)p.fade*=Math.max(0,(maxDist-dist)/(maxDist-full));
    if(p.fade<=0||stats.visible+stats.parked>=limit)return;
    const type=p.type,m=models[type],c=enamel(type,p.seed);
    const close=dist<near;
    if(close&&add(cars[1][type],p,y,c.r,c.g,c.b,+p.indicator))stats.near++;
    else if(!add(cars[0][type],p,y,c.r,c.g,c.b,+p.indicator))return;
    if(p.parked)stats.parked++;
    else{
      stats.visible++;
      if(p.speed<.2)stats.stopped++;
    }
    const l=m.length*.5,w=m.width*.5,h=m.height;
    add(shade,p,y,l,w,h,0);
    if(lit&&!p.parked){
      add(cones,p,y,l,w,h,0);
      add(halos,p,y,l,w,h,type===6?.72:type===5?.79:.61);
      if(uniforms.uRain.value>.1&&close)add(mirrors,p,y,l,w,h,type>=5?.74:.61);
    }
  }
  return {group,stats,parked,lanes,update(camera,time){
    eye=camera.position;
    const zoom=camera.projectionMatrix.elements[5];
    maxDist=(compact?1400:2050)+Math.min(480,zoom*72);
    full=maxDist*.81;
    near=Math.min(compact?620:1060,zoom*(compact?78:134));
    lit=uniforms.uDay.value<.96||uniforms.uRain.value>.1;
    uniforms.uGlow.value=Math.max(shared.uniforms.uGlow.value,.56*uniforms.uRain.value*uniforms.uInvE.value);
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const b of all)b.clear();
    stats.visible=stats.stopped=stats.near=stats.parked=0;
    for(const lane of lanes){
      const {x,y,z,r}=lane.bounds;
      sphere.center.set(x,y,z);sphere.radius=r;
      if((x-eye.x)**2+(z-eye.z)**2>(r+maxDist)**2 || !frustum.intersectsSphere(sphere))continue;
      visitLane(lane,time,vehicle,scratch);
    }
    for(const p of parked){p.fade=1;vehicle(p);}
    stats.walking=0;
    const onFoot=Math.min(compact?450:840,zoom*138);
    for(const area of walkers){
      sphere.center.set(area.x,area.y,area.z);sphere.radius=32;
      if(sphere.center.distanceToSquared(eye)>onFoot**2||!frustum.intersectsSphere(sphere))continue;
      visitPedestrians(area,time,uniforms.uNight.value,pedestrian,scratch);
    }
    for(const b of all)b.upload();
  }};
}
