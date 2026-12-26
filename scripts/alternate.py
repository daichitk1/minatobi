"""PLATEAU VIEW で建築物を配信していない地域をカタログに追加する。"""
import io
import json
import struct
import zipfile

# 国交省「3D都市モデルオープンデータ」のうち、配信サービス以外で入手できる街。
# 配信サービスに追加されたときは、そちらに切り替える。
SUPPLEMENTS = {
    '39203': ('安芸市', 2, 2025, 'archive',
              'https://assets.cms.plateau.reearth.io/assets/c0/2c766a-ba89-4e66-8053-17f4f1282304/39203_aki-shi_pref_2025_3dtiles_mvt_1_op.zip'),
    '39211': ('香南市', None, 2025, 'osm',
              'https://www.openstreetmap.org/'),
}


def add(all_areas, chosen, simple):
    for code,(name,lod,year,source,url) in SUPPLEMENTS.items():
        if code in all_areas:
            continue
        chosen[code]=all_areas[code]=dict(
            id=code+'_bldg_lod'+str(lod),pref='高知県',pref_code='39',city=name,city_code=code,
            ward=None,ward_code=None,lod=str(lod or 0),year=year,url=url,source=source)
        simple[code]=url


def archive(record, fetch):
    """ZIP のローカルヘッダーを読み、ブラウザが圧縮済みの建物だけを Range で取得するための索引を作る。"""
    key='archive/'+record['url'].split('/')[-1]
    data=fetch(key,record['url'])
    marker='_bldg_3dtiles_lod'+str(record['lod'])+'/'
    index={}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for entry in z.infolist():
            if marker not in entry.filename or entry.is_dir():
                continue
            basename=entry.filename.split(marker,1)[1]
            if '..' in basename or entry.compress_type!=zipfile.ZIP_DEFLATED or basename in index:
                raise ValueError(entry.filename)
            n,m=struct.unpack_from('<HH',data,entry.header_offset+26)
            head=entry.header_offset+30+n+m
            index[basename]=[head,entry.compress_size,entry.file_size]
            raw=z.read(entry)
            if basename=='tileset.json':
                manifest=json.loads(raw)
            elif raw[:4] not in [b'b3dm',b'glTF']:
                raise ValueError('建物形式を確認 '+basename)
    if 'tileset.json' not in index:
        raise ValueError(record['url'])
    lo=min(v[0] for v in index.values())
    hi=max(v[0]+v[1] for v in index.values())
    if hi-lo>sum(v[1] for v in index.values())*1.1 or hi-lo>100_000_000:
        raise ValueError('ZIP 内で建物のデータが分散しています')
    return manifest,dict(start=lo,end=hi,size=len(data),files=index)
