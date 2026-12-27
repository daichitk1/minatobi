// 写真のない壁を用途と階数に合わせて描く。全て棟の座標系で計算し、飛行中も
// サッシの位置、庇の影、ブラインドの開き方は窓に固定する。
export const SURFACES=/* glsl */`
uniform vec3 uSunW;
vec3 glassReflection(vec3 n,vec3 eye,float openness) {
  vec3 r=reflect(-eye,n);
  vec3 sky=textureLod(uSkyCube,normalize(vec3(r.x,max(.025,r.y),r.z)),2.).rgb;
  float horizon=smoothstep(-.46,.12,r.y);
  float facing=clamp(dot(n,eye),0.,1.);
  float fresnel=.128+.56*pow(1.-facing,4.);
  // 反射光線と周囲の屋根の高さを照合し、手前に別の棟があれば
  // その街区の色、奥まで見通せる場合は地面と空を映す。
  float d=clamp((vWP.y-vB.y)/max(.08,-r.y),6.,500.);
  float blocked=0., hit=d;
  if(max(abs(vWP.x),abs(vWP.z))*uFromSky.x<.445 && vB.z>18. && length(vWP-uCam)<2400.) {
    float reach=8.;
    for(int i=0;i<7;i++){
      if(reach>d)break;
      vec3 p=vWP+r*reach;
      float gap=cityHeight(p.xz)-p.y;
      if(gap>.15){
        blocked=smoothstep(.15,3.7,gap);
        hit=mix(d,reach,blocked);
        break;
      }
      reach=reach*1.56+5.;
    }
  }
  vec2 uv=(vWP.xz+hit*r.xz)*uPhotoGrid.xy+uPhotoGrid.zw;
  vec4 photo=textureLod(uPhoto,uv,1.55);
  float valid=step(1.e-8,uPhotoGrid.x)*step(max(abs(uv.x-.5),abs(uv.y-.5)),.5)*photo.a;
  vec3 town=mix(vec3(.125,.14,.155),photo.rgb,valid*.8);
  vec3 below=town*mix(vec3(1.),vec3(.46,.55,.67),blocked)*mix(1.46,.31,uNight)*uInvE;
  vec3 tint=mix(vec3(.565,.803,.883),vec3(.87,.893,.996),vB.x);
  float gleam=pow(clamp(dot(r,uSunW),.0,1.),700.)*smoothstep(.0,.075,uSunW.y);
  sky+=vec3(4.5,3.4,2.27)*gleam*(1.-uCloud)*uInvE;
  return mix(below,sky,horizon*(1.-blocked))*tint*fresnel*(.35+.65*openness);
}
#if TEXTURED==0
varying vec4 vFoot;
// 画素より細かな繰り返しは、描画面積の平均に収束させる。
float interval(float t,float halfWidth,float footprint) {
  float e=clamp(footprint*.5,.001,.245);
  float b=1.-smoothstep(halfWidth-e,halfWidth+e,abs(fract(t)-.5));
  return mix(b,2.*halfWidth,smoothstep(.29,1.,footprint));
}
vec3 equipmentFinish(vec3 n) {
  float louver=interval(vWP.y*4.8,.14,fwidth(vWP.y)*4.8);
  vec3 paint=mix(vec3(.25,.26,.25),vec3(.57,.56,.51),vB.x);
  vec2 edge=vFoot.zw-abs(vFoot.xy);
  float trim=1.-smoothstep(.02,.28,min(edge.x,edge.y));
  float fan=1.-smoothstep(.28,.65,length(vFoot.xy));
  float smallUnit=step(vFoot.z,1.4)*step(vFoot.w,1.4);
  paint*=mix(.56+.36*louver,.91+.23*trim,abs(n.y));
  return paint*(1.-.76*fan*smallUnit*abs(n.y));
}
vec3 balconyFinish() {
  float y=vFoot.y;
  float edge=max(.036,.5*fwidth(y));
  float bar=smoothstep(.94-edge,.99+edge,y);
  float post=interval(vFoot.x/1.62,.028,fwidth(vFoot.x)/1.62);
  vec3 rim=mix(vec3(.26,.24,.21),vec3(.64,.62,.56),fract(vB.x*31.745));
  vec3 screen=fract(vB.x*6.874)<.55 ? vec3(.061,.108,.142) : rim*.78;
  vec3 fence=mix(screen,rim,clamp(bar+post*.77,0.,1.));
  vec3 floorColor=rim*(.38+.64*vFoot.w);
  return mix(floorColor,fence,smoothstep(.005-edge,.07+edge,y));
}
vec3 roofFinish(float ty) {
  float seed=vB.x;
  bool small=(ty==4.);
  vec3 tile=mix(vec3(.052,.061,.078),vec3(.16,.19,.215),fract(seed*19.));
  if(fract(seed*13.)<.19)tile=mix(vec3(.123,.057,.038),vec3(.24,.105,.057),seed);
  if(fract(seed*9.)>.88)tile=mix(vec3(.055,.092,.128),vec3(.09,.16,.205),seed);
  vec3 membrane=mix(vec3(.158,.164,.161),vec3(.43,.414,.38),seed);
  if(ty==7.)membrane=mix(vec3(.27,.31,.33),vec3(.60,.59,.56),fract(seed*7.));
  vec3 finish=small?tile:membrane;
  vec4 photo=localPhoto(vWP.xz);
  // 標定の誤差や既に焼き込まれた影が目立ちにくいように極端な色は抑える。
  vec3 sampled=clamp(photo.rgb,vec3(.022),vec3(.66));
  float tint=smoothstep(.12,.99,photo.a);
  finish=mix(finish,sampled,(small?.43:.8)*tint);
  if(vFoot.z<.1)return finish;
  vec2 edge=vFoot.zw-abs(vFoot.xy);
  float r=min(edge.x,edge.y);
  float fw=max(.035,.45*fwidth(r));
  if(small){
    float rows=interval(vFoot.y/.34,.39,fwidth(vFoot.y)/.34);
    float caps=1.-smoothstep(.08,.15+fw,abs(vFoot.y));
    finish*=(.78+.25*rows)*(1.+.17*caps);
    finish*=.61+.39*smoothstep(.11-fw,.22+fw,r);
  } else {
    // 防水シートの継ぎ目、笠木とその内側の細い影。
    float edgeBand=1.-smoothstep(.18-fw,.24+fw,r);
    float recess=1.-smoothstep(.43-fw,.92+fw,r);
    float seam=interval(vFoot.x/1.4,.476,fwidth(vFoot.x)/1.4);
    if(ty==7.)seam=interval(vFoot.x/.78,.41,fwidth(vFoot.x)/.78);
    finish*=.74+.27*seam;
    finish=mix(finish*(1.-.52*recess),vec3(.45,.442,.40),.84*edgeBand);
    finish*=.87+.22*fract(seed*17.);
    // 空中写真の隣接画素との差を軽く戻し、屋上の設備と目地が潰れないようにする。
    if(tint>.05) {
      vec3 soft=textureLod(uPhoto,vWP.xz*uPhotoGrid.xy+uPhotoGrid.zw,2.75).rgb;
      finish=clamp(finish+(sampled-soft)*.24*tint,vec3(.019),vec3(.72));
    }
  }
  return finish;
}
// 垂直な面に沿って変化する軸を選ぶ。幅は壁一面に整数個の窓が入る間隔に直す。
float facadeAxis(inout float u,inout float width) {
  vec2 delta=fwidth(vFoot.xy);
  float crosswise=step(delta.x,delta.y);
  float span=2.*mix(vFoot.z,vFoot.w,crosswise);
  if(span>1. && max(delta.x,delta.y)>1.e-5) {
    u=mix(vFoot.x,vFoot.y,crosswise)+span*.5;
    width=span/max(1.,floor(span/width+.5));
  }
  return crosswise;
}
vec3 facade(out vec3 alb,vec3 n,vec3 view,float ty,float side,vec2 p,inout vec2 margin,float openness) {
  float seed=vB.x, height=vB.z;
  float j=fract(seed*31.745), k=fract(seed*6.874);
  bool office=ty==0., apartment=ty==1., house=ty==4.;
  bool curtain=office && ((height>31. && k<.68) || (height>74. && seed>.26));
  bool balcony=apartment && (side<.5 || vFoot.z<1. || vFoot.w>vFoot.z*.72);
  float y=vWP.y-vB.y;
  float ground=1.-smoothstep(.84,1.,p.y);
  vec3 stone=mix(vec3(.274,.26,.236),vec3(.68,.66,.606),j);
  if(seed<.23)stone=mix(vec3(.124,.126,.137),vec3(.32,.335,.34),j);
  else if(seed>.81)stone=mix(vec3(.227,.114,.075),vec3(.488,.343,.242),k);
  else if(!apartment&&!house)stone=mix(stone,stone.bgr,k*.74);
  if(ty==7.)stone=mix(vec3(.266,.293,.315),vec3(.63,.62,.593),j);
  if(curtain){
    stone=mix(vec3(.048,.074,.109),vec3(.246,.29,.31),j);
    margin=vec2(.034,.093+.068*k);
  }
  if(apartment&&!balcony)margin=vec2(.31,.274);
  if(office && !curtain)margin=vec2(mix(.047,.2,k),.145+.12*j);
  if(house)margin=vec2(.19+.123*k+.08*side,.209+.093*j);
  if(balcony)margin=vec2(.094,.141);
  if(ty==3.)margin=mix(margin,vec2(.057,.087),ground);
  vec2 span=max(fwidth(p),vec2(.0001));
  vec2 f=fract(p), cell=floor(p);
  float blur=smoothstep(.23,1.06,max(span.x,span.y));
  float windowX=interval(p.x,.5-margin.x,span.x);
  float windowY=interval(p.y,.5-margin.y,span.y);
  float glass=windowX*windowY;
  vec2 random=h22(cell+seed*51.7);
  float blind=mix(smoothstep(.28,.83,random.x),.44,blur);
  float mid=interval(p.x,.018,span.x);
  float rail=interval(p.y+.167,.019,span.y);
  float slab=interval(p.y+.5,balcony?.055:.024,span.y);
  float seam=interval(p.x+.5,curtain?.027:.011,span.x);
  float cover=smoothstep(.045,.63,f.y);
  float shade=1.-smoothstep(.69,.94,f.y);
  float reveal=mix((.55+.45*cover)*(.47+.53*shade),.86,blur);
  float rnd=mix(random.y,.5,blur);
  vec3 tint=mix(vec3(.026,.055,.075),vec3(.09,.122,.15),rnd);
  if(curtain) {
    vec3 greenGlass=mix(vec3(.026,.062,.064),vec3(.049,.099,.118),j);
    vec3 blueGlass=mix(vec3(.017,.041,.084),vec3(.103,.154,.203),j);
    tint=mix(greenGlass,blueGlass,fract(seed*14.62));
    tint*=.74+.30*rnd+.30*h21(vec2(cell.y,seed));
  }
  // 低く下ろしたブラインド、夕方の色が残る室内側のガラス。
  float closed=mix(smoothstep(.85-blind*.7,.93-blind*.7,f.y),.30,blur);
  vec3 pane=mix(tint,vec3(.29,.27,.222),closed*(.08+.52*blind));
  pane*=reveal*mix(1.,.54,mid);
  vec3 frame=mix(vec3(.205,.2,.177),stone,curtain?.12:.73);
  vec3 surface=mix(stone,pane,glass);
  surface=mix(surface,frame,clamp(slab*.68+seam*.64,0.,1.));
  if(balcony) {
    float lip=interval(p.y+.31,.119,span.y);
    float recess=mix(1.-smoothstep(.72,.976,f.y),.81,blur);
    surface*=.53+.38*recess;
    vec3 balustrade=k<.53?mix(tint,stone,.30):stone;
    surface=mix(surface,balustrade,.91*lip);
    surface=mix(surface,frame,max(rail,slab));
    glass*=1.-.67*lip;
  } else if(ty==7.) {
    float rib=interval(p.x*9.,.094,span.x*9.);
    surface*=1.-.19*rib;
  } else if(house) {
    surface*=1.-.29*interval(p.y+.5,.036,span.y);
    if(k>.53)surface*=.93+.07*interval(p.y*11.,.35,span.y*11.);
  }
  // 外壁の最上段の庇、最下段の腰壁・基礎。
  float e=max(.045,.5*fwidth(y));
  float cornice=smoothstep(height-.39-e,height-.21+e,y);
  float base=1.-smoothstep(.22-e,.55+e,y);
  surface*=1.-.27*base;
  alb=mix(surface,stone*.83,cornice);
  return glassReflection(n,view,openness)*glass*(1.-cornice)*(curtain?1.7:1.02)*(.94-.34*blind);
}
#endif
`;
