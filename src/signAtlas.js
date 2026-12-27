import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

// 実在の広告や店名とは無関係な通りの演出。横看板・袖看板・大型広告を
// 一枚に集め、射角の浅い機窓からも文字の縁が荒れないようにする。
export const tenants=[
  ['みなと薬局','くすり','#167064','#fffdf4'],
  ['御食事処　ひより','御食事処','#9e3028','#fff4da'],
  ['喫茶　あかり','珈琲','#56362d','#ffdca7'],
  ['そば処　千鳥','手打そば','#273847','#fef5d5'],
  ['パン工房　つむぎ','パン工房','#f5e4c6','#943d2f'],
  ['青空クリーニング','クリーニング','#1564a4','#ffffff'],
  ['海風書房','書店','#266667','#ffffde'],
  ['すし　潮路','寿し','#f7f0df','#a52923'],
  ['中華料理　香彩堂','中華料理','#b1322d','#ffefb3'],
  ['緑葉マート','食品館','#17614b','#fbf7d8'],
  ['花の店　こもれび','生花','#e9e7df','#533a61'],
  ['居酒屋　灯台','居酒屋','#352832','#f5e5c7'],
  ['みどり歯科','歯科','#f3f6f7','#1c7b9e'],
  ['ひかり不動産','不動産','#1f4f86','#f6f4d6'],
  ['あおば内科','内科','#136e88','#ffffff'],
  ['青葉ゼミナール','個別指導','#1a397e','#ffffff'],
  ['東都ビジネス','貸会議室','#484b51','#eeeae8'],
  ['まちの保険相談','保険相談','#d86f2c','#fff8ed'],
  ['月島メガネ','メガネ','#b13439','#fffaea'],
  ['こばと銀行','こばと銀行','#eeeade','#a6293a'],
  ['HOTEL  SORA','ホテル空','#23344e','#ffe5af'],
  ['ステイ　青葉通り','ホテル','#fcf5e3','#324153'],
  ['ホテル　こはく','ホテル琥珀','#3d5258','#f5e9ce'],
  ['SEASIDE  INN','ホテル','#725a49','#fff4cc'],
];
const white='#f5f7f9';
const font='"Noto Sans CJK JP","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif';

export function signAtlas(shared){
  const n=2048,canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d');
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const text=(str,x,y,size,max,c,bold=760)=>{
    ctx.fillStyle=c;ctx.font=`${bold} ${size}px ${font}`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(str,x,y,max);
  };
  const labels=new Map();
  function panel(key,x,y,w,h,background,render){
    ctx.save();
    ctx.translate(x,y);
    rect(-3,-3,w+6,h+6,background);
    render(w,h);
    ctx.restore();
    labels.set(key,[(x+.5)/n,(y+.5)/n,(w-1)/n,(h-1)/n]);
  }
  for(const [i,[line,name,bg,fg]] of tenants.entries()){
    panel('shop'+i,5+i%4*512,5+Math.floor(i/4)*119,502,108,bg,(w,h)=>{
      if(i%3!==1){
        rect(6,6,w-12,2,fg);rect(6,h-8,w-12,2,fg);
      }
      text(line,w/2,54,i<20?67:59,w-30,fg);
    });
    panel('blade'+i,5+(i%20)*102,722+Math.floor(i/20)*410,92,399,bg,(w,h)=>{
      const s=Array.from(name);
      const step=Math.min(87,358/s.length);
      rect(4,5,w-8,4,fg);rect(4,h-10,w-8,4,fg);
      for(const [k,char] of s.entries()){
        const y=h*.5+step*(k-(s.length-1)/2);
        if(char==='ー')rect(w*.5-3,y-.4*step,6,step*.8,fg);
        else text(char,w*.5,y,step*.93,76,fg);
      }
    });
  }

  // 矢印や補助標識は日本語フォントがない環境でも形が残るように作図。
  function arrow(x,y,angle,len){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    rect(-6,-len,12,len+5,white);
    ctx.fillStyle=white;ctx.beginPath();
    ctx.moveTo(0,-len-19);ctx.lineTo(22,-len+13);
    ctx.lineTo(-22,-len+13);ctx.closePath();ctx.fill();
    ctx.restore();
  }
  const names=[['市街地','Central','駅前','公園'],['駅前','Sta.','市街地','駐車場'],['中央通り','Chuo-dori','公園','駅前']];
  for(const [i,[jp,en,left,right]] of names.entries()){
    panel('route'+i,418+i*543,1132,532,276,'#0b439a',(w,h)=>{
      ctx.strokeStyle=white;ctx.lineWidth=5;ctx.strokeRect(7,7,w-14,h-14);
      text(jp,265,41,49,302,white);
      text(en,265,84,25,300,white,500);
      arrow(266,245,0,119);
      arrow(266,191,-Math.PI*.5,89);arrow(266,191,Math.PI*.5,89);
      text(left,91,158,35,135,white);text(right,w-93,158,35,135,white);
      text('100 m',w-82,234,24,136,white,500);
    });
  }
  panel('parking',419,1420,124,123,'#124e91',(w,h)=>{
    ctx.strokeStyle=white;ctx.lineWidth=4;ctx.strokeRect(5,5,w-10,h-10);
    text('P',w/2,63,99,100,white);
  });
  panel('slow',560,1420,204,120,'#facd48',(w,h)=>{
    ctx.strokeStyle='#20252a';ctx.lineWidth=6;ctx.strokeRect(7,7,w-14,h-14);
    text('徐行',w/2,61,83,174,'#20252a');
  });
  for(let i=0;i<6;i++){
    const [title,foot]=[
      ['青空トラベル','旅に出よう。'],['街の住まい','ひかり不動産'],['毎日を、軽やかに。','みなとスポーツ'],
      ['森のしずく','天然水'],['東都通信','つながる暮らし'],['月の珈琲','COFFEE ROASTERS'],
    ][i];
    const [bg,fg]=[['#086096',white],['#e3ede5','#1b6954'],['#b9392c','#fff2df'],['#297574',white],['#235896',white],['#36272b','#f5e7c8']][i];
    panel('ad'+i,5+i%3*680,1550+Math.floor(i/3)*246,670,234,bg,(w,h)=>{
      ctx.globalAlpha=.18;
      ctx.fillStyle=fg;ctx.beginPath();ctx.arc(21,218,212,0,Math.PI*2);ctx.fill();
      ctx.globalAlpha=1;
      text(title,w*.5,90,86,605,fg);
      text(foot,w*.5,182,39,562,fg,540);
    });
  }
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  texture.flipY=false;texture.minFilter=LinearMipmapLinearFilter;
  texture.anisotropy=shared.anisotropy;
  return {texture,labels};
}
