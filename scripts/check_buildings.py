"""全国便の経路と、目印付近の建物・橋のモデルの高さを照合する。Python 3、NumPy、Pillow、DracoPy。"""
import argparse
import json
import math
import struct
import urllib.parse
from functools import lru_cache
from pathlib import Path

import numpy as np
import catalog as cat
import check_tiles
import konan

# 0.5 秒間の移動距離の半分と、回転翼・座標変換の余裕を含む。単位は m。
# 補景の張り出しは最大1.22m、屋上設備は最大5.4m。屋根ごと上限を取って照合する。
SIDE=22.5
ABOVE=16


def detailed_bounds(raw,a):
    """タイルの上端が離れた山頂を含む場合に、航路に近い棟の上端だけを求める。"""
    import DracoPy
    magic,version,length,fj,fb,bj,bb=struct.unpack_from('<4s6I',raw)
    if (magic,version,length)!=(b'b3dm',1,len(raw)):
        raise ValueError('詳細検査が未対応の建物形式です')
    header=json.loads(raw[28:28+fj])
    glb=28+fj+fb+bj+bb
    json_size=struct.unpack_from('<I',raw,glb+12)[0]
    spec=json.loads(raw[glb+20:glb+20+json_size])
    if (spec['nodes']!=[{'mesh':0}] or not spec['meshes'][0]['primitives'] or
            'RTC_CENTER' in header or 'CESIUM_RTC' not in spec.get('extensions',{})):
        raise ValueError('座標変換を確認してください')
    # 写真付きの面と単色面で primitive が分かれていても棟IDは共通。
    points=[]
    batches=[]
    for primitive in spec['meshes'][0]['primitives']:
        ext=primitive['extensions']['KHR_draco_mesh_compression']
        view=spec['bufferViews'][ext['bufferView']]
        start=glb+28+json_size+view.get('byteOffset',0)
        mesh=DracoPy.decode(raw[start:start+view['byteLength']])
        batches.append(mesh.get_attribute_by_unique_id(ext['attributes']['_BATCHID'])['data'].ravel().astype(int))
        points.append(mesh.points)
    ids=np.concatenate(batches)
    # Three.js と同じく glTF の上方向を Y から Z にして ECEF に変換。
    pos=np.concatenate(points)[:,[0,2,1]].astype(float)
    pos[:,1]*=-1
    pos+=spec['extensions']['CESIUM_RTC']['center']
    lat,lon=map(math.radians,(a['lat'],a['lon']))
    s,c=math.sin(lat),math.cos(lat)
    u,v=math.sin(lon),math.cos(lon)
    f=0.00669437999014
    n=6378137/math.sqrt(1-f*s*s)
    origin=[n*c*v,n*c*u,n*(1-f)*s]
    # 東・南・上、飛行の基準点からのローカル座標。
    local=(pos-origin)@np.array([[-u,v,0],[s*v,s*u,-c],[c*v,c*u,s]]).T
    local[:,2]-=a['sea']
    size=header['BATCH_LENGTH']
    if not (np.isfinite(local).all() and ids.min()>=0 and ids.max()<size):
        raise ValueError('頂点または建物 ID が不正です')
    lower=np.full((size,2),np.inf)
    upper=np.full((size,3),-np.inf)
    np.minimum.at(lower,ids,local[:,:2])
    np.maximum.at(upper,ids,local)
    return np.column_stack([lower,upper])[np.isfinite(upper[:,2])]


def intersections(route,boxes):
    # 初めに周遊範囲の外側と飛行経路より低い建物を除き、残りだけを各サンプルで判定。
    w,n,e,s,hi=boxes.T
    x,z,h=route.T
    indices=np.flatnonzero((hi>=h.min()-ABOVE)&(w<=x.max()+SIDE)&(n<=z.max()+SIDE)&
                           (e>=x.min()-SIDE)&(s>=z.min()-SIDE))
    found=[]
    for i in range(0,len(indices),512):
        group=indices[i:i+512]
        w,n,e,s,hi=boxes[group].T
        near=(x[:,None]>=w-SIDE)&(x[:,None]<=e+SIDE)&(z[:,None]>=n-SIDE)&(z[:,None]<=s+SIDE)
        found.extend(group[np.any(near&(h[:,None]<=hi+ABOVE),axis=0)])
    return found


def visible_models(k,areas,scenery):
    fixed=[k,*cat.FEATURES.get(k,[])[8:]]
    extra=scenery['views'].get(k,{})
    urls={areas[t]['url'] for t in fixed}
    if k in scenery.get('balanced',{}):
        urls.add(scenery['balanced'][k])
    urls.update(areas[t]['simple'] for t in fixed if (t!=k or areas[t].get('glb')) and 'simple' in areas[t])
    urls.update(areas[t].get('simple',areas[t]['url']) for t,_ in extra.get('adjacent',[]))
    if 'bridge' in extra:
        urls.add(scenery['structures'][extra['bridge']]['url'])
    return sorted(urls)


def check(areas,paths,items,scenery):
    by_url={t['url']:t for t in items}
    for t in cat.datasets(items)[1].values():
        by_url[t['url']]=t

    @lru_cache(24)
    def tiles(url):
        item=by_url[url]
        if item.get('source')=='osm':
            return np.array(list(konan.bounds(areas[item['city_code']]['sea']))),[]
        root=cat.tileset(item)['root']
        src=[node['content'] for node in check_tiles.leaves(root)]
        uri=[urllib.parse.urljoin(url,e.get('uri',e.get('url'))) for e in src]
        return cat.bounds(item),uri

    detail_count=0
    building_count=0
    examined=set()
    errors=[]
    for k,a in areas.items():
        route=np.asarray(paths[k]['route'])
        for url in visible_models(k,areas,scenery):
            b,uri=tiles(url)
            w,s,e,n,_,hi=b.T
            scale=111320*math.cos(math.radians(a['lat']))*1.0016
            boxes=np.column_stack([(w-a['lon'])*scale,(a['lat']-n)*110948,
                                   (e-a['lon'])*scale,(a['lat']-s)*110948,hi-a['sea']])
            if url==a['url']:
                dx=np.maximum.reduce([boxes[:,0],-boxes[:,2],np.zeros(len(boxes))])
                dz=np.maximum.reduce([boxes[:,1],-boxes[:,3],np.zeros(len(boxes))])
                if np.hypot(dx,dz).min()>a['radius']:
                    errors.append((k,'周遊範囲に建物のタイルがありません'))
            for i in intersections(route,boxes):
                if by_url[url].get('source'):
                    errors.append((k,'追加都市の建物を確認'))
                    continue
                tile=uri[i]
                folder=by_url[url]['id']
                filename=Path(urllib.parse.urlsplit(tile).path).name
                data=cat.fetch('models/'+folder+'/'+filename,tile)
                buildings=detailed_bounds(data,a)
                examined.add(k)
                detail_count+=1
                building_count+=len(buildings)
                overlap=intersections(route,buildings)
                if overlap:
                    errors.append((k,filename,len(overlap)))
    print(len(areas),'地域のタイル範囲を検査。うち',len(examined),'地域',detail_count,'ファイル',
          building_count,'棟を詳細検査')
    if errors:
        raise SystemExit('航路を確認 '+str(errors))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=cat.CACHE)
    parser.add_argument('--samples',type=Path,default=cat.ROOT/'shots/flight-paths.json')
    args=parser.parse_args()
    cat.CACHE=args.cache
    areas=json.loads((cat.ROOT/'src/areas.json').read_text())
    paths=json.loads(args.samples.read_text())
    if paths.keys()!=areas.keys():
        raise ValueError('経路サンプルを更新してください')
    items=json.loads(cat.fetch('datacatalog_plateau-datasets',cat.SOURCE))['datasets']
    scenery=json.loads((cat.ROOT/'src/scenery.json').read_text())
    check(areas,paths,items,scenery)


if __name__=='__main__':
    main()
