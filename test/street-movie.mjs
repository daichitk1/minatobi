// 交差点は同じ画角のまま実時間で進める。静止画の移動・フレーム補間は用いない。
// npm run movie:street -- shots/sumida.mp4 sumida day clear 1/90/26/12 2/95/34/10
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { launch, real } from './browser.mjs';
import { findCity } from '../src/destinations.js';
import { TIMES, WEATHER } from '../src/flight.js';

const [file='shots/street.mp4',key='sumida',time='day',weather='clear',...takes]=process.argv.slice(2);
const city=findCity(key);
assert.ok(real&&(key===city.key||key===city.code)&&Object.hasOwn(TIMES,time)&&Object.hasOwn(WEATHER,weather));
assert.ok(file.endsWith('.mp4')&&!existsSync(file),'未使用の出力名を指定してください');
mkdirSync(path.dirname(file),{recursive:true});
const fps=30, width=1920, height=1080, quality=process.env.STREET_QUALITY||'medium';
const shots=(takes.length?takes:['1/90/27/12']).map(token=>{
  const [street,t,zoom,seconds]=token.split('/').map(Number);
  assert.ok(Number.isInteger(street)&&street>=1&&street<=6&&t>=40&&zoom>=-12&&zoom<=40&&seconds>0);
  return {street,t,zoom,frames:Math.round(seconds*fps)};
});
const place=city.title.startsWith(city.name)?city.title:city.name+'　'+city.title;
const caption=place+'　'+TIMES[time].name+(weather==='clear'?'':'・'+WEATHER[weather].name);
const { browser,page,entry,logs }=await launch(width,height);
let encode;
try{
  await page.goto(entry+'?manual&shot&real&pr=1&noclouds&'+new URLSearchParams({city:key,q:quality,time,weather}));
  await page.waitForFunction(()=>window.__heli?.atmo&&window.__heli.captainReady||window.__heli?.state==='fail',null,{timeout:360000});
  await page.evaluate(async ({width,height,caption})=>{
    const a=window.__heli;
    if(a.state==='fail')throw Error(document.getElementById('failMsg').innerText);
    await document.fonts.ready;
    const film=document.createElement('canvas');
    film.width=width;film.height=height;
    const ctx=film.getContext('2d',{alpha:false});
    const tag=document.createElement('canvas');
    tag.width=width;tag.height=height;
    const pen=tag.getContext('2d');
    pen.textBaseline='middle';
    pen.fillStyle='rgba(5,12,22,.72)';
    pen.fillRect(0,height-34,width,34);
    pen.fillStyle='#e5e9f0';
    pen.textAlign='center';
    pen.font='14px "Noto Sans CJK JP", sans-serif';
    pen.fillText(document.querySelector('#cred').textContent.trim(),width/2,height-17,width-40);
    pen.font='500 25px "Noto Sans CJK JP", sans-serif';
    pen.textAlign='left';
    const n=pen.measureText(caption).width;
    pen.fillStyle='rgba(5,12,22,.68)';
    pen.beginPath();pen.roundRect(40,39,n+48,56,8);pen.fill();
    pen.fillStyle='#efc48a';pen.fillRect(57,55,3,24);
    pen.fillStyle='#fffaf2';pen.fillText(caption,72,67);
    window.recordStreet=(elapsed,dt)=>{
      a.scene.elapsed=elapsed;
      a.render(a.t,dt);
      if(a.renderer.getContext().isContextLost()||a.state==='fail')throw Error('描画が停止しました');
      ctx.drawImage(a.renderer.domElement,0,0,width,height);
      ctx.drawImage(tag,0,0);
      return film.toDataURL('image/jpeg',.977).split(',')[1];
    };
  },{width,height,caption});

  encode=spawn('ffmpeg',['-loglevel','error','-n','-f','image2pipe','-vcodec','mjpeg','-framerate',String(fps),
    '-i','pipe:0','-an','-c:v','libx264','-threads','2','-preset','medium','-crf','16',
    '-pix_fmt','yuv420p','-movflags','+faststart',file],{stdio:['pipe','ignore','inherit']});
  let fault;
  encode.on('error',e=>{fault=e;});
  encode.stdin.on('error',e=>{fault=e;});
  const closed=new Promise(done=>encode.once('close',done));
  await once(encode,'spawn');
  for(const shot of shots){
    const state=await page.evaluate(async ({t,zoom,street})=>{
      const a=window.__heli;
      a.showScene(t,zoom,street);
      if(a.t!==t)throw Error('航路の表示範囲外です');
      a.prepareOnly=true;
      try{
        let idle=0;
        for(let i=0;i<5000;i++){
          a.render(t,0);
          await new Promise(f=>setTimeout(f,27));
          const ready=a.mask&&!a.detailPending&&a.tiles.terrain.stats.visible&&
            a.tiles.sets.filter(s=>s.need).every(s=>s.t.root&&s.t.stats.visible);
          idle=ready&&!a.tiles.progress().act?idle+1:0;
          if(idle>=14)break;
          if(a.state==='fail'||i===4999)throw Error('街を読み込めませんでした');
        }
      }finally{a.prepareOnly=false;}
      if(!a.streetViews?.[street-1])throw Error('この街角はありません');
      a.render(t,1/30);
      a.scene.idle=10;
      a.render(t,1/30);
      return {camera:a.camera.position.toArray(),...a.traffic.stats};
    },shot);
    console.log(caption,shot,state);
    for(let i=0;i<shot.frames;i++){
      const data=await page.evaluate(([i,fps])=>window.recordStreet(i/fps,1/fps),[i,fps]);
      if(fault||encode.exitCode!=null)throw fault||Error('ffmpeg が終了しました');
      if(!encode.stdin.write(Buffer.from(data,'base64')))await once(encode.stdin,'drain');
      if(!(i%(fps*2)))console.log('描画',i,'/',shot.frames);
    }
  }
  encode.stdin.end();
  const code=await closed;
  assert.equal(code,0);
  assert.deepEqual(logs.filter(l=>/PAGEERR|Shader Error|GL_INVALID|VALIDATE_STATUS/.test(l)),[]);
  console.log(file,shots.reduce((n,s)=>n+s.frames,0),'frames');
}finally{
  if(encode&&encode.exitCode===null)encode.kill();
  await browser.close();
}
