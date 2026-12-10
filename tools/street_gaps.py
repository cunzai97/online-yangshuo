#!/usr/bin/env python3
# 同名街道衔接: 同一 name 的 way 之间端点(或端点对另一端点所在折线)在 join 半径内算接通,
# 用并查集数出「这条街被切成几段」, 断口 = 各段端点间最小间距。数据刷新后可直接复跑。
# 用法: python3 tools/street_gaps.py [--join 15] [--top 10] [--show 西街,蟠桃路]
import argparse, json, math, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
a = argparse.ArgumentParser()
a.add_argument('--osm', default='web/world/osm.json')
a.add_argument('--join', type=float, default=15.0)
a.add_argument('--top', type=int, default=10)
a.add_argument('--show', default='西街,蟠桃路')
o = a.parse_args()
V = lambda q: q[len(q) - 1]
segs = lambda w: list(zip(w, w[1:]))


def sd(p, s):  # 端点到对方折线段垂距: 只看顶点会被发卡弯误接
    (x1, y1), (x2, y2) = (s[0][0], V(s[0])), (s[1][0], V(s[1]))
    dx, dy = x2 - x1, y2 - y1
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - x1) * dx + (V(p) - y1) * dy) / L2))
    return math.hypot(p[0] - (x1 + t * dx), V(p) - (y1 + t * dy))


roads = json.load(open(o.osm))['roads'] or []

groups = {}
for r in roads:
    n = r.get('n') or ''
    p = r['p'] or []
    if n and len(p) > 1:
        groups.setdefault(n, []).append(p)

bad = []
for n, ways in groups.items():
    par = list(range(len(ways)))
    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i
    for i in range(len(ways)):
        for j in range(i + 1, len(ways)):
            ei = [ways[i][0], ways[i][-1]]
            ej = [ways[j][0], ways[j][-1]]
            hit = any(sd(x, s) <= o.join for x in ei for s in segs(ways[j])) or \
                  any(sd(x, s) <= o.join for x in ej for s in segs(ways[i]))
            if hit:
                a1, b1 = find(i), find(j)
                if a1 != b1:
                    par[a1] = b1
    comp = {}
    for i in range(len(ways)):
        comp.setdefault(find(i), []).append(i)
    if len(comp) < 2:
        continue
    ids = list(comp)
    gap = min(math.hypot(ways[i][k][0] - ways[j][m][0], V(ways[i][k]) - V(ways[j][m]))
              for x in range(len(ids)) for y in range(x + 1, len(ids))
              for i in comp[ids[x]] for j in comp[ids[y]] for k in (0, -1) for m in (0, -1))
    bad.append((gap, n, len(ways), len(comp)))

print('有名字街道 %d 条 · 被切成多段的 %d 条 (join=%gm)' % (len(groups), len(bad), o.join))
for gap, n, w, c in sorted(bad, reverse=True)[:o.top]:
    print('  断口%7.1fm  %-14s way%d 段%d' % (gap, n, w, c))
for n in [s for s in o.show.split(',') if s]:
    hit = [b for b in bad if b[1] == n]
    print('查 %s: %s' % (n, ('way%d 段%d 断口%.1fm' % (hit[0][2], hit[0][3], hit[0][0])) if hit else '单段连通 OK'))
