// ランドマークタワーと富士山が同じ方向に見える時刻をプラン別に調べる。
import { makePose, PLANS, pose } from '../src/flight.js';
import { toLocal } from '../src/geo.js';
const tower = toLocal(139.6315,35.4546,0), fuji = toLocal(138.7274,35.3606,3776);
const azimuth = (a,b) => (Math.atan2(b.x-a.x,a.z-b.z)*180/Math.PI+360)%360;
const plan=PLANS[process.argv[2] || 'city'], heli=makePose();
for(let t=plan.T.end-65;t<plan.T.hover;t+=2){
  const {pos,heading}=pose(t,heli,plan);
  const d=Math.hypot(tower.x-pos.x,tower.z-pos.z);
  console.log(t,'タワー',azimuth(pos,tower).toFixed(1),'富士山',azimuth(pos,fuji).toFixed(1),
    '距離',d.toFixed(0),'機首方位',(heading*180/Math.PI).toFixed(0));
}
