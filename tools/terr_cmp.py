#!/usr/bin/env python3
# 山地 1:1 验收: 拉 ArcGIS World Hillshade(正规参考地形图, 仅本地对图) 与我们 terrain.json 自算晕渲同框比对
# 用法: python3 tools/terr_cmp.py [--z 13]   输出 refs/hill_ref.png refs/hill_ours.png refs/hill_cmp.png + 一致性数字
import argparse, json, math, os, urllib.request
from PIL import Image
from concurrent.futures import ThreadPoolExecutor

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
    ap.add_argument('--z', type=int, default=13)
    ap.add_argument('--cache', default='refs/tiles')
    a = ap.parse_args()
    ter = json.load(open('web/world/terrain.json'))
    o, sz = ter['origin'], ter['size_m']
    lon0, lat0 = o['lon'], o['lat']          # 西南角
    cols, rows = ter['cols'], ter['rows']
    dx, dz = sz['x'] / (cols - 1), sz['z'] / (rows - 1)
    MPS = 30.80 * 3600                        # 与 dem/build_world 同一组常数
    z = a.z
    W_, N_ = lon0 + sz['x'] / (MPS * math.cos(math.radians(lat0))), lat0 + sz['z'] / MPS
    x0, y0 = deg2xy(lon0, N_, z)              # 左上
    x1, y1 = deg2xy(W_, lat0, z)              # 右下
    tx0, ty0, tx1, ty1 = math.floor(x0), math.floor(y0), math.floor(x1), math.floor(y1)
    os.makedirs(a.cache, exist_ok=True)

    def get(tx, ty):
        cp = '%s/hill_%d_%d_%d.png' % (a.cache, z, tx, ty)
        if os.path.exists(cp) and os.path.getsize(cp) > 100:
            return open(cp, 'rb').read()
        d = fetch('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/%d/%d/%d' % (z, ty, tx))
        if d:
            open(cp, 'wb').write(d)
        return d

    import io
    Wpx, Hpx = int((x1 - x0) * 256), int((y1 - y0) * 256)
    ref = Image.new('L', (Wpx, Hpx), 0)
    n = 0
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            d = get(tx, ty)
            if not d:
                continue
            n += 1
            ref.paste(Image.open(io.BytesIO(d)).convert('L'), (int((tx - x0) * 256), int((ty - y0) * 256)))
    ref = ref.crop((0, 0, Wpx, Hpx))
    ref.save('refs/hill_ref.png')

    which = __import__('os').environ.get('HKEY', 'h')
    h = ter[which]
    hs = bytearray(Wpx * Hpx)
    zen = 45.0 * math.pi / 180                  # 光照高度角 45°, 方位 315°(左上)
    az = 225.0 * math.pi / 180  # 实测 World Hillshade 的梯度/方位约定与 ESRI 文档相反: 315° 时 r=0.03, 225° 才到 0.51
    for py in range(Hpx):
        lat = lat0 + sz['z'] / MPS * (1 - py / Hpx)
        r = (1 - (lat - lat0) * MPS / sz['z']) * (rows - 1)
        r0 = max(0, min(rows - 2, int(r)))
        for px in range(Wpx):
            c = px / Wpx * sz['x'] / dx
            c0 = max(0, min(cols - 2, int(c)))
            g = lambda rr, cc: h[rr * cols + cc] if 0 <= rr < rows and 0 <= cc < cols else 0
            dzdx = (g(r0, c0 + 1) - g(r0, c0 - 1)) / (2 * dx)
            dzdy = -(g(r0 + 1, c0) - g(r0 - 1, c0)) / (2 * dz)   # z 向南为正 → 北向坡度取负
            sl = math.atan(math.hypot(dzdx, dzdy))
            asp = math.atan2(dzdy, -dzdx)
            v = 255 * max(0.0, min(1.0, math.cos(zen) * math.cos(sl) + math.sin(zen) * math.sin(sl) * math.cos(az - asp)))
            hs[py * Wpx + px] = int(v)
    ours = Image.frombytes('L', (Wpx, Hpx), bytes(hs))
    ours.save('refs/hill_ours.png')

    def stat(mask=None):
        A, B = [], []
        rp, op_ = ref.load(), ours.load()
        for i in range(Wpx * Hpx):
            if mask is not None and not mask[i]:
                continue
            A.append(rp[i % Wpx, i // Wpx]); B.append(op_[i % Wpx, i // Wpx])
        k = len(A)
        if k < 50:
            return None
        ma, mb = sum(A) / k, sum(B) / k
        va = sum((x - ma) ** 2 for x in A) / k
        vb = sum((x - mb) ** 2 for x in B) / k
        cov = sum((A[i] - ma) * (B[i] - mb) for i in range(k)) / k
        r = cov / math.sqrt(va * vb) if va > 1e-6 and vb > 1e-6 else 0.0
        return (k, r, sum(abs(A[i] - B[i]) for i in range(k)) / k)

    def core_mask():
        m = bytearray(Wpx * Hpx)
        for py in range(Hpx):
            zz = -sz['z'] * (1 - py / Hpx)
            if not (-3900 <= zz <= -2800):
                continue
            for px in range(Wpx):
                if 3000 <= px / Wpx * sz['x'] <= 4700:
                    m[py * Wpx + px] = 1
        return m
        m = bytearray(Wpx * Hpx)
        for px in range(Wpx):
            x = px / Wpx * sz['x']
            if not (3000 <= x <= 4700):
                continue
            for py in range(Hpx):
                lat = lat0 + sz['z'] / MPS * (1 - py / Hpx)
                zz = (lat0 - lat) * MPS
                if -3900 <= -zz <= -2800:
                    pass
        return m

    print('参考晕渲 %dx%d z%d (%d/%d 瓦片) · 我们的地形 %dx%d (%.1fm/格)' % (Wpx, Hpx, z, n, (tx1-tx0+1)*(ty1-ty0+1), cols, rows, dx))
    m = core_mask()
    ci = stat(m); co = stat(bytes(1 - b for b in m))
    print('城区核心(地形被下压~4m 的范围): 样本 %d r=%.3f 平均绝对差 %.1f/255' % ci)
    print('核心外(山地为主):             样本 %d r=%.3f 平均绝对差 %.1f/255' % co)
    Image.merge('RGB', [(Image.blend(ref, ours, 0.5)), ref, ours]).save('refs/hill_cmp.png')
    print('WROTE refs/hill_ref.png refs/hill_ours.png refs/hill_cmp.png (左=50%融合 中=参考 右=我们)')


main()
