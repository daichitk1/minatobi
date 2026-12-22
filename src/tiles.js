import { TilesRenderer } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin, ImageOverlayPlugin, QuantizedMeshPlugin, XYZTilesOverlay, UnloadTilesPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { ecefToWorld } from './geo.js';
import { BUILDINGS, ORTHO_URL, TERRAIN_URL } from './config.js';
import dracoJs from 'virtual:draco-js'; import dracoWasm from 'virtual:draco-wasm';

function makeDraco() {
  const d = new DRACOLoader(); d.setWorkerLimit(4);
  d._loadLibrary = (url, type) => Promise.resolve(type === 'text' ? dracoJs : dracoWasm.slice().buffer);
  return d;
}
// 8192×8192などの巨大テクスチャを、読み込み時に画質設定の比率まで縮める
function webpSize(u8) {
  const s = (o, n) => String.fromCharCode(...u8.subarray(o, o + n)); if (s(8, 4) !== 'WEBP') return null; const c = s(12, 4);
  if (c === 'VP8X') return [1 + (u8[24] | u8[25] << 8 | u8[26] << 16), 1 + (u8[27] | u8[28] << 8 | u8[29] << 16)];
  if (c === 'VP8 ') return [(u8[26] | u8[27] << 8) & 0x3fff, (u8[28] | u8[29] << 8) & 0x3fff];
  if (c === 'VP8L') { const b = u8[21] | u8[22] << 8 | u8[23] << 16 | u8[24] << 24; return [1 + (b & 0x3fff), 1 + (b >> 14 & 0x3fff)]; }
  return null;
}
class SizedLoader {
  constructor(q) { this.isImageBitmapLoader = true; this.q = q; }
  setCrossOrigin() { return this; } setRequestHeader() { return this; } setWithCredentials() { return this; }
  load(url, ok, _p, err) {
    fetch(url).then(r => r.arrayBuffer()).then(b => {
      const sz = webpSize(new Uint8Array(b, 0, 32)), o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
      if (sz) { const m = Math.max(...sz), k = Math.min(1, Math.max(this.q.texK, 128 / m)); if (k < 1) { o.resizeWidth = Math.max(1, Math.round(sz[0] * k)); o.resizeHeight = Math.max(1, Math.round(sz[1] * k)); o.resizeQuality = 'high'; } }
      return createImageBitmap(new Blob([b], { type: 'image/webp' }), o);
    }).then(ok, e => err && err(e));
  }
}

// 横浜のオルソは z18 まで。広域や配信範囲外は同座標の地理院写真を使う。
// 両方に画像がない海域では地形の色を残し、404 の本文を画像としてデコードしない。
class YokohamaOrtho extends XYZTilesOverlay {
  async fetch(url, options) {
    const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(String(url));
    if (+z >= 10) {
      const photo = await super.fetch(url, options);
      if (photo.status !== 404) return photo;
    }
    if (+z >= 2) {
      const photo = await super.fetch(`https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`, options);
      if (photo.status !== 404) return photo;
    }
    if (!this.empty) {
      const canvas = new OffscreenCanvas(1, 1);
      canvas.getContext('2d').clearRect(0, 0, 1, 1);
      this.empty = canvas.convertToBlob();
    }
    return new Response(await this.empty);
  }
}

export function createTiles({ quality, renderer, buildings, groundMat, onError, onMeta }) {
  const draco = makeDraco(), sets = []; let first = null;
  const share = (t, errorTarget) => {
    ecefToWorld.decompose(t.group.position, t.group.quaternion, t.group.scale); t.group.updateMatrixWorld(true); t.errorTarget = errorTarget;
    if (first) { t.lruCache = first.lruCache; t.downloadQueue = first.downloadQueue; t.parseQueue = first.parseQueue; t.processNodeQueue = first.processNodeQueue; }
    else { first = t; t.lruCache.maxSize = 4000; t.lruCache.minSize = 2500; t.lruCache.maxBytesSize = quality.lru; t.lruCache.minBytesSize = quality.lru * .75; t.parseQueue.maxJobs = 4; }
  };
  const ter = new TilesRenderer(TERRAIN_URL);
  ter.registerPlugin(new QuantizedMeshPlugin({ useRecommendedSettings: false, generateNormals: true }));
  ter.registerPlugin({ name: 'GROUND', priority: -20, processTileModel(scene) { scene.traverse(o => { if (o.isMesh) { const old = o.material; o.material = groundMat.clone(); o.material.onBeforeCompile = groundMat.onBeforeCompile; o.material.customProgramCacheKey = groundMat.customProgramCacheKey; old.dispose?.(); } }); } });
  ter.registerPlugin(new ImageOverlayPlugin({ renderer, resolution: quality.orthoRes, enableTileSplitting: true, overlays: [
    new YokohamaOrtho({ url: ORTHO_URL, levels: 19, tileDimension: 256 }),
  ] }));
  share(ter, 5); sets.push({ id: 'terrain', t: ter });
  ter.addEventListener('load-error', e => { if (!e.tile) onError('terrain', e.error, true); });

  for (const b of BUILDINGS) {
    if ((b.level || 0) > quality.level) continue;
    const t = new TilesRenderer(b.url);
    t.registerPlugin(new GLTFExtensionsPlugin({ metadata: false, rtc: true, dracoLoader: draco, autoDispose: false, plugins: [parser => { parser.textureLoader = new SizedLoader(quality); return { name: 'SIZED_TEXTURES' }; }] }));
    t.registerPlugin({ name: 'CITY', priority: -20, processTileModel(scene) { const n = buildings.process(scene, !!b.plain); onMeta?.(b.id, n); } });
    share(t, b.error); sets.push({ id: b.id, t, need: b.need });
    let got = false; t.addEventListener('load-tileset', () => { got = true; });
    t.addEventListener('load-error', e => { if (!got) onError(b.id, e.error, b.need); });
  }
  return {
    sets, terrain: ter,
    update(cams) { for (const { t } of sets) { for (const c of cams) { t.setCamera(c); t.setResolution(c, c.userData.w, c.userData.h); } t.update(); } },
    dropCamera(c) { for (const { t } of sets) t.deleteCamera(c); },
    progress() { let q = 0, l = 0, act = 0; for (const { t } of sets) { const s = t.stats; q += s.queued + s.downloading + s.parsing; act += s.downloading + s.parsing + s.queued; l += s.loaded; } return { loaded: l, pending: q, act }; },
  };
}
export { UnloadTilesPlugin };
