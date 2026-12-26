import { photos } from './photos.js';
import readings from './readings.json' with {type:'json'};
import wardReadings from './wardReadings.json' with {type:'json'};
import sightReadings from './sightReadings.json' with {type:'json'};
import { areasByCode, current, destinations, featured, flightLink, harbor, nearby, regional } from './destinations.js';
import { M_PER_LAT, M_PER_LON, tileX, tileY } from './geo.js';

const $ = id=>document.getElementById(id);
const clean = s=>s.normalize('NFKC').toLowerCase().replace(/ヶ/g,'ケ').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/・/g,'');
const labels = new Map(destinations.map(d=>{
  const local=d===harbor ? 'よこはま' : readings[d.cityCode]+(wardReadings[d.ward] || '');
  const names=[d.pref+d.title,d.title,d.name,d.key,d.code,d.en,d.course,local,sightReadings[d.key],
    d.pref==='東京都'?'とうきょう':'',...(d.points || []).map(p=>p[0]),
    d===harbor?'赤レンガ 山下公園 ベイブリッジ 横浜港':''];
  return [d, clean(names.join(' '))];
}));

export function atlas(app, stopSample) {
  const standalone=!app;
  const dialog=$('atlas'), field=$('searchCity'), pref=$('pref'), list=$('results');
  const municipalCount=new Set([...areasByCode.values()].map(d=>d.cityCode)).size;
  const prefectures=new Map([...areasByCode.values()].map(d=>[d.code.slice(0,2),d.pref]));
  for (const name of prefectures.values()) pref.add(new Option(name,name));
  const button = (d, special) => {
    const link = document.createElement('a');
    link.href = flightLink(d,app?.choice);
    link.className='destination';
    const title=document.createElement('b'), sub=document.createElement('small');
    title.textContent=special ? d.name : d.title;
    sub.textContent=special ? d.course : d.pref+'　'+(featured.includes(d) ? d.course : d.year+'年度');
    link.append(title,sub);
    if (special && photos[d.key]) {
      link.classList.add('scenic');
      link.style.backgroundImage='linear-gradient(0deg,#061222ee,transparent 95%),url("'+photos[d.key]+'")';
    }
    if (!standalone && d===current) {
      link.setAttribute('aria-current','location');
      link.onclick=e=>{e.preventDefault();dialog.close();};
    }
    return link;
  };
  const sights=$('sights');
  function results() {
    const guided=sights.getAttribute('aria-pressed')==='true';
    const words=clean(field.value).trim().replace(/^jp-(?=\d{5}$)/,'').split(/\s+/).filter(Boolean);
    const filtered=destinations.filter(d=>(!guided || featured.includes(d)) && (!pref.value || pref.value===d.pref) && words.every(q=>labels.get(d).includes(q)));
    const all=!words.length && !pref.value && !guided;
    $('resetCity').hidden=all;
    $('count').textContent=all ? prefectures.size+'都道府県　'+municipalCount+'市区町村' : filtered.length+'件の遊覧エリア';
    const fragment=document.createDocumentFragment();
    function group(title,items,special) {
      const h=document.createElement('h3'), grid=document.createElement('div');
      h.textContent=title;
      grid.className='destinations';
      grid.append(...items.map(d=>button(d,special)));
      fragment.append(h,grid);
    }
    if (all) {
      const picks=['tokyo','yokohama','osaka','sapporo','kyoto','fukuoka'];
      group('おすすめの街',picks.map(k=>featured.find(d=>d.key===k)),true);
    }
    const areas=filtered.filter(d=>d!==harbor || !all);
    if(!all) areas.sort((a,b)=>Number(featured.includes(b))-Number(featured.includes(a)));
    if (areas.length) group(all?'全国の周遊便　'+areas.length+'地域':'検索結果',areas,false);
    if (!filtered.length) {
      const p=document.createElement('p');
      p.textContent='該当する街がありません。地名の一部や都道府県でお試しください。';
      fragment.append(p);
    }
    list.replaceChildren(fragment);
    list.scrollTop=0;
  }
  field.oninput=pref.onchange=results;
  sights.onclick=()=>{
    sights.setAttribute('aria-pressed',String(sights.getAttribute('aria-pressed')!=='true'));
    results();
  };
  $('resetCity').onclick=()=>{
    field.value=pref.value='';
    sights.setAttribute('aria-pressed','false');
    results();
    field.focus();
  };
  if (standalone) {
    const params=new URLSearchParams(location.search);
    const area=params.get('pref');
    if(area) pref.value=prefectures.get(area.padStart(2,'0')) || area;
    if(!pref.value) pref.value='';
    if(params.get('guided')==='1')sights.setAttribute('aria-pressed','true');
    $('atlasTitle').textContent='全国のヘリ遊覧';
    dialog.open=true;
    $('dismiss').hidden=true;
    results();
    return;
  }
  $('choose').onclick=$('changeCity').onclick=()=>{
    stopSample();
    results();
    dialog.showModal();
  };
  $('dismiss').onclick=()=>dialog.close();
  dialog.onclick=e=>{ if(e.target===dialog) {
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
  }};
  if (!regional) {
    document.title='港灯｜横浜ヘリ遊覧';
    document.querySelector('h1').textContent='横浜ヘリ遊覧';
    document.querySelector('.intro .overline').lastChild.textContent='YOKOHAMA HELICOPTER TOUR';
    document.querySelector('.location').lastChild.textContent='臨港パーク発着';
    return;
  }
  const title = current.name+'ヘリ遊覧';
  document.title='港灯｜'+title+'・'+current.course;
  document.querySelector('h1').textContent=title;
  document.querySelector('.intro .overline').lastChild.textContent=current.en+' HELICOPTER TOUR';
  document.querySelector('.location').lastChild.textContent=current.title.replace(/（テスト）/,'')+'周遊';
  $('view').setAttribute('aria-label','機内からの'+current.title+'の景色。ドラッグで見回し、ホイールで拡大できます。');
  $('load').textContent=current.title+'を準備中';
  document.body.classList.add('regional');
  if(current.name.length>3)document.body.classList.add('long-name');
  for(const d of nearby(current)){
    const b=document.createElement('button');
    b.className='plan onward';
    const name=document.createElement('b'), sub=document.createElement('small'), arrow=document.createElement('em');
    name.textContent=d.course;
    sub.textContent=d.pref+'・'+d.title;
    arrow.textContent='選ぶ ›';
    b.append(name,arrow,sub);
    b.onclick=()=>location.assign(flightLink(d,app.choice));
    $('plans').append(b);
  }
}

// 航路と同じ局所座標に国土地理院のシームレス空中写真を配置する。
export function imagery(left,top,w,h,z) {
  const {lon,lat}=current;
  const d=360*M_PER_LON/2**z, dy=d*M_PER_LAT/(111320*1.0016);
  const tx=tileX(lon,z), ty=tileY(lat,z);
  let images='';
  for(let x=Math.floor(tx+left/d);x<=Math.floor(tx+(left+w)/d);x++){
    for(let y=Math.floor(ty+top/dy);y<=Math.floor(ty+(top+h)/dy);y++){
      images+='<image href="https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/'+z+'/'+x+'/'+y+'.jpg" x="'+((x-tx)*d)+'" y="'+((y-ty)*dy)+'" width="'+(d+1)+'" height="'+(dy+1)+'" preserveAspectRatio="none"/>';
    }
  }
  return images;
}

export function chartFor(p) {
  const w=current.radius*4.25, h=w*.62, unit=w/410;
  const pad=p.route[0];
  const labels=[[pad.x,pad.z,'発着場',0,pad.z<0?-12:20]];
  const targets=p.targets.length ? p.targets : [{label:current.title,x:0,z:0}];
  const order=targets.slice().sort((a,b)=>a.z-b.z);
  for(const {x,z,label} of order) {
    const above=labels.length===1;
    const close=Math.abs(pad.x-x)<80*unit && Math.abs(pad.z-z)<38*unit;
    labels.push([x,z,label,0,close?(z>pad.z?20:-12):above?-12:20]);
  }
  const background='<rect x="'+(-w/2)+'" y="'+(-h/2)+'" width="'+w+'" height="'+h+'" fill="#112738"/>'+
    '<g opacity=".55">'+imagery(-w/2,-h/2,w,h,14)+'</g>';
  return {bounds:[-w/2,-h/2,w],labels,background};
}
