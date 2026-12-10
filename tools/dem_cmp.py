#!/usr/bin/env python3
# 山地 1:1 硬指标: 用 AWS terrain tiles(terrarium, 1 弧秒源, 带真实高程) 逐格比我们的 terrain.json 高程
# 用法: python3 tools/dem_cmp.py [--z 14]  输出 refs/dem_ref.png refs/dem_diff.png + RMSE/偏差表
import argparse, json, math, os, urllib.request
from PIL import Image
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
UA = 'online-yangshuo-refcheck/0.1 (local reference check; contact pan)'
PROXY = os.environ.get('https_proxy', 'http://127.0.0.1:7900')


def deg2xy(lon, lat, z):
    n = 2 ** z
    s = math.sin(math.radians(lat))
    return ((lon + 180) / 360 * n, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)


def fetch(u):
    op = urllib.request.build_opener(urllib.request.ProxyHandler({'http': PROXY, 'https': PROXY}))
    op.addheaders = [('User-Agent', UA)]
    for _ in range(3):
        try:
            with op.open(u, timeout=30) as r:
                return r.read()
        except Exception:
            pass
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--z', type=int, default=14)
    ap.add_argument('--cache', default='refs/tiles')
    a = ap.parse_args()
    ter = json.load(open('web/world/terrain.json'))
    o, sz = ter['origin'], ter['size_m']
    lon0, lat0, cols, rows, h = o['lon'], o['lat'], ter['cols'], ter['rows'], ter['h']
    MPS = 30.80 * 3600
    z = a.z
    east = lon0 + sz['x'] / (MPS * math.cos(math.radians(lat0)))
    north = lat0 + sz['z'] / MPS
    x0, y0 = deg2xy(lon0, north, z)
    x1, y1 = deg2xy(east, lat0, z)
    tx0, ty0, tx1, ty1 = math.floor(x0), math.floor(y0), math.floor(x1), math.floor(y1)
    os.makedirs(a.cache, exist_ok=True)
    import io
    Wpx, Hpx = int((x1 - x0) * 256), int((y1 - y0) * 256)
    rgb = Image.new('RGB', (Wpx, Hpx), (128, 128, 0))
    n = 0
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            cp = '%s/terr_%d_%d_%d.png' % (a.cache, z, tx, ty)
            d = open(cp, 'rb').read() if os.path.exists(cp) and os.path.getsize(cp) > 100 else fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (z, tx, ty))
            if not d:
                continue
            n += 1
            if not os.path.exists(cp):
                open(cp, 'wb').write(d)
            rgb.paste(Image.open(io.BytesIO(d)).convert('RGB'), (int((tx - x0) * 256), int((ty - y0) * 256)))
    P = rgb.load()
    elev = lambda px, py: (P[px, py][0] * 256 + P[px, py][1] + P[px, py][2] / 256.0) - 32768

    d_core, d_out, bad = [], [], 0
    for r in range(rows):
        zz = -sz['z'] + r * (sz['z'] / (rows - 1))          # row0 = 北
        lat = lat0 + (-zz) / MPS
        for c in range(cols):
            x = c * (sz['x'] / (cols - 1))
            lon = lon0 + x / (MPS * math.cos(math.radians(lat)))
            X, Y = deg2xy(lon, lat, z)
            px, py = int((X - x0) * 256), int((Y - y0) * 256)
            if not (0 <= px < Wpx and 0 <= py < Hpx):
                bad += 1
                continue
            e = elev(px, py)
            if e < -400:
                bad += 1
                continue
            d = h[r * cols + c] - e
            (d_core if (3000 <= x <= 4700 and -3900 <= zz <= -2800) else d_out).append(d)

    def stat(d):
        k = len(d)
        mu = sum(d) / k
        return (k, math.sqrt(sum(v * v for v in d) / k), mu,
                sum(1 for v in d if abs(v) <= 5) / k * 100, sum(1 for v in d if abs(v) > 20) / k * 100)
    print('参考 terrarium z%d %dx%d (%d/%d 瓦片) · 我们的格 %dx%d' % (z, Wpx, Hpx, n, (tx1 - tx0 + 1) * (ty1 - ty0 + 1), cols, rows))
    for nm, d in (('全幅', d_core + d_out), ('城区核心(下压区)', d_core), ('核心外(山地)', d_out)):
        k, rms, mu, w5, w20 = stat(d)
        print('%-16s n=%6d RMSE=%5.1fm 平均偏差=%+5.1fm |≤5m|=%.1f%% |＞20m|=%.1f%%' % (nm, k, rms, mu, w5, w20))
    print('无效/越界格 = %d / %d' % (bad, cols * rows))
    mx = max([abs(v) for v in d_core + d_out])
    diff = Image.new('L', (cols, rows))
    dp = diff.load()
    for r in range(rows):
        for c in range(cols):
            dp[c, r] = min(255, int(abs(h[r * cols + c]) * 255 / max(1, mx)))
    diff.resize((Wpx, Hpx), Image.NEAREST).save('refs/dem_diff_grid.png')
    rgb.save('refs/dem_ref.png')
    print('WROTE refs/dem_ref.png (参考高程) refs/dem_diff_grid.png (我们的格网, 亮度=|高程|)')


main()
