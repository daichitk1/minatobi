import { archiveTiles, footprintTiles } from './alternateTiles.js';
import { FocusPhotos } from './focus.js';
import { inTerrainMap } from './cityLight.js';
import { imageSize } from './imageSize.js';
import { TilesRenderer } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin, ImageOverlayPlugin, QuantizedMeshPlugin, XYZTilesOverlay, UnloadTilesPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { ecefToWorld } from './geo.js';
import { QUALITY, buildingsForQuality, ORTHO_URL, TERRAIN_URL } from './config.js';
import dracoJs from 'virtual:draco-js'; import dracoWasm from 'virtual:draco-wasm';

function makeDraco() {
  const d = new DRACOLoader(); d.setWorkerLimit(4);
  d._loadLibrary = (url, type) => Promise.resolve(type === 'text' ? dracoJs : dracoWasm.slice().buffer);
  return d;
}
// 8192×8192などの巨大テクスチャを、読み込み時に画質設定の比率まで縮める
class SizedLoader {
  constructor(q,focus) { this.isImageBitmapLoader = true; this.q = q; this.focus=focus; }
  setCrossOrigin() { return this; } setRequestHeader() { return this; } setWithCredentials() { return this; }
  load(url, ok, _p, err) {
    fetch(url).then(r => r.blob()).then(async blob => {
      const sz = imageSize(new Uint8Array(await blob.arrayBuffer())), o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
      if (sz?.[0] && sz[1]) { const m = Math.max(...sz), k = Math.min(1, Math.max(this.q.texK, 128 / m)); if (k < 1) { o.resizeWidth = Math.max(1, Math.round(sz[0] * k)); o.resizeHeight = Math.max(1, Math.round(sz[1] * k)); o.resizeQuality = 'high'; } }
      const image=await createImageBitmap(blob,o);
      this.focus.remember(image,blob,sz);
      return image;
    }).then(ok, e => err && err(e));
  }
}

// 横浜のオルソは z18 まで。広域や配信範囲外は同座標の地理院写真を使う。
// 両方に画像がない海域では地形の色を残し、404 の本文を画像としてデコードしない。
class Ortho extends XYZTilesOverlay {
  async fetch(url, options) {
    const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(String(url));
    if (+z >= 10) {
      const photo = await super.fetch(url, options);
      if (photo.ok) return photo;
    }
    if (+z >= 2) {
      const photo = await super.fetch(`https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`, options);
      if (photo.ok) return photo;
    }
    if (!this.empty) {
      const canvas = new OffscreenCanvas(1, 1);
      canvas.getContext('2d').clearRect(0, 0, 1, 1);
      this.empty = canvas.convertToBlob();
    }
    return new Response(await this.empty);
  }
}

export function createTiles({ quality, renderer, buildings, groundMat, waterMask, onError, onMeta }) {
  const focus=new FocusPhotos(quality);
  const draco = makeDraco(), sets = []; let first = null;
  const share = (t, errorTarget) => {
    ecefToWorld.decompose(t.group.position, t.group.quaternion, t.group.scale); t.group.updateMatrixWorld(true); t.errorTarget = errorTarget;
    if (first) { t.lruCache = first.lruCache; t.downloadQueue = first.downloadQueue; t.parseQueue = first.parseQueue; t.processNodeQueue = first.processNodeQueue; }
    else { first = t; t.lruCache.maxSize = 4000; t.lruCache.minSize = 2500; t.lruCache.maxBytesSize = quality.lru; t.lruCache.minBytesSize = quality.lru * .75; t.parseQueue.maxJobs = 4; }
  };
  const ter = new TilesRenderer(TERRAIN_URL);
  ter.registerPlugin(new QuantizedMeshPlugin({ useRecommendedSettings: false, generateNormals: true }));
  ter.registerPlugin({ name: 'GROUND', priority: -20, processTileModel(scene) {
    scene.traverse(o => {
      if(!o.isMesh)return;
      inTerrainMap(o);
      const old = o.material;
      o.material = groundMat.clone();
      o.material.onBeforeCompile = groundMat.onBeforeCompile;
      o.material.customProgramCacheKey = groundMat.customProgramCacheKey;
      old.dispose?.();
    });
  } });
  ter.registerPlugin(new ImageOverlayPlugin({ renderer, resolution: quality.orthoRes, enableTileSplitting: true, overlays: [
    new Ortho({ url: ORTHO_URL, levels: 19, tileDimension: 256 }),
  ] }));
  share(ter, quality.level===0 ? 3.75 : 3.0); sets.push({ id: 'terrain', t: ter });
  ter.addEventListener('load-error', e => { if (!e.tile) onError('terrain', e.error, true); });

  for (const b of buildingsForQuality(quality)) {
    // 3D Tiles 1.1 の多階層 GLB は、上野だけでも数百枚の写真を同時に展開する。
    // 地形タイルをメモリから追い出さないよう、遠景と軽量画質には LOD1 を使う。
    const simple = (!b.need && (b.glb || quality !== QUALITY.high)) || (b.glb && quality.level===0);
    const balanced=b.balanced && quality!==QUALITY.high;
    const root=b.source==='archive' ? b.url+'/tileset.json' : b.source==='osm' ? b.url+'tileset.json' :
      balanced ? b.balanced : simple && b.simple ? b.simple : b.url;
    const t = new TilesRenderer(root);
    if(b.source==='archive')t.registerPlugin(archiveTiles(b));
    if(b.source==='osm')t.registerPlugin(footprintTiles(b,waterMask));
    if (b.glb||b.distant) {
      t.loadSiblings = false;
      t.loadAncestors = false;
    }
    const texture = b.glb ? { texK: quality === QUALITY.high ? 1 / 4 : 1 / 6 } : quality;
    t.registerPlugin(new GLTFExtensionsPlugin({
      // 3D Tiles 1.1 は b3dm の Batch Table ではなく GLB 内の属性表に用途や階数を持つ。
      metadata:!!b.glb&&!b.distant,rtc:true,dracoLoader:draco,autoDispose:false,
      plugins:[parser=>{parser.textureLoader=new SizedLoader(texture,focus);return {name:'SIZED_TEXTURES'};}],
    }));
    t.registerPlugin({ name: 'CITY', priority: -20, processTileModel(scene,tile) {
      const n=buildings.process(scene,!!b.plain,!!b.distant);
      if(!b.distant&&!b.plain)focus.register(scene,t.visibleTiles,tile);
      onMeta?.(b.id,n);
    } });
    // 高さの低い建物も残す。粗い階層のままだと幹線道路沿いだけが点在して見える。
    const detail = b.distant ? (b.glb ? 21 : b.adjacent ? 28 : quality.level===0 ? 43 : 34) : b.plain ? b.error : !b.need ? (b.glb ? 16 : 25) :
      b.glb ? 16 : Math.min(b.error, quality.level===0 ? 22 : 16);
    share(t, detail); sets.push({ id: b.id, t, need: b.need });
    let got = false; t.addEventListener('load-tileset', () => { got = true; });
    t.addEventListener('load-error', e => { if (!got) onError(b.id, e.error, b.need); });
  }
  return {
    sets, terrain: ter, focus:focus.stats,
    update(cams) {
      let busy=0;
      for(const {t} of sets) {
        for(const c of cams){t.setCamera(c); t.setResolution(c,c.userData.w,c.userData.h);}
        t.update();
        busy+=t.stats.queued+t.stats.downloading+t.stats.parsing;
      }
      focus.update(cams[0],busy>24);
    },
    dropCamera(c) { for (const { t } of sets) t.deleteCamera(c); },
    progress() {
      let pending=focus.stats.pending,loaded=0;
      for(const {t} of sets){
        pending+=t.stats.queued+t.stats.downloading+t.stats.parsing;
        loaded+=t.stats.loaded;
      }
      return {loaded,pending,act:pending};
    },
  };
}
export { UnloadTilesPlugin };
