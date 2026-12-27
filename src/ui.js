import { atlas } from './atlas.js';
import { MAX_ZOOM } from './config.js';
import { record, totalFlights } from './logbook.js';
import { chartFor, imagery } from './routeMap.js';
import { photos, light } from './photos.js';
import { regional,current } from './destinations.js';
import { PLANS, WEATHER, TIMES, phase } from './flight.js';
import { voiceURL } from './guide.js';
import coast from './assets/coast.png';
import morning from './assets/morning.webp';
import day from './assets/day.webp';
import dusk from './assets/harbor.webp';
import night from './assets/night.webp';

// 実データで撮影した同じ港の静止画。読み込み後はライブの 3D 画面に切り替える。
const covers = { morning,day,dusk,night };

const $ = id => document.getElementById(id);
const symbols = {
  morning:'M3 17h18M5 21h14M7 17a5 5 0 0 1 10 0M12 9V3M9 6l3-3 3 3M4 10l1.5 1.5M20 10l-1.5 1.5',
  day:'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5m0-15.6-1.5 1.5M5.7 18.3l-1.5 1.5',
  dusk:'M3 17h18M6 21h12M7 17a5 5 0 0 1 10 0M12 9V2M9 6l3 3 3-3M4 10l1.5 1.5M20 10l-1.5 1.5',
  night:'M21 14.5A9.4 9.4 0 0 1 9.5 3 9.3 9.3 0 1 0 21 14.5ZM18 3v5m-2.5-2.5h5',
  cloudy:'M7 18a4 4 0 1 1 0-8 6 6 0 0 1 11.7 1A3.55 3.55 0 0 1 18 18Z',
  rain:'M6 15a4 4 0 1 1 1-7 6 6 0 0 1 11.6 1A3.5 3.5 0 0 1 19 15M8 14l-2 5m7-5-3 7m8-7-2 5',
  quality:'M3 6h4m4 0h10M3 18h11m4 0h3M3 12h9m4 0h5M7 4h4v4H7zm5 6h4v4h-4zm2 6h4v4h-4z',
  map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15M15 6v15',
  pin:'M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0ZM9.6 10a2.4 2.4 0 1 0 4.8 0 2.4 2.4 0 1 0-4.8 0',
  down:'M6 9l6 6 6-6',chevron:'M9 6l6 6-6 6',arrow:'M3 12h17m-7-7 7 7-7 7',
  headset:'M3 14v-2a9 9 0 0 1 18 0v2M3 13h4v7H5q-2 0-2-2zM21 13h-4v7h2q2 0 2-2z',
  mic:'M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M12 17v5M9 22h6',
  micOff:'M15 9V5a3 3 0 0 0-6 0M9 10a3 3 0 0 0 4 3M5 10a7 7 0 0 0 12 5M19 10v1M12 17v5M9 22h6M3 3l18 18',
  volume:'M3 9h4l5-4v14l-5-4H3ZM15.5 8.5a5 5 0 0 1 0 7M18 5a9 9 0 0 1 0 14',
  mute:'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',
  center:'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 12h8m-4-4v8',
  play:'M7 4l13 8-13 8z',pause:'M8 5v14m8-14v14',close:'M5 5l14 14M5 19 19 5',
  replay:'M4 11a8 8 0 1 1 2 7M4 5v6h6',stop:'M6 6h12v12H6z',
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico"><path d="' + symbols[name === 'clear' ? 'day' : name] + '"/></svg>';
}
const duration = n => Math.floor(n / 60) + '分' + (n % 60 ? n % 60 + '秒' : '');
const clock = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0');
const km = p => (p.length / 1000).toFixed(1) + ' km';
const escapeXML=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function mapFor(p) {
  const chart=regional ? chartFor(p) : null;
  const [left,y,w] = chart?.bounds || { city:[-900,-1230,3120], park:[-980,-1200,4350], bridge:[-980,-1500,5440] }[p.id];
  const h=w*.62;
  const points = p.route.map(v => Math.round(v.x) + ',' + Math.round(v.z)).join(' ');
  const unit=w/410;
  const pad=[130,-800,'発着場',0,-11];
  const labels = chart?.labels || [pad,...{
    city:[[-390,120,'ランドマークタワー',4,21],[70,78,'大観覧車',15,-10],[619,383,'赤レンガ倉庫',0,19]],
    park:[[-390,120,'みなとみらい',0,-10],[619,383,'赤レンガ倉庫',-25,20],
      [1116,500,'大さん橋',19,20],[1326,1176,'山下公園',0,18]],
    bridge:[[-390,120,'みなとみらい',0,-10],[1116,500,'大さん橋',0,21],
      [1326,1176,'山下公園',0,21],[3445,141,'ベイブリッジ',-29,21]],
  }[p.id]];
  $('map').innerHTML = `<svg viewBox="${left} ${y} ${w} ${h}" role="img" aria-label="${escapeXML(p.name)}の航路図、上が北">
    ${chart?.background || '<image href="'+coast+'" x="-2200" y="-2600" width="7300" height="5200" preserveAspectRatio="none"/>'}
    <polyline points="${points}" fill="none" stroke="#060d15" stroke-width="${4*unit}"/>
    <polyline points="${points}" fill="none" stroke="#f8be71" stroke-width="${2.2*unit}"/>
    <polyline id="traveled" points="${points}" fill="none" stroke="#fff4d6" stroke-width="${2.4*unit}" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="1000"/>
    ${labels.map(([x,z,label,dx,dz]) => `<circle cx="${x}" cy="${z}" r="${unit*(label==='発着場'?5:3)}" stroke="#11202d" stroke-width="${unit}" fill="${label==='発着場'?'#ffc375':'#b1c4d9'}"/><text x="${x+dx*unit}" y="${z+dz*unit}" font-size="${unit*12}" text-anchor="middle" paint-order="stroke" stroke="#102130" stroke-width="${unit*3}" fill="#eaf1f8">${escapeXML(label)}</text>`).join('')}
    <text x="${w+left-23*unit}" y="${y+27*unit}" fill="#d9e4ed" font-size="${unit*13}" text-anchor="middle">↑ N</text>
    <g id="currentPin"><circle r="${unit*9}" fill="#ffffff48"/><circle r="${unit*5}" fill="#fff" stroke="#152234" stroke-width="${unit*1.5}"/></g>
  </svg>`;
}
export function interfaceFor(app, quality) {
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML=icon(el.dataset.icon); });
  // 市街地が読み込み中でも、選んだ時間帯の挨拶をユーザーの操作で試聴できる。
  const sample = $('sampleAudio');
  let listening = false;
  function showSample(active, text = '') {
    listening = active;
    $('listen').setAttribute('aria-pressed', String(active));
    $('listenIcon').innerHTML = icon(active ? 'stop' : 'volume');
    $('listenLabel').textContent = active ? '停止' : '機長の声を聴く';
    $('sampleText').hidden = !text;
    $('sampleText').textContent = text;
    $('load').hidden = Boolean(text);
  }
  function stopSample() {
    if (!listening && $('sampleText').hidden) return;
    sample.pause();
    showSample(false);
  }
  sample.onended = stopSample;
  $('listen').onclick = async () => {
    if (listening) return stopSample();
    if (app.state !== 'title') return;
    const greeting = app.guide[0];
    sample.src = voiceURL(greeting);
    showSample(true, greeting.text);
    try { await sample.play(); }
    catch (err) {
      if (err.name !== 'AbortError' && listening) showSample(false, '音声を再生できません');
    }
  };
  addEventListener('visibilitychange', () => { if (document.hidden) stopSample(); });
  $('qSelect').value=quality;
  $('qSelect').onchange=()=>{
    const u=new URL(location.href);
    u.searchParams.set('q',$('qSelect').value);
    try { localStorage.setItem('heli', JSON.stringify({q:$('qSelect').value})); } catch {}
    location.href=u;
  };
  for (const p of Object.values(PLANS)) {
    const b=document.createElement('button');
    b.className='plan'; b.dataset.plan=p.id;
    b.innerHTML='<b></b><em></em><small></small>';
    b.querySelector('b').textContent=p.name;
    b.querySelector('em').textContent=duration(p.T.end);
    const sameSights=regional && current.points.map(point=>point[0]).join('と')===p.name;
    b.querySelector('small').textContent=sameSights ? current.pref+'・'+current.title : p.stops;
    b.onclick=()=>app.select({plan:p.id});
    $('plans').append(b);
  }
  atlas(app,stopSample);
  const booking=$('bookingToggle');
  function options(open) {
    booking.setAttribute('aria-expanded',String(open));
    $('changeOptions').textContent=open?'閉じる':'プラン変更';
  }
  booking.onclick=()=>options(booking.getAttribute('aria-expanded')!=='true');
  function loadPhoto() {
    if ($('poster').firstChild) return;
    $('poster').innerHTML='<svg viewBox="-2200 -1400 4400 2800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">'+imagery(-2200,-1400,4400,2800,15)+'</svg>';
  }
  for (const [id, name, opts] of [['times','time',TIMES],['weather','weather',WEATHER]]) {
    for (const [key,opt] of Object.entries(opts)) {
      const b=document.createElement('button');
      b.dataset[name]=key; b.innerHTML=icon(key)+opt.name;
      b.onclick=()=>app.select({[name]:key});
      $(id).append(b);
    }
  }
  let mappedPlan;
  function update() {
    stopSample();
    const {plan:p, choice:c} = app;
    if (!app.ready) {
      if(regional) {
        $('poster').dataset.light=c.time;
        const image=light[current.key]===c.time ? photos[current.key] : null;
        if (!image) loadPhoto();
        $('poster').classList.toggle('scenery',!!image);
        $('poster').style.backgroundImage=image?'url("'+image+'")':'';
      } else $('poster').style.backgroundImage='url("'+covers[c.time]+'")';
      $('poster').style.filter=c.weather==='rain'?'saturate(.32) brightness(.85)':c.weather==='cloudy'?'saturate(.58)':'';
    }
    for (const attr of ['plan','time','weather']) {
      document.querySelectorAll('button[data-'+attr+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[attr]===c[attr])));
    }
    $('clockLabel').textContent=TIMES[c.time].label+' 発';
    $('chosenConditions').innerHTML=icon(c.weather==='clear'?c.time:c.weather)+TIMES[c.time].name+'・'+WEATHER[c.weather].name;
    $('chosenDuration').textContent=duration(p.T.end);
    $('summary').textContent=p.name+'　｜　'+km(p)+'　｜　最高高度 '+p.alt+' m';
    $('flightName').textContent=p.name;
    $('chartName').textContent=p.name;
    $('endText').textContent=p.name+'　'+duration(p.T.end)+'の遊覧を終えました。\n'+TIMES[c.time].name+'・'+WEATHER[c.weather].name+'　／　飛行距離 '+km(p);
    if(mappedPlan!==p) { mapFor(p); mappedPlan=p; }
    updateMap();
    // 最初のプランと試聴用の台詞がそろってから操作を表示する。
    $('title').removeAttribute('aria-busy');
  }
  function updateMap() {
    const moving=app.state==='fly', f=app.heli, p=app.plan;
    $('mapHeight').textContent=moving?'高度 '+Math.round(f.alt)+' m':'最高 '+p.alt+' m';
    $('mapDistance').textContent=moving?'飛行 '+(p.length*f.progress/1000).toFixed(1)+' km':km(p);
    $('mapSpeed').textContent=moving?Math.round(f.speed*3.6)+' km/h':duration(p.T.end);
    $('currentPin').style.display=moving?'':'none';
    if(moving) $('currentPin').setAttribute('transform',`translate(${f.pos.x} ${f.pos.z})`);
    $('traveled').setAttribute('stroke-dashoffset',moving?1000*(1-f.progress):1000);
  }
  function chart(visible) {
    $('chart').hidden=!visible;
    $('openStreet').hidden=$('openScene').hidden=app.state!=='title';
    $('title').classList.toggle('chart-open',visible);
    for(const id of ['showMap','bMap']) $(id).setAttribute('aria-expanded',String(visible));
    updateMap();
    if(!visible && app.state==='fly')reveal();
  }
  for(const id of ['showMap','bMap','closeMap']) $(id).onclick=()=>chart($('chart').hidden);
  $('go').onclick=$('again').onclick=()=>app.start();
  $('back').onclick=$('exit').onclick=()=>app.home();
  let toastTimer,quietTimer;
  function controls() {
    const a=app;
    $('bH').setAttribute('aria-pressed', String(a.headset));
    $('bM').setAttribute('aria-pressed', String(!a.audio.muted));
    $('bM').innerHTML=icon(a.audio.muted?'mute':'volume');
    $('bV').setAttribute('aria-pressed', String(!a.guideOff));
    $('bV').innerHTML=icon(a.guideOff?'micOff':'mic');
    $('bP').innerHTML=icon(a.paused?'play':'pause');
    $('bP').setAttribute('aria-label',a.paused?'再開':'一時停止');
    $('bP').title=a.paused?'再開（スペース）':'一時停止（スペース）';
    $('resume').hidden=!a.paused;
  }
  function reveal() {
    $('hud').classList.remove('quiet');
    clearTimeout(quietTimer);
    quietTimer=setTimeout(()=>{if(!app.paused && $('chart').hidden) $('hud').classList.add('quiet');},4300);
  }
  function toast(text) {
    clearTimeout(toastTimer);
    $('hint').style.opacity=0;
    $('toast').textContent=text;
    $('toast').classList.add('visible');
    toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),1750);
  }
  const actions={
    h(){app.headset=!app.headset; app.audio.headset();toast('ヘッドセット '+(app.headset?'オン':'オフ'));},
    v(){app.guideOff=!app.guideOff;toast('機長の声 '+(app.guideOff?'オフ':'オン'));},
    m(){app.audio.muted=!app.audio.muted;toast(app.audio.muted?'消音しました':'音を戻しました');},
    c(){app.gazeAuto=true;app.look.zoom=0;toast('自動視点に戻しました');},
    p(){app.pause(!app.paused);},
  };
  const act=k=>{if(app.state!=='fly')return;actions[k]();controls();reveal();};
  for(const k of Object.keys(actions)) $('b'+k.toUpperCase()).onclick=()=>act(k);
  $('resume').onclick=()=>act('p');
  $('openScene').onclick=()=>app.showScene();
  $('openStreet').onclick=$('showStreet').onclick=()=>app.showScene(undefined,undefined,1);
  $('streetMode').onclick=()=>app.showScene(app.t,undefined,app.scene.street?0:1);
  $('closeScene').onclick=()=>app.home();
  $('prevScene').onclick=()=>app.stepScene(-1);
  $('nextScene').onclick=()=>app.stepScene(1);
  $('zoomOut').onclick=()=>zoom(look.zoom-10);
  $('zoomIn').onclick=()=>zoom(look.zoom+10);
  const resetView=()=>{app.gazeAuto=true;zoom(app.scene?.defaultZoom||0);};
  $('resetScene').onclick=resetView;
  addEventListener('keydown',e=>{
    if(app.state==='scene'){
      if(e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
      if(e.key==='Escape')app.home();
      if(e.key==='ArrowLeft')app.stepScene(-1);
      if(e.key==='ArrowRight')app.stepScene(1);
      if(e.key==='+'||e.key==='=')zoom(look.zoom+10);
      if(e.key==='-')zoom(look.zoom-10);
      if(e.key==='0')resetView();
      return;
    }
    if(e.key==='Escape'){
      if(app.state==='title' && $('chart').hidden && !$('atlas').open &&
        booking.offsetWidth && booking.getAttribute('aria-expanded')==='true'){
        options(false);
        booking.focus({preventScroll:true});
      }else chart(false);
    }
    if(app.state!=='fly'||e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
    if(e.key===' '&&e.target.tagName==='BUTTON')return;
    const k=e.key===' '?'p':e.key.toLowerCase();
    if(Object.hasOwn(actions,k)){e.preventDefault();act(k);}
  });
  addEventListener('pointermove',()=>{if(app.state==='fly')reveal();});
  const cv=$('view'),look=app.look;
  const contacts=new Map();
  const canLook=()=>app.state==='fly'||app.state==='scene';
  const zoom=v=>{
    look.zoom=Math.max(-12,Math.min(MAX_ZOOM,v));
    if(app.state==='scene'&&app.scene.live)$('sceneStatus').hidden=true;
  };
  if(matchMedia('(pointer: coarse)').matches)$('hint').textContent='ドラッグで見回す　2本指で拡大';
  cv.onpointerdown=e=>{
    if(!canLook()||contacts.size>=2)return;
    if(app.state==='fly')reveal();
    if(app.state==='scene'&&app.scene.live)$('sceneStatus').hidden=true;
    contacts.set(e.pointerId,[e.clientX,e.clientY]);
    cv.setPointerCapture(e.pointerId);cv.classList.add('drag');
  };
  cv.onpointermove=e=>{
    const last=contacts.get(e.pointerId);
    if(!last||!canLook())return;
    const k=(app.camera?.fov||55-look.zoom)/innerHeight*Math.PI/180;
    const dx=e.clientX-last[0],dy=e.clientY-last[1];
    let pan=1;
    if(contacts.size===2) {
      const [a,b]=contacts.values();
      const other=a===last?b:a;
      const old=Math.hypot(last[0]-other[0],last[1]-other[1]);
      const distance=Math.hypot(e.clientX-other[0],e.clientY-other[1]);
      // 2本指の間隔に比例するよう、倍率を画角に変換する。
      if(Math.min(old,distance)>8) {
        const scale=Math.tan((55-look.zoom)*Math.PI/360)*old/distance;
        zoom(55-Math.atan(scale)*360/Math.PI);
      }
      pan=.5;
    }
    app.gazeAuto=false;
    look.yaw=app.scene?.street?look.yaw-dx*k*pan:Math.max(-2.65,Math.min(2.65,look.yaw-dx*k*pan));
    look.pitch=Math.max(app.scene?.street?-1.54:-1.25,Math.min(1.1,look.pitch+dy*k*pan));
    last[0]=e.clientX;last[1]=e.clientY;$('hint').style.opacity=0;
  };
  cv.onpointerup=cv.onpointercancel=cv.onlostpointercapture=e=>{
    contacts.delete(e.pointerId);
    if(!contacts.size)cv.classList.remove('drag');
  };
  cv.ondblclick=()=>app.state==='scene'?resetView():act('c');
  cv.addEventListener('wheel',e=>{
    if(!canLook())return;
    e.preventDefault();zoom(look.zoom-e.deltaY*.02);
  },{passive:false});
  function state() {
    const flying=app.state==='fly';
    if(!flying){contacts.clear();cv.classList.remove('drag');}
    $('sceneTools').hidden=app.state!=='scene';
    $('title').hidden=app.state!=='title';$('hud').hidden=!flying;$('end').hidden=app.state!=='done';
    $('fade').style.opacity=flying?1:0;$('cups').style.opacity=0;
    $('hint').style.opacity=1;$('toast').classList.remove('visible');
    $('cap').style.opacity=0; $('words').textContent='';
    chart(false); controls();reveal();
    if (app.state==='done') {
      if(!app.manual) $('tripCount').textContent='遊覧済み　'+record(current,app.plan.id)+' / '+totalFlights+' 便';
      $('again').focus({preventScroll:true});
    }
    if (app.state==='title') {options(false);$('go').focus({preventScroll:true});}
    if (app.state==='scene') $('closeScene').focus({preventScroll:true});
  }
  function tick(t, cue) {
    $('remain').textContent='残り '+clock(Math.ceil(app.plan.T.end-t));
    $('phase').textContent=phase(t,app.plan);
    $('distance').style.transform='scaleX('+t/app.plan.T.end+')';
    if(t>4)$('hint').style.opacity=0;
    if(cue && $('words').textContent!==cue.text) $('words').textContent=cue.text;
    $('cap').style.opacity=cue?Math.min(1,(t-cue.start)*7,(cue.end-t)*6):0;
    if(!$('chart').hidden)updateMap();
  }
  return {update,controls,chart,state,tick,toast,stopSample};
}
