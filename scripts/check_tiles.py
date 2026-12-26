"""各地域から中心に近い末端タイルを1つ選び、実体のヘッダーを検査する。"""
import argparse
import csv
import json
import math
import struct
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import catalog


def leaves(tile):
    if tile.get('children'):
        for child in tile['children']:
            yield from leaves(child)
    elif 'content' in tile:
        yield tile


def check(entry):
    code, area = entry
    try:
        path = 'tiles/' + code + '_bldg_lod' + str(area['lod'])
        tree = json.loads(catalog.fetch(path, area['url']))
        def distance(tile):
            w,s,e,n = tile['content'].get('boundingVolume',tile['boundingVolume'])['region'][:4]
            return math.hypot(math.degrees((w+e)*.5)-area['lon'], math.degrees((s+n)*.5)-area['lat'])
        obj = min(leaves(tree['root']), key=distance)['content']
        url = urllib.parse.urljoin(area['url'],obj.get('uri') or obj['url'])
        if not url.startswith('https://assets.cms.plateau.reearth.io/assets/'):
            raise ValueError(url)
        request = urllib.request.Request(url,headers={'Range':'bytes=0-27'})
        with urllib.request.urlopen(request,timeout=30) as response:
            magic, version, size = struct.unpack('<4sII',response.read(12))
            if (magic,version) not in [(b'b3dm',1),(b'glTF',2)] or size<28:
                raise ValueError('不正なヘッダー')
        return [code,area['pref'],area['city']+area['ward'],area['year'],area['lod'],
                area['lon'],area['lat'],response.status,magic.decode(),size,url]
    except Exception as e:
        return [code,area['pref'],area['city']+area['ward'],area['year'],area['lod'],
                area['lon'],area['lat'],'ERROR','','',str(e)]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=catalog.CACHE)
    parser.add_argument('--output',type=Path,default=Path('shots/verification.csv'))
    args=parser.parse_args()
    catalog.CACHE=args.cache
    areas=json.loads((catalog.ROOT/'src/areas.json').read_text())
    with ThreadPoolExecutor(3) as pool:
        rows=list(pool.map(check,areas.items()))
    args.output.parent.mkdir(exist_ok=True,parents=True)
    with args.output.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['地域コード','都道府県','エリア','整備年度','最大LOD','中心経度','中心緯度',
                         'HTTP','形式','公称バイト数','サンプルURLまたはエラー'])
        writer.writerows(rows)
    errors=[row[0] for row in rows if row[7]=='ERROR']
    if errors:
        raise SystemExit('取得失敗 '+', '.join(errors))
    print(len(rows),'地域で建物タイルのヘッダーを確認')


if __name__=='__main__':
    main()
