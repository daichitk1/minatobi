import { Matrix4, TextureSource, Texture, Vector3 } from 'three';
import { ecefToWorld } from './geo.js';

// 配信された JPEG/WebP のまま保持し、視野内で大きく写る棟にだけ高精細な写真を展開する。
// 通常の縮小版は 3D Tiles の管理下に残し、見えなくなったらその場で元に戻せるようにする。
export function releaseImage(texture) {
  const bitmap=texture.image;
  if(!bitmap?.close)return;
  texture.source.data={width:bitmap.width,height:bitmap.height};
  bitmap.close();
  texture.onUpdate=null;
}

const m=new Matrix4(),point=new Vector3();

export function screenScore(sphere,camera) {
  const p=point.copy(sphere.center).applyMatrix4(camera.matrixWorldInverse);
  const r=sphere.radius, z=-p.z;
  if(!(r>0) || z+r<camera.near || z-r>3500)return 0;
  const distance=Math.max(z,1), projection=camera.projectionMatrix.elements;
  const dx=Math.max(0,Math.abs(p.x)-r)*projection[0]/distance;
  const dy=Math.max(0,Math.abs(p.y)-r)*projection[5]/distance;
  if(dx>1.04 || dy>1.04)return 0;
  const extent=r*projection[5]/distance;
  // ビル群の後ろにある遠景や、視界の端で切れる棟に偏らないようにする。
  return Math.min(extent,1.2)/(1+1.68*(dx*dx+dy*dy));
}

export class FocusPhotos {
  constructor(quality) {
    const high=quality.texK>=.5, medium=quality.level>0;
    this.side=high?4096:medium?3072:2048;
    this.maxSource=quality.compact ? 0 : high?256e6:medium?160e6:96e6;
    this.maxPixels=quality.compact ? 0 : high?80e6:medium?46e6:21e6;
    this.original=new WeakMap();
    this.records=new Set();
    this.bytes=0;
    this.stats={pending:0,count:0,pixels:0,bytes:0,failed:0};
    this.queue=[];
    this.frame=0;
  }

  remember(image,blob,dimensions) {
    if(this.maxSource && dimensions && Math.max(...dimensions)>Math.max(image.width,image.height)*1.2)
      this.original.set(image,{blob,dimensions});
  }

  register(scene,visible,tile) {
    if(!this.maxSource)return;
    const groups=new Map();
    scene.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const base=mesh.material.map;
      const source=base && this.original.get(base.image);
      if(!source)return;
      let rec=groups.get(base);
      if(!rec){
        const [width,height]=source.dimensions;
        const k=Math.min(1,this.side/Math.max(width,height));
        const w=Math.max(1,Math.round(width*k)),h=Math.max(1,Math.round(height*k));
        if(w*h<base.image.width*base.image.height*1.36)return;
        rec={base,w,h,source,visible,tile,surfaces:[],pixels:w*h,score:0};
        groups.set(base,rec);
      }
      const geometry=mesh.geometry;
      if(!geometry.boundingSphere)geometry.computeBoundingSphere();
      m.multiplyMatrices(ecefToWorld,mesh.matrixWorld);
      const sphere=geometry.boundingSphere.clone().applyMatrix4(m);
      rec.surfaces.push({mat:mesh.material,sphere});
    });
    for(const rec of groups.values()){
      this.records.add(rec);
      this.bytes+=rec.source.blob.size;
      rec.dispose=()=>this.remove(rec);
      rec.base.addEventListener('dispose',rec.dispose);
    }
  }

  demote(rec) {
    rec.wanted=false;
    if(!rec.sharp)return;
    for(const {mat} of rec.surfaces)mat.map=rec.base;
    rec.sharp.image?.close?.();
    rec.sharp.dispose();
    rec.sharp=null;
    this.stats.count--;
    this.stats.pixels-=rec.pixels;
  }

  remove(rec) {
    if(!this.records.delete(rec))return;
    this.demote(rec);
    rec.base.removeEventListener('dispose',rec.dispose);
    this.bytes-=rec.source.blob.size;
    rec.source=null;
    this.stats.bytes=this.bytes;
  }

  async refine(rec) {
    this.stats.pending++;
    rec.busy=true;
    try {
      const bitmap=await createImageBitmap(rec.source.blob,{
        colorSpaceConversion:'none',premultiplyAlpha:'none',resizeQuality:'high',
        resizeWidth:rec.w,resizeHeight:rec.h,
      });
      if(!rec.wanted || !this.records.has(rec)){bitmap.close();return;}
      // 新旧の Texture で Source を共有すると、切替時に縮小版まで上書きしてしまう。
      const sharp=new Texture().copy({...rec.base,source:new TextureSource(bitmap)});
      sharp.onUpdate=releaseImage;
      rec.sharp=sharp;
      for(const {mat} of rec.surfaces)mat.map=sharp;
      this.stats.count++;
      this.stats.pixels+=rec.pixels;
    } catch {
      this.stats.failed++;
      this.remove(rec);
    } finally {
      this.stats.pending--;
      rec.busy=false;
      this.pump();
    }
  }

  pump(){
    while(this.queue.length && this.stats.pending<2){
      const rec=this.queue.pop();
      if(rec.wanted && !rec.sharp && !rec.busy)this.refine(rec);
    }
  }

  update(camera,loading) {
    if(!this.maxSource || !this.records.size)return;
    if(++this.frame%8 && this.bytes<=this.maxSource)return;
    const candidates=[];
    for(const rec of this.records){
      rec.score=0;
      rec.inView=rec.visible.has(rec.tile);
      // 兄弟タイルを待っている間も、新しく届いた手前の棟は捨てない。
      if(rec.inView || this.bytes>this.maxSource) {
        for(const {sphere} of rec.surfaces)rec.score=Math.max(rec.score,screenScore(sphere,camera));
      }
      if(!rec.inView)rec.score*=.46;
      // 多少の揺れでは貼り替えない。似た大きさなら軽いテクスチャを優先する。
      if(rec.sharp||rec.busy)rec.score*=1.28;
      rec.score/=Math.pow(rec.pixels/4e6,.23);
      candidates.push(rec);
    }
    candidates.sort((a,b)=>b.score-a.score);
    let free=this.maxPixels;
    for(const rec of candidates){
      if(!rec.inView || rec.score<.038 || rec.pixels>free){
        this.demote(rec);
        continue;
      }
      rec.wanted=true;
      free-=rec.pixels;
    }
    // GPU 側だけでなく、縮小前の圧縮画像の保持量も画質別の上限に収める。
    for(let i=candidates.length-1;i>=0 && this.bytes>this.maxSource;i--)this.remove(candidates[i]);
    this.stats.bytes=this.bytes;
    this.queue=loading?[]:candidates.filter(rec=>rec.wanted && !rec.sharp && !rec.busy).reverse();
    this.pump();
  }
}
