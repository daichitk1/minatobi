"""PLATEAU 建物の配信目録と地理院 DEM から、遊覧向けの航路を作る。
Python 3.11+, Pillow, numpy, PROJ egm96_15.gtx。途中ファイルは再利用する。
"""
import argparse
import io
import json
import math
import struct
import urllib.request
import time
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from functools import lru_cache
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets'
HALLS = 'https://nlftp.mlit.go.jp/ksj/gml/data/P05/P05-22/P05-22_GML.zip'
FEATURES = json.loads((ROOT/'src/highlights.json').read_text())
CACHE = ROOT/'shots/catalog'
Z = 11
T = 256 * 2**Z


def fetch(key, url):
    path = CACHE/key
    if path.with_suffix('.missing').exists():
        return None
    if path.exists():
        return path.read_bytes()
    if not url.startswith(('https://assets.cms.plateau.reearth.io/', SOURCE, HALLS,
                           'https://cyberjapandata.gsi.go.jp/')):
        raise ValueError(url)
    path.parent.mkdir(exist_ok=True, parents=True)
    for retry in range(3):
        try:
            with urllib.request.urlopen(url, timeout=35) as r:
                data = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code == 404 and key.endswith('.png'):
                path.with_suffix('.missing').touch()
                return None
            if retry == 2:
                raise
            time.sleep(1 + retry)
        except OSError:
            if retry == 2:
                raise
            time.sleep(1 + retry)
    path.write_bytes(data)
    return data


def leaves(tile):
    if tile.get('children'):
        for child in tile['children']:
            yield from leaves(child)
    elif 'content' in tile:
        yield tile['content'].get('boundingVolume', tile['boundingVolume'])['region']


def bounds(item):
    data = fetch('tiles/'+item['id'], item['url'])
    regions = np.array(list(leaves(json.loads(data)['root'])))
    regions[:, :4] *= 180 / math.pi
    return regions


# 少数のタイルが複数の島や尾根にまたがる地域は、集落側を指定。
CENTERS = {
    '13307': [139.148,35.7275], '13308': [139.0964,35.8095],
    '13362': [139.282,34.529], '13363': [139.256,34.377],
    '13364': [139.137,34.205], '13381': [139.48,34.076],
    '13382': [139.594,33.898], '13402': [139.764,32.467],
    '13421': [142.192,27.094], '22137': [137.815,34.862],
    '22301': [139.038,34.774], '22304': [138.869,34.651],
    '22306': [138.776,34.771], '34203': [132.913,34.344],
    '36387': [134.534,33.732],
}


def town_halls(items):
    # 国土数値情報 P05-22。区域内に別の町村の仮庁舎が存在する場合があるので
    # 本庁の区分、コード、自治体名を照合し、飛行の中心を決める目安だけに使う。
    halls = {}
    archive = fetch('town.zip', HALLS)
    with zipfile.ZipFile(io.BytesIO(archive)) as japan:
        for name in japan.namelist():
            if not name.endswith('.zip'):
                continue
            with zipfile.ZipFile(io.BytesIO(japan.read(name))) as prefecture:
                for file in prefecture.namelist():
                    if not file.endswith('.geojson'):
                        continue
                    for obj in json.loads(prefecture.read(file))['features']:
                        p = obj['properties']
                        code = p['P05_001']
                        if code not in items or p['P05_002'] != '1':
                            continue
                        city = items[code]['city'].replace('\u200b','').replace('（テスト）','')
                        ward = items[code]['ward'] or ''
                        office = p['P05_003'].replace('ヶ','ケ')
                        if any(n and n.replace('ヶ','ケ') in office for n in (city,ward)):
                            halls[code] = obj['geometry']['coordinates']
    return halls


def center(code, regions, hall):
    if code in CENTERS:
        return CENTERS[code]
    # 多島・山林を含む行政区域の外接矩形の中心は使わない。
    if code in FEATURES:
        return FEATURES[code][4:6]
    x, y = ((regions[:, :2]+regions[:, 2:4])/2).T
    scale = 111320 * math.cos(math.radians(float(np.median(y))))
    cells = Counter(zip(np.round(x*scale/350), np.round(y*111000/350)))
    def score(k):
        a, b = k
        return sum(cells[a+i, b+j]*w for i,j,w in weights)
    a, b = max(cells, key=score)
    near = (x*scale-a*350)**2+(y*111000-b*350)**2 < 700**2
    u,v = float(x[near].mean()), float(y[near].mean())
    if hall and math.hypot((u-hall[0])*scale,(v-hall[1])*111000)>1200:
        # 形状の細かい郊外や離島に引き寄せられたら、市街地側の配信範囲を調べる。
        w,s,e,n = regions[:,:4].T
        def distances(lon,lat):
            return np.hypot(np.maximum(0,np.maximum(w-lon,lon-e))*scale,
                            np.maximum(0,np.maximum(s-lat,lat-n))*111000)
        local = distances(*hall)
        if local.min() < 100 and (local < 1250).sum() >= .35*(distances(u,v) < 1250).sum():
            u,v = hall
    return [round(u,6), round(v,6)]


weights = [(i,j,1/(1+i*i+j*j)) for i in range(-3,4) for j in range(-3,4)]


def mercator(lon, lat):
    return (lon+180)/360*T, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*T


@lru_cache(64)
def dem(x, y, zoom=Z, keep_missing=False):
    folder = 'dem' if zoom == Z else f'dem{zoom}'
    data = fetch(f'{folder}/{x}-{y}.png', f'https://cyberjapandata.gsi.go.jp/xyz/dem_png/{zoom}/{x}/{y}.png')
    if data is None:
        return np.full((256,256), np.nan if keep_missing else 0.)
    a = np.asarray(Image.open(io.BytesIO(data)).convert('RGB')).astype(int)
    h = a @ [65536,256,1]
    return np.where(h == 8388608, np.nan if keep_missing else 0.,
                    np.where(h > 8388608, h-16777216, h)*.01)


def sight_ground(point):
    # 山城などでは着陸場と名所の標高差が大きい。目標ごとに地形の高さを参照する。
    x, y = (int(p * 2**(14-Z)) for p in mercator(*point[1:3]))
    return round(float(dem(x//256, y//256, 14)[y%256, x%256]))


def geoid(path):
    with path.open('rb') as fp:
        y, x, dy, dx, rows, cols = struct.unpack('>ddddii',fp.read(40))
        values = np.fromfile(fp, dtype='>f4').reshape(rows,cols)
    def height(lon, lat):
        return round(float(values[round((lat-y)/dy), round((lon-x)/dx)]),1)
    return height


def profile(code, data, sea, pos):
    lon, lat = pos
    cos = math.cos(math.radians(lat))
    scale = 111320*cos
    x, y = mercator(lon, lat)
    m = scale*360/T
    # 高度は建物タイルの上端と周囲の地形の高い方。経路周辺を幅広く調べる。
    n = math.ceil(2000/m)
    px = np.arange(int(x)-n,int(x)+n+1)
    py = np.arange(int(y)-n,int(y)+n+1)
    terrain = np.zeros((len(py),len(px)))
    for a in np.unique(px//256):
        for b in np.unique(py//256):
            ix, iy = px//256==a, py//256==b
            terrain[np.ix_(iy,ix)] = dem(a,b)[np.ix_(py[iy]%256,px[ix]%256)]
    tx, tz = np.meshgrid((px+.5-x)*m, (py+.5-y)*m)
    west,south,east,north,lo,hi = data.T
    # 山地の広いタイルでは、離れた山頂の楕円体高を麓の建物の高さにしない。
    broad = (np.maximum((east-west)*scale, (north-south)*111000)>1400) & (hi-lo>180)
    hills = np.ptp(terrain)>180
    def ceiling(u,v,r):
        dx = np.maximum(0, np.maximum((west-lon)*scale-u,u-(east-lon)*scale))
        dz = np.maximum(0, np.maximum((lat-north)*111000-v,v-(lat-south)*111000))
        ground = terrain[(tx-u)**2+(tz-v)**2 < (r+m)**2].max(initial=0)
        top = np.where(broad, np.minimum(hi, ground+sea+75), hi) if hills else hi
        return max(ground, top[dx*dx+dz*dz < r*r].max(initial=sea)-sea)
    # 反時計回り。発着方向と半径を変え、上昇・降下中に高い建物や山を避ける。
    options = []
    # 機長の案内は、出発後におおむね 1/5 周と 3/4 周の位置で始まる。
    targets = []
    if code in FEATURES:
        for p, turn in zip(FEATURES[code][6:8], (.2,.75)):
            targets.append(((p[1]-lon)*scale, (lat-p[2])*111000, sight_ground(p)+p[3], turn))
    fraction = np.arange(.04,.97,.04)
    for radius in ([1350,1250] if code in FEATURES else [1075,925,1225]):
        angle = np.arange(48)*math.pi/24
        heights = np.array([ceiling(radius*math.cos(t),radius*math.sin(t),210) for t in angle])
        base = math.ceil(max(float(max(heights))+92, ceiling(0,0,420)+215)/10)*10
        for start in range(0,48,2):
            if code=='13101' and 10<=start<=36:
                continue  # 皇居側に発着場を置かない
            # 正規化した航路の両端で、昇降の速度ランプより控えめに高度を見積もる。
            distance = abs((np.arange(48)-start+24)%48-24)/48
            cruise = base
            f = np.minimum(distance/.34,1)**1.5
            deck = math.ceil(max(heights[start]+35, max((heights+24-cruise*f)/np.maximum(.01,1-f)))/5)*5
            cruise = max(cruise, deck+150)
            cost = deck + .45*cruise + abs(radius-(1350 if code in FEATURES else 1075))*.22
            u, v = radius*np.cos(angle[start]), radius*np.sin(angle[start])
            ground = terrain.flat[np.argmin((tx-u)**2+(tz-v)**2)]
            if ground <= 0:
                cost += 2000
            if hills:
                cost += 2.2*(deck-ground)
                # 岐阜公園など、座標を向いても山の反対側から見えない名所を考慮する。
                for ax,az,ah,turn in targets:
                    theta = angle[start]-turn*math.tau
                    dx = radius*math.cos(theta)*(1-fraction)+ax*fraction
                    dz = radius*math.sin(theta)*(1-fraction)+az*fraction
                    h = min(cruise, deck+300)*(1-fraction)+ah*fraction
                    ridges = terrain[(y+dz/m).astype(int)-py[0], (x+dx/m).astype(int)-px[0]]
                    cost += 10*max(0, (ridges-h).max())
            options.append((cost, radius, start, deck, cruise, u, v))
    # 発着場の四隅まで陸上の候補を優先。粗い地形で見落とす海岸や水路も調べる。
    best = min(options, key=lambda c:c[0])
    for candidate in sorted(options, key=lambda c:c[0]):
        _,radius,start,deck,cruise,u,v = candidate
        if candidate[0] > best[0]+900:
            break
        x14, y14 = mercator(lon+u/(scale*1.0016), lat-v/110948)
        ix, iy = int(x14*8), int(y14*8)
        samples = [dem(b//256,a//256,14,True)[a%256,b%256]
                   for a in (iy-4,iy,iy+4) for b in (ix-4,ix,ix+4)]
        if np.isfinite(samples).all() and max(samples)<deck-5:
            best = candidate
            break
    _,radius,start,deck,cruise,_,_ = best
    return dict(lon=lon,lat=lat,sea=sea,radius=radius,angle=start*7.5,deck=deck,alt=cruise)


def main():
    global CACHE
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=CACHE)
    parser.add_argument('--geoid', type=Path, default=Path('/usr/share/proj/egm96_15.gtx'))
    args = parser.parse_args()
    CACHE = args.cache
    height = geoid(args.geoid)
    items = json.loads(fetch('datacatalog_plateau-datasets',SOURCE))['datasets']
    chosen, simple = {}, {}
    for item in items:
        if item['type_en']!='bldg' or item['format']!='3D Tiles' or not item['texture']:
            continue
        key = item['ward_code'] or item['city_code']
        if not key.isdigit() or len(key)!=5 or not item['id'].startswith(key+'_bldg_lod'):
            raise ValueError(item['id'])
        if item['lod']=='1':
            simple[key]=item['url']
        if int(item['lod'])<=3 and (key not in chosen or int(chosen[key]['lod'])<int(item['lod'])):
            chosen[key] = item
    if not FEATURES.keys() <= chosen.keys():
        raise ValueError('名所のある地域がカタログにありません')
    halls = town_halls(chosen)
    def read(key):
        item = chosen[key]
        regions = bounds(item)
        # カタログの format_version が 1.0 でも実体が GLB / 1.1 の場合がある。
        version = json.loads(fetch('tiles/'+item['id'],item['url']))['asset']['version']
        pos = center(key, regions, halls.get(key))
        if key in FEATURES:
            data = [regions, *[bounds(chosen[n]) for n in FEATURES[key][8:]]]
            regions = np.vstack(data)
        return key, dict(pref=item['pref'],city=item['city'].replace('\u200b',''),cityCode=item['city_code'],
                         ward=item['ward'] or '',year=item['year'],lod=int(item['lod']),url=item['url'],
                         **({'glb':True} if version=='1.1' else {}),
                         **({'sightGround':list(map(sight_ground, FEATURES[key][6:8]))} if key in FEATURES else {}),
                         **({'simple':simple[key]} if item['lod']!='1' else {}),
                         **profile(key, regions, height(*pos), pos))
    with ThreadPoolExecutor(4) as pool:
        result = dict(pool.map(read,sorted(chosen)))
    text = ',\n'.join('  "'+k+'": '+json.dumps(v,ensure_ascii=False,separators=(',',':')) for k,v in result.items())
    (ROOT/'src/areas.json').write_text('{\n'+text+'\n}\n')
    print(len(result),'地域',len({i['cityCode'] for i in result.values()}),'市区町村')


if __name__ == '__main__':
    main()
