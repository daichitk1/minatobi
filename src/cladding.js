// 座標は各素材の左上を原点とする。1枚分を繰り返す前の勾配で縮小し、
// 画面上で遠くなったときに別の材質や隣の階が境界からにじむのを抑える。
export const CLADDING=/* glsl */`
uniform sampler2D uFacades;
uniform bool uFacadesReady;
vec3 swatch(sampler2D atlas,vec4 rect,vec2 st){
  vec2 dx=dFdx(st),dy=dFdy(st);
  // 視線と平行な細片では勾配が有限とは限らない。テクスチャ外に出さず
  // その材質の粗い縮小画像を読む。
  if(any(isnan(st))||any(isinf(st)))st=vec2(.5);
  if(any(isnan(dx))||any(isinf(dx)))dx=vec2(.24,0.);
  if(any(isnan(dy))||any(isinf(dy)))dy=vec2(0.,.24);
  dx=clamp(dx,vec2(-.24),vec2(.24));
  dy=clamp(dy,vec2(-.24),vec2(.24));
  vec2 radius=min(vec2(.24),.42*(abs(dx)+abs(dy)));
  vec2 uv=clamp(fract(st),radius,1.-radius);
  vec2 size=rect.zw/1254.;
  return textureGrad(atlas,rect.xy/1254.+uv*size,dx*size,dy*size).rgb;
}

// 三層ずつ、床の中心線から次の中心線まで。窓列の数を明示して
// 短い妻側でも端の開口が切れず、夜の明かりも同じ階、同じ窓に来るようにする。
vec3 wallSample(int style,vec2 bay,float seed){
  vec4 rect;
  float bays;
  if(style==0){rect=vec4(5.,15.,404.,364.);bays=3.;}
  else if(style==1){rect=vec4(425.,13.,400.,368.);bays=3.;}
  else if(style==2){rect=vec4(840.,12.,410.,363.);bays=3.;}
  else if(style==3){rect=vec4(5.,445.,387.,310.);bays=10.;}
  else if(style==4){rect=vec4(435.,436.,382.,319.);bays=8.;}
  else if(style==5){rect=vec4(861.,432.,354.,317.);bays=10.;}
  else if(style==6){rect=vec4(10.,843.,403.,374.);bays=3.;}
  else if(style==7){rect=vec4(424.,845.,401.,364.);bays=2.;}
  else {rect=vec4(852.,844.,394.,377.);bays=4.;}
  vec2 tile=(vec2(bay.x,-bay.y)+vec2(floor(seed*bays),floor(seed*13.)))/vec2(bays,3.);
  vec3 c=swatch(uFacades,rect,tile);
  // 同じ素材でも築年や仕上げ色は棟ごとに変える。
  float j=fract(seed*31.745);
  float l=dot(c,vec3(.23,.67,.1));
  c=mix(c,vec3(l),.46*fract(seed*21.));
  c*=mix(vec3(.81,.93,1.05),vec3(1.12,.946,.768),fract(seed*11.57));
  return c*(.66+.81*j);
}
#if TEXTURED==0
uniform sampler2D uService;
uniform bool uServiceReady;
// 妻側の小窓、背面の廊下・外階段、路面の店先は、正面の主開口とは別の配列で貼る。
vec3 serviceSample(int style,vec2 st,float seed){
  vec4 rect;
  if(style<3)rect=vec4(4.+float(style)*418.,3.,409.,386.);
  else if(style<6)rect=vec4(4.+float(style-3)*418.,397.,409.,434.);
  else rect=vec4(4.+float(style-6)*418.,840.,409.,408.);
  vec2 uv=vec2(st.x,(-st.y+floor(seed*39.))/3.);
  return swatch(uService,rect,uv)*(.71+.52*fract(seed*31.745));
}
uniform sampler2D uRoofs;
uniform bool uRoofsReady;
vec3 roofSample(vec2 pos,vec2 size,float seed,float ty) {
  float k=fract(seed*13.47);
  bool plant=ty==7. && (k>.23||size.x>39.);
  bool machinery=ty<3.5 && ty!=1. && size.y>11. && k<.64;
  vec2 corner=plant?vec2(0.,627.):machinery?vec2(0.):k>.60?vec2(627.,0.):vec2(627.);
  vec2 uv=pos/size*sign(vec2(fract(seed*7.),fract(seed*11.))-.5)+.5;
  // 広い屋根では機械室だけを反復させず、空いた区画も交ぜる。
  vec2 count=max(vec2(1.),floor(size/(plant?vec2(24.,27.):vec2(24.,21.))+.5));
  vec2 p=clamp(uv,0.,.99999)*count;
  if(machinery&&count.x*count.y>1. && h21(floor(p)+seed)>.36)corner.x=627.;
  vec3 c=swatch(uRoofs,vec4(corner+4.,vec2(619.)),p);
  return c*(.65+.64*fract(seed*8.177));
}
#endif
`;
