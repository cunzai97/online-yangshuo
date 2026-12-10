#!/usr/bin/env python3
# 拉正规参考底图(参考图只用于本地对图, refs/ 已 gitignore): Web Mercator 瓦片拼成正北参考图
# 用法: python3 tools/ref_tiles.py --z 17 --bbox 110.483,24.784,110.497,24.793 --out refs/ref_core --style osm
# style: osm = OSM 标准瓦片(© OpenStreetMap contributors, ODbL) / sat = Esri World Imagery(仅本地对图用)
import argparse, json, math, os, urllib.request
from PIL import Image
from concurrent.futures import ThreadPoolExecutor

UA = 'online-yangshuo-refcheck/0.1 (local reference check; contact pan)'


def deg2xy(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y


def fetch(url, proxy, tries=3):
    h = urllib.request.ProxyHandler({'http': proxy, 'https': proxy}) if proxy else urllib.request.ProxyHandler({})
    op = urllib.request.build_opener(h)
    op.addheaders = [('User-Agent', UA)]
    for i in range(tries):
        try:
            with op.open(url, timeout=30) as r:
                return r.read()
        except Exception as e:
            if i == tries - 1:
                print('  跳过', url, e)
                return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bbox', default='110.45,24.82,110.56,24.75')
    ap.add_argument('--z', type=int, default=15)
    ap.add_argument('--out', default='refs/ref')
    ap.add_argument('--style', default='osm', choices=['osm', 'sat'])
    ap.add_argument('--proxy', default=os.environ.get('https_proxy', 'http://127.0.0.1:7900'))
    ap.add_argument('--cache', default='refs/tiles')
    a = ap.parse_args()
    w, n, e, s = [float(v) for v in a.bbox.split(',')]
    z = a.z
    x0, y0 = deg2xy(w, n, z)
    x1, y1 = deg2xy(e, s, z)
    tx0, ty0, tx1, ty1 = math.floor(x0), math.floor(y0), math.floor(x1), math.floor(y1)
    urls = {(tx, ty): (
        f'https://tile.openstreetmap.de/{z}/{tx}/{ty}.png' if a.style == 'osm'
        else f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{ty}/{tx}')
        for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)}
    os.makedirs(a.cache, exist_ok=True)
    os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)

    def get(job):
        (tx, ty), u = job
        cp = f'{a.cache}/{a.style}_{z}_{tx}_{ty}.png'
        if os.path.exists(cp) and os.path.getsize(cp) > 100:
            return (tx, ty, open(cp, 'rb').read())
        d = fetch(u, a.proxy)
        if d:
            open(cp, 'wb').write(d)
        return (tx, ty, d)

    jobs = list(urls.items())
    print(f'z{z} 瓦片 {len(jobs)} 块 ({tx1-tx0+1}×{ty1-ty0+1}) ← {a.style}')
    with ThreadPoolExecutor(4) as ex:
        got = list(ex.map(get, jobs))
    ok = [g for g in got if g[2]]
    img = Image.new('RGB', ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256), (30, 32, 38))
    for tx, ty, d in ok:
        if not d:
            continue
        import io
        img.paste(Image.open(io.BytesIO(d)).convert('RGB'), ((tx - tx0) * 256, (ty - ty0) * 256))
    # 裁到请求的 bbox
    px0 = (x0 - tx0) * 256
    py0 = (y0 - ty0) * 256
    img = img.crop((int(px0), int(py0), int((x1 - tx0) * 256), int((y1 - ty0) * 256)))
    img.save(a.out + '.png')
    m_per_px = 360 / 256 / (2 ** z) * 111320 * math.cos(math.radians((n + s) / 2))
    json.dump({'style': a.style, 'z': z, 'bbox_lonlat': [w, n, e, s], 'tiles': [len(ok), len(jobs)],
               'tile_origin': [x0, y0], 'tile_wh': [(tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256],
               'px_per_m': 1 / m_per_px, 'm_per_px': m_per_px,
               'left_top_lonlat': [w, n], 'attribution': '© OpenStreetMap contributors (ODbL)'
               if a.style == 'osm' else 'Esri World Imagery (仅本地对图, 不分发)'},
              open(a.out + '.json', 'w'), ensure_ascii=False, indent=1)
    print(f'WROTE {a.out}.png {img.size[0]}×{img.size[1]} ({len(ok)}/{len(jobs)} 瓦片) m/px={m_per_px:.2f}')


main()
