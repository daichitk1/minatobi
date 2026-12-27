"""全国の周遊便と建物データの確認結果を、表計算ソフトで開ける CSV にする。"""
import argparse
import csv
import json
from pathlib import Path
from urllib.parse import urlencode, urlsplit

ROOT=Path(__file__).resolve().parents[1]


def load(key):
    return json.loads((ROOT/('src/'+key+'.json')).read_text(encoding='utf-8'))


def rows(verification, samples, base):
    areas=load('areas')
    features=load('highlights')
    places=load('places')
    cities=load('readings')
    wards=load('wardReadings')
    with verification.open(encoding='utf-8-sig') as f:
        verified={r['地域コード']:r for r in csv.DictReader(f)}
    paths=json.loads(samples.read_text(encoding='utf-8'))
    if areas.keys()!=verified.keys() or areas.keys()!=paths.keys():
        raise ValueError('地域に変更があります。check_tiles.py と FLIGHT_SAMPLES=1 npm test を実行してください')
    yield ['都道府県','自治体','行政区','読み','地域コード','遊覧プラン','案内の種類','見どころ①','見どころ②',
           '所要時間（秒）','遊覧リンク','建物の出典','建物の整備年度','建物の最大LOD','中心経度','中心緯度','周遊半径（m）',
           '巡航高度（m）','建物形式','部分取得HTTP応答または同梱','確認した建物データ',
           '見どころ①を3Dで開く（昼）','見どころ②を3Dで開く（昼）',
           '街角を開く（昼）','街角を開く（夜）']
    for code,a in sorted(areas.items()):
        v=verified[code]
        src=a.get('source')
        kind={'archive':'PLATEAU 配布ZIP','osm':'PLATEAU 由来の建物（© OpenStreetMap contributors / ODbL）'}.get(src,'PLATEAU VIEW')
        allowed=('GeoJSON',) if src=='osm' else ('b3dm','glTF')
        status=('同梱',) if src=='osm' else ('200','206')
        if (v['形式'] not in allowed or v['HTTP'] not in status or
                [a['lon'],a['lat']]!=[float(v['中心経度']),float(v['中心緯度'])] or
                not v['サンプルURLまたはエラー'].startswith(a['url'].rsplit('/',1)[0]+'/')):
            raise ValueError('配信確認のやり直しが必要です '+code)
        feature=features.get(code)
        label='名所めぐり' if feature else '街めぐり'
        course=feature[3] if feature else (a['ward'] or a['city'].replace('（テスト）',''))+'上空'
        key=feature[0] if feature else code
        reading=cities[a['cityCode']]+wards.get(a['ward'],'')
        stops=[p[0] for p in (feature[6:8] if feature else places[code])]
        trace=paths[code]
        if len(stops)!=2 or [g['label'] for g in trace['goals']]!=stops:
            raise ValueError('案内地点に変更があります '+code)
        times=[g.get('view') for g in trace['goals']]
        if not all(isinstance(t,int) for t in times) or not 40<=times[0]<times[1]<=len(trace['route'])//2-26:
            raise ValueError('視点の更新が必要です。FLIGHT_SAMPLES=1 npm test を実行してください '+code)
        links=[base+'?'+urlencode({'city':key,'view':t,'time':'day','weather':'clear'}) for t in times]
        links.extend(base+'?'+urlencode({'city':key,'street':1,'time':period,'weather':'clear','zoom':25})
                     for period in ('day','night'))
        yield [a['pref'],a['city'],a['ward'],reading,'JP-'+code,course,label,*stops,len(trace['route'])//2,
               base+'?'+urlencode({'city':key}),kind,a['year'],a['lod'],a['lon'],a['lat'],a['radius'],a['alt'],
               v['形式'],v['HTTP'],v['サンプルURLまたはエラー'],*links]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base',default='minatobi-japan.html')
    parser.add_argument('--verification',type=Path,default=ROOT/'shots/verification.csv')
    parser.add_argument('--samples',type=Path,default=ROOT/'shots/flight-paths.json')
    parser.add_argument('--output',type=Path,default=ROOT/'shots/routes.csv')
    args=parser.parse_args()
    u=urlsplit(args.base)
    if (u.query or u.fragment or args.base[0:1] in ('=','+','-','@')
            or (u.scheme and u.scheme not in ('https','http'))):
        parser.error('--base にはクエリのないページの URL または HTML のファイル名を指定してください')
    data=list(rows(args.verification,args.samples,args.base))
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with args.output.open('w',encoding='utf-8-sig',newline='') as f:
        csv.writer(f).writerows(data)
    print(len(data)-1,'地域の一覧を作成',args.output)


if __name__=='__main__':
    main()
