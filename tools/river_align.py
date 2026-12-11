#!/usr/bin/env python3
# 漓江同轴量化: 沿我们的河道折线每 step 米采样, 在正规参考底图(refs/ref_core.png)上
# 找最近的水系像素, 给出命中率与偏移米数。数据/参考图刷新后可直接复跑。
# 用法: python3 tools/river_align.py [--ref refs/ref_core] [--name 漓江] [--step 20]
# 整条漓江(17.4km)的参考图: ref_tiles 的 --bbox 顺序是 west,north,east,south
#   python3 tools/ref_tiles.py --style osm --z 15 --bbox 110.4899,24.8229,110.5624,24.7666 --out refs/ref_lj
import argparse, json, math, os
from PIL import Image
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
MPS = 30.80 * 3600
a = argparse.ArgumentParser()
a.add_argument('--ref', default='refs/ref_core')
a.add_argument('--name', default='漓江')
a.add_argument('--osm', default='web/world/osm.json', help='换一份 osm.json 做新旧对照')
a.add_argument('--step', type=float, default=20.0)
a.add_argument('--cover', type=float, default=0, help='>0 时再按面积核对: 沿河道 ±N 米走廊里比参考图的水和我们画的水')
a.add_argument('--find', type=int, default=80, help='最多找这么多元素')
o = a.parse_args()
ref = json.load(open(o.ref + '.json'))
img = Image.open(o.ref + '.png').convert('RGB')
W, H = img.size
z, ox, oy = ref['z'], *ref['tile_origin']
ter = json.load(open('web/world/terrain.json'))['origin']
lon0, lat0 = ter['lon'], ter['lat']


def P(x, zz):
    lon = lon0 + x / (MPS * math.cos(math.radians(lat0)))
    lat = lat0 + (-zz) / MPS
    n = 2 ** z
    s = math.sin(math.radians(lat))
    return ((lon + 180) / 360 * n - ox) * 256, ((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n - oy) * 256


px = img.load()
water = lambda c: (abs(c[0] - 170) < 26 and abs(c[1] - 211) < 26 and abs(c[2] - 223) < 26) or \
                  (c[2] > c[0] + 18 and c[2] > 185 and c[1] > c[0])   # OSM 水系填充 + 蓝色系
Zr = lambda q: q[1]
RVS = [r for r in (json.load(open(o.osm))['rivers'] or []) if (r.get('n') or '') == o.name]
segs = []
for r in RVS:
    L = r['L'] or []
    for u, v in zip(L, L[1:]):
        d = math.hypot(v[0] - u[0], Zr(v) - Zr(u))
        if d < 1:
            continue
        for k in range(0, int(d // o.step) + 1):
            t = k * o.step / d
            segs.append((u[0] + (v[0] - u[0]) * t, Zr(u) + (Zr(v) - Zr(u)) * t))

hit, off, out = 0, [], 0
for x, zz in segs:
    X, Y = P(x, zz)
    if not (0 <= X < W and 0 <= Y < H):
        out += 1
        continue
    ix, iy, best = int(X), int(Y), None
    for rad in range(0, o.find + 1, 2):
        for dx in range(-rad, rad + 1, max(1, rad // 6 or 1)):
            for dy in range(-rad, rad + 1, max(1, rad // 6 or 1)):
                ax, ay = ix + dx, iy + dy
                if 0 <= ax < W and 0 <= ay < H and water(px[ax, ay]):
                    best = math.hypot(dx, dy)
                    break
            if best is not None:
                break
        if best is not None:
            break
    if best is None:
        off.append(float('nan'))
    else:
        hit += 1
        off.append(best * ref['m_per_px'])
g = [v for v in off if v == v]
print('%s 采样 %d 点(框外 %d) · 命中水系 %d (%.1f%%) · 中位偏移 %.1fm 90分位 %.1fm' %
      (o.name, len(segs), out, hit, 100.0 * hit / max(1, len(segs) - out),
       sorted(g)[len(g) // 2] if g else -1, sorted(g)[int(len(g) * 0.9)] if g else -1))

if o.cover > 0:
    # 面积核对(1:1 口径): 只数"岸边到没到真实水面"看不出带宽对不对 ——
    # 在河道 ±N 米走廊里, 把参考图的水像素和我们画的水多边形都栅格化, 比覆盖率/溢出率
    def fill(polys):
        s = set()
        for poly in polys:
            q = [P(x, zz) for x, zz in poly]
            ys = [p[1] for p in q]
            if max(ys) < 0 or min(ys) >= H:
                continue
            for y in range(max(0, int(min(ys))), min(H - 1, int(max(ys))) + 1):
                yy = y + 0.5
                xs = []
                for i in range(len(q)):
                    ax, ay = q[i]
                    bx, by = q[(i + 1) % len(q)]
                    if (ay > yy) != (by > yy) and by != ay:
                        xs.append(ax + (yy - ay) * (bx - ax) / (by - ay))
                xs.sort()
                for a, b in zip(xs[0::2], xs[1::2]):
                    for x in range(max(0, int(a + 0.5)), min(W - 1, int(b + 0.5)) + 1):
                        s.add((x, y))
        return s

    def offs(cl, hw, sgn):
        o2 = []
        for i in range(len(cl)):
            a = cl[max(0, i - 1)]
            b = cl[min(len(cl) - 1, i + 1)]
            dx, dz = b[0] - a[0], b[1] - a[1]
            m = math.hypot(dx, dz) or 1
            o2.append((cl[i][0] + sgn * -dz / m * hw, cl[i][1] + sgn * dx / m * hw))
        return o2

    allr = json.load(open(o.osm))['rivers'] or []
    corr = []
    for r in RVS:
        cl = [(c[0], c[1]) for c in (r.get('C') or [])]
        if len(cl) > 1:
            corr.append(offs(cl, o.cover, 1) + offs(cl, o.cover, -1)[::-1])
    cp = fill(corr)
    band = [[(p[0], p[1]) for p in (r.get('L') or [])] +
            [(p[0], p[1]) for p in reversed(r.get('R') or [])]
            for r in allr if len(r.get('L') or []) > 1]
    band += [w['p'] for w in (json.load(open(o.osm))['waters'] or []) if len(w['p']) > 2]
    ours = fill(band) & cp
    refw = {p for p in cp if water(px[p[0], p[1]])}
    inter = len(ours & refw)
    print('%s 走廊 ±%.0fm(%d px) · 参考水 %d · 我们画 %d · 重叠 %d · 盖到参考水 %.1f%% · 画在陆地上的 %.1f%%' %
          (o.name, o.cover, len(cp), len(refw), len(ours), inter,
           100.0 * inter / max(1, len(refw)), 100.0 * (len(ours) - inter) / max(1, len(ours))))
