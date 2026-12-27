import areas from './areas.json' with {type:'json'};
import highlights from './highlights.json' with {type:'json'};
import places from './places.json' with {type:'json'};

// 都市を切り替える時はページごと移動して ECEF 基準点と GPU キャッシュを作り直す。
export const harbor = { key:'yokohama', name:'横浜', title:'横浜港', en:'YOKOHAMA',
  pref:'神奈川県', city:'横浜市', course:'みなとみらいほか', lon:139.636, lat:35.456, sea:36.3 };
export const areasByCode = new Map();
for (const [code,a] of Object.entries(areas).sort(([a],[b])=>a.localeCompare(b))) {
  const feature = highlights[code];
  const [key, name, en, course, , , first, second, ...neighbors] = feature || [];
  const title = a.city + a.ward;
  areasByCode.set(code, { ...a, code, title, key:key || code,
    name:name || (a.city.replace(/（テスト）/,'').replace(/[市町村]$/,'') || a.city),
    en:en || 'JAPAN', course:course || (a.ward || a.city.replace(/（テスト）/,''))+'上空',
    points:feature ? [first,second] : places[code] || [], neighbors });
}
export const destinations = [harbor,...areasByCode.values()];
export const featured = [harbor,...Object.keys(highlights).map(k=>areasByCode.get(k))];
export const findCity = id => areasByCode.get(id) || destinations.find(d=>d.key===id) || harbor;
export const current = findCity(new URLSearchParams(globalThis.location?.search).get('city'));
export const regional = current !== harbor;

export function nearby(d) {
  // 名所を巡る便が複数ある街では、それぞれの発着地を切り替える。
  const distance = x => Math.hypot((x.lon-d.lon)*Math.cos(d.lat*Math.PI/180),x.lat-d.lat);
  const closest = (a,b)=>distance(a)-distance(b);
  const same = featured.filter(x=>x!==d && x.name===d.name && x.pref===d.pref).sort(closest);
  return [...same,...destinations.filter(x=>x!==d && !same.includes(x)).sort(closest)].slice(0,2);
}

export function flightLink(d, choice={}) {
  const u = new URL(location.href);
  u.searchParams.set('city',d.key);
  for(const param of ['plan','pref','guided','map','view','zoom','street']) u.searchParams.delete(param);
  for (const k of ['weather','time']) if (choice[k]) u.searchParams.set(k,choice[k]);
  return u.href;
}
