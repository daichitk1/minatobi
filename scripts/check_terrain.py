"""実際の航路上の機体と目標の間に地形がかぶらないか標高タイルで検査する。

FLIGHT_SAMPLES=1 npm test でサンプルを更新してから実行。
建物や植生による遮蔽は対象外。航空用途には使用しないこと。
"""
import argparse
import json
import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import catalog


def pad_offsets():
    # extras.js の屋上 (60 m 四方、Y 軸まわりに -0.15 rad) を 5 m 間隔で検査。
    x,z=np.meshgrid(np.linspace(-30,30,13),np.linspace(-30,30,13))
    cs,sn=math.cos(.15),math.sin(.15)
    return np.stack([x*cs-z*sn,x*sn+z*cs,np.zeros_like(x)],axis=-1)


PAD_OFFSETS=pad_offsets()


def tiles(a,points):
    # 航路の座標 (東、南、高度) を Web Mercator z14 の標高画素に変換。
    lat=a['lat']
    lon=a['lon']+points[...,0]/(111320*math.cos(math.radians(lat))*1.0016)
    lat=lat-points[...,1]/110948
    length=256 * 2**14
    return ((lon+180)/360*length).astype(int),((1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*length).astype(int)


def heights(a,points):
    x,y=tiles(a,points)
    result=np.zeros_like(x,dtype=float)
    for u,v in set(zip(x.ravel()//256,y.ravel()//256)):
        mask=(x//256==u)&(y//256==v)
        result[mask]=catalog.dem(u,v,14,True)[y[mask]%256,x[mask]%256]
    return result


def check(a,sample):
    problems=[]
    route=np.asarray(sample['route'])
    ground=heights(a,route[0]+PAD_OFFSETS)
    if not np.isfinite(ground).all() or ground.max()>=a['deck']-5:
        problems.append('発着場の地面を確認')
    if (route[:,2]-np.nan_to_num(heights(a,route))).min()<3:
        problems.append('航路上の標高を確認')
    for goal in sample['goals']:
        start=np.array(goal['frames'])[:,None,:]
        end=np.array([goal['x'],goal['z'],goal['h']])
        rays=start+np.arange(0,1,.008)[None,:,None]*(end-start)
        # 水面の標高は 0 m として扱う。
        clearance=(rays[:,:,2]-np.nan_to_num(heights(a,rays))).min()
        if clearance < -1:
            problems.append(goal['label']+' '+str(round(float(clearance),1))+'m')
    return problems


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=catalog.CACHE)
    parser.add_argument('--samples',type=Path,default=Path('shots/flight-paths.json'))
    args=parser.parse_args()
    catalog.CACHE=args.cache
    areas=json.loads((catalog.ROOT/'src/areas.json').read_text())
    traces=json.loads(args.samples.read_text())
    if traces.keys()!=areas.keys():
        raise ValueError('航路サンプルを更新してください')
    def run(code):
        return code,check(areas[code],traces[code])
    with ThreadPoolExecutor(2) as pool:
        issues=[(code,p) for code,p in pool.map(run,areas) if p]
    if issues:
        raise SystemExit(str(issues))
    print(len(areas),'地域の発着場・航路・案内地点の見通しを確認')


if __name__=='__main__':
    main()
