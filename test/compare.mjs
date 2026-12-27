// 同じ画角・時刻・画質の実機レンダーだけを同サイズで重ねた、オフライン比較用のHTML。
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import assert from 'node:assert/strict';
import {imageSize} from '../src/imageSize.js';

const args=process.argv.slice(2);
const web=args.includes('--web');
const [before,after,out,selection='sumida-day-low/124',...other]=args.filter(arg=>arg!=='--web');
const scenes=[selection,...other].map(key=>{
  assert.match(key,/^[a-z0-9]+-(day|morning|dusk|night)-(low|medium|high)\/\d+(?:\.\d+)?$/);
  const [dir,t]=key.split('/');
  const [city,time]=dir.split('-');
  const name={sumida:'東京・墨田',tokyo:'東京・丸の内',13111:'東京・大田',34203:'広島・竹原',osaka:'大阪・梅田',sapporo:'札幌',yokohama:'横浜・みなとみらい'}[city]||city;
  const pair=(paths,scale)=>{
    const source=paths.map(p=>readFileSync(p));
    assert.deepEqual(imageSize(source[0]),imageSize(source[1]));
    return source.map((buf,i)=>{
      if(!web)return 'data:image/jpeg;base64,'+buf.toString('base64');
      const name=['comparison',dir,t.replace('.','_'),scale,i?'after':'before'].join('-')+'.jpg';
      writeFileSync(join(dirname(out),name),buf);
      return './'+name+'?v='+buf.length;
    });
  };
  const images=pair([before,after].map(folder=>join(folder,key+'.jpg')),'full');
  const close=[before,after].map(folder=>join(folder,'zoom',key+'.jpg'));
  const detail=close.every(p=>existsSync(p))?pair(close,'close'):null;
  const label=city==='sumida' ? (t==='124'?'墨田・住宅街':'スカイツリー') : city==='yokohama'?'横浜港':'';
  return {key,name,city,images,detail,period:time,label,time:{day:'昼',night:'夜',morning:'朝',dusk:'夕暮れ'}[time],t};
});
writeFileSync(out,`<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>港灯　街並みの比較</title>
<style>
*{box-sizing:border-box}html{background:#0d1720;color:#f7f5ef;font:15px/1.7 system-ui,sans-serif;color-scheme:dark}
body{margin:0 auto;padding:clamp(12px,2.3vw,34px);max-width:1640px}
header,nav,footer{display:flex;gap:10px 20px;align-items:center;flex-wrap:wrap}
header,footer{justify-content:space-between}h1{display:inline;margin:0;font:500 clamp(21px,3vw,34px)/1.3 serif;letter-spacing:.09em}
header span,footer{font-size:13px;color:#bbcad2}i{font:normal .53em system-ui;letter-spacing:.13em;color:#edcf97;vertical-align:middle}
nav{margin:18px 0 12px;gap:6px}button{background:#1b2c39;color:#eef0f2;font:inherit;padding:.45em 1em;border:0;border-radius:2.5em;cursor:pointer}
button[aria-pressed=true]{background:#f8ddad;color:#173143}button:hover{box-shadow:0 0 0 1px #fff inset}
figure{position:relative;margin:0;isolation:isolate;overflow:hidden;background:#15293d;--cut:48%}
figure[aria-busy=true] img{visibility:hidden}figure[aria-busy=true]:before{content:'写真を読み込んでいます';position:absolute;inset:0;display:grid;place-items:center;font-size:13px}
figure[aria-busy=true] #line,figure[aria-busy=true] label{visibility:hidden}
#problem{color:#ffdc9f}
img{display:block;width:100%;height:auto}#new,label,#line,input{position:absolute}#new{inset:0;clip-path:inset(0 0 0 var(--cut))}
label{padding:.18em .72em;top:3%;left:1.8%;font-size:clamp(11px,1vw,15px);background:#081420c9;border-radius:3px}
#right{right:1.8%;left:auto;color:#ffdfac}
#line{width:2px;top:0;bottom:0;left:var(--cut);background:white;box-shadow:0 0 6px #07172b80;pointer-events:none}
#line:after{content:'‹　›';white-space:nowrap;background:#112738df;position:absolute;left:50%;top:50%;display:grid;place-items:center;width:46px;height:46px;border-radius:50%;border:1px solid #fff;transform:translate(-50%,-50%);font-size:19px}
input{inset:0;width:100%;height:100%;margin:0;cursor:ew-resize;opacity:0;touch-action:pan-y pinch-zoom}figure:focus-within{outline:2px solid #ffe0a8}
footer{margin:14px 0;gap:8px}footer button{font-size:13px}small{color:#a6b8c5}
footer a{color:#ffdfa9;text-underline-offset:.3em;font-size:14px}
#place{color:#e3eaf0}#zoom{margin-left:auto;border:1px solid #4e626f}
@media(min-width:1120px){nav:has(button:nth-child(8)) button{font-size:clamp(13px,1vw,15px);padding-inline:.82em;flex:1 0 auto}}
@media(min-width:621px) and (max-width:1119px){nav:has(button:nth-child(8)){display:grid;grid-template-columns:repeat(4,minmax(0,1fr));font-size:13px}}
@media(max-width:810px){#place{width:100%}#zoom{margin:0}footer a{margin-left:auto}}
@media(max-width:780px){nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:10px}button{font-size:13px;padding:.5em .62em}nav button{min-height:38px;padding-inline:5px}footer{margin-top:9px}#line:after{width:32px;height:32px;font-size:14px}header{gap:4px}}
@media(max-width:530px){nav{grid-template-columns:repeat(2,minmax(0,1fr))}footer a{margin:6px 0}footer div{display:flex;gap:3px}}
@media(max-width:345px){footer button{padding-inline:.59em}footer a{font-size:13px}}
</style></head><body>
<header><h1>港灯　<i>街並みの比較</i></h1><span>境目を左右にドラッグすると、同じ視点で比較できます。</span></header>
<nav aria-label="街を選ぶ"></nav>
<figure><img id="old" alt="修正前" width="1440" height="810"><img id="new" alt="修正後" width="1440" height="810">
<label id="left" for="slider">修正前</label><label id="right" for="slider">修正後</label>
<div id="line"></div><input type="range" id="slider" aria-label="修正前の表示割合" min="0" max="100" value="48"></figure>
<div id="problem" role="status" hidden>写真を読み込めませんでした。<button id="retry">もう一度読み込む</button></div>
<footer><div id="place"></div><button id="zoom" hidden aria-pressed="false">建物を拡大</button>
<div><button data-at="100">修正前</button> <button data-at="50">左右で比較</button> <button data-at="0">修正後</button></div>
<a id="inspect" hidden>同じ位置から3Dで見る ↗</a>
<a id="street" hidden>街角を見る ↗</a>
<a id="boarding" hidden>この街を飛ぶ ↗</a></footer>
<small>同じ時刻・視点・画質で撮影した3D画面です。拡大時も機内カメラで撮り直しています。街並みはPLATEAUと国土地理院のデータを加工し、外壁や屋上設備、交通、看板、植栽に創作を加えています。</small>
<script>
const scenes=${JSON.stringify(scenes).replaceAll('<','\\u003c')};
const el=id=>document.getElementById(id);
const range=el('slider'), params=new URLSearchParams(location.search);
let active=0,zoomed=params.get('zoom')==='1',sequence=0;
function remember(){
 if(!/^https?:$/.test(location.protocol))return;
 const s=scenes[active],url=new URL(location.href);
 url.searchParams.set('city',s.city);
 url.searchParams.set('at',s.t);
 if(zoomed)url.searchParams.set('zoom','1');else url.searchParams.delete('zoom');
 if(range.value!=='48')url.searchParams.set('split',range.value);else url.searchParams.delete('split');
 history.replaceState(null,'',url);
}
function set(value){
 range.value=value;document.querySelector('figure').style.setProperty('--cut',value+'%');
 range.setAttribute('aria-valuetext','修正前 '+value+'%、修正後 '+(100-value)+'%');
 el('left').hidden=value<15;el('right').hidden=value>85;el('line').hidden=value==0||value==100;
}
function show(index){
 const s=scenes[index];
 active=index;
 if(!s.detail)zoomed=false;
 const shots=zoomed?s.detail:s.images;
 const request=++sequence,frame=document.querySelector('figure');
 el('problem').hidden=true;
 frame.hidden=false;
 frame.setAttribute('aria-busy','true');
 const images=[el('old'),el('new')];
 images.forEach((img,i)=>{img.src=shots[i]});
 Promise.all(images.map(img=>img.decode())).then(()=>{
   if(request===sequence)frame.setAttribute('aria-busy','false');
 }).catch(()=>{
   if(request===sequence){frame.hidden=true;el('problem').hidden=false;}
 });
 el('place').textContent=s.name+'　'+s.time+'　飛行 '+s.t+' 秒';
 el('zoom').hidden=!s.detail;
 el('zoom').textContent=zoomed?'全景に戻す':'建物を拡大';
 el('zoom').setAttribute('aria-pressed',String(zoomed));
 if(/^https?:$/.test(location.protocol)){
  el('inspect').hidden=el('boarding').hidden=el('street').hidden=false;
  const route={city:s.city,plan:'city',time:s.period,weather:'clear'};
  el('boarding').href='./?'+new URLSearchParams(route);
  el('inspect').href='./?'+new URLSearchParams({...route,view:s.t,zoom:zoomed?'30':'0'});
  el('street').href='./?'+new URLSearchParams({...route,street:1,view:s.t,zoom:25});
 }
 document.querySelectorAll('nav button').forEach((x,i)=>x.setAttribute('aria-pressed',String(i===index)));
}
scenes.forEach((s,i)=>{
 const b=document.createElement('button');b.textContent=(s.label||s.name)+'　'+s.time;
 if(scenes.some((other,j)=>i!==j&&other.name===s.name&&s.time===other.time&&s.label===other.label))b.textContent+=' '+s.t+'秒';
 b.onclick=()=>{show(i);remember()};document.querySelector('nav').appendChild(b);
});
range.oninput=()=>set(range.value);
range.onchange=remember;
el('zoom').onclick=()=>{zoomed=!zoomed;show(active);remember()};
el('retry').onclick=()=>show(active);
document.querySelectorAll('button[data-at]').forEach(b=>b.onclick=()=>{set(+b.dataset.at);remember()});
const target=scenes.findIndex(s=>s.city===params.get('city')&&s.t===params.get('at'));
show(target<0?Math.max(0,scenes.findIndex(s=>s.city===params.get('city'))):target);
const cut=Number(params.get('split')??48);
set(Number.isInteger(cut)&&cut>=0&&cut<=100?cut:48);
</script></body></html>`);
