import { mapPicker } from './japanMap.js';
import { completed, progress } from './logbook.js';
import { photos } from './photos.js';
import readings from './readings.json' with {type:'json'};
import wardReadings from './wardReadings.json' with {type:'json'};
import sightReadings from './sightReadings.json' with {type:'json'};
import { areasByCode, current, destinations, featured, flightLink, harbor, nearby, regional } from './destinations.js';

const $ = id=>document.getElementById(id);
const clean = s=>s.normalize('NFKC').toLowerCase().replace(/ヶ/g,'ケ').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/・/g,'');
const labels = new Map(destinations.map(d=>{
  const local=d===harbor ? 'よこはま' : readings[d.cityCode]+(wardReadings[d.ward] || '');
  const names=[d.pref+d.title,d.title,d.name,d.key,d.code,d.en,d.course,local,sightReadings[d.key],
    d.pref==='東京都'?'とうきょう':'',...(d.points || []).flatMap(p=>[p[0],p[4]]),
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
    const sights=d.points?.map(p=>p[0]).join('・');
    sub.textContent=special ? d.course : d.pref+'　'+(featured.includes(d) ? d.course : sights || d.year+'年度');
    if (d.year) link.title=d.title+'　'+sights+'（建物は'+d.year+'年度）';
    if(d.source==='osm')link.title=d.title+'　'+sights+'（PLATEAU 由来の建物を OpenStreetMap から立体化）';
    const done=completed(d);
    if(done) {
      const mark=document.createElement('span');
      mark.className='stamp';
      mark.textContent=d.code?'✓':'✓ '+done+'/3';
      mark.setAttribute('aria-label',d.code?'遊覧済み':done+'便を遊覧済み');
      title.append(mark);
    }
    link.append(title,sub);
    link.onfocus=link.onmouseenter=()=>map.highlight(d);
    link.onblur=link.onmouseleave=()=>map.highlight(null);
    if (special && photos[d.key]) {
      link.classList.add('scenic');
      link.style.backgroundImage='linear-gradient(0deg,#061222ee,transparent 95%),url("'+photos[d.key]+'")';
    }
    if (!standalone && d===current) {
      link.setAttribute('aria-current','location');
      link.onclick=e=>{e.preventDefault();dialog.close();if(app.state==='done')app.home();};
    }
    return link;
  };
  const sights=$('sights'), unseen=$('unseen');
  const map=mapPicker(results,d=>button(d,false));
  function results() {
    unseen.hidden=progress()===0;
    const fresh=unseen.getAttribute('aria-pressed')==='true';
    const guided=sights.getAttribute('aria-pressed')==='true';
    const words=clean(field.value).trim().replace(/^jp-(?=\d{5}$)/,'').split(/\s+/).filter(Boolean);
    const matches=destinations.filter(d=>(!fresh || completed(d)<(d===harbor?3:1)) && (!guided || featured.includes(d)) && (!pref.value || pref.value===d.pref) && words.every(q=>labels.get(d).includes(q)));
    const filtered=map.set(matches);
    const all=!words.length && !pref.value && !guided && !fresh && !map.depth;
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
    if (all && !map.enabled) {
      const picks=['tokyo','yokohama','osaka','sapporo','kyoto','fukuoka'];
      group('おすすめの街',picks.map(k=>featured.find(d=>d.key===k)),true);
    }
    const areas=filtered.filter(d=>d!==harbor || !all || map.enabled);
    if(!all) areas.sort((a,b)=>Number(featured.includes(b))-Number(featured.includes(a)));
    if (areas.length) group(map.enabled ? '行き先　'+areas.length+'件' : all?'全国の周遊便　'+areas.length+'地域':'検索結果',areas,false);
    if (!filtered.length) {
      const p=document.createElement('p');
      p.textContent=fresh ? 'この条件で未遊覧の便はありません。条件を変えてお試しください。' : '該当する街がありません。地名の一部や都道府県でお試しください。';
      fragment.append(p);
    }
    list.replaceChildren(fragment);
    list.scrollTop=0;
  }
  field.oninput=pref.onchange=()=>{map.reset();results();};
  for(const filter of [sights,unseen])filter.onclick=()=>{
    map.reset();
    filter.setAttribute('aria-pressed',String(filter.getAttribute('aria-pressed')!=='true'));
    results();
  };
  $('resetCity').onclick=()=>{
    map.reset();
    field.value=pref.value='';
    sights.setAttribute('aria-pressed','false');
    unseen.setAttribute('aria-pressed','false');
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
    map.toggle(params.get('map')==='1');
    return;
  }
  const openAtlas=()=>{
    stopSample();
    results();
    dialog.showModal();
  };
  $('nextCity').onclick=$('changeCity').onclick=openAtlas;
  $('choose').setAttribute('aria-haspopup','dialog');
  $('choose').onclick=e=>{
    if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
    e.preventDefault();
    openAtlas();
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
  if(current.source==='osm'){
    const credit=document.createElement('a');
    credit.textContent='© OpenStreetMap contributors';
    credit.href='https://www.openstreetmap.org/copyright';
    credit.target='_blank';
    credit.rel='noopener';
    $('cred').prepend(credit,'　');
    import('./assets/konan.geojson').then(({default:data})=>{
      const link=document.createElement('a');
      link.textContent='建物データ';
      link.download='konan.geojson';
      link.title='香南市 夜須町の建物（GeoJSON / ODbL 1.0）';
      link.href=URL.createObjectURL(new Blob([data],{type:'application/geo+json'}));
      credit.after('・',link);
    }).catch(()=>{ /* 読み込み失敗は地図の準備処理で表示する。 */ });
  }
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
