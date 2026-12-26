import { areasByCode } from './destinations.js';

// 保存するのは着陸した便の識別子だけ。記録できない端末でも同じページ内は反映する。
const storageKey='minatobi.trips.v1';
const harbor=['city','park','bridge'].map(id=>'yokohama-'+id);
const codes=new Set([...areasByCode.keys(),...harbor]);
export const totalFlights=codes.size;
const entries=new Set();
export function progress(){
  try {
    const ids=JSON.parse(localStorage.getItem(storageKey) || '[]');
    if(Array.isArray(ids))for(const id of ids)if(codes.has(id))entries.add(id);
  }catch{}
  return entries.size;
}
export function completed(d){
  return d.code ? Number(entries.has(d.code)) : harbor.filter(id=>entries.has(id)).length;
}
export function record(d,plan){
  progress();
  const key=d.code || 'yokohama-'+plan;
  if(!codes.has(key) || entries.has(key))return entries.size;
  entries.add(key);
  try {localStorage.setItem(storageKey,JSON.stringify([...entries]));} catch {}
  return entries.size;
}
