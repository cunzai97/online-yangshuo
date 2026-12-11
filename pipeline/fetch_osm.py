#!/usr/bin/env python3
"""当前全量 OSM -> raw/merged.json (管线唯一数据源; 前端只读 web/world/osm.json)。

坐标常数全部复用 pipeline/build_world.py (LON0/LAT0/LON1/LAT1), 不在这里重复定义。

拉数口径 (一次抽全, 别在下游手改 json):
  way["building"]                 全部标签(height / building:levels / building 类型 / name)
  way["highway"]                  含 pedestrian / footway / steps / service / residential
                                  (name / ref / bridge / oneway / 等级)
  way["natural"="water"], way["water"], way["waterway"]
                                  水面多边形 + riverbank + river/stream 河道中心线与名称
  node|way["natural"="peak"]      山峰真名
  node|way amenity/shop/tourism/historic/leisure/place   POI

镜像: overpass-api.de 对本机是封的("permanently banned"), 用 maps.mail.ru 镜像,
      必须走代理 127.0.0.1:7900。大查询必 504 -> bbox 先拆 2x2 象限, 还超时递归对半。

用法:
  python3 pipeline/fetch_osm.py                 # 增量(已拉的块复用缓存)
  python3 pipeline/fetch_osm.py --force         # 全部重拉
  python3 pipeline/fetch_osm.py --merge-only    # 只重算合并(不联网)
"""
import argparse
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import build_world as bw  # noqa: E402  只取常数, 不跑 main

API = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
PROXY = os.environ.get("https_proxy", "http://127.0.0.1:7900")
RAW = os.path.join(ROOT, "raw")
TILED = os.path.join(RAW, "full")

# 场景 bbox = 管线 bbox (西南角/东北角), 与 build_world 同一组常数
S, W, N, E = bw.LAT0, bw.LON0, bw.LAT1, bw.LON1

SELS = [
    'way["building"]',
    'way["highway"]',
    'way["natural"="water"]',
    'way["water"]',
    'way["waterway"]',
    'node["natural"="peak"]',
    'way["natural"="peak"]',
    'node["amenity"]', 'way["amenity"]',
    'node["shop"]', 'way["shop"]',
    'node["tourism"]', 'way["tourism"]',
    'node["historic"]', 'way["historic"]',
    'node["leisure"]', 'way["leisure"]',
    'node["place"]', 'way["place"]',
]

POI_KEYS = ("amenity", "shop", "tourism", "historic", "leisure", "place")


def q_text(bb, timeout=150):
    s, w, n, e = bb
    body = "".join('  %s(%s,%s,%s,%s);\n' % (k, s, w, n, e) for k in SELS)
    return "[out:json][timeout:%d];\n(\n%s);\nout geom;\n" % (timeout, body)


def fetch(bb, tag, tries=6, timeout=150, force=False):
    """一个 bbox 块 -> raw/full/<tag>.json (Overpass out geom)。失败返回 None。"""
    os.makedirs(TILED, exist_ok=True)
    dst = os.path.join(TILED, tag + ".json")
    if not force and os.path.exists(dst) and os.path.getsize(dst) > 40:
        try:
            json.load(open(dst))
            print("  cache %-22s %8dB" % (tag, os.path.getsize(dst)))
            return dst
        except ValueError:
            pass
    qf = os.path.join(TILED, tag + ".q.txt")
    open(qf, "w").write(q_text(bb, timeout))
    for i in range(1, tries + 1):
        r = subprocess.run(
            ["curl", "-sS", "-m", str(timeout + 40), "-x", PROXY,
             "--data-binary", "@" + qf, API, "-o", dst + ".tmp",
             "-w", "%{http_code}"],
            capture_output=True, text=True)
        code = (r.stdout or "").strip()
        sz = os.path.getsize(dst + ".tmp") if os.path.exists(dst + ".tmp") else 0
        ok = code == "200" and sz > 40
        if ok:
            try:
                d = json.load(open(dst + ".tmp"))
                ok = "elements" in d
            except ValueError:
                ok = False
        if ok:
            os.replace(dst + ".tmp", dst)
            print("  OK    %-22s %8dB try=%d http=%s" % (tag, sz, i, code))
            return dst
        print("  fail  %-22s try=%d http=%s size=%dB" % (tag, i, code, sz))
        time.sleep(min(40, 4 + 4 * i))
    if os.path.exists(dst + ".tmp"):
        os.replace(dst + ".tmp", dst + ".err")
    print("  ALL-FAILED %s  bb=%s" % (tag, bb))
    return None


def fetch_split(bb, tag, depth=0, force=False):
    """拉一个块; 504 就沿较长边对半递归。返回 [(tag, path), ...]。"""
    s, w, n, e = bb
    p = fetch(bb, tag, force=force)
    if p:
        return [(tag, p)]
    if n - s <= 0.002 and e - w <= 0.002:  # 已经拆到 ~200m 还失败: 放弃这块
        return []
    if (n - s) / (e - w) >= 1:
        m = (s + n) / 2
        parts = [(s, w, m, e), (m, w, n, e)]
    else:
        m = (w + e) / 2
        parts = [(s, w, n, m), (s, m, n, e)]
    print("  split %s depth=%d -> %s" % (tag, depth + 1, parts))
    out = []
    for k, sub in enumerate(parts):
        out += fetch_split(sub, "%s_%d" % (tag, k), depth + 1, force)
    return out


def load(paths):
    els = {}
    for _tag, p in paths:
        try:
            d = json.load(open(p))
        except (ValueError, OSError) as ex:
            print("  跳过 %s: %s" % (p, ex))
            continue
        for e in d.get("elements", []):
            if e.get("type") == "area" or e.get("type") == "count":
                continue
            els[(e["type"], e["id"])] = e
    return sorted(els.values(), key=lambda e: (e["type"], e["id"]))


def categorize(els):
    out = {"buildings": [], "highways": [], "water": [], "rivers": [], "peaks": [], "pois": []}
    for e in els:
        t = e.get("tags") or {}
        ty = e["type"]
        if "building" in t and ty == "way":
            out["buildings"].append(e)
        elif "highway" in t and ty == "way":
            out["highways"].append(e)
        elif t.get("natural") == "peak" and ty == "node":
            out["peaks"].append(e)
        elif t.get("waterway") in ("river", "stream", "canal", "drain") and ty == "way":
            out["rivers"].append(e)
        elif (t.get("natural") == "water" or "water" in t
              or t.get("waterway") == "riverbank") and ty == "way":
            out["water"].append(e)
        if any(k in t for k in POI_KEYS):
            out["pois"].append(e)
    return out


def post(query, tag, tries=6, timeout=150, force=False):
    """任意 Overpass 文本 -> raw/full/<tag>.json (带缓存/重试)。"""
    os.makedirs(TILED, exist_ok=True)
    dst = os.path.join(TILED, tag + ".json")
    if not force and os.path.exists(dst) and os.path.getsize(dst) > 40:
        try:
            json.load(open(dst))
            return dst
        except ValueError:
            pass
    qf = os.path.join(TILED, tag + ".q.txt")
    open(qf, "w").write(query)
    for i in range(1, tries + 1):
        r = subprocess.run(["curl", "-sS", "-m", str(timeout + 40), "-x", PROXY,
                            "--data-binary", "@" + qf, API, "-o", dst + ".tmp", "-w", "%{http_code}"],
                           capture_output=True, text=True)
        code = (r.stdout or "").strip()
        sz = os.path.getsize(dst + ".tmp") if os.path.exists(dst + ".tmp") else 0
        ok = code == "200" and sz > 40
        if ok:
            try:
                ok = "elements" in json.load(open(dst + ".tmp"))
            except ValueError:
                ok = False
        if ok:
            os.replace(dst + ".tmp", dst)
            print("  OK    %-22s %8dB try=%d" % (tag, sz, i))
            return dst
        print("  fail  %-22s try=%d http=%s size=%dB" % (tag, i, code, sz))
        time.sleep(min(40, 4 + 4 * i))
    if os.path.exists(dst + ".tmp"):
        os.replace(dst + ".tmp", dst + ".err")
    print("  ALL-FAILED %s" % tag)
    return None


def bb_text(s, w, n, e):
    return "%s,%s,%s,%s" % (s, w, n, e)


def fetch_relations(force=False, timeout=150):
    """关系里的真数据: 漓江 waterway=river 关系(成员 way 常没 name 标签)、
    natural=water + water=river 的水面 multipolygon(漓江河面)、building multipolygon。

    返回 (relations, {way_id: 带 geometry 的 member way})。
    """
    bb = bb_text(S, W, N, E)
    q = ("[out:json][timeout:%d];\n(\n  relation[\"natural\"=\"water\"](%s);\n"
         "  relation[\"waterway\"](%s);\n  relation[\"building\"](%s);\n"
         "  relation[\"amenity\"](%s);\n  relation[\"shop\"](%s);\n  relation[\"tourism\"](%s);\n"
         "  relation[\"historic\"](%s);\n  relation[\"leisure\"](%s);\n);\nout body;\n"
         % (timeout, bb, bb, bb, bb, bb, bb, bb, bb))
    rp = post(q, "relations", timeout=timeout, force=force)
    if not rp:
        return [], {}
    rels = [e for e in json.load(open(rp))["elements"] if e.get("type") == "relation"]
    mids = sorted({m["ref"] for r in rels for m in r.get("members", []) if m["type"] == "way"})
    ways = {}
    for k in range(0, len(mids), 120):
        chunk = mids[k:k + 120]
        q2 = "[out:json][timeout:%d];\nway(id:%s);\nout geom;\n" % (timeout, ",".join(map(str, chunk)))
        wp = post(q2, "rel_ways_%d" % (k // 120), timeout=timeout, force=force)
        if wp:
            for e in json.load(open(wp))["elements"]:
                if e.get("type") == "way":
                    ways[e["id"]] = e
    print("  relations %d, 成员 way %d (拿到几何 %d)" % (len(rels), len(mids), len(ways)))
    return rels, ways


def stitch_rings(members, ways):
    """outer 成员 way(可能是若干条开口弧) -> 闭合环列表 + 拼不上的开弧。

    natural=water 的 multipolygon 常把一面水面拆成几条开口弧(漓江水面 r3614854 是 5 段),
    把开弧当多边形用等于隐式闭合出一条斜穿水面的假边界, 面积/河宽反推全被带偏。
    这里按节点 id 把首尾相接的弧拼成闭合环; 拼不上的宁可不画, 也不留假水面。
    返回 (环, 丢弃的开弧)。单条本来就闭合的 way 保留原 id, 便于跟 bbox 抽取去重。
    """
    ch = []
    for m in members:
        w = ways.get(m["ref"])
        if not w:
            continue
        g, nd = w.get("geometry") or [], w.get("nodes") or []
        if len(g) < 2 or len(g) != len(nd):
            continue                      # 几何与节点 id 必须一一对应才能拼环
        ch.append({"g": list(g), "n": list(nd), "id": w["id"], "tags": dict(w.get("tags") or {})})
    rings, lost, pend = [], [], ch
    while pend:
        c = pend.pop(0)
        while len(c["n"]) >= 2 and c["n"][0] != c["n"][-1]:
            for j, d in enumerate(pend):
                if len(d["n"]) < 2:
                    continue
                if c["n"][-1] == d["n"][0]:        # c 尾接 d 头
                    c = {"g": c["g"] + d["g"][1:], "n": c["n"] + d["n"][1:],
                         "id": c["id"], "tags": c["tags"], "multi": True}
                elif c["n"][-1] == d["n"][-1]:     # c 尾接 d 尾(d 反着接)
                    c = {"g": c["g"] + d["g"][-2::-1], "n": c["n"] + d["n"][-2::-1],
                         "id": c["id"], "tags": c["tags"], "multi": True}
                elif c["n"][0] == d["n"][-1]:      # d 头接 c 头
                    c = {"g": d["g"] + c["g"][1:], "n": d["n"] + c["n"][1:],
                         "id": d["id"], "tags": d["tags"], "multi": True}
                elif c["n"][0] == d["n"][0]:       # d 尾(反着)接 c 头
                    c = {"g": d["g"][:0:-1] + c["g"], "n": d["n"][:0:-1] + c["n"],
                         "id": d["id"], "tags": d["tags"], "multi": True}
                else:
                    continue
                pend.pop(j)
                break
            else:
                break                             # 没有能接的了
        if len(c["n"]) >= 4 and c["n"][0] == c["n"][-1]:
            rings.append(c)
        else:
            lost.append(c)
    return rings, lost


def ring_of(rel, ways):
    """multipolygon 关系的 outer 环 -> (若干条带 geometry 的 element, 没拼成环的开弧 way id)。

    拼出来的多段环用负 id (不属于任何真实 way), 免得跟 bbox 抽取里的成员 way 撞键;
    回来的开弧 id 要让调用方从抽取结果里剔掉 —— 它们是隐式闭合的假多边形。
    """
    out = []
    outer = [m for m in rel.get("members", [])
             if m["type"] == "way" and m.get("role") in ("outer", "")]
    rt = rel.get("tags") or {}
    rings, lost = stitch_rings(outer, ways)
    for k, c in enumerate(rings):
        if len(c["g"]) < 4:
            continue
        t = dict(c["tags"])
        for key in ("natural", "water", "waterway", "building", "amenity", "shop", "tourism",
                    "historic", "leisure", "place", "name"):
            if key in rt and not t.get(key):
                t[key] = rt[key]
        out.append({"type": "way", "id": -rel["id"] * 1000 - k if c.get("multi") else c["id"],
                    "tags": t, "geometry": c["g"], "rel": rel["id"],
                    "closed": c["n"][0] == c["n"][-1]})
    return out, [c["id"] for c in lost]


def centroid(geom):
    if not geom:
        return None
    return (sum(p["lon"] for p in geom) / len(geom), sum(p["lat"] for p in geom) / len(geom))


def enrich_rels(cat, rels, ways):
    """把关系里的东西并进分类结果: 水面多边形 / 建筑 / 河道命名(关系名补到没名的成员 way) / POI。"""
    have = {}
    for k in ("buildings", "highways", "water", "rivers"):
        for e in cat[k]:
            have[("way", e["id"])] = (k, e)
    add_w, add_b, add_r, add_p = 0, 0, 0, 0
    for rel in rels:
        rt = rel.get("tags") or {}
        if rt.get("waterway") in ("river", "stream", "canal", "drain"):
            # 漓江是 waterway=river 关系: 成员 way 常常只有几何没有标签
            for m in rel.get("members", []):
                if m["type"] != "way":
                    continue
                w = ways.get(m["ref"])
                if not w or not w.get("geometry") or len(w["geometry"]) < 2:
                    continue
                key = ("way", w["id"])
                if key in have and have[key][0] == "rivers":
                    e = have[key][1]
                    if rt.get("name") and not e["tags"].get("name"):
                        e["tags"]["name"] = rt["name"]
                        e["rel"] = rel["id"]
                        add_r += 1
                    continue
                t = dict(w.get("tags") or {})
                t.setdefault("waterway", rt["waterway"])
                if rt.get("name"):
                    t.setdefault("name", rt["name"])
                cat["rivers"].append({"type": "way", "id": w["id"], "tags": t,
                                      "geometry": w["geometry"], "rel": rel["id"]})
                have[key] = ("rivers", cat["rivers"][-1])
                add_r += 1
        rings, lost = ring_of(rel, ways)
        for wid in lost:
            # bbox 抽取里的开弧成员: 当成多边形就是隐式闭合出的假水面/假楼, 剔掉
            key = ("way", wid)
            if key in have:
                cat[have[key][0]].remove(have[key][1])
                del have[key]
                drop_open += 1
        for e in rings:
            t = e["tags"]
            key = ("way", e["id"])
            if "building" in t:
                if key in have:
                    have[key][1]["tags"] = t
                else:
                    cat["buildings"].append(e)
                    have[key] = ("buildings", e)
                    add_b += 1
            elif t.get("natural") == "water" or t.get("water") or t.get("waterway") == "riverbank":
                if key in have:
                    have[key][1]["tags"] = t
                else:
                    cat["water"].append(e)
                    have[key] = ("water", e)
                    add_w += 1
        if any(k in rt for k in POI_KEYS) and rt.get("type") in ("multipolygon", "boundary", "route"):
            lonlat = centroid([p for m in rel.get("members", []) if m["type"] == "way"
                               and ways.get(m["ref"]) for p in ways[m["ref"]]["geometry"] or []])
            if lonlat:
                cat["pois"].append({"type": "relation", "id": rel["id"], "tags": rt,
                                    "lat": lonlat[1], "lon": lonlat[0]})
                add_p += 1
    print("  关系并入: 水面 +%d, 建筑 +%d, 河道段(命名/新增) %d, POI +%d"
          % (add_w, add_b, add_r, add_p))
    return cat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(RAW, "merged.json"))
    ap.add_argument("--force", action="store_true", help="忽略块缓存, 全部重拉")
    ap.add_argument("--merge-only", action="store_true", help="只用 raw/full/ 里的缓存重算合并")
    ap.add_argument("--grid", default="2x2", help="初始切块, 如 2x2 / 2x4")
    ap.add_argument("--no-relations", action="store_true", help="跳过 multipolygon/漓江河道关系")
    a = ap.parse_args()
    gy, gx = (int(v) for v in a.grid.lower().split("x"))

    lat_cuts = [S + (N - S) * i / gy for i in range(gy + 1)]
    lon_cuts = [W + (E - W) * i / gx for i in range(gx + 1)]
    got, missing = [], []
    if not a.merge_only:
        for r in range(gy):
            for c in range(gx):
                bb = (lat_cuts[r], lon_cuts[c], lat_cuts[r + 1], lon_cuts[c + 1])
                tag = "q%d_%d" % (r, c)
                print("fetch %s bb=%s" % (tag, ["%.4f" % v for v in bb]))
                res = fetch_split(bb, tag, force=a.force)
                got += res
                if not res:
                    missing.append(tag)
        if missing:
            print("!! 缺块: %s" % missing)
    else:
        # 只认 bbox 分块缓存 q*.json; relations.json / rel_ways_*.json 是关系缓存,
        # 当分块读进来会把关系和成员 way 当抽取结果算, 元素数与 POI 数会虚高
        for f in sorted(os.listdir(TILED)) if os.path.isdir(TILED) else []:
            if f.startswith("q") and f.endswith(".json"):
                got.append((f[:-5], os.path.join(TILED, f)))

    els = load(got)
    cat = categorize(els)
    if not a.no_relations:
        rels, ways = fetch_relations(force=a.force)
        if rels:
            cat = enrich_rels(cat, rels, ways)
        else:
            print("  !! 关系没拉到: 漓江水面 multipolygon / 河道命名 会缺")
    json.dump(cat, open(a.out, "w"), ensure_ascii=False)
    print("\nWROTE %s (%.2fMB)  唯一元素 %d" % (a.out, os.path.getsize(a.out) / 1e6, len(els)))
    for k, v in cat.items():
        print("  %-10s %6d" % (k, len(v)))
    named = [e for e in cat["highways"] if (e.get("tags") or {}).get("name")]
    print("  named highway ways %d / 不同路名 %d" % (len(named), len({e["tags"]["name"] for e in named})))
    print("  bridge=%d  tunnel=%d  oneway=%d" % (
        sum(1 for e in cat["highways"] if e["tags"].get("bridge")),
        sum(1 for e in cat["highways"] if e["tags"].get("tunnel")),
        sum(1 for e in cat["highways"] if e["tags"].get("oneway"))))
    print("  建筑带 height %d / building:levels %d / name %d" % (
        sum(1 for e in cat["buildings"] if e["tags"].get("height")),
        sum(1 for e in cat["buildings"] if e["tags"].get("building:levels")),
        sum(1 for e in cat["buildings"] if e["tags"].get("name"))))
    from collections import Counter
    print("  river 名称:", Counter((e["tags"].get("name") or "(无名)") for e in cat["rivers"]
                                  if e["tags"].get("waterway") in ("river", "stream")).most_common(12))
    print("  POI 分类:", Counter(k for e in cat["pois"] for k in POI_KEYS if k in e["tags"]).most_common())


if __name__ == "__main__":
    main()
