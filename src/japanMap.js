import japan from './japan.json' with {type:'json'};

// 国土数値情報の行政区域を簡略化した案内図。座標の縮尺は scripts/japan.py と共通。
const x=lon=>(lon-122)*80, y=lat=>(46-lat)*100;
const regions=[
  ['北海道',1,1,142.5,43.1],['東北',2,7,140.7,39.2],['関東',8,14,139.7,35.95],
  ['中部',15,23,137.4,36.0],['近畿',24,30,135.6,34.7],['中国',31,35,132.8,34.8],
  ['四国',36,39,133.7,33.65],['九州',40,46,130.8,32.65],['沖縄',47,47,127.7,26.25],
];
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const prefId=d=>d.code?.slice(0,2) || '14';
const $=id=>document.getElementById(id);
const ns='http://www.w3.org/2000/svg';
function svg(tag,props) {
  const n=document.createElementNS(ns,tag);
  for(const [key,v] of Object.entries(props))n.setAttribute(key,v);
  return n;
}
function pin(items,label='',lon=median(items.map(d=>d.lon)),lat=median(items.map(d=>d.lat))) {
  return {items,label,x:x(lon),y:y(lat)};
}

// 同じ画素に集まる街をまとめる。数字を選ぶたびに、その範囲を拡大する。
function clusters(pins) {
  const out=[];
  for(const p of pins){
    const c=out.find(n=>Math.max(Math.abs(p.cx-n.cx),Math.abs(p.cy-n.cy))<35);
    if(!c)out.push(p);
    else c.items.push(...p.items);
  }
  return out;
}

// 地方名と都道府県名は点から少し離して、他の地名に重ならない位置を探す。
function labelPosition(cx,cy,w,h,width,placed){
  let best;
  for(let r=29;r<Math.max(w,h)+40;r+=12){
    for(let i=0;i<20;i++){
      const theta=(cx<w/2 ? Math.PI : 0)+i*Math.PI/10;
      const xx=Math.max(width/2+3,Math.min(w-width/2-3,cx+r*Math.cos(theta)));
      const yy=Math.max(17,Math.min(h-17,cy+r*Math.sin(theta)));
      const overlap=placed.some(b=>Math.abs(b.x-xx)<(width+b.w)/2+4 && Math.abs(b.y-yy)<b.gap);
      const dist=Math.hypot((cx-xx)*.75,cy-yy);
      if(!overlap && (!best || dist<best.dist))best={x:xx,y:yy,w:width,gap:34,dist};
    }
    if(best && best.dist<r-8)break;
  }
  if(!best && placed.some(b=>b.gap===20)){
    return labelPosition(cx,cy,w,h,width,placed.filter(b=>b.gap!==20));
  }
  return best;
}

export function mapPicker(onChange, linkTo) {
  const root=$('japanMap'), plot=$('mapPlot'), view=$('mapView');
  const pref=$('pref'), back=$('mapUp'), switcher=$('mapMode');
  const stack=[];
  let enabled=false, active=[], color;
  function drill(items,title){
    const prefs=new Set(items.map(d=>d.pref));
    stack.push({items,title,previous:pref.value});
    if(prefs.size===1)pref.value=items[0].pref;
    onChange();
  }
  function goBack(){
    const old=stack.pop();
    pref.value=old?.previous || '';
    onChange();
  }
  back.onclick=goBack;
  function toggle(show) {
    enabled=show;
    stack.length=0;
    switcher.setAttribute('aria-pressed',String(show));
    $('modeLabel').textContent=show?'一覧':'地図';
    onChange();
  }
  switcher.onclick=()=>toggle(!enabled);
  function draw(){
    if(!enabled || !active.length || root.hidden)return;
    const w=plot.clientWidth,h=plot.clientHeight;
    if(w<50||h<50)return;
    const prefs=new Set(active.map(prefId));
    const national=stack.length===0 && prefs.size>1;
    const local=prefs.size===1;
    // 東京は小笠原と多摩で約1,000km離れている。都内をまとめて表示するときは
    // 都心の街が島しょ部の点と同じグループにならないよう、先に地域名を表示する。
    const tokyo=local && prefs.has('13') && active.length>6;
    const parts=tokyo ? [
      ['東京23区',active.filter(d=>d.code.startsWith('131'))],
      ['多摩',active.filter(d=>!d.code.startsWith('131') && d.code<'13361')],
      ['伊豆諸島',active.filter(d=>d.code>='13361' && d.code<'13421')],
      ['小笠原',active.filter(d=>d.code==='13421')],
    ].filter(([,items])=>items.length) : [];
    const groups=parts.length>1;
    const pins=[];
    if(national){
      for(const [label,low,high,lon,lat] of regions){
        const items=active.filter(d=>+prefId(d)>=low && +prefId(d)<=high);
        if(items.length)pins.push(pin(items,label,lon,lat));
      }
    }else if(!local){
      for(const code of prefs){
        pins.push(pin(active.filter(d=>prefId(d)===code),japan[code][0]));
      }
    }else if(groups){
      for(const [name,members] of parts)pins.push(pin(members,name));
    }else for(const d of active)pins.push(pin([d]));
    const xs=pins.map(p=>p.x),ys=pins.map(p=>p.y);
    const lo=national?[x(127),y(45.7)]:[Math.min(...xs),Math.min(...ys)];
    const hi=national?[x(146.0),y(25.8)]:[Math.max(...xs),Math.max(...ys)];
    const margin=local?37:national?15:45;
    const scale=Math.max(.02,Math.min((w-2*margin)/Math.max(hi[0]-lo[0],5),(h-2*margin)/Math.max(hi[1]-lo[1],5),12));
    const dx=(w-(hi[0]+lo[0])*scale)/2,dy=(h-(hi[1]+lo[1])*scale)/2;
    const base=svg('g',{transform:'translate('+dx+' '+dy+') scale('+scale+')'});
    for(const [code,[name,d]] of Object.entries(japan)){
      const path=svg('path',{d,'vector-effect':'non-scaling-stroke','fill-rule':'evenodd'});
      if(prefs.has(code)){
        path.setAttribute('class','available');
        if(!local){
          path.classList.add('selectable');
          path.onclick=()=>drill(active.filter(city=>city.pref===name),name);
          const text=svg('title',{});text.textContent=name;path.append(text);
        }
      }
      base.append(path);
    }
    view.setAttribute('viewBox','0 0 '+w+' '+h);
    view.replaceChildren(base);
    plot.querySelectorAll('a,button').forEach(el=>el.remove());
    const links=[];
    for(const p of pins){p.cx=p.x*scale+dx;p.cy=p.y*scale+dy;}
    const individual=local && pins.length<=6;
    if(local)$('mapTip').textContent=groups?'地域を選択':individual?'地名を選択':'数字で拡大・点で選択';
    const targets=local && !individual ? clusters(pins) : pins;
    const placed=targets.map(p=>({x:p.cx,y:p.cy,w:8,gap:20}));
    for(const {items,label,cx,cy} of targets){
      const single=local && items.length===1;
      const el=single ? linkTo(items[0]) : document.createElement('button');
      el.className='atlas-pin';
      let xx=cx,yy=cy;
      const sameCity=single && active.every(d=>d.city===items[0].city);
      const title=label || (single ? (sameCity && items[0].ward) || items[0].title : items.length+'件');
      if(!single){
        el.onclick=()=>drill(items,title);
        el.setAttribute('aria-label',label?label+'の遊覧 '+items.length+'件':items.length+'件を拡大');
      }
      if(local && !individual){
        el.classList.add(single?'point':'cluster');
        el.textContent=single?'':items.length;
        if(single)el.setAttribute('aria-label',title);
        el.title=single?title:items.map(d=>d.title).join('・');
      }else{
        el.textContent=title;
        if (single) el.classList.add('town-label');
        el.title=single?title:title+'　'+items.length+'件';
        const pos=labelPosition(cx,cy,w,h,Math.max(43,title.length*12+19),placed);
        if(pos){
          xx=pos.x;yy=pos.y;
          placed.push(pos);
          view.append(svg('line',{x1:cx,y1:cy,x2:xx,y2:yy}));
        }
        view.append(svg('circle',{cx,cy,r:3}));
      }
      el.style.left=xx+'px';
      el.style.top=yy+'px';
      plot.append(el);
      links.push([el,items]);
    }
    color=d=>{for(const [el,items] of links)el.classList.toggle('hot',items.includes(d));};
  }
  new ResizeObserver(draw).observe(plot);
  return {
    get enabled(){return enabled;},
    get depth(){return stack.length;},
    reset(){stack.length=0;},
    toggle,
    highlight(d){if(enabled)color?.(d);},
    set(items){
      const chosen=stack.at(-1);
      active=chosen?.items || items;
      const show=enabled && active.length>0;
      root.hidden=!show;
      $('browse').classList.toggle('with-map',show);
      if(show){
        const local=new Set(active.map(prefId)).size===1;
        back.hidden=!chosen && !pref.value;
        $('mapScope').textContent=local ? active[0].pref : chosen?.title || '全国';
        $('mapTip').textContent=local ? '数字で拡大・点で選択' : chosen?'都府県を選択':'地方を選択';
        draw();
      }
      return active;
    }
  };
}
