#!/usr/bin/env python3
"""建筑高度分布直方图 —— 「阳朔县城没有高楼大厦」的验收口径。

分档 0-4 / 4-8 / 8-12 / 12-18 / >18 m, 分「真实建筑(OSM 有的)」与「补楼(c=synth)」两组,
并单独给出 >18m 的栋数与其中带 OSM 高度标签(height / building:levels, 即 hl=1)的栋数。
>18m 里带标签的可以是全部, 不带标签的必须是 0 —— 程序不许凭空给出超过 18m 的楼。

用法: python3 tools/height_hist.py [osm.json]
"""
import collections
import json
import os
import sys

BINS = ((0.0, 4.0), (4.0, 8.0), (8.0, 12.0), (12.0, 18.0), (18.0, float("inf")))
ZNAME = ("城外", "老城街巷", "主干道", "步行老街")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def label(lo, hi):
    return "%2d-%g m" % (lo, hi) if hi != float("inf") else ">=%g m" % lo


def count(group):
    return [sum(1 for b in group if lo <= b["h"] < hi) for lo, hi in BINS]


def hist(name, groups):
    """groups: [(组名, [楼...]), ...]"""
    tot = sum(len(g) for _, g in groups)
    print("\n== 建筑高度分布: %s ==" % name)
    print("%-10s %7s %7s %7s %7s %7s | %6s" % ("分档", *[label(*b) for b in BINS], "合计"))
    for gname, g in groups:
        c = count(g)
        print("%-10s %7d %7d %7d %7d %7d | %6d" % (gname, *c, len(g)))
        print("%-10s %6.1f%% %6.1f%% %6.1f%% %6.1f%% %6.1f%% |" % (
            "  (占比)", *[100.0 * v / len(g) if g else 0.0 for v in c]))
    allb = [b for _, g in groups for b in g]
    c = count(allb)
    print("%-10s %7d %7d %7d %7d %7d | %6d" % ("全部", *c, tot))
    for i, (lo, hi) in enumerate(BINS):
        print("  %-8s %5d  %s" % (label(lo, hi), c[i], "#" * int(round(46.0 * c[i] / max(1, max(c))))))


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "web", "world", "osm.json")
    d = json.load(open(path))
    bs = d["buildings"]
    real = [b for b in bs if b.get("c") != "synth"]
    synth = [b for b in bs if b.get("c") == "synth"]
    print("文件 %s  建筑 %d 栋(真实 %d / 补楼 %d)" % (path, len(bs), len(real), len(synth)))
    hist(os.path.basename(path), (("真实建筑", real), ("补楼", synth)))

    over = [b for b in bs if b["h"] > 18.0]
    tagged = [b for b in over if b.get("hl")]
    print("\n>18m 共 %d 栋, 其中带 OSM 高度标签 %d 栋, 无标签(程序给的) %d 栋"
          % (len(over), len(tagged), len(over) - len(tagged)))
    for b in over[:12]:
        print("   h=%5.1f 标签=%s %s %s" % (b["h"], "有" if b.get("hl") else "无",
                                            b.get("c"), b.get("n") or ""))
    hs = sorted(b["h"] for b in bs)
    print("最高 %.1fm  p99 %.1fm  中位 %.1fm" % (hs[-1], hs[int(len(hs) * 0.99)], hs[len(hs) // 2]))

    print("\n== 屋顶形式(0 平顶女儿墙 / 1 双坡青瓦 / 2 四坡青瓦) ==")
    for gname, g in (("真实建筑", real), ("补楼", synth), ("全部", bs)):
        c = collections.Counter(b.get("rf", 0) for b in g)
        n = len(g) or 1
        print("%-10s 平顶 %4d  双坡 %4d  四坡 %4d  坡顶占比 %5.1f%%  马头墙 %4d"
              % (gname, c[0], c[1], c[2], 100.0 * (c[1] + c[2]) / n,
                 sum(1 for b in g if b.get("mw"))))
    print("\n== 按地段 ==")
    print("%-10s %6s %7s %7s %7s %7s %7s %8s" % ("地段", "栋数", "<=4m", "4-8", "8-12", "12-18",
                                                 ">=18m", "坡顶%"))
    for zi in range(4):
        g = [b for b in bs if b.get("z") == zi]
        if not g:
            continue
        c = count(g)
        pk = 100.0 * sum(1 for b in g if b.get("rf")) / len(g)
        print("%-10s %6d %7d %7d %7d %7d %7d %7.1f%%"
              % (ZNAME[zi], len(g), *c, pk))
    bad = [b for b in bs if b["h"] > 18.0 and not b.get("hl")]
    print("\n判定: 无标签 >18m 栋数 = %d -> %s"
          % (len(bad), "合格" if not bad else "不合格(程序造了高楼)"))


if __name__ == "__main__":
    main()
