import { CatmullRomCurve3, Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { PAD, SEA_Y } from './config.js';
import { toLocal } from './geo.js';

const D = Math.PI / 180;
const { smoothstep: ss, lerp, clamp } = MathUtils;
const mixAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const TAKEOFF = 212 * D;
const pad = toLocal(PAD.lon, PAD.lat, 0);
// パッド上面とスキッド底面の高さ。最後は出発時と全く同じ姿勢で止める。
export const PARKED_ALT = PAD.y + .30 + .362 - SEA_Y;
const common = { door: 3.4, seated: 6, doorClose: 6.6, headset: 9.6, lift: 14.4, depart: 21.2 };
const point = (x, z) => new Vector3(x, 0, z);
const apron = [pad.x, pad.z];
const outbound = [apron, [245, -745], [475, -676]];
const inbound = [[960, 105], [680, -191], [501, -459], [399, -648], [268, -768], apron];

// 加速度も連続になる速度ランプの積分。巡航時は一定速度で、端では速度がゼロ。
function ramp(x, d) {
  if (x <= 0) return 0;
  if (x >= d) return x - d / 2;
  const u = x / d;
  return d * u ** 3 * (1 - u * .5);
}
function progress(t, a, b, up, down) {
  if (t <= a) return 0;
  if (t >= b) return 1;
  return (ramp(t - a, up) - ramp(t - b + down, down)) / (b - a - .5 * (up + down));
}
function plan(id, name, stops, duration, alt, climb, descent, points) {
  const curve = new CatmullRomCurve3([...outbound, ...points, ...inbound].map(([x, z]) => point(x, z)), false, 'centripetal');
  curve.arcLengthDivisions = (curve.points.length - 1) * 1024;
  const length = curve.getLength();
  const T = { ...common, cruise: common.depart + climb, descend: duration - 17 - descent,
    approach: duration - 35, hover: duration - 17, touchdown: duration - 7.1, end: duration };
  const at = t => progress(t, T.depart, T.hover, 21, 29);
  const speed = length / (T.hover - T.depart - 25);
  const route = curve.getSpacedPoints(240);
  return { id, name, stops, alt, length, curve, route, T, at, speed };
}
// 東が +x、南が +z（m）。岸壁を低空で横切らず、沖を飛んで同じパッドへ戻る。
export const PLANS = {
  city: plan('city', 'みなとみらい', '大観覧車・ランドマークタワー', 150, 255, 38, 43,
    [[780, -612], [1125, -638], [1470, -534], [1690, -278], [1710, 18], [1520, 278], [1240, 307]]),
  park: plan('park', '赤レンガと山下公園', '山下公園・大さん橋・赤レンガ倉庫', 210, 345, 49, 58,
    [[895, -598], [1470, -506], [1936, -348], [2200, 25], [2175, 449], [1865, 716],
      [1470, 667], [1180, 376]]),
  bridge: plan('bridge', '横浜ベイブリッジ', 'ベイブリッジ・横浜港・大さん橋', 270, 450, 66, 78,
    [[880,-594], [1410,-407], [2000,-114], [2750,248], [3260,508],
      [3670,711], [4075,911], [4215,1250], [4005,1570], [3610,1590], [3210,1355], [2675,900],
      [2170, 475], [1660, 360], [1275, 273]]),
};
export const TIMES = {
  morning: { name: '朝', from: 415, to: 435, label: '06:55' },
  day: { name: '昼', from: 725, to: 745, label: '12:05' },
  dusk: { name: '夕暮れ', from: 984, to: 1011, label: '16:24' },
  night: { name: '夜', from: 1110, to: 1130, label: '18:30' },
};
export const WEATHER = {
  clear: { name: '晴れ', coverage: .245, cloud: 0, rain: 0 },
  cloudy: { name: '薄曇り', coverage: .53, cloud: .59, rain: 0 },
  rain: { name: '雨', coverage: .71, cloud: 1, rain: 1 },
};
export const BASE_TIME = Date.UTC(2026, 11, 21, 15); // 日本時間 12月22日 0時
export function clock(t, selected, time) {
  const { from, to } = TIMES[time];
  return lerp(from, to, clamp(t / selected.T.end, 0, 1)) * 60000;
}
export function phase(t, { T }) {
  if (t < T.seated) return '搭乗';
  if (t < T.lift) return '離陸準備';
  if (t < T.depart) return '離陸';
  if (t < T.cruise) return '上昇';
  if (t < T.descend) return '遊覧';
  if (t < T.approach) return '降下';
  if (t < T.hover) return '着陸進入';
  if (t < T.touchdown) return '着陸';
  return '到着';
}

const euler = new Euler(0, 0, 0, 'YXZ'), tangent = new Vector3();
export const makePose = () => ({ pos: new Vector3(), quat: new Quaternion() });
export function noise(t, s) {
  return Math.sin(t + s) * .5 + Math.sin(t * 2.17 + s * 1.7) * .3 + Math.sin(t * 4.3 + s * 2.9) * .2;
}
function bearing(plan, u) {
  plan.curve.getTangentAt(clamp(u, 0, 1), tangent);
  return Math.atan2(tangent.x, -tangent.z);
}
export function pose(t, o, plan = PLANS.city) {
  const { T, at, alt, curve, length } = plan;
  t = clamp(t, 0, T.end);
  const p = o.pos, u = at(t);
  curve.getPointAt(u, p);
  const accel = ss(t, T.depart, T.depart + 21), brake = ss(t, T.hover - 29, T.hover);
  const speed = plan.speed * (accel - brake);
  const airborne = ss(t, T.lift, T.lift + 2.5) * (1 - ss(t, T.hover, T.touchdown));
  const lift = ss(t, T.lift, T.depart - 1.5);
  const ground = t <= T.lift || t >= T.touchdown;
  const climb = progress(t, T.depart, T.cruise, 8, 9);
  const down = progress(t, T.descend, T.hover, 11, 9);
  const settle = ss(t, T.hover + 1, T.touchdown);
  const raised = 5.0 * lift * (1 - settle);
  const above = raised + (alt - PARKED_ALT - 5) * (climb - down);
  const onRoute = ss(t, T.depart - 4.5, T.depart + 4.5) * (1 - ss(t, T.hover - 3.5, T.hover + 3.5));
  const hd = mixAngle(TAKEOFF, bearing(plan, u), onRoute);
  const r = (speed * 1.8 + 12) / length;
  const turn = wrap(bearing(plan, u + r) - bearing(plan, u - r));
  const bank = -Math.atan2(turn * speed ** 2, 2 * r * length * 9.81);
  const pitch = D * (-2.4 * speed / plan.speed - 4.5 * Math.sin(Math.PI * accel) + 4.3 * Math.sin(Math.PI * brake));
  const roll = clamp(bank * .76, -.33, .33);
  p.y = SEA_Y + PARKED_ALT + Math.max(0, above);
  if (ground) p.set(pad.x, SEA_Y + PARKED_ALT, pad.z);
  p.x += .22 * airborne * noise(t * .57, 1);
  p.z += .18 * airborne * noise(t * .46, 5);
  p.y += (.12 + .85 * (climb - down)) * airborne * noise(t * .51, 9);
  o.heading = hd + .75 * D * airborne * noise(t * .43, 6);
  o.quat.setFromEuler(euler.set(pitch + .5 * D * airborne * noise(t * .39, 2), -o.heading, roll + .74 * D * airborne * noise(t * .47, 7)));
  o.speed = speed; o.alt = p.y - SEA_Y; o.onGround = ground;
  o.abovePad = Math.max(0, o.alt - PARKED_ALT); o.progress = u; o.airborne = airborne;
  return o;
}

export const SEAT = new Vector3(-.37, 1.265, -.10);
const walk = new CatmullRomCurve3([new Vector3(-6.4, 1.62, 1.9), new Vector3(-3.4, 1.60, .75),
  new Vector3(-1.55, 1.58, .10), new Vector3(-.98, 1.42, .02), SEAT.clone()], false, 'centripetal');
export function eye(t, target) {
  if (t >= common.seated) return target.copy(SEAT);
  const u = .74 * ss(t, -.55, common.door) + .26 * ss(t, common.door, common.seated);
  walk.getPointAt(u, target);
  target.y += Math.abs(Math.sin(t * 5.6)) * .035 * (1 - ss(t, common.door - .8, common.door));
  return target;
}

const lookAt = {
  wheel: [70, 70, 78], tower: [-390, 180, 122], red: [619, 12, 383], pier: [1116, 15, 500],
  park: [1326, 7, 1176], bridge: [3445, 115, 141], city: [-162, 160, 120], home: [pad.x, PARKED_ALT, pad.z],
};
// 各時点の被写体を先に機首からの相対角度に変換。キーフレーム間は滑らかに補間する。
function setViews(plan, itinerary) {
  const { T } = plan;
  const keys = [[0, 76, -2], [2.2, 72, -5], [3.9, 70, -10], [5.9, 101, 1.5],
    [7.2, 101, 1.5], [10, -7, -3], [T.lift, -8, -6], [T.lift + 4.5, -16, -14], [25, -9, -5]];
  const check = makePose();
  for (const [time, target, offset = 0] of itinerary) {
    if (typeof target === 'number') { keys.push([time, target, offset]); continue; }
    const [x, h, z] = lookAt[target];
    const { pos, heading } = pose(time, check, plan);
    const yaw = wrap(Math.atan2(x - pos.x, pos.z - z) - heading) / D;
    const pitch = Math.atan2(SEA_Y + h - pos.y, Math.hypot(x - pos.x, z - pos.z)) / D;
    keys.push([time, clamp(yaw + offset, -97, 48), clamp(pitch + 3, -28, 5)]);
  }
  keys.push([T.hover - 10, -12, -18], [T.hover - 4, -8, -22], [T.hover + 1.5, -11, -23],
    [T.touchdown - 2.2, -10, -16], [T.touchdown + .5, -8, -10], [T.end - 3.7, 101, 1.5], [T.end, 101, 1.5]);
  plan.views = keys;
}
setViews(PLANS.city, [[39, 5, -6], [53, -13, -8], [61, -11, -9], [74, 'city'], [79, 41,-2], [85, 0,-3],
  [91, 'wheel',-9], [100, 'tower'], [108, 'city'], [117, 'home']]);
setViews(PLANS.park, [[39, 5, -5], [54, -12, -8], [72, 8, -7], [86, 'park'], [96, 'park'],
  [102, 'park'], [113, 'pier'], [119, 'pier'], [129, 'red'], [136, 'red'], [149, 'wheel'],
  [158, 'city'], [166, 'city'], [178, 'home']]);
setViews(PLANS.bridge, [[40, 0, -6], [61, 'bridge'], [73, 'bridge'], [82, 'bridge'],
  [90,-36,-23], [95,-49,-32], [100,-66,-45], [104,-88,-49], [110,-111,-36],
  [115,-105,-22], [126,4,-9], [134,48,-6], [142, 'city'], [154, 'city'], [173, -16,-6],
  [191,'pier'], [201, 'pier'], [214, 'tower'], [225, 'city'], [236, 'home']]);
export function gaze(t, plan) {
  const k = plan.views;
  let i = 0;
  while (i < k.length - 2 && t > k[i + 1][0]) ++i;
  const a = k[i], b = k[i+1], span=b[0]-a[0], w=clamp((t-a[0])/span,0,1);
  // 単調な区間のカメラは被写体を止まらずに追う。振り返りだけ速度を 0 にする。
  function slope(j, axis){
    if(j===0 || j===k.length-1)return 0;
    const l=k[j-1], m=k[j], r=k[j+1];
    const u=(m[axis]-l[axis])/(m[0]-l[0]), v=(r[axis]-m[axis])/(r[0]-m[0]);
    return u*v<=0 ? 0 : 2*u*v/(u+v);
  }
  function cubic(axis){
    const delta = (1-w)*slope(i,axis)-w*slope(i+1,axis);
    return D*(lerp(a[axis],b[axis],w*w*(3-2*w))+span*w*(1-w)*delta);
  }
  return [cubic(1),cubic(2)];
}
