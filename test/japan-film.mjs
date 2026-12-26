// 全国版の試乗映像。ブラウザで撮影した実際の航路と機内音声を同じ時刻で切り出す。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const flights=[
  ['sumida', 'morning',65.5,75.5,'東京・押上'],
  ['sapporo','day',    66,  74.5,'札幌・大通公園'],
  ['gifu',   'day',    66,  74.5,'岐阜・金華山'],
  ['tokyo',  'dusk',   66,  74,  '東京・丸の内'],
  ['osaka',  'night',  65.5,75.5,'大阪・梅田'],
];

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const root=path.resolve(process.argv[2] || 'shots/japan-film');
  const selected=process.argv.slice(3);
  for(const name of selected)if(!flights.some(([city])=>city===name))throw Error('不明な収録地域 '+name);
  function run(task,args,env={}){
    const proc=spawnSync(process.execPath,['test/'+task+'.mjs',...args],{
      stdio:'inherit',env:{...process.env,...env},
    });
    if(proc.status!==0)throw proc.error || new Error(task+' の処理に失敗しました');
  }
  for(const [city,time,from,to] of flights){
    if(selected.length && !selected.includes(city))continue;
    const dir=path.join(root,city);
    run('movie',[dir,'city',time,'clear'],{
      MOVIE_PREVIEW:'1',MOVIE_RANGES:from+'-'+to,SHOT_CITY:city,
    });
    if(!existsSync(path.join(dir,'cabin.f32le')))run('movie-audio',[dir]);
  }
  if(!selected.length){
    run('movie-reel',[root,'--japan']);
    run('movie-encode',[path.join(root,'reel'),path.join(root,'minatobi-japan.mp4')]);
  }
}
