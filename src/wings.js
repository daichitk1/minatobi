// 住宅の壁を棟の座標系に写し、直交する外壁を持つ棟を長方形に分ける。
// 直交性、屋上面積が一致しなければ立体化しない。切り欠きや中庭は埋めない。
export function roofWings(q) {
  const rim=q.rim;
  if(!rim || rim.length<30 || rim.length>96)return [];
  const u=[],v=[];
  for(let i=0;i<rim.length;i+=3) {
    const x=rim[i]-q.x,z=rim[i+2]-q.z;
    u.push(x*q.dx+z*q.dz);
    v.push(z*q.dx-x*q.dz);
  }
  const stops=values=>{
    const out=[];
    for(const value of [...values].sort((a,b)=>a-b)){
      if(!out.length || value-out.at(-1)>.145)out.push(value);
    }
    return out;
  };
  const xs=stops(u),zs=stops(v);
  const w=xs.length-1,d=zs.length-1;
  if(w<1||d<1||w>5||d>5)return [];
  for(let i=0;i<u.length;i+=2){
    const du=Math.abs(u[i]-u[i+1]),dv=Math.abs(v[i]-v[i+1]);
    if(Math.min(du,dv)>.145)return [];
  }
  let area=0,all=0;
  const rows=[];
  // 各区間で内外を判定し、建物があるセルだけをビット列にする。
  for(let j=0;j<d;j++){
    const z=(zs[j]+zs[j+1])/2;
    let row=0;
    for(let i=0;i<w;i++){
      const x=(xs[i]+xs[i+1])/2;
      let inside=false;
      for(let k=0;k<v.length;k+=2) {
        if((v[k]>z)!==(v[k+1]>z) && u[k]>x)inside=!inside;
      }
      if(inside){
        row|=1<<i;
        area+=(xs[i+1]-xs[i])*(zs[j+1]-zs[j]);
      }
    }
    all|=row<<(w*j);
    rows.push(row);
  }
  if(area<18 || Math.abs(area-q.topArea)>.024*q.topArea)return [];
  // 外形内でこれ以上広げられない長方形を列挙。全て同じ勾配にすることで、
  // L字・T字で隣り合う寄棟の交線が谷になる。
  let covered=0;
  const wings=[];
  for(let z0=0;z0<d;z0++){
    let columns=(1<<w)-1;
    for(let z1=z0;z1<d;z1++){
      columns&=rows[z1];
      if(!columns)break;
      for(let i=0;i<w;){
        if(!(columns&(1<<i))){i++;continue;}
        const x0=i;
        while(columns&(1<<i))i++;
        const mask=(1<<i)-(1<<x0);
        if((rows[z0-1]&mask)===mask || (rows[z1+1]&mask)===mask)continue;
        const width=xs[i]-xs[x0],depth=zs[z1+1]-zs[z0];
        if(Math.min(width,depth)<2.35)continue;
        for(let z=z0;z<=z1;z++)covered|=mask<<(z*w);
        wings.push([(xs[x0]+xs[i])/2,(zs[z0]+zs[z1+1])/2,width/2,depth/2]);
      }
    }
  }
  return covered===all && wings.length<=5?wings:[];
}
