import { Matrix4, Vector3 } from 'three';
import { ORIGIN, EARTH_R } from './config.js';
const D = Math.PI / 180, A = 6378137, E2 = 0.00669437999014;
export function ecef(lon, lat, h, out = new Vector3()) {
  const lo = lon * D, la = lat * D, s = Math.sin(la), N = A / Math.sqrt(1 - E2 * s * s);
  return out.set((N + h) * Math.cos(la) * Math.cos(lo), (N + h) * Math.cos(la) * Math.sin(lo), (N * (1 - E2) + h) * s);
}
const sl = Math.sin(ORIGIN.lon * D), cl = Math.cos(ORIGIN.lon * D), sp = Math.sin(ORIGIN.lat * D), cp = Math.cos(ORIGIN.lat * D);
export const worldToECEF = new Matrix4().makeBasis(
  new Vector3(-sl, cl, 0), new Vector3(cp * cl, cp * sl, sp), new Vector3(sp * cl, sp * sl, -cp),
).setPosition(ecef(ORIGIN.lon, ORIGIN.lat, 0));
export const ecefToWorld = worldToECEF.clone().invert();
export const toLocal = (lon, lat, h, out = new Vector3()) => ecef(lon, lat, h, out).applyMatrix4(ecefToWorld);
// 地球の丸みによる落ち込み
export const drop = (x, z) => (x * x + z * z) / (2 * EARTH_R);
export const M_PER_LON = 111320 * cp * 1.0016, M_PER_LAT = 110948;
export const toLonLat = (x, z) => [ORIGIN.lon + x / M_PER_LON, ORIGIN.lat - z / M_PER_LAT];
export const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const tileY = (lat, z) => (1 - Math.log(Math.tan(lat * D) + 1 / Math.cos(lat * D)) / Math.PI) / 2 * 2 ** z;
