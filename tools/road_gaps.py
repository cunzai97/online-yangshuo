#!/usr/bin/env python3
# 路网断口清单: 找出「悬空端点」(端点附近没有别的 way 的顶点), 再配对成可接的断口
# 用法: python3 tools/road_gaps.py [--osm web/world/osm.json] [--link 10] [--gap 120] [--top 12]
import argparse, json, math, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

a = argparse.ArgumentParser()
a.add_argument('--osm', default='web/world/osm.json')
a.add_argument('--link', type=float, default=10.0, help='端点到此距离内有别的顶点即视为已连通')
a.add_argument('--gap', type=float, default=120.0, help='两个悬空端点最大配对距离(米)')
a.add_argument('--top', type=int, default=12)
a.add_argument('--only', default='', help='只看含此名的路(如 西街)')
o = a.parse_args()

V = lambda q: q[len(q) - 1]           # 顶点可能是 [x,y,z] 或 [x,z], 末位才是 z
Z = lambda q: q[len(q) - 1]
roads = json.load(open(o.osm))['roads'] or []

pts = []                                # (x, z, way_id)
for i, r in enumerate(roads):
    for q in r['p'] or []:
        pts.append((q[0], V(q), i))
C = 100.0
grid = {}
for k, (x, z, i) in enumerate(pts):
    grid.setdefault((int(x // C), int(z // C)), []).append(k)


def near(x, z, rad, skip_way):
    r = int(math.ceil(rad / C))
    gx, gz = int(x // C), int(z // C)
    for jx in range(gx - r, gx + r + 1):
        for jy in range(gz - r, gz + r + 1):
            for k in grid.get((jx, jy), ()):
                if pts[k][2] == skip_way:
                    continue
                if math.hypot(pts[k][0] - x, pts[k][1] - z) <= rad:
                    return True
    return False


dang = []                                # (dist, x, z, way_id)
for i, r in enumerate(roads):
    p = r['p'] or []
    if len(p) < 2:
                        continue
    nm = r.get('n') or ''
    if o.only and o.only not in nm:
        continue
    for q in (p[0], p[-1]):
        if not near(q[0], V(q), o.link, i):
            dang.append((q[0], V(q), i))

cand = []
seen = set()
R = int(math.ceil(o.gap / C))
for x1, z1, i1 in dang:
    gx, gz = int(x1 // C), int(z1 // C)
    for jx in range(gx - R, gx + R + 1):
        for jy in range(gz - R, gz + R + 1):
            for k in grid.get((jx, jy), []):
                x2, z2, i2 = pts[k]
                if i2 == i1:
                    continue
                d = math.hypot(x2 - x1, z2 - z1)
                if o.link < d <= o.gap:
                    key = (min(i1, i2), max(i1, i2))
                    if key in seen:
                        continue
                    seen.add(key)
                    cand.append((d, key, roads[i1].get('n') or '无名', roads[i2].get('n') or '无名'))

print('%d way / %d 顶点 · 悬空端点 %d · %dm 内可配对的断口 %d' %
      (len(roads), len(pts), len(dang), o.gap, len(cand)))
for d, key, n1, n2 in sorted(cand)[:o.top]:
    print('  %6.1fm  %s <-> %s  (way %d/%d)' % (d, n1, n2, key[0], key[1]))
