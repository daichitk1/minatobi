"""隣の行政区域から見える建物と、飛行範囲内にある橋梁モデルの目録を作る。"""
import argparse
import json
import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import catalog as cat


def distances(bounds,lon,lat):
    west,south,east,north=bounds.T[:4]
    dx=np.maximum(0,np.maximum(west-lon,lon-east))*111320*math.cos(math.radians(lat))
    dz=np.maximum(0,np.maximum(south-lat,lat-north))*111000
    return np.hypot(dx,dz)


def by_pad(bounds,a):
    theta=math.radians(a['angle'])
    x=a['lon']+a['radius']*math.cos(theta)/(111320*math.cos(math.radians(a['lat']))*1.0016)
    y=a['lat']-a['radius']*math.sin(theta)/110948
    close=distances(bounds,x,y)<130
    return bool(close.any() and bounds[close,5].max()-a['sea']>a['deck']-8)


def surround(code,a,areas,bounds):
    # 境界をまたぐ駅や川の付近では、行政区域単位での不自然な切れ目を減らす。
    f=cat.FEATURES.get(code,[])
    fixed=f[8:]
    sights=f[6:8] or cat.PLACES.get(code,[])
    priority=[]
    for other,b in areas.items():
        if other==code or other in fixed:
            continue
        if abs(a['lon']-b['lon'])>.6 or abs(a['lat']-b['lat'])>.6:
            continue
        regions=bounds[other]
        d=distances(regions,a['lon'],a['lat'])
        near=d.min()
        if other==cat.ACROSS.get(code):
            priority.append((0,False,-1,other))
            continue
        if near>a['radius']+160 or by_pad(regions,a):
            continue
        visible=any(distances(regions,p[1],p[2]).min()<100 for p in sights)
        if not visible and (near>a['radius'] or fixed):
            continue
        # 目印が別の街にある場合は軽量画質でも含める。遠い街は標準画質以上。
        quality=int(not visible and near>650)
        priority.append((quality,not visible,near,other))
    return [[k,q] for q,_,_,k in sorted(priority)[:max(0,2-len(fixed))]]


def bridges_for(a,bridges):
    choices=[]
    for t,bounds in bridges:
        if (t['city_code'] or t['pref_code']) not in (a['cityCode'],a['cityCode'][:2]):
            continue
        near=distances(bounds,a['lon'],a['lat'])
        count=int((near<a['radius']+650).sum())
        if not count or by_pad(bounds,a):
            continue
        # 同一の橋を異なる詳細度で二重に表示しない。
        choices.append((round(float(near.min())/100),-count,-int(t['lod']),t['id']))
    return min(choices)[-1] if choices else None


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=cat.CACHE)
    args=parser.parse_args()
    cat.CACHE=args.cache
    areas=json.loads((cat.ROOT/'src/areas.json').read_text())
    items=json.loads(cat.fetch('datacatalog_plateau-datasets',cat.SOURCE))['datasets']
    water=[t for t in items if t['type_en']=='brid' and t['format']=='3D Tiles' and t['texture']]
    _,selected,_=cat.datasets(items)
    by_id={t['id']:t for t in items}
    with ThreadPoolExecutor(3) as pool:
        bridges=list(zip(water,pool.map(cat.bounds,water)))
        def buildings(k):
            return cat.bounds(selected[k])
        bounds=dict(zip(areas,pool.map(buildings,areas)))
    views={}
    structures={}
    for code,a in areas.items():
        adjacent=surround(code,a,areas,bounds)
        bridge=bridges_for(a,bridges)
        if not adjacent and not bridge:
            continue
        views[code]={}
        if adjacent:
            views[code]['adjacent']=adjacent
        if bridge:
            views[code]['bridge']=bridge
            record=by_id[bridge]
            structures[bridge]={'url':record['url'],'level':int(record['file_size']>80e6)}
    data={'views':views,'structures':structures}
    (cat.ROOT/'src/scenery.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(len(views),'地域に追加の背景',len(structures),'件の橋梁データ')


if __name__=='__main__':
    main()
