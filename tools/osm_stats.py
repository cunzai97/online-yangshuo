#!/usr/bin/env python3
"""覆盖/连通性统计: 读一个 osm.json (+ 可选 raw/merged.json) 打印 1:1 验收口径的计数。

用法:
  python3 tools/osm_stats.py                      # 当前 web/world/osm.json
  python3 tools/osm_stats.py raw/osm_prev.json    # 改版前的备份, 用来做新旧对照
  python3 tools/osm_stats.py --merged raw/merged.json   # 顺带打印原始抽取层的标签统计

所有数字都是直接折线算的(局部米制, x 东 / z 南), 不读任何缓存结论。
"""
import argparse
import json
import math
import os
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Z = lambda q: q[len(q) - 1]          # 折线顶点长度不一: [x,z] 或 [x,y,z], 末位是 z


def plen(pts):
    return sum(math.dist((pts[i][0], Z(pts[i])), (pts[i + 1][0], Z(pts[i + 1])))
               for i in range(len(pts) - 1))


def poly_area(poly):
    s = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i][0], Z(poly[i])
        x2, z2 = poly[(i + 1) % len(poly)][0], Z(poly[(i + 1) % len(poly)])
        s += x1 * z2 - x2 * z1
    return abs(s) / 2.0


class UF:
    def __init__(self):
        self.p = {}

    def find(self, a):
        self.p.setdefault(a, a)
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[ra] = rb


def connect(roads, tol=0.5):
    """路网连通图: 同一 way 内相邻顶点直接连, 跨 way 的顶点在 tol 米内也算相接。"""
    uf = UF()

    def k(x, z):
        return (int(math.floor(x / tol)), int(math.floor(z / tol)))

    cells = defaultdict(list)
    for ri, rd in enumerate(roads):
        for pi, p in enumerate(rd["p"]):
            uf.find((ri, pi))
            cells[k(p[0], Z(p))].append((ri, pi))
            if pi:
                uf.union((ri, pi - 1), (ri, pi))
    for (cx, cz), lst in cells.items():
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                nb = cells.get((cx + dx, cz + dz))
                if not nb:
                    continue
                for (ri, pi) in lst:
                    p = roads[ri]["p"][pi]
                    for (rj, pj) in nb:
                        q = roads[rj]["p"][pj]
                        if math.dist((p[0], Z(p)), (q[0], Z(q))) <= tol:
                            uf.union((ri, pi), (rj, pj))
    return uf, cells


def gaps(roads, name):
    """某个路名的所有 way: 返回 (way 数, 不同 way 端点之间的最近距离 m, 端点对说明)。"""
    ws = [rd for rd in roads if rd.get("n") == name and len(rd.get("p") or []) >= 2]
    ends = []
    for i, rd in enumerate(ws):
        ends.append((i, rd["p"][0], "start"))
        ends.append((i, rd["p"][-1], "end"))
    best = None
    for i in range(len(ends)):
        for j in range(i + 1, len(ends)):
            a, b = ends[i], ends[j]
            if a[0] == b[0]:
                continue
            d = math.dist((a[1][0], Z(a[1])), (b[1][0], Z(b[1])))
            if best is None or d < best[0]:
                best = (d, "%s#%d %s (%.1f,%.1f) ↔ %s#%d %s (%.1f,%.1f)"
                        % (name, a[0], a[2], a[1][0], Z(a[1]), name, b[0], b[2], b[1][0], Z(b[1])))
    # 折线(任意顶点)之间的最近距离: 两条 way 在路口夹角的"实际缝"
    poly = None
    pts = [(i, q) for i, rd in enumerate(ws) for q in rd["p"]]
    for i in range(len(pts)):
        for j in range(i + 1, len(pts)):
            if pts[i][0] == pts[j][0]:
                continue
            d = math.dist((pts[i][1][0], Z(pts[i][1])), (pts[j][1][0], Z(pts[j][1])))
            if poly is None or d < poly:
                poly = d
    return len(ws), best, poly


def gap_list(roads):
    """全部路网顶点建格网; 返回每条 way 端点到"别的 way 最近顶点"的距离(断头端点)。"""
    CELL = 25.0
    cells = defaultdict(list)
    for ri, road in enumerate(roads):
        for pi, p in enumerate(road["p"]):
            cells[(int(p[0] // CELL), int(Z(p) // CELL))].append((p[0], Z(p), ri, pi))

    def nearest(x, z, skip_ri, rad=CELL):
        best = None
        for _ in range(40):
            gx, gz = int(x // CELL), int(z // CELL)
            for dx in range(-2, 3):
                for dz in range(-2, 3):
                    for (qx, qz, rj, pj) in cells.get((gx + dx, gz + dz), ()):
                        if rj == skip_ri:
                            continue
                        d = math.dist((x, z), (qx, qz))
                        if best is None or d < best[0]:
                            best = (d, rj, pj)
            if best and best[0] <= rad:
                return best
            rad *= 1.6
        return best

    out = []
    for ri, road in enumerate(roads):
        if len(road["p"]) < 2:
            continue
        for pi, tag in ((0, "start"), (len(road["p"]) - 1, "end")):
            p = road["p"][pi]
            n = nearest(p[0], Z(p), ri)
            if n:
                out.append((n[0], ri, pi, tag, roads[n[1]].get("n"), roads[n[1]]["c"]))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("osm", nargs="?", default=os.path.join(ROOT, "web", "world", "osm.json"))
    ap.add_argument("--merged", default=None)
    a = ap.parse_args()
    o = json.load(open(a.osm))
    b, rd = o["buildings"], o["roads"]
    print("== %s ==" % a.osm)
    print("建筑  总 %d (真实 %d / 补楼 %d) 顶点 %d 有名 %d 高度标签 %d" % (
        len(b), sum(1 for x in b if x.get("c") != "synth"), sum(1 for x in b if x.get("c") == "synth"),
        sum(len(x["p"]) for x in b), sum(1 for x in b if x.get("n")),
        sum(1 for x in b if x.get("hl"))))
    cl = Counter(x["c"] for x in rd)
    print("道路  way %d 顶点 %d 总长 %.0fm 有名 %d 不同路名 %d" % (
        len(rd), sum(len(x["p"]) for x in rd), sum(plen(x["p"]) for x in rd),
        sum(1 for x in rd if x.get("n")), len({x["n"] for x in rd if x.get("n")})))
    print("      class:", dict(sorted(cl.items(), key=lambda kv: -kv[1])))
    print("      长度按 class:", {k: round(sum(plen(x["p"]) for x in rd if x["c"] == k))
                                  for k in sorted(cl)})
    print("步行  pedestrian %d / footway %d / steps %d / cycleway %d  合计长 %.0fm" % (
        cl.get("pedestrian", 0), cl.get("footway", 0), cl.get("steps", 0), cl.get("cycleway", 0),
        sum(plen(x["p"]) for x in rd if x["c"] in ("pedestrian", "footway", "steps", "cycleway"))))
    ws = [w for w in (o.get("waters") or []) if len(w.get("p") or []) > 2]
    print("水体  多边形 %d 面积 %.0f m²  水面高程范围 %.1f..%.1f" % (
        len(ws), sum(poly_area(w["p"]) for w in ws),
        min((w["y"] for w in ws), default=0), max((w["y"] for w in ws), default=0)))
    rv = o.get("rivers") or []
    tot = 0.0
    for r in rv:
        L = r.get("L") or []
        tot += plen([[q[0], q[1]] for q in L])       # L = [x, z, 高程]
    print("河流  带段 %d 岸线总长 %.0fm 名称: %s" % (
        len(rv), tot, dict(Counter((r.get("n") or "(无名)") for r in rv))))
    for r in rv:
        L = r.get("L") or []
        print("      %-6s w=%5.1fm 站 %3d 长 %6.0fm 水面高程 %.1f..%.1f" % (
            r.get("n") or "(无名)", r.get("w") or 0, len(L), plen([[q[0], q[1]] for q in L]),
            min((q[2] for q in L), default=0), max((q[2] for q in L), default=0)))
    pk = o.get("peaks") or []
    print("山峰  %d (有名 %d)" % (len(pk), sum(1 for p in pk if p.get("name"))))
    print("街名  格 %d 不同路名 %d" % (len(o.get("street") or {}),
                                    len({v[0] for v in (o.get("street") or {}).values()})))
    print("ped   折线 %d 条 总长 %.0fm" % (len(o.get("ped") or []),
                                        sum(plen(l) for l in (o.get("ped") or []) if len(l) > 1)))
    print("遮罩  waterMask 格 %d" % len(o.get("waterMask") or []))
    pois = o.get("pois") or []
    print("POI   %d 类 %s 有名 %d" % (len(pois),
                                      dict(Counter(p["c"] for p in pois).most_common()),
                                      sum(1 for p in pois if p.get("n"))))
    if pois:
        print("      取值 top: %s" % dict(Counter(p["k"] for p in pois).most_common(18)))
    # ---- 连通性 ----
    uf, cells = connect(rd, tol=0.5)
    comp = defaultdict(int)
    for node in uf.p:
        comp[uf.find(node)] += 1
    big = sorted(comp.values(), reverse=True)
    print("连通  分量 %d 最大分量顶点 %d (%.1f%%) >=10 顶点的分量 %d 个  (tol=0.5m)" % (
        len(comp), big[0] if big else 0, 100.0 * (big[0] if big else 0) / max(1, len(uf.p)),
        sum(1 for v in big if v >= 10)))
    # 碎分量: 说明这里路网没连通(断头/缺 way), 顺带给出它离最大分量的距离
    roots = sorted(comp, key=lambda r: -comp[r])
    top = roots[0] if roots else None
    by_root = defaultdict(list)
    for ri, road in enumerate(rd):
        for pi, p in enumerate(road["p"]):
            by_root[uf.find((ri, pi))].append((p[0], Z(p)))
    top_pts = by_root.get(top, [])
    for root in roots[1:]:
        if comp[root] < 4:
            continue
        ps = by_root[root]
        names = sorted({road["n"] for ri, road in enumerate(rd)
                        for pi in range(len(road["p"]))
                        if uf.find((ri, pi)) == root and road.get("n")})
        near = min(math.dist(p, q) for p in ps for q in top_pts) if top_pts else float("nan")
        print("      碎分量 %3d 顶点 中心(%.0f,%.0f) 离最大分量最近点 %.1fm 名: %s" % (
            comp[root], sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps),
            near, ",".join(names) or "(无名)"))
    for nm in ("西街", "蟠桃路", "县前街", "滨江路", "叠翠路", "抗战路"):
        n, g, poly = gaps(rd, nm)
        if n:
            print("缺口  %-6s way %2d 最近跨-way 端点间距 %s 折线间最近距离 %s" % (
                nm, n, ("%.1fm" % g[0]) if g else "无(单条或无端点对)",
                ("%.1fm" % poly) if poly is not None else "-"))
            if g:
                print("        %s" % g[1])
    # 全部路名的断口分布
    gs = []
    names = {x["n"] for x in rd if x.get("n")}
    for nm in sorted(names):
        n, g, poly = gaps(rd, nm)
        if n >= 2 and g and g[0] > 8:
            gs.append((g[0], nm, n))
    gs.sort()
    print("断口  >8m 的路名 %d 个: %s" % (len(gs), ["%s %dway %.0fm" % (nm, n, d) for d, nm, n in gs[:12]]))
    # 断头端点: 该 way 端点离"别的 way"最近顶点的距离 —— 路口处缺 way 就会表现为断头
    dl = gap_list(rd)
    print("断头  端点 %d 个; 离别的 way >8m 的 %d 个, >30m 的 %d 个" % (
        len(dl), sum(1 for x in dl if x[0] > 8), sum(1 for x in dl if x[0] > 30)))
    LOOK = ("西街", "蟠桃路", "县前街", "益田街")
    for ri, road in enumerate(rd):
        if road.get("n") not in LOOK:
            continue
        for (d, r2, pi2, tag, nn, cc) in dl:
            if r2 != ri or d <= 8:
                continue
            p = road["p"][pi2]
            print("      %-5s way#%-4d %-5s (%.1f,%.1f) 离最近其它 way %.1fm → %s/%s" % (
                road["n"], ri, tag, p[0], Z(p), d, nn or "(无名)", cc))
    if a.merged and os.path.exists(a.merged):
        m = json.load(open(a.merged))
        print("-- 抽取层 raw/merged.json --")
        for kk, vv in m.items():
            print("   %-10s %6d" % (kk, len(vv)))
        print("   highway class:", dict(sorted(Counter(
            e["tags"]["highway"] for e in m["highways"]).items(), key=lambda kv: -kv[1])))
        print("   POI 分类:", dict(Counter(
            kk for e in m.get("pois", []) for kk in
            ("amenity", "shop", "tourism", "historic", "leisure", "place") if kk in e["tags"]).most_common()))


main()
