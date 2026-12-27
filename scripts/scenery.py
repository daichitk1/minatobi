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
        # 遠景が始まる位置まで切れ目を作らない。固定の隣接地域が既にある便でも
        # 反対岸を別の区が占めることがある（例・大通公園から見た豊平区）。
        if not visible and near>=a['radius']+40:
            continue
        # 軽量画質では、案内地点と離れた隣接地域も、まず遠景の枠を使って表示する。
        quality=int(not visible and near>650)
        priority.append((quality,not visible,near,other))
    return [[k,q] for q,_,_,k in sorted(priority)]


def skyline(code,a,areas,bounds,excluded,large):
    # 空中から見える数km先の都市部も補う。周遊の範囲外だけを対象にし、
    # 既に表示する区域や、軽量な外形が用意されていない多階層 GLB は除く。
    priority=[]
    for k,d in areas.items():
        if k==code or k in excluded or k in large or d.get('source'):
            continue
        if d.get('glb') and not d.get('simple'):
            continue
        if abs(a['lat']-d['lat'])>.55 or abs(a['lon']-d['lon'])>.65:
            continue
        regions=bounds[k]
        delta=distances(regions,a['lon'],a['lat'])
        distance=delta.min()
        if distance<a['radius']+40 or distance>8500:
            continue
        visible=regions[delta<10500]
        # 整備範囲が広く高さのある市街地を優先。
        height=float((visible[:,5]-visible[:,4]).max())
        if distance>4400 and height<58:
            continue
        priority.append((distance-min(1700,height*9)-min(450,len(visible)*8),k))
    return [k for _,k in sorted(priority)[:8]]


def compact_model(main,coarse,box):
    # 1棟単位に分割されたLOD3は、遠景の住宅を表示するだけで数千回の描画が必要。
    # 同一年度で上端も揃う場合は、軽量・標準画質用に街区単位の写真付きLOD2を選ぶ。
    if len(box)<1500 or not coarse or coarse['file_size']>250e6 or not coarse['texture']:
        return None
    if main.get('year')!=coarse.get('year'):
        return None
    other=cat.bounds(coarse)
    if len(other)>.4*len(box) or abs(other[:,5].max()-box[:,5].max())>1:
        return None
    return coarse['url']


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
    horizons={}
    structures={}
    balanced={}
    large={k for k,a in areas.items() if by_id.get(k+'_bldg_lod1',{}).get('file_size',0)>250e6}
    for code,a in areas.items():
        if a['lod']==3 and not a.get('glb'):
            url=compact_model(selected[code],by_id.get(code+'_bldg_lod2'),bounds[code])
            if url:
                balanced[code]=url
        adjacent=surround(code,a,areas,bounds)
        bridge=bridges_for(a,bridges)
        fixed=cat.FEATURES.get(code,[])[8:]
        background=skyline(code,a,areas,bounds,{*fixed,*(k for k,_ in adjacent)},large)
        if background:
            horizons[code]=background
        if not adjacent and not bridge:
            continue
        views[code]={}
        if adjacent:
            views[code]['adjacent']=adjacent
        if bridge:
            views[code]['bridge']=bridge
            record=by_id[bridge]
            structures[bridge]={'url':record['url'],'level':int(record['file_size']>80e6)}
    data={'views':views,'structures':structures,'balanced':balanced}
    print('街区単位の写真付きLOD2',list(balanced))
    (cat.ROOT/'src/horizon.json').write_text(json.dumps(horizons,indent=2)+'\n')
    print(len(horizons),'地域に遠景')
    (cat.ROOT/'src/scenery.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(len(views),'地域に追加の背景',len(structures),'件の橋梁データ')


if __name__=='__main__':
    main()
