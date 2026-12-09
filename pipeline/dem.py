#!/usr/bin/env python3
"""SRTM HGT -> 阳朔 demo 用地形网格数据。

输入: raw/N24E110.hgt (3601x3601 int16, 覆盖 109-111E/24-25N, 1弧秒)
输出: web/world/terrain.json  {origin, size_m, n, h: Float32 网格(米)}
坐标约定: 场景为米制局部平面, 原点 = bbox 西南角 (lon0,lat0), x 向东, z 向北(取负?)
前端里: x=东, y=高程(上), z=南为正 —— 与 three.js 右手系一致 (x 右, y 上, z 朝向相机/南)。
"""
import array
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HGT = os.path.join(ROOT, "raw", "N24E110.hgt")
OUT_DIR = os.path.join(ROOT, "web", "world")

# 场景范围 (demo): 阳朔县城 + 漓江段, 约 11km x 8km
LON0, LAT0 = 110.45, 24.75
LON1, LAT1 = 110.56, 24.82
TILE = 3601  # SRTM1

# 1 弧秒约 30.87m (纬度24度处经向略小, 够用)
M_PER_SEC_LAT = 30.80
M_PER_SEC_LON = 30.80 * 0.908  # cos(24.8°), 与 build_world.py 保持一致


def load_hgt_window():
    with open(HGT, "rb") as f:
        data = f.read()
    n = TILE
    # hgt: 大端 int16, 从北向南行
    arr = array.array("h")
    arr.frombytes(data[: n * n * 2])
    if sys.byteorder == "little":
        arr.byteswap()
    return arr


def main():
    arr = load_hgt_window()
    # 瓦片经度 109..111? N24E110 覆盖 lon 110-111, lat 24-25
    # 网格点 lon = 110 + i/3600, lat = 25 - j/3600 (j=0 最北)
    step = 1  # 1 弧秒 ≈ 30m, 保留喀斯特峰的尖锐形态
    cols = range(0, TILE, step)
    # 采样范围换算成瓦片内索引
    i0 = int((LON0 - 110.0) * 3600)
    i1 = int((LON1 - 110.0) * 3600)
    j0 = int((25.0 - LAT1) * 3600)  # 北边行
    j1 = int((25.0 - LAT0) * 3600)

    rows = list(range(j0, j1 + 1, step))
    col_idx = list(range(i0, i1 + 1, step))
    h = array.array("f")
    for j in rows:
        base = j * TILE
        for i in col_idx:
            v = arr[base + i]
            if v < -200:  # 空洞填充值
                v = 0
            h.append(float(v))
    nc = len(col_idx)
    nr = len(rows)
    # 平滑一遍 (3x3), 去掉 SRTM 噪点
    hs = array.array("f", h)
    for r in range(1, nr - 1):
        for c in range(1, nc - 1):
            o = r * nc + c
            s = (h[o] + h[o - 1] + h[o + 1] + h[o - nc] + h[o + nc]
                 + h[o - nc - 1] + h[o - nc + 1] + h[o + nc - 1] + h[o + nc + 1])
            hs[o] = s / 9.0

    size_x = (nc - 1) * step * M_PER_SEC_LON
    size_z = (nr - 1) * step * M_PER_SEC_LAT
    os.makedirs(OUT_DIR, exist_ok=True)
    out = {
        "origin": {"lon": LON0, "lat": LAT0},
        "size_m": {"x": round(size_x, 1), "z": round(size_z, 1)},
        "cols": nc,
        "rows": nr,
        "h": [round(v, 1) for v in hs],  # 行序: 北->南, 前端再翻转成 z 递增
        "min": min(hs),
        "max": max(hs),
    }
    path = os.path.join(OUT_DIR, "terrain.json")
    with open(path, "w") as f:
        json.dump(out, f)
    print(f"terrain: {nc}x{nr} grid, {size_x:.0f}m x {size_z:.0f}m, "
          f"elev {min(hs):.0f}..{max(hs):.0f}m -> {path} ({os.path.getsize(path)/1e6:.1f}MB)")


if __name__ == "__main__":
    main()