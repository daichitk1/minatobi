"""各地域から中心に近い末端タイルを1つ選び、実体のヘッダーを検査する。"""
import argparse
import csv
import json
import math
import struct
import time
import urllib.parse
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import catalog
import alternate
import konan


def leaves(tile):
    if tile.get('children'):
        for child in tile['children']:
            yield from leaves(child)
    elif 'content' in tile:
        yield tile


def check(entry):
    code, area = entry
    try:
        if area.get('source')=='osm':
            buildings=konan.buildings()
            def distance_to_center(feature):
                x,y=feature['geometry']['coordinates'][0][0]
                return math.hypot((x-area['lon'])*92800, (y-area['lat'])*111000)
            sample=min(buildings,key=distance_to_center)
            if distance_to_center(sample)>600:
                raise ValueError('発着地付近の建物がありません')
            return [code,area['pref'],area['city'],area['year'],'',area['lon'],area['lat'],
                    '同梱','GeoJSON',konan.FILE.stat().st_size,area['url']+sample['id']]
        record={**area,'id':area.get('id',code+'_bldg_lod'+str(area['lod']))}
        if area.get('source')=='archive':
            tree,index=alternate.archive(record,catalog.fetch)
        else:
            tree=catalog.tileset(record)
        def distance(tile):
            w,s,e,n = tile['content'].get('boundingVolume',tile['boundingVolume'])['region'][:4]
            return math.hypot(math.degrees((w+e)*.5)-area['lon'], math.degrees((s+n)*.5)-area['lat'])
        obj = min(leaves(tree['root']), key=distance)['content']
        relative = obj.get('uri') or obj['url']
        if area.get('source')=='archive':
            pos,length,expected=index['files'][relative]
            req=urllib.request.Request(area['url'],headers={'Range':f'bytes={pos}-{pos+length-1}'})
            with urllib.request.urlopen(req,timeout=45) as response:
                if response.status!=206:
                    raise ValueError('ZIP の範囲指定が使えません')
                raw=zlib.decompress(response.read(),-15)
                magic,version,size=struct.unpack('<4sII',raw[:12])
                if len(raw)!=expected or expected!=size or (magic,version) not in [(b'b3dm',1),(b'glTF',2)]:
                    raise ValueError('圧縮された建物タイルが不正です')
            return [code,area['pref'],area['city'],area['year'],area['lod'],area['lon'],area['lat'],
                    response.status,magic.decode(),size,area['url']+'#'+relative]
        url = urllib.parse.urljoin(area['url'],relative)
        if not url.startswith('https://assets.cms.plateau.reearth.io/assets/'):
            raise ValueError(url)
        request = urllib.request.Request(url,headers={'Range':'bytes=0-27'})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request,timeout=30) as response:
                    magic, version, size = struct.unpack('<4sII',response.read(12))
                    if (magic,version) not in [(b'b3dm',1),(b'glTF',2)] or size<28:
                        raise ValueError('不正なヘッダー')
                break
            except OSError:
                if attempt==2:
                    raise
                time.sleep(1+attempt)
        return [code,area['pref'],area['city']+area['ward'],area['year'],area['lod'],
                area['lon'],area['lat'],response.status,magic.decode(),size,url]
    except Exception as e:
        return [code,area['pref'],area['city']+area['ward'],area['year'],area['lod'],
                area['lon'],area['lat'],'ERROR','','',str(e)]


def supplementary(areas):
    scenery=json.loads((catalog.ROOT/'src/scenery.json').read_text())
    records=json.loads(catalog.fetch('datacatalog_plateau-datasets',catalog.SOURCE))['datasets']
    by_url={t['url']:t for t in records}
    selected={}
    for code,a in areas.items():
        extra=scenery['views'].get(code,{})
        urls=[]
        if 'simple' in a:
            urls.append(a['simple'])
        if code in scenery.get('balanced',{}):
            urls.append(scenery['balanced'][code])
        if 'bridge' in extra:
            urls.append(scenery['structures'][extra['bridge']]['url'])
        for url in urls:
            t=by_url[url]
            selected.setdefault(t['id'],{**a,'id':t['id'],'url':url,'lod':int(t['lod']),'year':t['year']})
    return selected


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=catalog.CACHE)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--supplementary',action='store_true',help='軽量建物と橋のデータを確認')
    args=parser.parse_args()
    catalog.CACHE=args.cache
    areas=json.loads((catalog.ROOT/'src/areas.json').read_text())
    if args.supplementary:
        areas=supplementary(areas)
    if not args.output:
        args.output=Path('shots/scenery-verification.csv' if args.supplementary else 'shots/verification.csv')
    with ThreadPoolExecutor(3) as pool:
        rows=list(pool.map(check,areas.items()))
    args.output.parent.mkdir(exist_ok=True,parents=True)
    with args.output.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['データID' if args.supplementary else '地域コード','都道府県','エリア','整備年度','最大LOD','中心経度','中心緯度',
                         'HTTP','形式','公称バイト数','サンプルURLまたはエラー'])
        writer.writerows(rows)
    errors=[row[0] for row in rows if row[7]=='ERROR']
    if errors:
        raise SystemExit('取得失敗 '+', '.join(errors))
    print(len(rows),'件の追加タイルを確認' if args.supplementary else '地域で建物タイルのヘッダーを確認')


if __name__=='__main__':
    main()
