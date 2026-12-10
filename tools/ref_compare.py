#!/usr/bin/env python3
# 把我们的世界数据画进「正规地图」同一像素框, 出并排图 + 叠加图, 用来看 1:1 差在哪
# 用法: python3 tools/ref_compare.py --ref refs/ref_core --out refs/cmp_ref
#       python3 tools/ref_compare.py --ref refs/sat_core --out refs/cmp_sat
import argparse, json, math, os
from PIL import Image, ImageDraw, ImageFont

MPS = 30.80 * 3600  # 每度多少米: 与 build_world/dem 同一组常数(每弧秒 30.80m)
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ref', default='refs/ref_core')
    ap.add_argument('--out', default='refs/cmp')
    ap.add_argument('--font', default='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
    a = ap.parse_args()
    ref = json.load(open(a.ref + '.json'))
    img = Image.open(a.ref + '.png').convert('RGB')
    W, H = img.size
    z, ox, oy = ref['z'], *ref['tile_origin']
    ter = json.load(open('web/world/terrain.json'))
    o = ter['origin']
    lon0, lat0 = (o['lon'] if isinstance(o, dict) else o[0]), (o['lat'] if isinstance(o, dict) else o[1])

    def P(x, zz):  # 本地米制 → 瓦片像素
        lon = lon0 + x / (MPS * math.cos(math.radians(lat0)))
        lat = lat0 + (-zz) / MPS
        n = 2 ** z
        X = (lon + 180) / 360 * n
        s = math.sin(math.radians(lat))
        Y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
        return ((X - ox) * 256, (Y - oy) * 256)

    osm = json.load(open('web/world/osm.json'))
    lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)

    def line(pts, close=False, **kw):
        q = [P(p[0], p[-1]) for p in pts]
        if len(q) < 2:
            return
        (d.polygon if close else d.line)(q, **kw)

    for w in osm["waters"] or []:
        if len(w["p"] or []) > 2:
            line(w["p"], True, fill=(0, 120, 255, 150))
    def zof(q):  # rivers.L = [x, z, 高程]: 河道折线的 z 在第二位, 末位是高程
        return q[1]

    for rv in osm["rivers"] or []:
        q = [P(p[0], p[1]) for p in (rv["L"] or [])]
        if len(q) > 1:
            d.line(q, width=max(1, round((rv["w"] or 30) * ref['px_per_m'] * 0.5)), fill=(0, 120, 255, 200))
    for b in osm["buildings"]:
        if len(b["p"]) > 2:
            line(b["p"], True, fill=(255, 40, 200, 110), outline=(255, 40, 200, 220))
    for rd in osm["roads"]:
        line(rd["p"] or [], width=3 if rd["n"] == '西街' else 1,
             fill=(255, 255, 0, 230) if rd["n"] == '西街' else (240, 240, 240, 170))
    for l in osm["ped"] or []:
        line(l, width=3, fill=(0, 255, 120, 220))

    # 并排: 左=正规地图 右=我们的数据
    side = Image.new('RGB', (W * 2 + 12, H + 34), (16, 16, 20))
    side.paste(img, (0, 34)); side.paste(Image.alpha_composite(img.convert("RGBA"), lay), (W + 12, 34))
    f = ImageFont.truetype(a.font, 20)
    dd = ImageDraw.Draw(side)
    who = '正规参考图: ' + ref['style'] + ' z' + str(z)
    dd.text((8, 6), who + '   |   右: 我们的 web/world/osm.json (建筑=洋红 路网=白 西街=黄 步行街=绿 水=蓝)',
            fill=(235, 235, 230), font=f)
    dd.text((8, H + 12), '© OpenStreetMap contributors (ODbL)' if ref['style'] == 'osm'
            else 'Esri World Imagery — 仅本地对图, 不分发', fill=(150, 150, 145), font=ImageFont.truetype(a.font, 14))
    side.save(a.out + '_side.png')
    Image.alpha_composite(img.convert("RGBA"), lay).convert('RGB').save(a.out + '_overlay.png')

    bx = [p for p in [(sum(q[0] for q in b["p"]) / len(b["p"]), sum(q[-1] for q in b["p"]) / len(b["p"])) for b in osm["buildings"]]
          if 0 <= P(*p)[0] < W and 0 <= P(*p)[1] < H]
    inb = lambda pts: any(0 <= P(q[0], q[-1])[0] < W and 0 <= P(q[0], q[-1])[1] < H for q in pts)
    inrv = lambda pts: any(0 <= P(q[0], zof(q))[0] < W and 0 <= P(q[0], zof(q))[1] < H for q in pts)
    print('参考图 %s %dx%d z%d  m/px=%.2f' % (ref['style'], W, H, z, ref['m_per_px']))
    print('框内: 建筑质心 %d / 全图 %d · 道路 %d · 水体 %d · 河流 %d · 步行街 %d' % (
        len(bx), len(osm["buildings"]), sum(1 for r in osm["roads"] if inb(r["p"] or [])),
        sum(1 for w in osm["waters"] or [] if inb(w["p"] or [])), sum(1 for r in osm["rivers"] or [] if inrv(r["L"] or [])),
        sum(1 for l in osm["ped"] or [] if inb(l))))
    print('WROTE %s_side.png %s_overlay.png' % (a.out, a.out))


main()
