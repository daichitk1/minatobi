import {
  BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, ShaderMaterial,
} from 'three';
import { CITY_LIGHT, ROAD_SURFACE, inCityMap } from './cityLight.js';
import { HAZE } from './glsl.js';
import { CYCLE, GREEN } from './traffic.js';
import { signAtlas } from './signAtlas.js';

// 柱・案内板・店舗のパネルを一つのボックス形状で描く。
// 座標は基準面を正面から見た右方向・高さ・面の手前までの距離（m）。
export function boxes(list,x,y,z,nx,nz,ground=false) {
  return function part(u,v,out,w,h,d,color,options={}){
    const facing=options.turn;
    list.push({x:x+nz*u+nx*out,y:y+v,z:z-nx*u+nz*out,
      nx:facing?nz:nx,nz:facing?-nx:nz,
      w,h,d,color,base:ground?y:null,options});
  };
}

const blank=[0,0,0,0];
export function streetObjects(world,shared) {
  const {texture,labels}=signAtlas(shared);
  const material=new ShaderMaterial({
    uniforms:{...shared.uniforms,uSigns:{value:texture},uAmb:shared.amb,uSunCol:shared.sunCol},
    vertexShader:/* glsl */`
      attribute vec4 iFace,iPaint,iMode;
      varying vec3 vP,vN;
      flat varying vec4 vMode,vPaint;
      varying vec2 vTexture,vPanel;
      ${ROAD_SURFACE}
      void main(){
        vP=(instanceMatrix*vec4(position,1.)).xyz;
        if(iMode.w>.5){
          vec2 base=iMode.x>3.5?vP.xz:instanceMatrix[3].xz;
          vP.y+=clamp(roadHeight(base,iMode.z)-iMode.z,-14.,14.);
        }
        vN=normalize(mat3(instanceMatrix)*normal);
        vPaint=iPaint;
        vMode=iMode;
        if(iMode.x>3.5){
          vPanel=position.xz+.5;
        }else{
          vMode.x*=step(.9,abs(normal.z))*step(-.1,normal.z+iMode.y);
          vPanel=vec2(.5+position.x*sign(normal.z),.5-position.y);
        }
        vTexture=iFace.xy+vPanel*iFace.zw;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform sampler2D uSigns;
      uniform float uNight,uGlow,uTraffic;
      uniform vec3 uSunW,uSunCol,uAmb,uCam;
      varying vec3 vP,vN;
      flat varying vec4 vMode,vPaint;
      varying vec2 vTexture,vPanel;
      ${CITY_LIGHT}
      ${HAZE}
      void main(){
        vec3 N=normalize(vN);
        vec3 surface=vPaint.rgb;
        float mode=vMode.x;
        vec3 emit=vec3(0.);
        if(mode>.5&&mode<1.5){
          surface=texture2D(uSigns,vTexture).rgb;
          float edge=min(min(vPanel.x,1.-vPanel.x),min(vPanel.y,1.-vPanel.y));
          float edgeWidth=min(.012,.26*max(fwidth(vPanel.x),fwidth(vPanel.y)));
          surface=mix(vPaint.rgb,surface,smoothstep(0.,.009+edgeWidth,edge));
          emit=surface*vPaint.w*(1.64*uGlow+.094*uInvE);
        }else if(mode>1.5&&mode<2.5){
          // 左から青・黄・赤。車の発車時刻表と同じ位相を使う。
          float t=mod(uTraffic+vPaint.w,${CYCLE.toFixed(1)});
          float light=t<${GREEN.toFixed(1)}?0.:t<${(GREEN+3).toFixed(1)}?1.:2.;
          float slot=floor(vPanel.x*3.);
          float r=length(vec2(fract(vPanel.x*3.)-.5,vPanel.y-.5));
          float activeLamp=1.-step(.5,abs(slot-light));
          vec3 tint=light<.5?vec3(.025,.975,.56):light<1.5?vec3(1.,.74,.01):vec3(1.,.026,.01);
          emit=tint*activeLamp*(1.-smoothstep(.25,.46,r))*(5.8*uInvE+3.6*uGlow);
        }else if(mode>3.5){
          float x=vPanel.x*vPaint.w;
          float side=abs(fract(x+.5)-.5);
          float aa=clamp(fwidth(x)*.48,.004,.093);
          float line=1.-smoothstep(.023-aa,.023+aa,side);
          float front=1.-smoothstep(.47,.52,vPanel.y);
          float cap=1.-smoothstep(.004,.017,abs(vPanel.y-.497));
          float asphalt=fract(52.982*fract(dot(floor(vP.xz*7.),vec2(.06711,.00584))));
          surface=mix(surface*(.87+.23*asphalt),vec3(.68,.68,.62),max(line*front,cap*step(side,.14)));
        }else if(mode>2.5){
          emit=surface*(1.48*uGlow);
        }
        vec3 sun=uSunCol*max(0.,dot(N,uSunW))*citySun(vP,N);
        vec3 shade=uAmb*(.62+.25*N.y);
        vec3 color=surface*(.31831*(sun+shade)+vec3(.058,.066,.077)*uInvE);
        gl_FragColor=vec4(harborHaze(color+emit,length(uCam-vP)),1.);
      }`,
  });

  function install(list,name,shadow=false){
    if(!list.length)return;
    const n=list.length,g=new BoxGeometry();
    const faces=new Float32Array(n*4),paint=new Float32Array(n*4),mode=new Float32Array(n*4);
    const m=new Matrix4(),tint=new Color();
    const mesh=new InstancedMesh(g,material,n);
    mesh.name=name;
    for(let i=0;i<n;i++){
      const {x,y,z,nx,nz,w,h,d,color,base,options:o}=list[i];
      m.set(nz*w,0,nx*d,x,0,h,0,y,-nx*w,0,nz*d,z,0,0,0,1);
      mesh.setMatrixAt(i,m);
      faces.set(labels.get(o.label)??blank,i*4);
      tint.setHex(color);
      paint.set([tint.r,tint.g,tint.b,o.bays??o.phase??o.glow??1],i*4);
      mode.set([o.bays?4:o.label?1:o.phase!=null?2:o.lit?3:0,o.both?1:0,base??0,+(base!==null)],i*4);
    }
    g.setAttribute('iFace',new InstancedBufferAttribute(faces,4));
    g.setAttribute('iPaint',new InstancedBufferAttribute(paint,4));
    g.setAttribute('iMode',new InstancedBufferAttribute(mode,4));
    if(shadow)inCityMap(mesh);
    world.add(mesh);
    return mesh;
  }
  return {install,remove(mesh){
    world.remove(mesh);
    mesh.geometry.dispose();mesh.dispose();
  }};
}
