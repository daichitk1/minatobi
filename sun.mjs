import {SearchRiseSet,Equator,Horizon,Observer,Body} from 'astronomy-engine';
const o=new Observer(35.456,139.644,450);
for(const hm of ['16:10','16:15','16:20','16:25','16:30','16:32','16:35','16:40','16:45','16:50','16:55','17:00','17:10','17:20']){
 const d=new Date(`2026-12-22T${hm}:00+09:00`);
 const e=Equator(Body.Sun,d,o,true,true);const h=Horizon(d,o,e.ra,e.dec,null);
 const m=Equator(Body.Moon,d,o,true,true);const k=Horizon(d,o,m.ra,m.dec,null);
 console.log(hm,'sun alt',h.altitude.toFixed(2),'az',h.azimuth.toFixed(1),' moon alt',k.altitude.toFixed(1),'az',k.azimuth.toFixed(1));
}
const R=6371e3,D=Math.PI/180;
function brg(a,b){const [lo1,la1]=a.map(x=>x*D),[lo2,la2]=b.map(x=>x*D);const y=Math.sin(lo2-lo1)*Math.cos(la2),x=Math.cos(la1)*Math.sin(la2)-Math.sin(la1)*Math.cos(la2)*Math.cos(lo2-lo1);return[(Math.atan2(y,x)/D+360)%360,R*Math.acos(Math.sin(la1)*Math.sin(la2)+Math.cos(la1)*Math.cos(la2)*Math.cos(lo2-lo1))]}
const F=[138.7274,35.3606],L=[139.6315,35.4546];
for(const p of [[139.6525,35.4468],[139.648,35.4515],[139.644,35.456],[139.6425,35.4575],[139.641,35.4615]]) console.log(p,'Fuji',brg(p,F).map(v=>v.toFixed(1)),'Landmark',brg(p,L).map(v=>v.toFixed(1)));
