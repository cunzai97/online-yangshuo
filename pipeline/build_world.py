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
LON1, LAT1 = 110.56, 24.82
TILE = 3601
M_PER_SEC_LAT = 30.80
M_PER_SEC_LON = 30.80 * 0.908  # cos(24.8°)

HGT = os.path.join(ROOT, "raw", "N24E110.hgt")
RIVERS_RAW = os.path.join(ROOT, "raw", "rivers.json")
TERRAIN_JSON = os.path.join(ROOT, "web", "world", "terrain.json")

# OSM 把 漓江/遇龙河/田家河 画成 waterway=river 中心线, 没有水面多边形。
# 只查 natural=water 会整条漓江都漏掉; 而中心线缓冲出的水面若不下切河床,
# 又会被地形埋住(原来那个标着"遇龙河"的小多边形就是这么看不见的)。
RIVER_W = {"漓江": 90, "遇龙河": 26, "田家河": 40}  # OSM 无 width 标签时按实际河宽给
RIVER_W_DEF = 10
BED_DEPTH = 2.2        # 水面到河床的深度(m)
CUT_MAX = 25.0         # 河段两岸比水面高出这么多米就放弃渲染(中心线穿峰顶)
RING_W = (0.55, 0.22)  # 河岸过渡圈权重: 外扩 1 格 / 2 格
MITER_CAP = 12.0       # miter 在急弯处最多额外外推这么多米: 宽带急弯不封顶会甩出几百米的假河岸
MASK_CELL = 48         # 前端"此处是水"遮罩的格子边长(m)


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
    z = (lat - LAT0) * 3600 * M_PER_SEC_LAT
    # 前端约定 z 向南为正 => z = -(lat-lat0)*mps
    return x, -z


def to_lonlat(x, z):
    return LON0 + x / (3600 * M_PER_SEC_LON), LAT0 - z / (3600 * M_PER_SEC_LAT)


class Terrain:
    """terrain.json 网格采样, 插值方式与前端 groundY 逐字一致(对角线 b-d)。

    h 是下切后的地面, h0 是 SRTM 原始地面 —— 路面要按 h0 铺, 桥/堤才不会被河床吞掉。
    """

    def __init__(self, path=TERRAIN_JSON):
        t = json.load(open(path))
        self.t = t
        self.h0 = [float(v) for v in (t.get("h0") or t["h"])]
        self.cols, self.rows = t["cols"], t["rows"]
        self.sx, self.sz = t["size_m"]["x"], t["size_m"]["z"]
        self.dx = self.sx / (self.cols - 1)
        self.dz = self.sz / (self.rows - 1)
        self.h = list(self.h0)

    def at(self, x, z):
        fx, fz = x / self.dx, (z + self.sz) / self.dz
        ci = max(0, min(self.cols - 2, int(fx)))
        r = max(0, min(self.rows - 2, int(fz)))
        u = max(0.0, min(1.0, fx - ci))
        v = max(0.0, min(1.0, fz - r))
        i = r * self.cols + ci
        h = self.h
        a, b, d, e = h[i], h[i + 1], h[i + self.cols], h[i + self.cols + 1]
        if u + v <= 1:
            return a + (b - a) * u + (d - a) * v
        return e + (d - e) * (1 - u) + (b - e) * (1 - v)

    def save(self):
        out = dict(self.t)
        out["h"] = [round(v, 1) for v in self.h]
        out["h0"] = [round(v, 1) for v in self.h0]
        out["min"] = round(min(self.h), 1)
        out["max"] = round(max(self.h), 1)
        out["carved"] = 1
        with open(TERRAIN_JSON, "w") as f:
            json.dump(out, f)
        return os.path.getsize(TERRAIN_JSON)


def _clip_seg(p, q):
    """Liang-Barsky: 线段落在 bbox 内的参数区间; 完全在外返回 None"""
    dx, dy = q[0] - p[0], q[1] - p[1]
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, p[0] - LON0), (dx, LON1 - p[0]), (-dy, p[1] - LAT0), (dy, LAT1 - p[1])):
        if abs(pp) < 1e-15:
            if qq < 0:
                return None
        else:
            r = qq / pp
            if pp < 0:
                if r > t1:
                    return None
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    return None
                if r < t1:
                    t1 = r
    return (t0, t1) if t1 > t0 + 1e-12 else None


def clip_way(geom, min_len=60):
    """经纬度折线裁到场景 bbox -> 若干段局部米制折线(出界处必须 flush, 否则整段被吞)"""
    lp = [(p["lon"], p["lat"]) for p in geom]
    runs, cur = [], None
    for i in range(len(lp) - 1):
        p, q = lp[i], lp[i + 1]
        c = _clip_seg(p, q)
        if c is None:
            if cur and len(cur) >= 2:
                runs.append(cur)
            cur = None
            continue
        a = (p[0] + (q[0] - p[0]) * c[0], p[1] + (q[1] - p[1]) * c[0])
        b = (p[0] + (q[0] - p[0]) * c[1], p[1] + (q[1] - p[1]) * c[1])
        if cur is None or math.dist(cur[-1], a) > 1e-9:
            if cur and len(cur) >= 2:
                runs.append(cur)
            cur = [a, b]
        else:
            cur.append(b)
    if cur and len(cur) >= 2:
        runs.append(cur)
    keep = []
    for r in runs:
        loc = [to_local(*p) for p in r]
        if sum(math.dist(loc[i], loc[i + 1]) for i in range(len(loc) - 1)) >= min_len:
            keep.append(loc)
    return keep


def _norm(dx, dz):
    l = math.hypot(dx, dz) or 1.0
    return dx / l, dz / l


def station_normal(cl, i):
    """第 i 站的法向 + miter 外推系数: 急弯处水面带才不会掐成一根针"""
    x, z = cl[i]
    n = len(cl)
    if i == 0 or i == n - 1:
        dx, dz = (cl[1][0] - x, cl[1][1] - z) if i == 0 else (x - cl[-2][0], z - cl[-2][1])
        nx, nz = _norm(-dz, dx)
        return nx, nz, 1.0
    ax, az = _norm(x - cl[i - 1][0], z - cl[i - 1][1])
    bx, bz = _norm(cl[i + 1][0] - x, cl[i + 1][1] - z)
    n0 = (-az, ax)
    n1 = (-bz, bx)
    sx, sz = n0[0] + n1[0], n0[1] + n1[1]
    if math.hypot(sx, sz) < 1e-9:  # 180° 折返
        return n0[0], n0[1], 1.0
    nx, nz = _norm(sx, sz)
    cos_half = max(0.34, nx * n0[0] + nz * n0[1])
    return nx, nz, min(3.0, 1.0 / cos_half)


def station_hw(hw, i):
    """第 i 站的 (左半宽, 右半宽)。

    接三种写法: 标量(全程等宽)、逐站标量列表、逐站 (左,右) 对列表。
    真实水面多边形常常偏在中心线一侧(OSM 的河道中心线不是中线轴), 左右分开算
    才不会一岸甩出水面、另一岸留出一片干地。
    """
    h = hw[i] if isinstance(hw, list) else hw
    return h if isinstance(h, tuple) else (h, h)


def miter_off(m, hw):
    """miter 外推系数封顶: 窄溪(半宽 5m)要 m=3 才不断, 百米宽的河在急弯 m=3 就甩出三百米。"""
    return min(m, 1.0 + MITER_CAP / max(hw, 1.0))


def ribbon(cl, hw):
    """中心线 -> 左右岸折线(等长, 一一对应)"""
    L, R = [], []
    for i in range(len(cl)):
        x, z = cl[i]
        hl, hr = station_hw(hw, i)
        nx, nz, m = station_normal(cl, i)
        L.append((x + nx * hl * miter_off(m, hl), z + nz * hl * miter_off(m, hl)))
        R.append((x - nx * hr * miter_off(m, hr), z - nz * hr * miter_off(m, hr)))
    return L, R


def water_line(cl, ter, hw):
    """水面高程 + 每站是否可渲染。

    横切地形取中位数(河床代理) -> 纵向重平滑 -> 坡度限幅:
    一条河纵向能差几十米(漓江上游段河谷深 80m), 用单一 y 会让水面穿山或悬空;
    而 SRTM 在喀斯特峡谷/采石场又有十几米的假落差, 不平掉水面就是一串断崖。
    不做"低于两岸"的钳制: 河床已被下切到水面以下 BED_DEPTH, 水面不会被埋,
    反倒是一钳制就把假落差重新引进水面。
    """
    ch, lo = [], []
    for i in range(len(cl)):
        x, z = cl[i]
        hl, hr = station_hw(hw, i)
        nx, nz, _ = station_normal(cl, i)
        vals = sorted(ter.at(x + nx * o, z + nz * o)
                      for o in (-hl, -hl * 0.7, -hl * 0.35, 0, hr * 0.35, hr * 0.7, hr))
        ch.append(vals[3])   # 中位数
        lo.append(vals[0])   # 横切最低地形
    n = len(ch)
    W = 6  # ±6 站(约 ±300m) 滑窗: 真实河床坡在 0.1‰~2‰, 这个尺度的平滑不会削掉真坡度
    sm = [sum(ch[max(0, i - W):min(n, i + W + 1)]) /
          (min(n, i + W + 1) - max(0, i - W)) for i in range(n)]
    y = sm
    for _ in range(4):  # 双向松弛, 把残余假落差削到 1.5% 坡度以内
        for i in range(1, n):
            lim = max(0.25, 0.015 * max(1.0, math.dist(cl[i - 1], cl[i])))
            d = y[i] - y[i - 1]
            if d > lim:
                y[i] = y[i - 1] + lim
            elif d < -lim:
                y[i] = y[i - 1] - lim
        for i in range(n - 2, -1, -1):
            lim = max(0.25, 0.015 * max(1.0, math.dist(cl[i], cl[i + 1])))
            d = y[i] - y[i + 1]
            if d > lim:
                y[i] = y[i + 1] + lim
            elif d < -lim:
                y[i] = y[i + 1] - lim
    # 中心线从喀斯特峰顶穿过时(SRTM 雷达叠掩也会这样), 下切就是在山上挖一条百米深的沟。
    # 这种站直接跳过: 宁可河在峰后消失, 也不要在山上留一条干沟。
    ok = [y[i] >= lo[i] - CUT_MAX for i in range(n)]
    return y, ok


def split_runs(cl, y, ok, hw=None, min_st=3):
    """按可渲染标记把中心线切成若干连续段(每段至少 min_st 站, 免得留碎渣)"""
    runs, cur = [], []
    for i in range(len(cl)):
        if ok[i]:
            cur.append(i)
        elif cur:
            if len(cur) >= min_st:
                runs.append(cur)
            cur = []
    if len(cur) >= min_st:
        runs.append(cur)
    return [([(cl[i][0], cl[i][1]) for i in r], [y[i] for i in r],
             ([station_hw(hw, i) for i in r] if hw is not None else None)) for r in runs]


def _pt_in_poly(pt, poly):
    x, z = pt
    c = False
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            c = not c
    return c


def _poly_area(poly):
    s = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        s += x1 * z2 - x2 * z1
    return abs(s) / 2


def _ray_poly_hit(poly, x, z, dx, dz, tmax):
    """从 (x,z) 沿 (dx,dz) 到多边形边界的第一个交点距离; 打不到返回 None。"""
    t = None
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        ex, ez = x2 - x1, z2 - z1
        den = dx * ez - dz * ex
        if abs(den) < 1e-9:
            continue
        px, pz = x1 - x, z1 - z
        s = (px * dz - pz * dx) / den        # 交点在边上的位置
        if s < 0 or s > 1:
            continue
        tt = (px * ez - pz * ex) / den       # 沿射线的距离
        if 0.5 < tt <= tmax and (t is None or tt < t):
            t = tt
    return t


def build_rivers(ter, src):
    """OSM 中心线 -> 水面带。

    河宽优先用 OSM 里已有的 water=river 水面多边形反推(面积/河长), 没有才用默认值 ——
    漓江下游宽段实际有 185m, 拍脑袋的 90m 会窄一半。
    返回 (rivers, 被河带取代的水多边形下标集合)。
    """
    segs = []
    # 中心线来源: raw/merged.json 的 rivers (当前全量: river/stream/canal + 漓江关系里
    # 没标签的成员 way), 兼容旧版单独的 raw/rivers.json
    src_riv = src.get("rivers")
    if src_riv is None and os.path.exists(RIVERS_RAW):
        src_riv = json.load(open(RIVERS_RAW))["elements"]
    if src_riv:
        for e in src_riv:
            if e.get("type") != "way" or not e.get("geometry"):
                continue
            tags = e.get("tags", {})
            if tags.get("waterway") not in ("river", "stream", "canal", "drain"):
                continue
            nm = tags.get("name") or ""
            try:
                hw = float(str(tags.get("width", "")).replace("m", "").strip()) / 2
            except ValueError:
                hw = 0
            if hw <= 0:
                hw = RIVER_W.get(nm, RIVER_W_DEF) / 2
            for cl in clip_way(e["geometry"]):
                segs.append({"n": nm, "hw": [(hw, hw)] * len(cl), "cl": cl})
    if not segs:
        print("警告: 没有河流中心线数据 (raw/merged.json 的 rivers)")
        return [], set()

    drop = set()
    for wi, e in enumerate(src["water"]):
        if e.get("tags", {}).get("water") != "river":
            continue
        g = e.get("geometry", [])
        if len(g) < 4:
            continue
        poly = [to_local(p["lon"], p["lat"]) for p in g]
        if poly[0] != poly[-1]:
            # 开口环: 隐式闭合出的边界会斜穿水面, 面积全是假的(multipolygon 的开弧
            # 要在 fetch 层按节点 id 拼成闭合环才认, 这里直接不认)
            print("  跳过开口水面多边形 way %s (%d 点, 不是闭合环)" % (e.get("id"), len(poly)))
            continue
        poly = poly[:-1]
        if len(poly) < 3:
            continue
        # 只认"中心线明显穿过它"的多边形: 湖/库区也会标 water=river
        # 逐站反推 —— 一条二十几公里的中心线 way 往往只有一小段是库区/宽水面,
        # 把整条 way 赋成一个宽度会把窄河道吹成两百米宽, 河岸跑出真实水面
        hits = {}
        for si, s in enumerate(segs):
            ins = [i for i, p in enumerate(s["cl"]) if _pt_in_poly(p, poly)]
            if len(ins) < 5:
                continue
            ln = sum(math.dist(s["cl"][ins[k]], s["cl"][ins[k + 1]]) for k in range(len(ins) - 1))
            if ln >= 300:
                hits.setdefault(s["n"], []).append((si, ins, ln))
        area = _poly_area(poly)
        for nm, hs in hits.items():
            tot = sum(h[2] for h in hs)
            base = RIVER_W.get(nm, RIVER_W_DEF)
            lo, hi = base * 0.5, min(base * 2.4, 220)
            ws = []
            for si, ins, _ln in hs:
                s = segs[si]
                for i in ins:
                    nx, nz, _m = station_normal(s["cl"], i)
                    x0, z0 = s["cl"][i]
                    # 左右分开取法向弦宽: 多边形在中心线哪一侧宽, 我们的岸就在那一侧宽。
                    # 注意 ribbon 里 L 在 +法向侧、R 在 -法向侧, 射线方向要对着, 反了就镜像
                    dL = _ray_poly_hit(poly, x0, z0, nx, nz, hi * 1.5)
                    dR = _ray_poly_hit(poly, x0, z0, -nx, -nz, hi * 1.5)
                    # 打不到(几何异常)才退到面积/河长
                    fb = area / tot / 2
                    hl = max(lo, min(dL if dL is not None else fb, hi))
                    hr = max(lo, min(dR if dR is not None else fb, hi))
                    s["hw"][i] = (hl, hr)
                    ws.append(hl + hr)
            drop.add(wi)
            ws.sort()
            print("  河宽反推: %s 由 %d 点多边形(框内河长 %.0fm)逐站法向弦宽 全宽中位 %.0fm 跨 %.0f..%.0fm 覆盖 %d 站"
                  % (nm or "(无名)", len(poly), tot, ws[len(ws) // 2], ws[0], ws[-1], len(ws)))

    def smooth_w(hw, w=1):
        """逐站河宽纵向抹平: 三点中位数削掉多边形边界处几米的突变和斜切边界打出的超长弦
        (会在河岸上折出锯齿/甩出一块三角), 又不像均值那样把窄河道和宽水面平均成中间值。"""
        n = len(hw)
        return [sorted(win := hw[max(0, i - w):min(n, i + w + 1)])[len(win) // 2]
                for i in range(n)]

    out = []
    for si, s in enumerate(segs):
        hw = smooth_w(s["hw"])
        y, ok = water_line(s["cl"], ter, hw)
        bad = sum(1 for o in ok if not o)
        if bad:
            print("  %s 段%d: %d/%d 站与地形冲突(峰顶穿过), 跳过不渲染"
                  % (s["n"] or "(无名)", si, bad, len(ok)))
        for cl, ys, hs in split_runs(s["cl"], y, ok, hw=hw):
            L, R = ribbon(cl, hs)
            out.append({"n": s["n"], "w": sum(station_hw(hs, i)[0] + station_hw(hs, i)[1]
                                              for i in range(len(hs))) / len(hs),
                        "cl": cl, "L": L, "R": R, "y": ys})
    return out, drop


def carve_rivers(ter, rivers, keep=frozenset()):
    """河带内压到河床, 外扩两圈过渡; keep(路带)里的格子不下切。
    返回 (湿格集合{(ci,r):(水面y,权重)}, 河带格集合)"""
    cols, rows, dx, dz, sz = ter.cols, ter.rows, ter.dx, ter.dz, ter.sz
    bed = {}
    rib = set()
    for rv in rivers:
        L, R, ys = rv["L"], rv["R"], rv["y"]
        # 压整个四边形内部, 不能只压站线: 站距 60~100m 而地形格 28m,
        # 只压站线会在站与站之间留下没下切的地形, 把水面顶穿成锯齿
        for i in range(len(L) - 1):
            ax, az = L[i]
            bx, bz = R[i]
            cx, cz = L[i + 1]
            ddx, ddz = R[i + 1]
            yq = min(ys[i], ys[i + 1])
            nt = max(1, int(math.hypot(cx - ax, cz - az) / 9))
            nf = max(1, int(math.hypot(bx - ax, bz - az) / 9))
            for it in range(nt + 1):
                t = it / nt
                lx = ax + (cx - ax) * t
                lz = az + (cz - az) * t
                rx = bx + (ddx - bx) * t
                rz = bz + (ddz - bz) * t
                for kf in range(nf + 1):
                    f = kf / nf
                    x = lx + (rx - lx) * f
                    z = lz + (rz - lz) * f
                    ci, r = int(round(x / dx)), int(round((z + sz) / dz))
                    if 0 <= ci < cols and 0 <= r < rows:
                        key = (ci, r)
                        rib.add(key)
                        if key in keep:
                            continue
                        if key not in bed or yq < bed[key][0]:
                            bed[key] = (yq, 1.0)
    wet = dict(bed)
    for (ci, r), (b, _w) in bed.items():
        for dr in (-2, -1, 1, 2):
            for dc in (-2, -1, 0, 1, 2):
                d = max(abs(dr), abs(dc))
                if d == 0 or d > 2:
                    continue
                key = (ci + dc, r + dr)
                if not (0 <= key[0] < cols and 0 <= key[1] < rows) or key in bed or key in keep:
                    continue
                w = RING_W[d - 1]
                if key not in wet or w > wet[key][1]:
                    wet[key] = (b, w)
    for (ci, r), (b, w) in wet.items():
        i = r * cols + ci
        target = b - BED_DEPTH
        ter.h[i] = ter.h0[i] + (target - ter.h0[i]) * w
    return wet, rib


def main():
    dem = Dem()
    rng = random.Random(42)
    rng2 = random.Random(43)
    src = json.load(open(os.path.join(ROOT, "raw", "merged.json")))

    ROADS = {  # class -> 宽度(m), 层级(渲染顺序/颜色)
        "motorway": (14, 0), "trunk": (12, 0), "primary": (10, 1),
        "secondary": (8, 1), "tertiary": (7, 2), "unclassified": (5.5, 2),
        "residential": (5, 3), "living_street": (4.5, 3), "pedestrian": (5, 2),
        "service": (3.5, 4), "track": (3, 4), "path": (1.8, 5),
        "footway": (1.8, 5), "steps": (1.8, 5), "cycleway": (2, 5),
        # 匝道/连接道: 之前不在表里, 7 条 way 被整条丢掉, 路口就不连通
        "motorway_link": (14, 0), "trunk_link": (12, 0),
        "primary_link": (10, 1), "secondary_link": (8, 1), "tertiary_link": (7, 2),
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

    ter = Terrain()
    rivers, river_drop = build_rivers(ter, src)
    # 路带内的格子不下切: 前端路面按原始地形(h0)铺, 沿河的路留在原地面成堤、
    # 跨河的路成桥; 若把路带也压进河床, 路面就悬在压低的地形上
    keep = set()
    for rd in roads:
        hw = rd["w"] / 2 + 5.0
        for i in range(len(rd["p"]) - 1):
            ax, az = rd["p"][i][0], rd["p"][i][2]
            bx, bz = rd["p"][i + 1][0], rd["p"][i + 1][2]
            ln = math.hypot(bx - ax, bz - az) or 1.0
            nx, nz = -(bz - az) / ln, (bx - ax) / ln
            steps = max(1, int(ln / 6))
            for k in range(steps + 1):
                t = k / steps
                px, pz = ax + (bx - ax) * t, az + (bz - az) * t
                for s in (-1.0, -0.5, 0.0, 0.5, 1.0):
                    x, z = px + nx * hw * s, pz + nz * hw * s
                    ci, r = int(round(x / ter.dx)), int(round((z + ter.sz) / ter.dz))
                    if 0 <= ci < ter.cols and 0 <= r < ter.rows:
                        keep.add((ci, r))
    wet, ribbon = carve_rivers(ter, rivers, keep)
    for rv in rivers:
        print("river %-6s w=%3.0fm %3d站 水面 %.1f..%.1fm" %
              (rv["n"] or "(无名)", rv["w"], len(rv["cl"]), min(rv["y"]), max(rv["y"])))

    def wet_ys(pts):
        """落在河带(权重 1)里的点 -> 对应水面高程"""
        out = []
        for (x, z) in pts:
            v = wet.get((int(round(x / ter.dx)), int(round((z + ter.sz) / ter.dz))))
            if v and v[1] >= 1.0:
                out.append(v[0])
        return out

    def in_water(pts):
        """整栋都在河带里才算"压在水里"。只要有一个顶点在河带上就删楼,
        会把岸上的真实建筑吃掉(漓江边一排楼就是这么没的)。"""
        ys = wet_ys(pts)
        return len(ys) >= len(pts)

    def bheight(tags):
        """返回 (高度, 是否来自标签)。height / building:levels 是 OSM 里仅有的高度依据,
        本区只有 0 条 height、4 条 building:levels —— 其余只能按地段估层数。"""
        h = tags.get("height")
        if h:
            try:
                return min(float(str(h).replace("m", "")), 300), 1
            except ValueError:
                pass
        lv = tags.get("building:levels")
        if lv:
            try:
                return min(float(lv) * 3.0 + 1, 300), 1
            except ValueError:
                pass
        return None, 0

    buildings = []
    in_river = 0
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
        if in_water(pts):
            in_river += 1
            continue
        tags = e.get("tags", {})
        h, hl = bheight(tags)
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
        b = {
            "p": [[round(x, 1), round(z, 1)] for x, z in pts],
            "h": round(h, 1),
            "y": round(y, 1),
            "c": tags.get("building") or "yes",
        }
        if tags.get("name"):
            b["n"] = tags["name"]          # 楼名(县政府/酒店/学校…), 前端忽略不报错
        if hl:
            b["hl"] = 1                    # 高度来自 OSM 标签而不是估的
        buildings.append(b)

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
                    # 河道里的补楼直接不要(否则楼站在水中央)
                    if in_water(corners):
                        continue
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
    dup_river = 0
    lifted = 0
    snapped = 0
    open_ring = 0
    for wi, e in enumerate(src["water"]):
        g = e.get("geometry", [])
        if len(g) < 4:
            continue
        pts = [to_local(p["lon"], p["lat"]) for p in g]
        if pts[0] != pts[-1]:
            # 开口环当多边形用会隐式闭合出一条假水面(multipolygon 的没拼接开弧)
            open_ring += 1
            continue
        pts = pts[:-1]
        if len(pts) < 3:
            continue
        # 已经用中心线缓冲成河带的(漓江/田家河本体)不再叠一层水面, 否则两张水共面
        if wi in river_drop:
            dup_river += 1
            continue
        # 水面高程: 用多边形顶点 DEM 的低位值
        ys = sorted(dem.at(p["lon"], p["lat"]) for p in g)
        wy = ys[max(0, len(ys) // 10)]
        riv = wet_ys(pts)
        if riv:
            # 压在河带上的水面(湖/库区也常标 water=river)对齐到河面高程,
            # 否则两张水一高一低, 高的那张会像一块平板戳在河面上
            wy = sum(riv) / len(riv)
            snapped += 1
        else:
            # 水面低于池底地形就等于没有水 —— 顶到最低地形之上一点
            tmin = min(ter.at(x, z) for x, z in pts)
            if wy < tmin + 0.2:
                wy = tmin + 0.3
                lifted += 1
        waters.append({"p": [[round(x, 1), round(z, 1)] for x, z in pts], "y": round(wy, 1)})
    print("waters: 河带取代 %d, 对齐河面 %d, 水面被埋而抬高 %d, 开口环剔除 %d"
          % (dup_river, snapped, lifted, open_ring))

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

    # ---- 步行带(步行街)导出 ----
    # OSM 把西街画成两条命名 way, 中间靠一段没有 name 的 highway=pedestrian 连接段接上:
    # 只按名字取, 西街就在蟠桃路口断成两截(实测两条命名 way 端点相距 63.8m)。
    # 这里把命名步行街 way 与城区内无名 pedestrian 连接段按端点距离接成连续折线。
    PED_NAMES = ("西街", "县前街")
    PED_JOIN = 20.0

    def _pd(pts):
        return sum(math.dist((pts[i][0], pts[i][2]), (pts[i + 1][0], pts[i + 1][2]))
                   for i in range(len(pts) - 1))

    def _try_join(a, b, tol):
        """端点最近(<=tol)的两条折线接起来, 必要时翻转; 重合点只留一个。"""
        cand = [(math.dist((a[i][0], a[i][2]), (b[j][0], b[j][2])), i, j)
                for i in (0, len(a) - 1) for j in (0, len(b) - 1)]
        if not cand:
            return None
        d, i, j = min(cand)
        if d > tol:
            return None
        A = a[::-1] if i == 0 else a          # 接点放到 A 的尾
        B = b[::-1] if j == len(b) - 1 else b  # 接点放到 B 的首
        return (A + B[1:]) if d < 0.5 else (A + B)

    def merge_lines(lines, pool, tol):
        lines, pool = [list(l) for l in lines], [list(l) for l in pool]
        changed = True
        while changed:
            changed = False
            for i in range(len(lines)):
                for j in range(len(pool) - 1, -1, -1):
                    m = _try_join(lines[i], pool[j], tol)
                    if m:
                        lines[i] = m
                        pool.pop(j)
                        changed = True
            for i in range(len(lines)):
                for j in range(len(lines) - 1, i, -1):
                    m = _try_join(lines[i], lines[j], tol)
                    if m:
                        lines[i] = m
                        lines.pop(j)
                        changed = True
        return lines

    in_town = lambda rd: all(TOWN_X[0] <= q[0] <= TOWN_X[1] and TOWN_Z[0] <= q[2] <= TOWN_Z[1]
                             for q in rd["p"])
    ped_pool = [[p for p in rd["p"]] for rd in roads
                if (rd["c"] == "pedestrian" or rd["n"] in PED_NAMES) and len(rd["p"]) > 1 and in_town(rd)]
    ped = merge_lines(ped_pool, [], PED_JOIN)
    # 前端出生点/西街标签取 ped[0]: 含西街顶点的折线必须排第一, 其次按长度
    XJ = {(round(q[0], 3), round(q[2], 3)) for rd in roads if rd["n"] == "西街" for q in rd["p"]}
    ped.sort(key=lambda l: (0 if any((round(q[0], 3), round(q[2], 3)) in XJ for q in l) else 1, -_pd(l)))
    print("步行街折线: %d 条 总长 %.0fm (最长 %.0fm)" % (len(ped), sum(_pd(l) for l in ped), _pd(ped[0]) if ped else 0))

    peaks = []
    for e in src["peaks"]:
        t = e.get("tags", {})
        name = t.get("name")
        x, z = to_local(e["lon"], e["lat"])
        peaks.append({"x": round(x, 1), "z": round(z, 1), "name": name})

    rivers_out = []
    for rv in rivers:
        rivers_out.append({
            "n": rv["n"], "w": round(rv["w"], 1),
            "L": [[round(x, 1), round(z, 1), round(y, 2)] for (x, z), y in zip(rv["L"], rv["y"])],
            "R": [[round(x, 1), round(z, 1), round(y, 2)] for (x, z), y in zip(rv["R"], rv["y"])],
            "C": [[round(x, 1), round(z, 1), round(y, 2)] for (x, z), y in zip(rv["cl"], rv["y"])],
        })
    water_mask = sorted({
        "%d,%d" % (math.floor(ci * ter.dx / MASK_CELL), math.floor((-ter.sz + r * ter.dz) / MASK_CELL))
        for (ci, r), (_b, w) in wet.items() if w >= 1.0})

    # 路面是按原始地形(h0)铺的, 统计有多少路点落在水带里 -> 前端需要 h0 才能做成桥/堤
    road_wet = 0
    for rd in roads:
        for (x, _y, z) in rd["p"]:
            k = (int(round(x / ter.dx)), int(round((z + ter.sz) / ter.dz)))
            if k in ribbon:
                road_wet += 1
                break

    # ---- POI: amenity / shop / tourism / historic / leisure / place (node 或 way 质心) ----
    POI_KEYS = ("amenity", "shop", "tourism", "historic", "leisure", "place")
    pois = []
    for e in src.get("pois") or []:
        t = e.get("tags") or {}
        cat = next((k for k in POI_KEYS if t.get(k)), None)
        if not cat:
            continue
        lon, lat = e.get("lon"), e.get("lat")
        if lon is None and e.get("geometry"):
            g = e["geometry"]
            lon = sum(p["lon"] for p in g) / len(g)
            lat = sum(p["lat"] for p in g) / len(g)
        if lon is None:
            continue
        x, z = to_local(lon, lat)
        if not (0 <= x <= ter.sx and -ter.sz <= z <= 0):
            continue
        pois.append({"x": round(x, 1), "z": round(z, 1), "c": cat, "k": t[cat],
                     "n": t.get("name") or t.get("name:en")})

    out = {"buildings": buildings, "roads": roads, "waters": waters, "peaks": peaks,
           "street": street, "ped": ped, "rivers": rivers_out, "waterMask": water_mask,
           "pois": pois, "meta": {"setback": SETBACK, "pedSetback": PED_SETBACK}}
    dst = os.path.join(ROOT, "web", "world", "osm.json")
    json.dump(out, open(dst, "w"), ensure_ascii=False)
    tsize = ter.save()
    print("补楼剔除河道内 %d 栋; 路面落在水带里的 %d 条(前端用 h0 铺成桥/堤)" % (in_river, road_wet))
    print(f"terrain: 河床下切 {len(wet)} 格 -> {tsize/1e6:.2f}MB")
    print(f"buildings={len(buildings)} roads={len(roads)} waters={len(waters)} rivers={len(rivers_out)} peaks={len(peaks)} pois={len(pois)} street={len(street)} -> {dst} ({os.path.getsize(dst)/1e6:.2f}MB)")


if __name__ == "__main__":
    main()