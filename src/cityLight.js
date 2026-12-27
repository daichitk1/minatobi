import {
  DepthTexture, DoubleSide, LessEqualCompare, LinearFilter, Matrix4, MeshBasicMaterial,
  OrthographicCamera, RedFormat, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import { Pass } from 'postprocessing';
import { current, regional } from './destinations.js';
import { SEA_Y } from './config.js';

// カメラを振っても影を同じ地点に保つ。建物タイルの更新と太陽の移動だけを反映する。
// 屋根の高さと日影は別々の深度バッファ。地表に焼き込んだ昼の影を夜まで残さない。
const tileLayer = 2;
export const inCityMap = mesh => mesh.layers.enable(tileLayer);
const terrainLayer = 3;
export const inTerrainMap = mesh => mesh.layers.enable(terrainLayer);

function depthTarget(size, shadow) {
  const depthTexture = new DepthTexture(size, size);
  if (shadow) {
    depthTexture.magFilter = depthTexture.minFilter = LinearFilter;
    depthTexture.compareFunction = LessEqualCompare;
  }
  return new WebGLRenderTarget(size, size, { depthTexture, format: RedFormat, stencilBuffer: false });
}

export class CityLightPass extends Pass {
  constructor(world, shared, size) {
    super('CityLight');
    this.needsSwap = false;
    this.world = world;
    this.shared = shared;
    this.surface = depthTarget(size, false);
    this.shadow = depthTarget(size, true);
    // 地形だけの標高。建物・橋・樹冠を含む市街地の深度で車を屋根に載せない。
    this.terrain = depthTarget(size<2048?1024:Math.min(size,2560),false);
    this.terrainDirty = true;
    this.depthOnly = new MeshBasicMaterial({ colorWrite:false, side: DoubleSide });
    this.prevSun = new Vector3();
    this.center = new Vector3(0, SEA_Y + (regional ? Math.max(42,current.deck-25) : 68), 0);
    const r = regional ? 2400 : 2820;
    this.above = new OrthographicCamera(-r,r,r,-r,1,4601);
    this.above.layers.set(tileLayer);
    this.above.position.set(0,3201,0);
    this.above.up.set(0,0,-1);
    this.above.lookAt(0,0,0);
    this.sun = new OrthographicCamera(-r,r,r,-r,1,12500);
    this.sun.layers.set(tileLayer);
    this.extent = r;
    this.frames = 0;
    this.lastFrame = -100;
    this.lastChange = 0;
    this.generation = -1;
    this.current = 0;
    this.initial = true;
    Object.assign(shared.uniforms, {
      uAtlasDepth: {value:this.surface.depthTexture},
      uRoadDepth: {value:this.terrain.depthTexture},
      uNarrowOnly: {value:0},
      uFromSky: {value:new Vector4(1/(2*r),2*r/size,3200,4600)},
      uSunMap: {value:this.shadow.depthTexture},
      uFromSun: {value:new Matrix4()},
      uShadowStep: {value:new Vector4(1/size,2*r/size,1/12499,0)},
    });
  }
  invalidate() {
    this.current++;
    this.lastChange = performance.now();
  }
  render(renderer) {
    const sun = this.shared.sunW.value, uniforms = this.shared.uniforms;
    const sunlight = sun.y > .003 && uniforms.uCloud.value < .97;
    uniforms.uShadowStep.value.w = sunlight ? 1 : 0;
    this.frames++;
    // 読み込み中は描画をまとめ、静止したら最後の形を反映する。
    const dirty = this.generation !== this.current &&
      (this.initial || this.frames-this.lastFrame >= 25 || performance.now() - this.lastChange > 125);
    const shifted = sunlight && this.prevSun.distanceToSquared(sun) > 0.000002;
    if (!dirty && !shifted && !this.initial && !this.terrainDirty) return;
    const oldTarget = renderer.getRenderTarget(), oldMaterial = this.world.overrideMaterial;
    const auto = renderer.autoClear;
    try {
      renderer.autoClear = false;
      this.world.overrideMaterial = this.depthOnly;
      const draw = (map, cam) => {
        renderer.setRenderTarget(map);
        renderer.clearDepth();
        renderer.render(this.world,cam);
      };
      if(this.terrainDirty){
        this.above.layers.set(terrainLayer);
        draw(this.terrain,this.above);
        this.above.layers.set(tileLayer);
        this.terrainDirty=false;
      }
      if (dirty) {
        draw(this.surface,this.above);
        this.lastFrame = this.frames;
        this.generation = this.current;
      }
      if ((sunlight&&(dirty||shifted)) || this.initial) {
        // 日の出直後の浅い入射角でも、垂直方向の解像度を保つ。
        const cam = this.sun;
        cam.position.copy(this.center).addScaledVector(sun,6200);
        cam.lookAt(this.center);
        cam.top = Math.max(570,this.extent*Math.max(0,sun.y)+370);
        cam.bottom = -cam.top;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        uniforms.uFromSun.value.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
        draw(this.shadow,cam);
        this.prevSun.copy(sun);
      }
      this.initial = false;
    } finally {
      this.above.layers.set(tileLayer);
      this.world.overrideMaterial = oldMaterial;
      renderer.setRenderTarget(oldTarget);
      renderer.autoClear = auto;
    }
  }
  dispose() {
    this.terrain.dispose();
    this.surface.dispose();
    this.shadow.dispose();
    this.depthOnly.dispose();
  }
}

// WebGL2 の比較なし深度テクスチャは NEAREST。地面に沿って滑らかに移動するため
// 四隅の標高を補間し、未取得のタイル境界では地理院の標高にフォールバック。
export const ROAD_SURFACE = /* glsl */`
uniform highp sampler2D uRoadDepth;
uniform float uNarrowOnly;
uniform vec4 uFromSky;
float roadHeight(vec2 p,float fallback){
  vec2 size=vec2(textureSize(uRoadDepth,0));
  vec2 uv=(vec2(.5)+p*vec2(uFromSky.x,-uFromSky.x))*size-.5;
  ivec2 i=ivec2(floor(uv));
  vec2 t=fract(uv);
  vec4 d=vec4(texelFetch(uRoadDepth,i,0).r,texelFetch(uRoadDepth,i+ivec2(1,0),0).r,
              texelFetch(uRoadDepth,i+ivec2(0,1),0).r,texelFetch(uRoadDepth,i+ivec2(1,1),0).r);
  vec4 h=mix(uFromSky.z-uFromSky.w*d,vec4(fallback),step(vec4(.9999),d));
  vec2 rows=mix(h.xz,h.yw,t.x);
  return mix(rows.x,rows.y,t.y)+.242*uNarrowOnly;
}
`;

// 直接光は太陽から、空の散乱光は壁の向きと隣の建物の高さから判定する。
export const CITY_LIGHT = /* glsl */`
uniform highp sampler2D uAtlasDepth;
uniform highp sampler2DShadow uSunMap;
uniform vec4 uFromSky, uShadowStep;
uniform mat4 uFromSun;
float cityHeight(vec2 p) {
  vec2 uv = vec2(.5)+p*vec2(uFromSky.x,-uFromSky.x);
  return uFromSky.z-uFromSky.w*textureLod(uAtlasDepth,uv,0.).r;
}
float skylineBlock(vec3 p,vec2 delta) {
  float d=cityHeight(p.xz+delta)-p.y;
  return clamp((d-.45)*inversesqrt(dot(delta,delta)+d*d),0.,1.);
}
float skyAccess(vec3 p,vec3 n) {
  float edge = max(abs(p.x),abs(p.z))*uFromSky.x;
  if (edge>.495) return 1.;
  float r = 3.25+uFromSky.y;
  vec3 q = p+n*(1.12*uFromSky.y+.18);
  vec2 a = vec2(r,0.), b=vec2(0.,r);
  // 外壁では内側を除外。自分の屋根の高さを周囲の建物として数えない。
  float near = skylineBlock(q,a)*max(0.,1.+n.x*1.65) + skylineBlock(q,-a)*max(0.,1.-n.x*1.65)
             + skylineBlock(q,b)*max(0.,1.+n.z*1.65) + skylineBlock(q,-b)*max(0.,1.-n.z*1.65);
  a=vec2(12.,9.); b=vec2(-9.,12.);
  float k=dot(n.xz,a)/15., j=dot(n.xz,b)/15.;
  float far = skylineBlock(q,a)*max(0.,1.+k*1.65) + skylineBlock(q,-a)*max(0.,1.-k*1.65)
            + skylineBlock(q,b)*max(0.,1.+j*1.65) + skylineBlock(q,-b)*max(0.,1.-j*1.65);
  return 1.-clamp(.145*near+.075*far,0.,.72)*(1.-smoothstep(.41,.495,edge));
}
float citySun(vec3 p,vec3 n) {
  if(uShadowStep.w<.5)return 1.;
  vec3 uv=(uFromSun*vec4(p+n*(.65*uShadowStep.y+.08),1.)).xyz*.5+.5;
  uv.z-=uShadowStep.z*.48;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>=.497)return 1.;
  vec3 dx=vec3(.69,.27,0.)*uShadowStep.x;
  vec3 dy=vec3(-dx.y,dx.x,0.);
  float light=texture(uSunMap,uv+dx)+texture(uSunMap,uv-dx)+texture(uSunMap,uv+dy)+texture(uSunMap,uv-dy);
  return mix(.045+.955*light*.25,1.,smoothstep(.405,.497,edge));
}
`;
