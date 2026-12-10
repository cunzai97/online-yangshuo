#!/usr/bin/env python3
"""merged.json (overpass) -> web/world/osm.json (前端直接消费的米制局部坐标)。

坐标: 原点 = bbox 西南角 (110.45, 24.75), x 向东(米), z 向南(米, 与前端 three.js 一致: z 增大朝南)。
高程 y 从 SRTM DEM 双线性采样。
"""
import array
import json
import math
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LON0, LAT0 = 110.45, 24.75
TILE = 3601
M_PER_SEC_LAT = 30.80
M_PER_SEC_LON = 30.80 * 0.908  # cos(24.8°)

HGT = os.path.join(ROOT, "raw", "N24E110.hgt")


class Dem:
    def __init__(self):
        with open(HGT, "rb") as f:
            self.a = array.array("h")
            self.a.frombytes(f.read(TILE * TILE * 2))
        if __import__("sys").byteorder == "little":
            self.a.byteswap()

    def at(self, lon, lat):
        i = (lon - 110.0) * 3600
        j = (25.0 - lat) * 3600
        i0, j0 = int(i), int(j)
        i0 = max(0, min(TILE - 1, i0))
        j0 = max(0, min(TILE - 1, j0))
        i1 = min(TILE - 1, i0 + 1)
        j1 = min(TILE - 1, j0 + 1)
        fx, fy = i - i0, j - j0
        v = (self.a[j0 * TILE + i0] * (1 - fx) * (1 - fy)
             + self.a[j0 * TILE + i1] * fx * (1 - fy)
             + self.a[j1 * TILE + i0] * (1 - fx) * fy
             + self.a[j1 * TILE + i1] * fx * fy)
        return 0.0 if v < -200 else float(v)


def to_local(lon, lat):
    x = (lon - LON0) * 3600 * M_PER_SEC_LON
    z = (LAT0 + 1.0 - lat) * 0  # placeholder
    z = (lat - LAT0) * 3600 * M_PER_SEC_LAT
    # 前端约定 z 向南为正 => z = -(lat-lat0)*mps
    return x, -z


def main():
    dem = Dem()
    rng = random.Random(42)
    rng2 = random.Random(43)
    src = json.load(open(os.path.join(ROOT, "raw", "merged.json")))

    def bheight(tags):
        h = tags.get("height")
        if h:
            try:
                return min(float(str(h).replace("m", "")), 300)
            except ValueError:
                pass
        lv = tags.get("building:levels")
        if lv:
            try:
                return min(float(lv) * 3.0 + 1, 300)
            except ValueError:
                pass
        return None

    buildings = []
    for e in src["buildings"]:
        g = e.get("geometry", [])
        if len(g) < 4:
            continue
        pts = [to_local(p["lon"], p["lat"]) for p in g]
        # 简单去重复尾点
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        tags = e.get("tags", {})
        h = bheight(tags)
        if h is None:
            if tags.get("building") in ("garage", "shed", "roof"):
                h = 3.6
            else:
                cx = sum(p[0] for p in pts) / len(pts)
                cz = sum(p[1] for p in pts) / len(pts)
                in_town = 3000 <= cx <= 6800 and -5200 <= cz <= -1000
                floors = rng2.choice([2, 2, 3, 3, 4, 4, 5, 6]) if in_town else rng2.choice([1, 1, 2, 2, 3])
                h = 4.2 + (floors - 1) * 3.1
        ys = [dem.at(pg["lon"], pg["lat"]) for pg in g]
        y = min(ys)
        buildings.append({
            "p": [[round(x, 1), round(z, 1)] for x, z in pts],
            "h": round(h, 1),
            "y": round(y, 1),
            "c": tags.get("building") or "yes",
        })

    ROADS = {  # class -> 宽度(m), 层级(渲染顺序/颜色)
        "motorway": (14, 0), "trunk": (12, 0), "primary": (10, 1),
        "secondary": (8, 1), "tertiary": (7, 2), "unclassified": (5.5, 2),
        "residential": (5, 3), "living_street": (4.5, 3), "pedestrian": (5, 2),
        "service": (3.5, 4), "track": (3, 4), "path": (1.8, 5),
        "footway": (1.8, 5), "steps": (1.8, 5), "cycleway": (2, 5),
    }
    roads = []
    for e in src["highways"]:
        cls = e.get("tags", {}).get("highway")
        if cls not in ROADS:
            continue
        w, tier = ROADS[cls]
        g = e.get("geometry", [])
        if len(g) < 2:
            continue
        pts = []
        for p in g:
            x, z = to_local(p["lon"], p["lat"])
            y = dem.at(p["lon"], p["lat"])
            pts.append((round(x, 1), round(y, 1), round(z, 1)))
        roads.append({"c": cls, "w": w, "t": tier, "n": e.get("tags", {}).get("name"), "p": pts})

    # ---- 多边形相交工具(补楼不能压已有建筑/步行街) ----
    def _ccw(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def _seg_hit(p1, p2, p3, p4):
        d1, d2 = _ccw(p3, p4, p1), _ccw(p3, p4, p2)
        d3, d4 = _ccw(p1, p2, p3), _ccw(p1, p2, p4)
        return (d1 > 0) != (d2 > 0) and (d3 > 0) != (d4 > 0)

    def _inside(pt, poly):
        x, z = pt
        c = False
        for i in range(len(poly)):
            x1, z1 = poly[i]
            x2, z2 = poly[(i + 1) % len(poly)]
            if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
                c = not c
        return c

    def polys_overlap(A, B):
        for i in range(len(A)):
            a1, a2 = A[i], A[(i + 1) % len(A)]
            for j in range(len(B)):
                if _seg_hit(a1, a2, B[j], B[(j + 1) % len(B)]):
                    return True
        return _inside(A[0], B) or _inside(B[0], A)

    def seg_hits_poly(p1, p2, poly):
        for i in range(len(poly)):
            if _seg_hit(p1, p2, poly[i], poly[(i + 1) % len(poly)]):
                return True
        return _inside(p1, poly) or _inside(p2, poly)

    GRID = 30
    bgrid = {}

    def grid_add(poly):
        xs = [p[0] for p in poly]
        zs = [p[1] for p in poly]
        for gx in range(int(min(xs) // GRID), int(max(xs) // GRID) + 1):
            for gz in range(int(min(zs) // GRID), int(max(zs) // GRID) + 1):
                bgrid.setdefault((gx, gz), []).append(poly)

    def overlaps_any(poly):
        xs = [p[0] for p in poly]
        zs = [p[1] for p in poly]
        seen = set()
        for gx in range(int(min(xs) // GRID), int(max(xs) // GRID) + 1):
            for gz in range(int(min(zs) // GRID), int(max(zs) // GRID) + 1):
                for other in bgrid.get((gx, gz), ()):
                    if id(other) in seen:
                        continue
                    seen.add(id(other))
                    if polys_overlap(poly, other):
                        return True
        return False

    for b in buildings:
        grid_add(b["p"])

    # ---- 程序化补楼: 沿路网两侧生成低模建筑, 填补 OSM 覆盖缺口 ----
    real_cells = set()
    DEDUP = 18
    for b in buildings:
        xs = [p[0] for p in b["p"]]
        zs = [p[1] for p in b["p"]]
        for cx in range(int(min(xs) // DEDUP), int(max(xs) // DEDUP) + 1):
            for cz in range(int(min(zs) // DEDUP), int(max(zs) // DEDUP) + 1):
                real_cells.add((cx, cz))
    CORE = (3900, -3700)  # 城区密度中心
    # 步行街线段(补楼不能压上去)
    ped_segments = []
    for _rd in roads:
        if _rd["n"] in ("西街", "县前街") or _rd["c"] == "pedestrian":
            for _k in range(1, len(_rd["p"])):
                ped_segments.append((_rd["p"][_k - 1][0], _rd["p"][_k - 1][2],
                                     _rd["p"][_k][0], _rd["p"][_k][2]))
    TOWN_X = (3200, 6800)   # 县城核心区范围(米)
    TOWN_Z = (-5200, -1200)
    INFILL_CLASSES = {"primary": 1, "secondary": 1, "tertiary": 1, "unclassified": 1,
                      "residential": 1, "living_street": 1, "pedestrian": 1, "service": 1}
    # 临街建筑退线(米): 路面边缘到建筑立面的距离, 留给人行道+行道树
    SETBACK = 4.0
    PED_SETBACK = 2.5
    synth = 0
    for rd in roads:
        if rd["c"] not in INFILL_CLASSES or synth > 9000:
            continue
        pts = rd["p"]
        w = rd["w"]
        setback = PED_SETBACK if rd["c"] == "pedestrian" else SETBACK
        acc = 0.0
        for i in range(1, len(pts)):
            x0, y0, z0 = pts[i - 1]
            x1, y1, z1 = pts[i]
            seg = math.hypot(x1 - x0, z1 - z0)
            if seg < 1:
                continue
            dx, dz = (x1 - x0) / seg, (z1 - z0) / seg
            nx, nz = -dz, dx
            midx, midz = (x0 + x1) / 2, (z0 + z1) / 2
            dc = math.hypot(midx - CORE[0], midz - CORE[1])
            step_s = 14.0 if dc < 1500 else 22.0
            keep = 0.8 if dc < 1500 else 0.5
            while acc < seg:
                px, pz = x0 + dx * acc, z0 + dz * acc
                for side in (1, -1):
                    depth = rng.uniform(8, 12)
                    bw = rng.uniform(7, 13)
                    off = w / 2 + setback + depth / 2
                    cx = px + nx * off * side
                    cz = pz + nz * off * side
                    if not (TOWN_X[0] <= cx <= TOWN_X[1] and TOWN_Z[0] <= cz <= TOWN_Z[1]):
                        continue
                    if (int(cx) // DEDUP, int(cz) // DEDUP) in real_cells:
                        continue
                    if rng.random() > keep:
                        continue
                    corners = []
                    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        ax = cx + dx * (bw / 2) * sx + nx * (depth / 2) * sz
                        az = cz + dz * (bw / 2) * sx + nz * (depth / 2) * sz
                        corners.append((round(ax, 1), round(az, 1)))
                    # 剔除压在步行街上的补楼(否则街道被墙堵死, 玩家卡住)
                    if any(seg_hits_poly((sx0, sz0), (sx1, sz1), corners)
                           for (sx0, sz0, sx1, sz1) in ped_segments):
                        continue
                    # 剔除与已有建筑重叠的补楼(共面墙会导致渲染时 z-fighting 闪烁)
                    if overlaps_any(corners):
                        continue
                    lon = LON0 + cx / (3600 * M_PER_SEC_LON)
                    lat = LAT0 - cz / (3600 * M_PER_SEC_LAT)
                    by = dem.at(lon, lat)
                    dist_c = math.hypot(cx - CORE[0], cz - CORE[1]) / 2000
                    floors = rng.choice([2, 3, 3, 4, 4, 5, 6, 7]) if dist_c < 0.8 else rng.choice([1, 2, 2, 3, 3, 4])
                    bh = 4.2 + (floors - 1) * 3.1
                    buildings.append({
                        "p": corners, "h": round(bh, 1), "y": round(by, 1), "c": "synth",
                    })
                    grid_add(corners)
                    real_cells.add((int(cx) // DEDUP, int(cz) // DEDUP))
                    synth += 1
                acc += step_s
    print("synthetic buildings:", synth)

    waters = []
    for e in src["water"]:
        g = e.get("geometry", [])
        if len(g) < 4:
            continue
        pts = [to_local(p["lon"], p["lat"]) for p in g]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        # 水面高程: 用多边形顶点 DEM 的低位值
        ys = sorted(dem.at(p["lon"], p["lat"]) for p in g)
        wy = ys[max(0, len(ys) // 10)]
        waters.append({"p": [[round(x, 1), round(z, 1)] for x, z in pts], "y": round(wy, 1)})

    # ---- 商铺标记: 临主干道/步行街的楼底层开商铺 ----
    MAIN = {"primary", "secondary", "tertiary", "living_street", "pedestrian", "unclassified"}
    road_pts = {}
    for rd in roads:
        if rd["c"] not in MAIN:
            continue
        for p in rd["p"]:
            road_pts[(int(p[0]) // 40, int(p[2]) // 40)] = True
    for b in buildings:
        cx = sum(p[0] for p in b["p"]) / len(b["p"])
        cz = sum(p[1] for p in b["p"]) / len(b["p"])
        gx, gz = int(cx) // 40, int(cz) // 40
        near = any(((gx + dx, gz + dz) in road_pts)
                   for dx in (-1, 0, 1) for dz in (-1, 0, 1))
        if near:
            b["shop"] = 1

    # ---- 路名网格 (步行时显示当前所在街道) ----
    PRIORITY = {"primary": 0, "secondary": 1, "tertiary": 2, "unclassified": 3,
                "residential": 4, "pedestrian": 1, "living_street": 3}
    grid = {}
    for rd in roads:
        nm = rd["n"]
        if not nm or rd["c"] not in PRIORITY:
            continue
        pr = PRIORITY[rd["c"]]
        for p in rd["p"]:
            gx, gz = int(p[0]) // 40, int(p[2]) // 40
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    k = (gx + dx, gz + dz)
                    cur = grid.get(k)
                    if cur is None or pr < cur[0]:
                        grid[k] = (pr, nm, p[1], rd["c"])
    street = {f"{k[0]},{k[1]}": [v[1], round(v[2], 2), v[3]] for k, v in grid.items()}

    # ---- 西街/县前街步行带导出 ----
    ped = []
    for rd in roads:
        if rd["n"] in ("西街", "县前街"):
            ped.append(rd["p"])

    peaks = []
    for e in src["peaks"]:
        t = e.get("tags", {})
        name = t.get("name")
        x, z = to_local(e["lon"], e["lat"])
        peaks.append({"x": round(x, 1), "z": round(z, 1), "name": name})

    out = {"buildings": buildings, "roads": roads, "waters": waters, "peaks": peaks,
           "street": street, "ped": ped,
           "meta": {"setback": SETBACK, "pedSetback": PED_SETBACK}}
    dst = os.path.join(ROOT, "web", "world", "osm.json")
    json.dump(out, open(dst, "w"), ensure_ascii=False)
    print(f"buildings={len(buildings)} roads={len(roads)} waters={len(waters)} peaks={len(peaks)} -> {dst} ({os.path.getsize(dst)/1e6:.2f}MB)")


if __name__ == "__main__":
    main()