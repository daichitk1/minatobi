"""国土数値情報 N03 の都道府県別 GeoJSON を、全国案内用の略図に変換する。

2025年版 N03-20250101_prefecture.geojson を使用。Python の GDAL バインディングが必要。
"""
import argparse
import json
from pathlib import Path
from osgeo import ogr


def outline(poly):
    # 海岸の細部は広域図で判別できる大きさまで簡略化する。
    if poly.GetArea()<.00025:
        return ''
    geom=poly.SimplifyPreserveTopology(.012 if poly.GetArea()>.05 else .003)
    if geom.GetGeometryName()!='POLYGON':
        return ''
    paths=[]
    for ring in geom:
        pts=[(round((lon-122)*80),round((46-lat)*100)) for lon,lat,*_ in ring.GetPoints()]
        if len(set(pts))<3:
            continue
        paths.append('M'+' '.join(str(x)+' '+str(y) for x,y in pts[:-1])+'Z')
    return ''.join(paths)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    args=parser.parse_args()
    shapes={}
    # 原データは1行1フィーチャ。全件を一度にメモリに載せず読み取る。
    with args.source.open(encoding='utf-8') as f:
        for line in f:
            if '"Feature"' not in line:
                continue
            head,coords=line.strip().rstrip(',').rsplit('\"geometry\":',1)
            prop=json.loads(head.rstrip().rstrip(',')+'}')['properties']
            code=prop['N03_007'][:2]
            entry=shapes.setdefault(code,[prop['N03_001'],[]])
            geom=ogr.CreateGeometryFromJson(coords[:-1].strip())
            for poly in ([geom] if geom.GetGeometryName()=='POLYGON' else geom):
                path=outline(poly)
                if path:
                    entry[1].append(path)
    if len(shapes)!=47 or any(not obj[1] for obj in shapes.values()):
        raise ValueError('都道府県別 GeoJSON の情報が不足しています '+str([key for key in shapes if not shapes[key][1]]))
    result={key:[name,''.join(paths)] for key,(name,paths) in sorted(shapes.items())}
    output=Path(__file__).resolve().parents[1]/'src'/'japan.json'
    output.write_text(json.dumps(result,ensure_ascii=False,indent=1)+'\n')
    print(len(result),'都道府県',output.stat().st_size,'バイト')


if __name__=='__main__':
    main()
