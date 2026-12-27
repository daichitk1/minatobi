// 配信サービスで建築物を取得できない地域に使う TilesRenderer の拡張。
import archives from './archives.json' with { type:'json' };

// 開くのは ZIP 中の建築物フォルダに相当する一続きの範囲のみ。
// 単一 Range に対応しない配信元からは ZIP を一度だけ受け取り、該当部分を切り出す。
export function archiveTiles(d) {
  const {start,end,size,files}=archives[d.id];
  const prefix=d.url+'/';
  let request;
  async function load() {
    const response=await fetch(d.url,{headers:{Range:'bytes='+start+'-'+(end-1)}});
    if(!response.ok)throw Error('配布ファイルを取得できません '+response.status);
    const data=new Uint8Array(await response.arrayBuffer());
    if(response.status===206 && data.length===end-start)return data;
    if(response.status===200 && data.length===size)return data.slice(start,end);
    throw Error('ZIP のサイズが索引と一致しません');
  }
  return {
    name:'ARCHIVE',
    async fetchData(url,options) {
      const path=url.slice(prefix.length);
      if(!url.startsWith(prefix) || !Object.hasOwn(files,path))throw Error('ZIP に該当ファイルがありません '+path);
      const data=await (request ||= load());
      options?.signal?.throwIfAborted();
      const [offset,length,rawLength]=files[path];
      const zip=new Blob([data.subarray(offset-start,offset-start+length)]);
      const stream=zip.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const raw=await new Response(stream).arrayBuffer();
      if(raw.byteLength!==rawLength)throw Error('建物データの展開に失敗しました '+path);
      return new Response(raw);
    },
  };
}

// 香南市だけが読み込む同梱データ。OSM のサーバーへの接続は不要。
export function footprintTiles(d,mask) {
  // 3d-tiles-renderer は拡張子が json で終わると別のタイルセットと解釈する。
  const uri='konan.osm';
  const region=[d.lon-.032,d.lat-.027,d.lon+.032,d.lat+.027].map(v=>v*Math.PI/180);
  region.push(-50,1200);
  return {
    name:'FOOTPRINTS',
    async fetchData(path) {
      if(path===d.url+'tileset.json')return {
        asset:{version:'1.0'},geometricError:0,
        root:{boundingVolume:{region},geometricError:0,refine:'ADD',content:{uri}},
      };
      if(path!==d.url+uri)throw Error('建物データのパスが不正です');
      const {default:data}=await import('./assets/konan.geojson');
      return new Response(data);
    },
    async parseToMesh(bytes) {
      const [module,dem]=await Promise.all([import('./footprints.js'),mask]);
      return module.cityBlock(bytes,dem.heightAt);
    }
  };
}
