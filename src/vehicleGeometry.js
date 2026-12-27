import { Color, Float32BufferAttribute, InstancedBufferGeometry } from 'three';

// 実寸に近いオリジナルの車体。ローカル +X が進行方向、+Z が右。
// 種別ごとにまとめて描き、側窓・タイヤなどの細部だけを遠くで簡略化。
export const models = [
  {id:'sedan',length:4.57,width:1.78,height:1.48},
  {id:'kei',length:3.4,width:1.48,height:1.73},
  {id:'wagon',length:4.86,width:1.84,height:1.86},
  {id:'taxi',length:4.48,width:1.71,height:1.69},
  {id:'van',length:4.72,width:1.72,height:2.04},
  {id:'truck',length:6.08,width:2.04,height:2.95},
  {id:'bus',length:9.62,width:2.43,height:3.06},
];

const paint=1,glass=2,lamp=3,tail=4,dome=5,cabin=6,metal=0;
const enamel=0xffffff,rubber=0x191d21,trim=0x363a3d,chrome=0xb0b4b1,rim=0x909595,mirror=0x394142;
export function vehicleGeometry(model,detail){
  const {id,length:L,width:W,height:H}=model;
  const l=L*.5,w=W*.5,isBus=id==='bus',truck=id==='truck',van=id==='van';
  const pos=[],normal=[],material=[],index=[];
  const color=new Color();
  // 面の向きは車体の外側を指定。窓の傾きにも同じ法線を使う。
  function face(a,b,c,d,n,part=paint,clr=enamel) {
    const start=pos.length/3;
    color.setHex(clr);
    for(const p of [a,b,c,d]){
      pos.push(...p);normal.push(...n);
      material.push(color.r,color.g,color.b,part);
    }
    index.push(start,start+1,start+2,start,start+2,start+3);
  }
  function box(x,y,z,dx,dy,dz,part=paint,clr=enamel){
    const a=x-dx/2,b=x+dx/2,c=y-dy/2,d=y+dy/2,e=z-dz/2,f=z+dz/2;
    face([a,d,e],[a,d,f],[b,d,f],[b,d,e],[0,1,0],part,clr);
    for(const s of [-1,1]){
      const i=s>0?b:a,k=s>0?f:e;
      face([i,c,e],[i,d,e],[i,d,f],[i,c,f],[s,0,0],part,clr);
      face([a,c,k],[b,c,k],[b,d,k],[a,d,k],[0,0,s],part,clr);
    }
  }
  // 上下の断面 [高さ, 後端, 前端, 半幅] をつなぐ。
  function belt(a,b,part=paint,clr=enamel) {
    const [y,r,f,u]=a,[h,p,q,v]=b;
    face([f,y,-u],[f,y,u],[q,h,v],[q,h,-v],[h-y,f-q,0],part,clr);
    face([r,y,-u],[p,h,-v],[p,h,v],[r,y,u],[y-h,p-r,0],part,clr);
    for(const s of [-1,1]){
      face([r,y,u*s],[f,y,u*s],[q,h,v*s],[p,h,v*s],[0,u-v,s*(h-y)],part,clr);
    }
  }
  function roof([y,r,f,u],part=paint,clr=enamel) {
    face([r,y,-u],[f,y,-u],[f,y,u],[r,y,u],[0,1,0],part,clr);
  }
  function windowBars(x0,x1,y,h,u,v,count,clr=trim) {
    for(let i=0;i<=count;i++)for(const s of [-1,1]){
      const x=x0+i*(x1-x0)/count,b=i===0||i===count?.067:.041;
      face([x-b,y,s*(u+.007)],[x+b,y,s*(u+.007)],[x+b,h,s*(v+.007)],[x-b,h,s*(v+.007)],
        [0,u-v,s*(h-y)],metal,clr);
    }
  }
  const skirt=isBus?.29:truck?.40:.20;
  if(isBus){
    const a=[1.19,-l,l,w],b=[2.58,-l+.05,l-.13,w-.035],c=[H-.17,-l+.11,l-.19,w-.12];
    belt([skirt,-l+.03,l-.04,w-.05],a,metal,0xe3e4d7);
    belt(a,b,cabin,0x273842);belt(b,c,metal,0xe6e7db);roof(c,metal,0xeceadc);
    box(0,.85,0,L+.02,.34,W+.032);
    box(-.4,H-.08,0,3.85,.21,1.59,metal,0xc5c9c6);
    if(detail){
      windowBars(-l+.18,l-.18,a[0],b[0],a[3],b[3],7);
      box(0,.49,0,L+.016,.082,W+.021,metal,0x545e61);
      for(const x of [l-1.04,-.82]){
        box(x,1.43,-w-.018,1.16,2.27,.04,metal,trim);
        for(const s of [-1,1])box(x+s*.277,1.56,-w-.044,.49,1.84,.03,cabin,0x263743);
      }
      for(const x of [-1.44,-.26,.94])box(x,H+.034,0,.68,.035,.82,metal,0x737a7c);
      box(l-.087,2.40,0,.085,.29,1.84,metal,0x211e1a);
      box(l-.04,2.40,0,.017,.14,.76,dome,0xffb345);
    }
  } else if(truck){
    const a=[1.15,l-1.80,l,w-.096],b=[2.01,l-1.78,l-.22,w-.14],c=[2.18,l-1.69,l-.30,w-.23];
    belt([.30,l-1.74,l-.03,w-.14],a);belt(a,b,glass);belt(b,c);roof(c);
    box(-.94,H*.5+.31,0,L-1.94,H-.62,W,metal,0xe4e3df);
    box(-.8,.48,0,L-2.16,.26,1.62,metal,trim);
    if(detail){
      box(-.94,.70,0,L-1.92,.12,W+.045,metal,rim);
      box(-.94,2.86,0,L-1.92,.11,W+.036,metal,chrome);
      box(-l+.02,1.74,0,.05,2.25,.055,metal,rim);
      box(-.94,1.38,0,L-1.93,.26,W+.02);
      box(l-1.18,2.34,0,.74,.34,1.54);
      windowBars(l-1.69,l-.29,a[0],b[0],a[3],b[3],1);
    }
  } else {
    const saloon=id==='sedan',short=id==='kei',long=id==='wagon';
    const y=saloon?.855:van?1.02:long?.99:.935;
    const bumper=[skirt,-l+.15,l-.17,w-.085],a=[.38,-l,l,w-.027],b=[y-.115,-l+.035,l-.05,w];
    const c=[y,-l+.115,l-.21,w-.041];
    const rear=saloon?-l+.84:-l+.126,front=van?l-.24:short?l-.40:l-.79;
    const d=[y+.016,rear,front,w-.059];
    const e=[H-.093,rear+(saloon?.72:.13),front-(saloon?.72:van?.37:.59),w-(van?.124:.189)];
    const f=[H,e[1]+.103,e[2]-.104,e[3]-.058];
    if(detail){belt(bumper,a,metal,trim);belt(a,b);belt(b,c);}
    else belt([skirt,-l,l,w],c);
    roof(c);belt(d,e,glass);belt(e,f);roof(f);
    if(detail){
      windowBars(e[1]+.015,e[2]-.03,d[0],e[0],d[3],e[3],saloon||short?2:3);
      for(const s of [-1,1]){
        box(front-.24,y+.049,s*(w+.064),.174,.137,.21,metal,mirror);
        for(const x of [front-.93,rear+.34])box(x,y-.18,s*w,.174,.036,.023,metal,chrome);
        if(long||van)box(-.21,H+.018,s*.56,L*.52,.055,.045,metal,rim);
      }
      if(van)box(-.89,(e[0]+d[0])*.5,0,1.76,e[0]-d[0]+.033,W-.11);
    }
    if(id==='taxi'){
      box(0,H+.094,0,.34,.179,.60,dome,0xffdf80);
      box(-.11,.71,0,L*.76,.081,W+.021,metal,0xd9a33f);
    }
  }
  const big=isBus||truck,rt=big?.455:id==='kei'?.272:.32;
  const h=isBus?.717:truck?.79:.614;
  for(const s of [-1,1]){
    const z=s*w*(big?.776:.729);
    box(l-.031,h,z,.104,big?.196:.153,w*.414,lamp,0xe9f1ef);
    box(-l+.029,h+.006,z,.10,big?.245:.186,w*.362,tail,0xc51d12);
  }
  if(detail){
    box(l-.019,h-.07,0,.098,.214,w*.82,metal,rubber);
    for(const s of [-1,1]){
      box(s*(l+.034),h-.18,0,.036,.143,.338,metal,id==='kei'?0xf6cf45:0xe1e0d8);
      for(const x of [-l*(truck?.57:.64),l*(truck?.688:.615)]){
        // 二重の同心円でタイヤとホイールを一体成形。
        const z0=s*(w-.23),z=s*(w+.022);
        const point=(i,r,d)=>[x+r*Math.cos(i*.62831853),rt+r*Math.sin(i*.62831853),d];
        for(let i=0;i<10;i++){
          const a=point(i,rt,z),b=point(i+1,rt,z),c=point(i,rt*.57,z),d=point(i+1,rt*.57,z);
          face(a,b,point(i+1,rt,z0),point(i,rt,z0),[a[0]-x,a[1]-rt,0],metal,rubber);
          face(a,b,d,c,[0,0,s],metal,rubber);
          face(c,d,[x,rt,z],[x,rt,z],[0,0,s],metal,rim);
        }
      }
    }
  }
  const g=new InstancedBufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new Float32BufferAttribute(normal,3));
  g.setAttribute('aPart',new Float32BufferAttribute(material,4));
  g.setIndex(index);
  return g;
}
