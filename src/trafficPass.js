import {
  AlwaysDepth, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry,
  Scene, ShaderMaterial, WebGLRenderTarget,
} from 'three';
import { RenderPass } from 'postprocessing';

export const trafficLayer=4;

// 見回しでカメラが静止している間だけ、街の HDR と深度を一緒に再利用する。
// 車列や歩行者は復元後の深度に描き、建物の陰に隠れるようにする。大気・発光・
// 機内など後段の処理は本編と共通。読み込み中・視点変更中は通常の描画に戻す。
export class CityPass extends RenderPass {
  constructor(world,camera){
    super(world,camera);
    camera.layers.enable(trafficLayer);
    this.hold=false;
    this.reused=0;
    this.ready=false;
    this.blit=new Scene();
    this.blitCamera=new OrthographicCamera(-1,1,1,-1,0,1);
    this.quad=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
      uniforms:{colorMap:{value:null},zMap:{value:null}},
      depthFunc:AlwaysDepth,
      vertexShader:`void main(){gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`
        uniform highp sampler2D colorMap,zMap;
        void main(){
          ivec2 p=ivec2(gl_FragCoord.xy);
          gl_FragColor=texelFetch(colorMap,p,0);
          gl_FragDepth=texelFetch(zMap,p,0).r;
        }`,
    }));
    this.quad.frustumCulled=false;
    this.blit.add(this.quad);
  }
  setSize(){
    this.release();
  }
  release(){
    this.ready=false;
    if(this.saved){
      this.saved.dispose();
      this.saved=null;
      const u=this.quad.material.uniforms;
      u.colorMap.value=u.zMap.value=null;
    }
  }
  render(r,source,...rest){
    if(!this.hold){
      this.ready=false;
      return super.render(r,source,...rest);
    }
    const {width,height}=source;
    if(!this.saved){
      this.saved=new WebGLRenderTarget(width,height,{
        type:HalfFloatType,depthTexture:new DepthTexture(width,height),stencilBuffer:false,
      });
      const u=this.quad.material.uniforms;
      u.colorMap.value=this.saved.texture;
      u.zMap.value=this.saved.depthTexture;
    }
    const mask=this.camera.layers.mask,auto=r.autoClear;
    try{
      if(!this.ready){
        this.camera.layers.disable(trafficLayer);
        super.render(r,this.saved,...rest);
        this.ready=true;
      }else this.reused++;
      r.autoClear=false;
      r.setRenderTarget(source);
      r.render(this.blit,this.blitCamera);
      this.camera.layers.set(trafficLayer);
      r.render(this.scene,this.camera);
    }finally{
      r.autoClear=auto;
      this.camera.layers.mask=mask;
    }
  }
  dispose(){
    this.release();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
    super.dispose();
  }
}
