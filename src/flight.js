import { CatmullRomCurve3, Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { PAD, SEA_Y } from './config.js';
import { toLocal } from './geo.js';
const D = Math.PI / 180, { smoothstep: ss, lerp } = MathUtils;
const P = (lon, lat, alt) => { const p = toLocal(lon, lat, 0); return new Vector3(p.x, SEA_Y + alt, p.z); };

// 1分の構成（秒）
export const T = { door: 3.4, seated: 6.0, doorClose: 6.4, headset: 8.2, lift: 13.2, depart: 17.0, cut: 31.6, cruise: 32.6, end: 60 };
export const CRUISE_ALT = 450;   // 海面からの高さ。最寄りの建物の上端から300m以上を保てる高さ

const pad = toLocal(PAD.lon, PAD.lat, 0); pad.y = PAD.y + 0.3;
const out = new CatmullRomCurve3([pad.clone(), pad.clone().add(new Vector3(26, 1, 30)), new Vector3(300, SEA_Y + 34, -640), new Vector3(470, SEA_Y + 92, -330), new Vector3(560, SEA_Y + 160, 60)], false, 'centripetal');
const tour = new CatmullRomCurve3([
  P(139.6525, 35.4468, 452), P(139.6480, 35.4515, 450), P(139.6440, 35.4560, 448), P(139.6410, 35.4615, 450), P(139.6350, 35.4675, 455),
  P(139.6262, 35.4692, 460), P(139.6185, 35.4650, 460), P(139.6172, 35.4565, 460), P(139.6225, 35.4480, 460), P(139.6330, 35.4438, 455), P(139.6455, 35.4425, 452),
], true, 'centripetal');
tour.arcLengthDivisions = 1200; out.arcLengthDivisions = 400;
export const tourLength = tour.getLength(); const outLength = out.getLength();
export const SPEED = 45; // 約160km/h

const heading = v => Math.atan2(v.x, -v.z);        // 北=0, 東=+
const q1 = new Quaternion(), e1 = new Euler(0, 0, 0, 'YXZ');
export function noise(t, s) { return Math.sin(t * 1.0 + s) * .5 + Math.sin(t * 2.17 + s * 1.7) * .3 + Math.sin(t * 4.3 + s * 2.9) * .2; }

// 時刻tでの機体の位置・姿勢・状態
export function pose(t, o) {
  const p = o.pos, tan = V1; let hd, pitch = 0, roll = 0, speed = 0;
  if (t < T.cut + .5) {
    if (t < T.lift) { p.copy(pad); hd = 212 * D; }
    else {
      const up = ss(t, T.lift, T.lift + 3.6) * 3.2, s = Math.pow(Math.max(0, t - T.depart) / (T.cut + .5 - T.depart), 1.9) * .80;
      out.getPointAt(Math.min(1, s), p); p.y += up * (1 - ss(s, 0, .12)); if (t < T.depart) { p.copy(pad); p.y += up; }
      hd = lerp(212, 187, ss(t, T.lift + 1.5, T.depart + 7)) * D;
      speed = t < T.depart ? 0 : 1.9 * .80 * outLength / (T.cut + .5 - T.depart) * Math.pow(Math.max(0, t - T.depart) / (T.cut + .5 - T.depart), .9);
      const acc = ss(t, T.depart, T.depart + 3) * (1 - ss(t, T.cut - 4, T.cut));
      pitch = -6.5 * D * acc; roll = 2.2 * D * Math.sin((t - T.lift) * .9) * ss(t, T.lift, T.lift + 1) * (1 - acc * .5) - 4 * D * acc * .4;
      const h = ss(t, T.lift, T.lift + 1.2); p.x += noise(t * .9, 1) * .35 * h; p.z += noise(t * .8, 5) * .35 * h; p.y += noise(t * 1.1, 9) * .12 * h; hd += noise(t * .7, 3) * 1.2 * D * h;
    }
  } else {
    const s = ((SPEED * (t - T.cruise) + 78) / tourLength) % 1, u = s < 0 ? s + 1 : s;
    tour.getPointAt(u, p); tour.getTangentAt(u, tan); hd = heading(tan);
    tour.getTangentAt((u + 160 / tourLength) % 1, V2); let turn = heading(V2) - hd; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    speed = SPEED; roll = MathUtils.clamp(-turn * 1.05, -.32, .32); pitch = -2.2 * D;
    p.y += noise(t * .35, 2) * 1.6; roll += noise(t * .5, 7) * .9 * D; pitch += noise(t * .43, 4) * .6 * D; hd += noise(t * .31, 6) * .7 * D;
  }
  o.quat.setFromEuler(e1.set(pitch, -hd, roll)); o.heading = hd; o.speed = speed; o.alt = p.y - SEA_Y; o.onGround = t < T.lift;
  return o;
}
const V1 = new Vector3(), V2 = new Vector3();

// 乗客の目の位置（機体座標: x右, y上, z後ろ）。はじめは機外、ドアから乗り込む
export const SEAT = new Vector3(-0.37, 1.24, -0.10);
const walk = new CatmullRomCurve3([new Vector3(-6.4, 1.62, 1.9), new Vector3(-3.4, 1.60, .75), new Vector3(-1.55, 1.58, .10), new Vector3(-.98, 1.42, .02), SEAT.clone()], false, 'centripetal');
export function eye(t, target) {
  if (t >= T.seated) return target.copy(SEAT);
  const u = t < T.door ? ss(t, -.6, T.door + .5) * .74 : lerp(.74 * ss(T.door, -.6, T.door + .5), 1, ss(t, T.door, T.seated));
  walk.getPointAt(Math.min(1, u), target);
  target.y += Math.abs(Math.sin(t * 5.6)) * .035 * (1 - ss(t, T.door - .8, T.door));
  return target;
}

// 触っていないときの視線（世界方位°, 上下°）
const GAZE = [
  [0, 288, -2], [2.2, 284, -5], [T.door + .5, 272, -17], [T.seated - .4, 226, -8], [T.seated + .5, 205, -3], [T.headset + 1.5, 214, 2], [T.lift, 214, 2.5], [T.depart, 206, -1], [22, 212, -3], [27, 224, -5], [T.cut, 236, -7],
  [T.cut + .5, 296, -8], [T.cruise + 5, 294, -9], [43, 285, -10], [50, 272, -10], [57, 263, -8.5], [64, 256, -8], [74, 236, -8], [100, 175, -10],
];
export function gaze(t, headingRad) {
  let i = 0; while (i < GAZE.length - 2 && t > GAZE[i + 1][0]) i++;
  const a = GAZE[i], b = GAZE[i + 1], k = ss(t, a[0], b[0]);
  if (t > 100) return [-68 * D, -10 * D];
  let da = b[1] - a[1]; if (Math.abs(da) > 180) da -= Math.sign(da) * 360;
  let yaw = (a[1] + da * k) * D - headingRad; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  if (t > 74) { const m = ss(t, 74, 100); yaw = lerp(yaw, -68 * D, m); }
  return [yaw, lerp(a[2], b[2], k) * D];
}
// 飛行時間 → 日本時間。60秒で16:24→16:50まで進む
export function clock(t) {
  const m = t < T.cut ? lerp(24, 31, ss(t, 0, T.cut) * .5 + .5 * Math.min(1, Math.max(0, t) / T.cut)) : t < T.end ? lerp(39, 50, (t - T.cut) / (T.end - T.cut)) : 50 + Math.min(35, (t - T.end) * .16);
  return m * 60000;
}
export const BASE_TIME = Date.UTC(2026, 11, 22, 7, 0, 0); // 16:00 JST
export { q1 };
