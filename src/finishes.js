import { SRGBColorSpace, TextureLoader } from 'three';
import facades from './assets/facades.webp';
import roofs from './assets/roofs.webp';
import service from './assets/service.webp';

// 創作した正面・側面・出入り口の外壁18種と陸屋根4種。街の選択後に一度だけ読み、全棟で共有する。
// 読み込みに失敗した場合も、それぞれの面の従来の描画を使える。
export async function loadFinishes({uniforms,anisotropy}) {
  const loader=new TextureLoader();
  async function install(key,url) {
    const slot=uniforms[key]={value:null};
    const ready=uniforms[key+'Ready']={value:false};
    const t=await loader.loadAsync(url);
    t.colorSpace=SRGBColorSpace;
    t.flipY=false;
    t.anisotropy=Math.min(4,anisotropy);
    slot.value=t;
    ready.value=true;
    return t.image.width;
  }
  const [walls,roofsPx,sides]=await Promise.all([
    install('uFacades',facades),install('uRoofs',roofs),install('uService',service)
  ]);
  return {walls,roofs:roofsPx,sides};
}
