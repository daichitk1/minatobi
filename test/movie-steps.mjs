// 省時間収録。カメラの速さで間隔を選び、搭乗、急な振り向き、着陸後の会話は全コマを描く。
import { Euler, Quaternion } from 'three';
import { makePose, pose, gaze } from '../src/flight.js';

export function keyframes(plan, fps) {
  const { T } = plan, frames = new Set();
  const aircraft = makePose(), rotation = new Euler(0, 0, 0, 'YXZ');
  const angle = new Quaternion(), last = new Quaternion();
  for (let sec = 0; sec < T.end; sec++) {
    let peak = 0;
    for (let i = 0; i <= fps; ++i) {
      const t = sec + i / fps;
      const [yaw, pitch] = gaze(t, plan);
      pose(t, aircraft, plan);
      angle.setFromEuler(rotation.set(pitch, -yaw, 0)).premultiply(aircraft.quat);
      if (i) peak = Math.max(peak, angle.angleTo(last) * fps * 180 / Math.PI);
      last.copy(angle);
    }
    const count = (sec < T.depart + 2 || sec >= Math.floor(T.touchdown) || peak > 19)
      ? fps : peak > 10 ? 10 : peak > 5 ? 7 : 5;
    for (let j = 0; j < count; j++) frames.add(sec * fps + Math.round(fps * j / count));
  }
  return frames;
}
