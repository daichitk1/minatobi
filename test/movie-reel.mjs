// 3 便と夜の雨を含む 60 秒版。切り替えの前後で台詞を途中で切らず、環境音だけを短くクロスフェード。
import fs from 'node:fs';
import path from 'node:path';
import { guideFor } from '../src/guide.js';
import { PLANS } from '../src/flight.js';
import { flights } from './japan-film.mjs';

const root=path.resolve(process.argv[2] || 'shots/movie');
const output=path.join(root,'reel');
const frames=path.join(output,'frames');
const onlyAudio=process.argv.includes('--audio-only');
const japan=process.argv.includes('--japan');
const rate=48000, fps=japan?24:30, samples=rate/fps, seconds=japan?45:60;
const compact=japan && process.env.MOVIE_FULL_HD!=='1';
const width=compact?1280:1920, height=compact?720:1080;
const timeline=japan ? flights.map(([dir,,from,to])=>[dir,from,to]) : [
  ['.',0,6.8], ['.',11.2,18.4],
  ['bridge',73.5,79], ['bridge',99.8,105.3],
  ['park',132,139.5],
  ['.',90.6,96.6], ['rain',96.6,100.8], ['.',132.7,150],
];
const expected={'.':['city','dusk','clear'],bridge:['bridge','day','clear'],
  park:['park','morning','clear'],rain:['city','night','rain']};
const meta=key=>JSON.parse(fs.readFileSync(path.join(root,key,'render.json')));
const pcm=new Float32Array(seconds*rate*2);
const name=i=>String(i).padStart(5,'0')+'.png';
const scenes=[];
fs.mkdirSync(frames,{recursive:true});
let cursor=0;
for(const [dir,from,to] of timeline){
  const film=meta(dir);
  const {plan,time,weather,route,city}=film;
  const nextFlight=japan && flights.find(([key])=>key===dir);
  const [p,t,w]=japan ? ['city',nextFlight[1],'clear'] : expected[dir];
  if (city!==(japan?dir:undefined) || plan!==p || time!==t || weather!==w ||
      (japan && (film.zoom??0)!==(nextFlight[5]??0)) ||
      film.fps!==fps || film.width!==width || film.height!==height)
    throw new Error('収録設定が合いません '+dir);
  const a=Math.round(from*fps), b=Math.round(to*fps), start=cursor/fps;
  for(const c of guideFor(route || PLANS[plan],time,weather)){
    if ((from>c.start && from<c.end)||(to>c.start && to<c.end)) throw new Error('台詞の途中です '+c.key);
  }
  scenes.push({start,from,to,plan,time,weather,...(japan?{route,city,label:nextFlight[4],zoom:film.zoom??0}:{})});
  const first=a*samples, last=b*samples, next=cursor*samples;
  const file=fs.openSync(path.join(root,dir,'cabin.f32le'),'r');
  const cross=cursor?Math.round(rate*.065):0;
  const bytes=Buffer.alloc((last-first+cross)*8);
  const actual=fs.readSync(file,bytes,0,bytes.length,(first-cross)*8);
  fs.closeSync(file);
  if (actual!==bytes.length) throw new Error('音声の欠落 '+dir);
  const segment=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  for (let i=0;i<segment.length;i++){
    const j=(next-cross)*2+i;
    const phase=Math.min(1,i/(2*cross || 1))*Math.PI/2;
    pcm[j]=cross && i<2*cross ? pcm[j]*Math.cos(phase)+segment[i]*Math.sin(phase) : segment[i];
  }
  for(let i=a;i<b;i++,cursor++){
    if (onlyAudio) continue;
    const source=path.join(root,dir,'frames',name(i));
    const target=path.join(frames,name(cursor));
    if(!fs.existsSync(source))throw new Error('未収録のフレーム '+source);
    if(!fs.existsSync(target))fs.linkSync(source,target);
    else if(fs.statSync(target).ino!==fs.statSync(source).ino)throw new Error('別の素材が存在します '+target);
  }
}
if(cursor!==seconds*fps)throw new Error('ダイジェストの尺が不正です');
const metaOut={width,height,fps,seconds,scenes,japan};
fs.writeFileSync(path.join(output,'render.json'),JSON.stringify(metaOut,null,2));
fs.writeFileSync(path.join(output,'cabin.f32le'),Buffer.from(pcm.buffer));
console.log(onlyAudio?'音声の下見':'ダイジェスト',output,cursor,'frames');
