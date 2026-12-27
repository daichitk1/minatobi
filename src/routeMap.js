import { current } from './destinations.js';
import { M_PER_LAT, M_PER_LON, tileX, tileY } from './geo.js';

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

// ラベルの上下左右を選び、地名が別の文字や地点・方位記号に重ならないようにする。
// 距離は航路図の表示幅 410 を基準とし、ズームや地域の半径には依存しない。
function placeLabels(pins,unit) {
  const points=pins.map(([x,z])=>[x/unit,z/unit]);
  const offsets=pins.map(([x,z,label],i)=>{
    const half=label.length*6+3;
    const first=(i===0 ? z<0 : i===1) ? -1 : 1;
    const choices=[];
    for (const sign of [first,-first]) {
      choices.push([0,sign*19,sign===first?0:1]);
      for(const dir of [-1,1]){
        choices.push([dir*(half+11),0,3]);
        choices.push([dir*(half+5),sign*17,5]);
      }
    }
    return choices.flatMap(([dx,dy,cost])=>{
      const cx=x/unit+dx, cy=z/unit+dy;
      if(Math.abs(cx)+half>201 || Math.abs(cy)>117 || (cx+half>166 && cy< -87))return [];
      if(points.some(([u,v])=>Math.abs(cx-u)<half+7 && Math.abs(cy-v)<16))return [];
      return [{cx,cy,half,cost,dx,dz:dy+4}];
    });
  });
  let best=Infinity, result;
  function search(boxes,cost) {
    if(cost>=best)return;
    const i=boxes.length;
    if(i===pins.length){
      best=cost;
      result=boxes.map(({dx,dz},j)=>[...pins[j],dx,dz]);
      return;
    }
    for(const b of offsets[i]){
      if(boxes.some(a=>Math.abs(a.cx-b.cx)<a.half+b.half && Math.abs(a.cy-b.cy)<19))continue;
      search([...boxes,b],cost+b.cost);
    }
  }
  search([],0);
  return result || pins.map((p,i)=>[...p,0,i===1?-15:23]);
}

export function chartFor(p) {
  const w=current.radius*4.25, h=w*.62, unit=w/410;
  const pad=p.route[0];
  const targets=p.targets.length ? p.targets : [{label:current.title,x:0,z:0}];
  const order=targets.slice().sort((a,b)=>a.z-b.z);
  const labels=placeLabels([[pad.x,pad.z,'発着場'],...order.map(t=>[t.x,t.z,t.label])],unit);
  const background='<rect x="'+(-w/2)+'" y="'+(-h/2)+'" width="'+w+'" height="'+h+'" fill="#112738"/>'+
    '<g opacity=".55">'+imagery(-w/2,-h/2,w,h,14)+'</g>';
  return {bounds:[-w/2,-h/2,w],labels,background};
}
