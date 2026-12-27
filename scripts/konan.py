"""香南市夜須町の PLATEAU 由来の建物を OSM から取り出す。利用条件は ODbL 1.0。"""
import argparse
import json
import math
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT/'src/assets/konan.geojson'
ENDPOINT = 'https://overpass-api.de/api/interpreter'
QUERY = '[out:json][timeout:45];way["building"]["height"](33.518,133.686,33.56665,133.788);out geom;'
LICENSE = 'https://opendatacommons.org/licenses/odbl/1-0/'


def extract(response):
    if response.get('remark'):
        raise ValueError(response['remark'])
    center = json.loads((ROOT/'src/highlights.json').read_text())['39211'][4:6]
    sx = 111320 * math.cos(math.radians(center[1]))
    features = []
    for row in sorted(response['elements'], key=lambda r:r['id']):
        tags = row['tags']
        if not re.fullmatch(r'MLIT_PLATEAU 39211-bldg-[\w-]+', tags.get('source','')):
            continue
        if row['type']!='way' or len(row['nodes'])<4 or row['nodes'][0]!=row['nodes'][-1]:
            continue
        ring = [[p['lon'],p['lat']] for p in row['geometry']]
        n = len(ring)-1
        x,y = (sum(c)/n for c in zip(*ring[:-1]))
        if math.hypot((x-center[0])*sx,(y-center[1])*110948)>2700:
            continue
        # GeoJSON の外周は反時計回り。元の測地座標・高さの精度は維持する。
        if sum((u-x)*(b-y)-(v-y)*(a-x) for (u,v),(a,b) in zip(ring,ring[1:]))<0:
            ring.reverse()
        props = dict(source=tags['source'],height=float(tags['height']),ele=float(tags['ele']))
        features.append(dict(type='Feature',id='way/'+str(row['id']),properties=props,
                             geometry=dict(type='Polygon',coordinates=[ring])))
    result = dict(type='FeatureCollection',name='香南市 夜須町周辺の建物',
                  attribution='© OpenStreetMap contributors, PLATEAU（国土交通省）由来の建物を抽出',
                  copyright='https://www.openstreetmap.org/copyright',license=LICENSE,
                  timestamp=response['osm3s']['timestamp_osm_base'],features=features)
    verify(result)
    return result


def verify(data):
    if data['license']!=LICENSE or len(data['features'])<1500:
        raise ValueError('利用条件・抽出範囲を確認してください')
    ids=set()
    for f in data['features']:
        p=f['properties']
        ring=f['geometry']['coordinates'][0]
        if (not p['source'].startswith('MLIT_PLATEAU 39211-bldg-') or not 0<p['height']<300 or
                not -10<p['ele']<1000 or len(ring)<4 or ring[0]!=ring[-1] or f['id'] in ids or
                not all(133.70<x<133.80 and 33.49<y<33.57 for x,y in ring)):
            raise ValueError(f['id'])
        ids.add(f['id'])


def buildings():
    collection=json.loads(FILE.read_text())
    verify(collection)
    return collection['features']


def bounds(sea):
    # 建物ごとの外接矩形と楕円体高。地理院の地形とも突き合わせて発着場を決める。
    for feature in buildings():
        x,y=zip(*feature['geometry']['coordinates'][0])
        p=feature['properties']
        base=sea+p['ele']
        yield [min(x),min(y),max(x),max(y),base,base+p['height']+5]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,help='取得済みの Overpass JSON。省略すると1回だけ取得')
    args=parser.parse_args()
    if args.input:
        data=args.input.read_bytes()
    else:
        req=urllib.request.Request(ENDPOINT+'?'+urllib.parse.urlencode({'data':QUERY}),
              headers={'Accept':'application/json','User-Agent':'Minatobi/1.0 (PLATEAU city visualization)'})
        with urllib.request.urlopen(req,timeout=80) as fp:
            data=fp.read()
    result=extract(json.loads(data))
    FILE.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
    print(result['timestamp'],len(result['features']),'棟',FILE)


if __name__=='__main__':
    main()
