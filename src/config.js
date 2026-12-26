import { current, regional, areasByCode } from './destinations.js';
import scenery from './scenery.json' with {type:'json'};

// ローカル座標は x=東, y=上, z=南。高さは楕円体高、単位はメートル。
export const ORIGIN = { lon:current.lon, lat:current.lat };
export const SEA_Y = current.sea;
export const EARTH_R = 6371000;
const angle = current.angle * Math.PI / 180;
export const PAD = regional ? {
  lon:ORIGIN.lon + current.radius * Math.cos(angle) / (111320 * Math.cos(ORIGIN.lat * Math.PI / 180) * 1.0016),
  lat:ORIGIN.lat - current.radius * Math.sin(angle) / 110948,
  y:SEA_Y + current.deck,
} : { lon: 139.63743, lat: 35.4632, y: 39.6 };

const API = 'https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/';
function surroundings(d) {
  const districts=[d.code,...d.neighbors].map((id,i)=>({
    ...areasByCode.get(id),id,error:i===0 ? 22 : 42,need:i===0,
  }));
  const extra=scenery.views[d.code];
  for(const [id,level] of extra?.adjacent || []){
    const a=areasByCode.get(id);
    districts.push({id,level,source:a.source,url:a.simple || a.url,glb:a.glb,error:56,need:false});
  }
  if(extra?.bridge)districts.push({id:'bridge',...scenery.structures[extra.bridge],error:28,plain:true,need:false});
  return districts;
}
export const BUILDINGS = regional ? surroundings(current) : [
  // lod3版は「LOD3がある棟はLOD3、ほかはLOD2/LOD1」の上位互換
  { id: 'nishi', url: API + '14103-bldg-lod3-texture-latest/tileset.json', error: 14, need: true },
  { id: 'naka', url: API + '14104-bldg-lod3-texture-latest/tileset.json', error: 20, need: true },
  // 遠景。テクスチャのないLOD1で街並みの輪郭と明かりだけを足す
  { id: 'kanagawa', url: API + '14102-bldg-lod1-texture-latest/tileset.json', error: 34, level: 1 },
  { id: 'hodogaya', url: API + '14106-bldg-lod1-texture-latest/tileset.json', error: 34, level: 1 },
  { id: 'minami', url: API + '14105-bldg-lod1-texture-latest/tileset.json', error: 34, level: 1 },
  // 橋は「最新」の合成URLが空を返すため、2024年度データの実体を直接指定（2026-12-22確認）
  { id: 'bridge', url: 'https://assets.cms.plateau.reearth.io/assets/6a/6d2bb2-910d-4e78-be9e-b4ac169610d0/14100_yokohama-shi_city_2024_citygml_2_op_brid_3dtiles_lod2/tileset.json', error: 24, plain: true },
];
export const TERRAIN_URL = 'https://tile.plateauview.mlit.go.jp/terrain/layer.json';
export const ORTHO_URL = 'https://tile.plateauview.mlit.go.jp/tiles/plateau-ortho-2023/{z}/{x}/{y}.png';
export const DEM_URL = (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/${regional ? 'dem_png' : 'dem5a_png'}/${z}/${x}/${y}.png`;

// texK: 元の写真テクスチャを縮める比率。原寸だと横浜だけでGPUメモリ10GBを超える
export const QUALITY = {
  low:    { label: '軽い', level: 0, texK: 1 / 8, pr: 0.8,  msaa: 0, clouds: null,     refl: 0.33, orthoRes: 256, lru: 0.9e9 },
  medium: { label: '標準', level: 1, texK: 1 / 4, pr: 1.0,  msaa: 0, clouds: 'low',    refl: 0.5,  orthoRes: 256, lru: 2.2e9 },
  high:   { label: '高い', level: 1, texK: 0.36,  pr: 1.25, msaa: 4, clouds: 'medium', refl: 0.6,  orthoRes: 512, lru: 4.2e9 },
};
