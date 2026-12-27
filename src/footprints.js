// OSM に取り込まれた PLATEAU 由来の高さと建物外形を使い、地形に合わせて立体化。
import { BufferGeometry, Float32BufferAttribute, Mesh, ShapeUtils, Vector2 } from 'three';
import { SEA_Y } from './config.js';
import { toLocal,worldToECEF,drop } from './geo.js';

export function cityBlock(bytes, heightAt) {
  const {features}=JSON.parse(new TextDecoder().decode(bytes));
  const positions=[],ids=[];
  const foundationDepth=3;
  for (const [id,f] of features.entries()) {
    const polygon=f.geometry.coordinates[0].slice(0,-1).map(([lon,lat])=>{
      const p=toLocal(lon,lat,0);
      return new Vector2(p.x,p.z);
    });
    const center=polygon.reduce((p,v)=>p.add(v),new Vector2()).divideScalar(polygon.length);
    const ground=heightAt(center.x,center.y);
    const floor=SEA_Y+(Number.isFinite(ground)?ground:f.properties.ele)-drop(center.x,center.y);
    const roof=floor+f.properties.height;
    // 坂道の低い側で壁が宙に浮かないよう、地面の下まで壁を延長する。
    const base=floor-foundationDepth;
    const vertex=(v,h)=>{ positions.push(v.x,h,v.y); ids.push(id); };
    for(const [a,b,c] of ShapeUtils.triangulateShape(polygon,[])){
      vertex(polygon[c],roof);vertex(polygon[b],roof);vertex(polygon[a],roof);
    }
    for(let j=0;j<polygon.length;j++){
      const a=polygon[j],b=polygon[(j+1)%polygon.length];
      vertex(a,base);vertex(b,roof);vertex(b,base);
      vertex(a,base);vertex(a,roof);vertex(b,roof);
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('_batchid',new Float32BufferAttribute(ids,1));
  geometry.computeVertexNormals();
  const mesh=new Mesh(geometry);
  mesh.userData.foundationDepth=foundationDepth;
  mesh.matrixAutoUpdate=false;
  mesh.matrix.copy(worldToECEF);
  return mesh;
}
